/**
 * The periodic runner's decisions, kept away from the commands that take the
 * readings. `scripts/readiness-loop.ts` owns git, the filesystem, /proc and the
 * database; this module receives their typed answers and decides whether one
 * expensive check would tell the Readiness tab anything new.
 */
import { decideAdmission, type AdmissionDecision } from "../../vitest-admission.js";
import type { BoxHealth } from "./box-health.js";
import type { DevSnapshot } from "./readiness-git.js";
import type { StoreRead } from "./readiness-store.js";
import { aboutDevTree, readinessVerdict, testPassDoubt } from "./readiness-verdict.js";
import { WINDOW_HOURS } from "./readiness-collect.js";
import type { Reading, TreeStamp } from "./readiness.js";

/**
 * Twenty minutes between idle decisions (ten until 2026-10-12). A full check
 * may take longer; the post-run rest below also bounds its frequency.
 */
export const TICK_INTERVAL_MS = 20 * 60 * 1000;

/**
 * How long to wait before the next decision, given when this tick started and
 * whether it ran a check.
 *
 * **After a run, the loop rests for as long as the run took** before it looks
 * again, so a dev head that moves faster than the suite can keep up costs the
 * box at most half its time rather than all of it. Greg, 2026-10-12: *"I'm going
 * to be working to be working on Spideryarn less for a while, so can you make
 * all the ticks/daemons/services/etc run half as often?"* Until then a run
 * (80 minutes on a busy box) was followed by the next one at once whenever dev
 * had moved meanwhile. An idle tick still waits out `TICK_INTERVAL_MS` from its
 * own start, now twenty minutes rather than ten.
 */
export function waitAfterTickMs(startedMs: number, nowMs: number, ranCheck: boolean): number {
  const untilNextTick = startedMs + TICK_INTERVAL_MS - nowMs;
  const rest = ranCheck ? nowMs - startedMs : 0;
  return Math.max(0, untilNextTick, rest);
}

/**
 * A box kill often means transient pressure. Give the same box thirty minutes
 * to clear before asking it to try the same commit again.
 */
export const VOID_RETRY_COOLDOWN_MS = 30 * 60 * 1000;

/**
 * At most three attempts may end without a verdict in one rolling tab window:
 * the initial attempt plus two retries. This is a rate bound, not a lifetime
 * bound; one slot returns when the oldest void ages out of the 24-hour window.
 */
export const MAX_VOIDS_PER_WINDOW = 3;

/**
 * How many vitest workers a check should ask for, or null to leave the box's
 * own rules in charge (`~/.config/spideryarn/vitest-max-workers`, and one
 * worker while a deploy runs).
 *
 * The cap of two is for a box ten suites share. On a quiet one it left the check
 * at ninety minutes, and when the box slowed on 2026-11-17 every check outran
 * the loop's timeout for five weeks. Quiet means no deploy, and room for these
 * workers beside the load already here: `load1` from **before** the loop's own
 * install and builds, which would otherwise make a quiet box look busy.
 * docs/plans/261223c-readiness-check-takes-half-a-quiet-box.md.
 */
export function quietBoxWorkers(args: {
  load1: number;
  cores: number;
  deployRunning: boolean;
  wanted: number;
}): number | null {
  const { load1, cores, deployRunning, wanted } = args;
  return !deployRunning && load1 + wanted <= cores ? wanted : null;
}

export type TickDecision =
  | { kind: "run"; sha: string }
  | { kind: "skip"; why: string; cause?: "memory-admission" };

export type AdmissionReadings = Parameters<typeof decideAdmission>[0];

export type TickHistory = Pick<StoreRead, "readings" | "unreadable">;

/** The preparation a diff can decide. */
export type PreparationNeeds = {
  dependencies: boolean;
  migrations: boolean;
};

export type PreparationState = {
  /** The last sha for which all requested preparation completed. The database
      is shared and may contain later migrations; see readiness-loop.ts's
      explicit caveat. Null means no preparation has completed in this run. */
  preparedFor: string | null;
  needs: PreparationNeeds;
};

/** `null` means the changed paths could not be classified, not that none changed. */
export type ChangeClassification = readonly string[] | null;

/**
 * The files whose change means `npm ci` again.
 *
 * `package.json` includes npm scripts as well as dependencies, so this spends
 * an extra `npm ci` on script-only edits. That minute is preferable to parsing
 * selected manifest fields and risking a check against stale dependencies.
 */
export const DEPENDENCY_INPUTS: readonly string[] = [
  ".npmrc",
  "npm-shrinkwrap.json",
  "package.json",
  "package-lock.json",
];

