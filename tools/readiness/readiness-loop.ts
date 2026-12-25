/**
 * The full-run loop's decisions, kept away from the commands that take the
 * readings. `scripts/readiness-loop.ts` owns git, the filesystem, /proc and the
 * database; this module receives their typed answers and decides whether one
 * expensive check that somebody asked for should start.
 */
import { decideAdmission, type AdmissionDecision } from "../../vitest-admission.js";
import type { BoxHealth } from "./box-health.js";
import type { DevSnapshot } from "./readiness-git.js";
import type { StoreRead } from "./readiness-store.js";
import { aboutDevTree } from "./readiness-verdict.js";
import type { Reading, TreeStamp } from "./readiness.js";

/**
 * Twenty minutes between looks for a request (ten until 2026-10-12, when Greg
 * asked for everything on the box to run half as often).
 */
export const TICK_INTERVAL_MS = 20 * 60 * 1000;

/**
 * How long a run's log may stay the same size before the loop says so. The
 * longest silence between timestamped lines in four full runs on 2026-12-24 and
 * 25 was 14 minutes.
 */
export const QUIET_LOG_MS = 45 * 60 * 1000;

/** A run's log, looked at now: how long it has run, and how long since it last grew. */
export type RunProgress = { elapsedMs: number; quietMs: number };

/**
 * What to say about a run still going, or null for nothing. Said, never acted
 * on: a run has no time limit (Greg, 2026-12-25), and a person decides whether a
 * quiet one is stuck. Once when it falls quiet, and once an hour from the second
 * hour, so a stuck run that keeps printing is seen too.
 */
export function progressLine(before: RunProgress, now: RunProgress): string | null {
  const minutes = (ms: number): number => Math.round(ms / 60_000);
  const hour = (p: RunProgress): number => Math.floor(p.elapsedMs / 3_600_000);
  const state = `running for ${minutes(now.elapsedMs)} min, last output ${minutes(now.quietMs)} min ago`;
  if (before.quietMs < QUIET_LOG_MS && now.quietMs >= QUIET_LOG_MS) return `NO OUTPUT: ${state}. It may be stuck; nothing will stop it.`;
  if (before.quietMs >= QUIET_LOG_MS && now.quietMs < before.quietMs) return `OUTPUT RESUMED: ${state}`;
  if (hour(now) >= 2 && hour(now) > hour(before)) return `STILL GOING: ${state}`;
  return null;
}

/**
 * How many vitest workers a check should ask for, or null to leave the box's
 * own rules in charge (`~/.config/spideryarn/vitest-max-workers`, and one
 * worker while a deploy runs).
 *
 * The cap of two is for a box ten suites share. On a quiet one it left the check
 * at ninety minutes, and when the box slowed on 2026-11-17 every check outran
 * the time limit the loop then had, for five weeks. Quiet means no deploy, and room for these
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
  /** The requests are already answered, so they are spent without a run. */
  | { kind: "satisfied"; why: string }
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
  /** When the newest waiting request was made. With no request there is no tick to decide. */
  requestedAtMs: number;
  /**
   * The deploy's own answer to "is there a full pass here I could stand behind?"
   * (`testEvidenceFor`): the sentence naming it, or null. Not the tab's verdict,
   * which a hand-run `npm test` can turn green without a run a deploy may reuse.
   */
  deployablePass: string | null;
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

  const relevant = input.history.readings.filter((reading) => isFullWrapperCheck(reading, sha));
  if (relevant.some((reading) => reading.state === "running")) {
    return {
      kind: "skip",
      why: `A full wrapper check for ${shortSha(sha)} is already running, by hand. Its answer may be the one that was asked for.`,
    };
  }

  if (input.deployablePass !== null) {
    return { kind: "satisfied", why: `${shortSha(sha)} already has a full pass: ${withPeriod(oneLine(input.deployablePass))}` };
  }
  /* A failure that landed after the request answers it. One from before does
     not: whoever asked again knows it failed, and a fixed box is a reason to. A
     run that ended with no verdict answers nobody. */
  const failedSince = relevant.some(
    (reading) => reading.state === "fail" && reading.atMs >= input.requestedAtMs && reading.atMs <= input.nowMs,
  );
  if (failedSince) {
    return { kind: "satisfied", why: `A full check of ${shortSha(sha)} failed after this was asked for. Ask again to run it again.` };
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