/** The directory whose change means migrating again. */
export const MIGRATIONS_DIR = "drizzle";

/**
 * What `git diff` is asked about when the runner moves from one sha to the
 * next. **Built from the two constants the classifier below reads**, so that a
 * path cannot be classified and never asked for: a name in the classifier that
 * the diff was not limited to would simply never appear, and the classifier
 * would report "unchanged" for good.
 */
export const PREPARATION_PATHSPEC: readonly string[] = [...DEPENDENCY_INPUTS, MIGRATIONS_DIR];

/**
 * Preparation is state convergence, not an edge triggered by one merge.
 * Starting unprepared makes a restarted loop repair an install or migration
 * that the previous process was killed halfway through.
 */
export function initialPreparationState(): PreparationState {
  return {
    preparedFor: null,
    needs: { dependencies: true, migrations: true },
  };
}

/** The checked-out commit whose ignored derived state may safely be prepared. */
export function preparationTarget(
  fastForwardProblem: string | null,
  runnerTree: TreeStamp,
  dev: DevSnapshot,
): string | null {
  return fastForwardProblem === null &&
    dev.kind === "known" &&
    runnerTree.kind === "known" &&
    !runnerTree.dirty &&
    runnerTree.sha === dev.devSha
    ? runnerTree.sha
    : null;
}

/** Changes that make already-completed preparation stale. */
export function preparationAfterChanges(
  current: PreparationNeeds,
  changedPaths: ChangeClassification,
): PreparationNeeds {
  if (changedPaths === null) {
    return { dependencies: true, migrations: true };
  }
  return {
    dependencies: current.dependencies || changedPaths.some((name) => DEPENDENCY_INPUTS.includes(name)),
    migrations: current.migrations || changedPaths.some((name) => name.startsWith(`${MIGRATIONS_DIR}/`)),
  };
}

export type TickInput = {
  /** Supplied by the caller so this decision takes no clock of its own. */
  nowMs: number;
  /** Why `merge --ff-only` did not happen, or null when it did. */
  fastForwardProblem: string | null;
  dev: DevSnapshot;
  runnerTree: TreeStamp;
  /** Already read over the Readiness tab's own window by the impure caller. */
  history: TickHistory;
  admission: AdmissionReadings;
  /** The control plane's verdict. Anything but `ok` skips, and no answer is `unknown`. */
  health: BoxHealth;
  /** The local database gate's own explanation, or null when it passed. */
  databaseProblem: string | null;
};

const shortSha = (sha: string): string => sha.slice(0, 12);

const oneLine = (text: string): string => text.trim().replace(/\s+/g, " ");

const withPeriod = (text: string): string => (/[^.!?]$/.test(text) ? `${text}.` : text);

function isFullWrapperCheck(reading: Reading, sha: string): boolean {
  const record = reading.record;
  return (
    record.source === "wrapper" &&
    record.check === "check" &&
    record.scope === "full" &&
    record.treeAtStart.kind === "known" &&
    record.treeAtStart.sha === sha &&
    aboutDevTree(reading, sha).ok
  );
}

/**
 * Decide one tick from readings already gathered by the loop. Clause order is
 * deliberate: when several things are wrong, the first sentence is the thing
 * a person has to fix before any later reading can matter.
 */
export function decideTick(input: TickInput): TickDecision {
  if (input.fastForwardProblem !== null) {
    return {
      kind: "skip",
      why: `The runner worktree was not advanced: ${withPeriod(oneLine(input.fastForwardProblem))}`,
    };
  }

  if (input.dev.kind !== "known") {
    return {
      kind: "skip",
      why: `This box could not read origin/dev: ${withPeriod(oneLine(input.dev.why))} No check will run against a guessed commit.`,
    };
  }
  const sha = input.dev.devSha;

  if (input.runnerTree.kind !== "known") {
    return {
      kind: "skip",
      why: `The runner worktree could not be stamped: ${withPeriod(oneLine(input.runnerTree.why))} Look at the worktree before running a check from it.`,
    };
  }

  if (input.runnerTree.sha !== sha) {
    return {
      kind: "skip",
      why:
        `The runner worktree is at ${shortSha(input.runnerTree.sha)} while origin/dev is ${shortSha(sha)}; ` +
        "a check there would answer for the wrong commit.",
    };
  }

  if (input.runnerTree.dirty) {
    return {
      kind: "skip",
      why:
        `The runner worktree at ${shortSha(sha)} has uncommitted changes. Look at it rather than erasing them; ` +
        "it is not the dev tree a record would claim.",
    };
  }

  const verdict = readinessVerdict({
    readings: input.history.readings,
    devSha: sha,
    caveat: input.dev.caveat,
    unreadable: input.history.unreadable.length,
    nowMs: input.nowMs,
  });
  if (verdict.kind !== "unknown") {
    return {
      kind: "skip",
      why:
        `Readiness already says ${verdict.kind === "ready" ? "ready" : "not ready"} for ${shortSha(sha)}. ` +
        "This loop only turns unknown into an answer, so there is nothing to run.",
    };
  }

  /* A run whose test pass is not believed is treated as the void it amounts to:
     it is tried again, and counts towards the same limit. */
  const believed = input.history.readings.map((reading): Reading => (testPassDoubt(reading) === null ? reading : { ...reading, state: "void" }));
  const relevant = believed.filter((reading) => isFullWrapperCheck(reading, sha));
  /* A record dated after now settles nothing and undoes nothing here. Counted, one
     would stay later than every run made to answer it. */
  const dated = (reading: Reading): boolean => reading.atMs <= input.nowMs;
  const settled = relevant
    .filter((reading) => dated(reading) && (reading.state === "fail" || reading.state === "pass"))
    .sort((a, b) => b.atMs - a.atMs || (a.state === "fail" ? -1 : 1))[0];
  /* A pass is settled only until a later attempt reaches no verdict. The
     verdict above applies that rule too; repeating it here matters when an
     unreadable record has conservatively forced the verdict to unknown. A
     failure is ordinarily caught by the verdict first, but this arm also
     keeps an outer failure sticky when its summary table was incomplete.
     A void of one check alone, from any checkout, unsettles the verdict too. */
  const laterUnsettled =
    settled === undefined || settled.state === "fail"
      ? undefined
      : believed.find(
          (reading) =>
            dated(reading) &&
            reading.atMs >= settled.atMs &&
            aboutDevTree(reading, sha).ok &&
            (reading.state === "void" || (reading.state === "running" && reading.record.check === "check")),
        );
  if (settled !== undefined && laterUnsettled === undefined) {
    return {
      kind: "skip",
      why:
        `A full wrapper check already ${settled.state === "pass" ? "passed" : "failed"} on ${shortSha(sha)} ` +
        `in the Readiness tab's ${WINDOW_HOURS}-hour window. That ${settled.state === "pass" ? "pass" : "failure"} ` +
        `is settled, so retrying it would only fish for a different answer.`,
    };
  }

  const running = relevant.filter((reading) => reading.state === "running").sort((a, b) => b.atMs - a.atMs)[0];
  if (running !== undefined) {
    return {
      kind: "skip",
      why:
        `A full wrapper check for ${shortSha(sha)} is already running. That observes a manual run; ` +
        "the process lock, not this record, is what keeps loops exclusive.",
    };
  }

  const voids = relevant.filter((reading) => reading.state === "void" && dated(reading)).sort((a, b) => b.atMs - a.atMs);
  if (voids.length >= MAX_VOIDS_PER_WINDOW) {
    return {
      kind: "skip",
      why:
        `This commit's full check ended without a verdict ${voids.length} times in the Readiness tab's ` +
        `${WINDOW_HOURS}-hour window. Stop for this window and inspect the recorded reasons.`,
    };
  }
  const newestVoid = voids[0];
  if (newestVoid !== undefined && input.nowMs - newestVoid.atMs < VOID_RETRY_COOLDOWN_MS) {
    return {
      kind: "skip",
      why:
        `The latest full check for ${shortSha(sha)} ended without a verdict less than ` +
        `${VOID_RETRY_COOLDOWN_MS / 60_000} minutes after its recorded instant. Wait for that spacing before trying again.`,
    };
  }

  const admission: AdmissionDecision = decideAdmission(input.admission);
  if (admission.kind === "refuse") {
    return {
      kind: "skip",
      cause: "memory-admission",
      why: `Memory admission refused this check: ${withPeriod(oneLine(admission.message))}`,
    };
  }

  const { health } = input;
  if (health.level !== "ok") {
    return {
      kind: "skip",
      why: `Box health is ${health.level}: ${withPeriod(oneLine(health.reasons.join("; ")))}`,
    };
  }

  if (input.databaseProblem !== null) {
    return {
      kind: "skip",
      why:
        `The database gate did not pass: ${withPeriod(oneLine(input.databaseProblem))} ` +
        "This is a problem with the box, not a red dev commit.",
    };
  }

  return { kind: "run", sha };
}
