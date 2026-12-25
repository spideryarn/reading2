#!/usr/bin/env -S npx tsx
/**
 * **Run the full check on origin/dev when somebody asks for it.**
 *
 *     npm run readiness:request -- --by <who>      # what makes it run
 *
 * One run per batch of commits, not one per commit
 * (docs/plans/261225a-full-test-runs-on-request-one-per-batch.md). A request is
 * spent the moment its run is launched, so this loop never retries anything: a
 * run that dies or reaches no verdict stays that way until somebody asks again.
 *
 *     npx tsx scripts/tmux-job.ts --name readiness-loop npx tsx scripts/readiness-loop.ts
 *     npx tsx scripts/readiness-loop.ts --once
 *
 * This is a plain loop under tmux rather than an Overseer scheduled job for the
 * settled reasons in
 * docs/plans/260909f-readiness-checks-recorded-and-run-periodically.md
 * § "Where the periodic runner lives, and why not the daemon". The cost is no
 * supervision across a reboot or tmux-server exit; the Readiness tab makes that
 * absence visible by returning to unknown when fresh evidence stops arriving.
 *
 * ## What a green here does NOT claim, and it is narrower than it looks
 *
 * A pass says the commit's checks passed **against this box's database**, not
 * against a schema built only from that commit's own migrations. Every worktree
 * on the box shares one local Supabase, and `scripts/db-migrate.ts` passes
 * `allowHistoricalExtras: isLocal` — so a ledger row belonging to no migration
 * in this commit's journal is a warning here, not a refusal. The consequence:
 *
 *   1. `origin/dev` is B, whose code declares a column but whose commit left the
 *      migration out.
 *   2. Another worktree C adds that migration and applies it locally. C is not
 *      on `origin/dev`.
 *   3. This runner prepares B. B's migrator tolerates C's ledger row.
 *   4. `db:check` finds the column, B's tests pass **against C's schema**, and B
 *      is recorded green.
 *
 * GPT Sol's F5, 2026-09-09, established. Not fixed here, deliberately: the two
 * repairs are a database of this runner's own, or holding the migration
 * advisory lock across the whole 26-minute check — which would block every other
 * agent's tests on the box for that long. Both are somebody else's to authorise,
 * so the claim is weakened instead and the choice is with Greg. See
 * docs/plans/260909g-readiness-runner-git-env-and-preparation-latch.md
 * § "The shared local database can be ahead of the commit under test".
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  fstatSync,
  readFileSync,
  realpathSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { availableParallelism, loadavg } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { recordRefusal } from "../admission-journal.js";
import { worktreePointerProblem } from "./worktree-port.js";
import { isLocalDatabaseUrl } from "../src/db/ssl.js";
import { parseEnvFile, pinnedNames } from "../src/env.js";
import {
  ADMISSION_POLICY_VERSION,
  halfTheMachine,
  liveDeploy,
  readMemorySnapshot,
  readReserveBytes,
  resolveParallelWorkers,
} from "../vitest-admission.js";
import {
  decideTick,
  initialPreparationState,
  PREPARATION_PATHSPEC,
  preparationTarget,
  preparationAfterChanges,
  progressLine,
  quietBoxWorkers,
  TICK_INTERVAL_MS,
  type PreparationState,
  type RunProgress,
  type TickDecision,
} from "../tools/readiness/readiness-loop.js";
import {
  GIT_TIMEOUT_MS,
  runnerChildEnv,
  primaryCheckout,
  snapshotDev,
  stampTree,
  type DevSnapshot,
} from "../tools/readiness/readiness-git.js";
import { openReadinessStore, readinessDirFromEnv, type ReadinessStore } from "../tools/readiness/readiness-store.js";
import { WINDOW_HOURS } from "../tools/readiness/readiness-collect.js";
import {
  describeReadingOutcome,
  PREPARATION_VERSION,
  READINESS_PREPARATION_ENV,
  readinessRunnerPath,
  type Preparation,
  type TreeStamp,
} from "../tools/readiness/readiness.js";
import { CORPUS_HALVES, describeMaterialise, materialiseCorpus } from "./corpus-materialise.js";
import { describeRequests, readRequests, takeRequests } from "../tools/readiness/full-run-request.js";
import { testEvidenceFor } from "./deploy-evidence.js";
import { readBoxHealth } from "../tools/readiness/box-health.js";
import { describeLockRefusal, releaseLock, stillOurs, takeLock, type HeldLock } from "../tools/readiness/loop-lock.js";

const RUNNER_BRANCH = "readiness-checks";
const LOOP_LOCK = "readiness-loop.lock";
const RUN_LOG_DIR = path.join("logs", "readiness-runs");
const RUN_LOGS_KEPT = 20;
const COMMAND_TIMEOUT_MS = 10 * 60 * 1000;
/** How often a run in progress has its log looked at. */
const PROGRESS_LOOK_MS = 5 * 60 * 1000;

export type CommandResult = {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  error: Error | null;
};

type ReadinessChildResult = {
  code: number | null;
  signal: NodeJS.Signals | null;
  error: Error | null;
};

class LostLoopLockError extends Error {}

export function requireHeldLoopLock(
  lock: HeldLock,
  lockPath: string,
  isStillHeld: (lock: HeldLock, path: string) => boolean = stillOurs,
): void {
  if (!isStillHeld(lock, lockPath)) {
    throw new LostLoopLockError(`this process no longer owns ${lockPath}; stopping before two loops can run together`);
  }
}

function signalReadinessChild(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    if (process.platform !== "win32" && child.pid !== undefined) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ESRCH") throw cause;
  }
}

/**
 * Wait for the child to close, with no deadline or automatic restart.
 * Shutdown signals are forwarded separately to its whole process group.
 */
export function waitForReadinessChild(child: ChildProcess): Promise<ReadinessChildResult> {
  return new Promise((resolve) => {
    let spawnError: Error | null = null;
    child.once("error", (error) => {
      spawnError = error;
    });
    child.once("close", (code, signal) => resolve({ code, signal, error: spawnError }));
  });
}

/** Say when a run's log goes quiet or a run gets long. Returns what stops the watching. */
export function watchProgress(logSize: () => number, say: (line: string) => void, now: () => number = Date.now): () => void {
  const startedMs = now();
  let size = logSize();
  let grewMs = startedMs;
  let before: RunProgress = { elapsedMs: 0, quietMs: 0 };
  const timer = setInterval(() => {
    const at = now();
    const next = logSize();
    if (next !== size) {
      size = next;
      grewMs = at;
    }
    const progress = { elapsedMs: at - startedMs, quietMs: at - grewMs };
    const line = progressLine(before, progress);
    before = progress;
    if (line !== null) say(line);
  }, PROGRESS_LOOK_MS);
  return () => clearInterval(timer);
}

function repoRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
}

export function localDatabaseEnv(source: NodeJS.ProcessEnv, envLocalText: string): NodeJS.ProcessEnv {
  const localUrl = parseEnvFile(envLocalText).DATABASE_URL;
  if (localUrl === undefined || !isLocalDatabaseUrl(localUrl)) {
    throw new Error("the runner's .env.local does not name the local database; refusing unattended database work");
  }
  const env = { ...source };
  env.DATABASE_URL = localUrl;
  env.DB_MIGRATE_ALLOW_REMOTE = "no";
  const pinned = pinnedNames(source.SPIDERYARN_ENV_PINNED);
  pinned.add("DATABASE_URL");
  pinned.add("DB_MIGRATE_ALLOW_REMOTE");
  env.SPIDERYARN_ENV_PINNED = [...pinned].join(",");
  return env;
}

function runnerLocalDatabaseEnv(runner: string): NodeJS.ProcessEnv {
  return localDatabaseEnv(process.env, readFileSync(path.join(runner, ".env.local"), "utf8"));
}

/**
 * The environment the expensive check itself is launched with.
 *
 * **A named function rather than an expression inside the `spawn` call**, because
 * this is the caller that was missed. Every other subprocess here goes through
 * {@link runCommand}, which scrubs; this one built its own environment and so
 * handed git's inherited location overrides straight to `npm run check`. GPT
 * Sol's F1, 2026-09-09: `scripts/conflict-markers.ts` takes its tracked-file
 * inventory from git, so a poisoned check reads its file list out of a
 * *different* checkout, misses the file with the conflict markers in it, and
 * passes — and that pass is then recorded as a fact about this commit.
 *
 * Naming it is the point. A scrub spelled out at each call site is a scrub
 * somebody adds a fourth call site without.
 *
 * The scrub is `runnerChildEnv`, so it takes npm's inherited configuration
 * with it as well as git's: a `npm_config_script_shell` reaching this child
 * would turn every `npm run` inside the check into a command that exits 0
 * having run nothing.
 */
export function readinessCheckEnv(runner: string): NodeJS.ProcessEnv {
  const env = runnerChildEnv(runnerLocalDatabaseEnv(runner));
  // Only the explicit stamp made for this tick may reach the wrapper. In
  // particular, merging an empty preparation object must mean no stamp.
  delete env[READINESS_PREPARATION_ENV];
  return env;
}

export function runCommand(
  cwd: string,
  command: string,
  args: readonly string[],
  timeout = COMMAND_TIMEOUT_MS,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): CommandResult {
  const result = spawnSync(command, [...args], {
    cwd,
    encoding: "utf8",
    timeout,
    maxBuffer: 32 * 1024 * 1024,
    env: runnerChildEnv(sourceEnv),
    stdio: ["ignore", "pipe", "pipe"],
  });
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error ?? null,
  };
}

function commandSucceeded(result: CommandResult): boolean {
  return result.error === null && result.status === 0;
}

function usefulOutput(result: CommandResult): string {
  const lines = `${result.stderr}\n${result.stdout}`
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const text = lines.slice(-3).join("; ").replace(/\s+/g, " ");
  if (text !== "") return text.slice(0, 800);
  if (result.error !== null) return result.error.message;
  if (result.signal !== null) return `killed by ${result.signal}`;
  return `exit ${result.status ?? "unknown"}`;
}

/**
 * **Is this directory the checkout it claims to be?** Three questions, because
 * one is not enough.
 *
 * A clean environment cannot overrule repository-local `core.worktree`, which
 * can send a merge into another directory despite the requested `cwd`. So the
 * first check is that git's own `--show-toplevel` canonicalises to the path we
 * asked about.
 *
 * That alone is not enough, and the plan for this work was wrong to say it was.
 * Git derives `--show-toplevel` from the directory *containing* the `.git`
 * pointer, so a pointer file copied here from another repository passes the
 * top-level check while every ref — `origin/dev` included — comes from that
 * other repository. The runner would then fast-forward to a foreign commit and
 * record it under its own path. Hence the backlink check: a linked worktree's
 * administration directory points back at that exact pointer file.
 *
 * The third only applies when an expected repository is supplied: comparing
 * `--git-common-dir` rejects a worktree that is internally consistent but
 * registered to a different repository altogether.
 *
 * GPT Sol, 2026-09-09, in a review that timed out before it could report; this
 * reasoning is reconstructed from the diff it left.
 */
export function runnerWorktreeProblem(
  runner: string,
  exec: typeof runCommand = runCommand,
  expectedRepository?: string,
): string | null {
  const requestedText = path.resolve(runner);
  let requested: string;
  try {
    requested = realpathSync(requestedText);
  } catch (error) {
    return `runner path ${requestedText}; Git top-level unavailable because the runner path could not be canonicalised: ${(error as Error).message}`;
  }

  const result = exec(
    runner,
    "git",
    ["rev-parse", "--path-format=absolute", "--show-toplevel"],
    GIT_TIMEOUT_MS,
  );
  if (!commandSucceeded(result)) {
    return `runner path ${requested}; Git top-level unavailable: ${usefulOutput(result)}`;
  }

  const reportedText = result.stdout.trim();
  if (reportedText === "") {
    return `runner path ${requested}; Git reported top-level <empty>, so it could not be canonicalised`;
  }
  let reported: string;
  try {
    reported = realpathSync(reportedText);
  } catch (error) {
    return `runner path ${requested}; Git reported top-level ${reportedText || "<empty>"}, which could not be canonicalised: ${(error as Error).message}`;
  }
  if (requested !== reported) {
    return `runner path ${requested}; Git reported top-level ${reported}. Refusing to fetch or fast-forward a different work tree`;
  }

  const pointerProblem = linkedWorktreePointerProblem(requested);
  if (pointerProblem !== null) return pointerProblem;

  if (expectedRepository !== undefined) {
    const commonArgs = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
    const expectedCommonResult = exec(expectedRepository, "git", commonArgs);
    const runnerCommonResult = exec(requested, "git", commonArgs);
    if (!commandSucceeded(expectedCommonResult)) {
      return `expected repository ${expectedRepository}; Git common directory unavailable: ${usefulOutput(expectedCommonResult)}`;
    }
    if (!commandSucceeded(runnerCommonResult)) {
      return `runner path ${requested}; Git common directory unavailable: ${usefulOutput(runnerCommonResult)}`;
    }
    const expectedCommonText = expectedCommonResult.stdout.trim();
    const runnerCommonText = runnerCommonResult.stdout.trim();
    if (expectedCommonText === "" || runnerCommonText === "") {
      return `runner path ${requested}; Git reported an empty common directory for ${expectedCommonText === "" ? "the expected repository" : "the runner"}`;
    }
    try {
      const expectedCommon = realpathSync(expectedCommonText);
      const runnerCommon = realpathSync(runnerCommonText);
      if (expectedCommon !== runnerCommon) {
        return `runner path ${requested}; Git common directory ${runnerCommon} does not match expected repository ${expectedCommon}`;
      }
    } catch (error) {
      return `runner path ${requested}; Git common directory could not be canonicalised: ${(error as Error).message}`;
    }
  }
  return null;
}

/* The check itself is shared with `worktree:check --root`, which needs it for
   the same reason: scripts/worktree-port.ts § worktreePointerProblem. */
function linkedWorktreePointerProblem(requested: string): string | null {
  const problem = worktreePointerProblem(requested);
  return problem === null ? null : `runner path ${requested}; ${problem}`;
}

function requireCommand(
  cwd: string,
  command: string,
  args: readonly string[],
  label: string,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): CommandResult {
  const result = runCommand(cwd, command, args, COMMAND_TIMEOUT_MS, sourceEnv);
  if (!commandSucceeded(result)) throw new Error(`${label} failed: ${usefulOutput(result)}`);
  return result;
}

function requireRunnerAtDev(runner: string, nowIso: string, context: string): void {
  const dev = snapshotDev(runner, nowIso);
  if (dev.kind !== "known") throw new Error(`${context}: origin/dev could not be read: ${dev.why}`);
  const tree = stampTree(runner);
  if (tree.kind !== "known") throw new Error(`${context}: the runner worktree could not be stamped: ${tree.why}`);
  if (tree.sha !== dev.devSha || tree.dirty) {
    throw new Error(
      `${context}: expected a clean runner at ${dev.devSha.slice(0, 12)}, but found ` +
        `${tree.sha.slice(0, 12)}${tree.dirty ? " with uncommitted changes" : ""}. ` +
        "Leave it for a person to inspect.",
    );
  }
}

function setupHasEnv(output: string): boolean {
  return /\bok\s+\.env\.local is here\b/.test(output);
}

function runSetup(runner: string): CommandResult {
  return runCommand(runner, "npx", ["tsx", "scripts/worktree-setup.ts"]);
}

export function worktreeAddArgs(runner: string, branchExists: boolean): string[] {
  return branchExists
    ? ["worktree", "add", runner, RUNNER_BRANCH]
    : ["worktree", "add", "-b", RUNNER_BRANCH, runner, "origin/dev"];
}

function runnerBranchExists(primary: string): boolean {
  const result = runCommand(primary, "git", ["show-ref", "--verify", "--quiet", `refs/heads/${RUNNER_BRANCH}`]);
  if (result.error !== null || result.signal !== null || (result.status !== 0 && result.status !== 1)) {
    throw new Error(`checking for the runner branch failed: ${usefulOutput(result)}`);
  }
  return result.status === 0;
}

export function ensureRunnerWorktree(primary: string, nowIso: string): string {
  const runner = readinessRunnerPath(primary);
  if (existsSync(runner)) {
    const problem = runnerWorktreeProblem(runner, runCommand, primary);
    if (problem !== null) throw new Error(`refusing to prepare an unexpected runner checkout: ${problem}`);
    return runner;
  }

  const primaryProblem = runnerWorktreeProblem(primary);
  if (primaryProblem !== null) {
    throw new Error(`refusing to create the runner from an unexpected primary worktree: ${primaryProblem}`);
  }

  /* A new branch starts from the ref just fetched; an existing one is attached
     without `-B`, whose reset semantics would violate the fast-forward-only
     contract. setup has its own ordinary merge, so we make that a no-op below
     and still verify equality and cleanliness afterwards. */
  requireCommand(primary, "git", ["fetch", "origin", "dev"], "fetch before creating the runner worktree");
  mkdirSync(path.dirname(runner), { recursive: true });
  requireCommand(
    primary,
    "git",
    worktreeAddArgs(runner, runnerBranchExists(primary)),
    "creating the runner worktree",
  );
  const createdProblem = runnerWorktreeProblem(runner, runCommand, primary);
  if (createdProblem !== null) {
    throw new Error(`the newly-created runner worktree is not the requested checkout: ${createdProblem}`);
  }
  /* An existing dedicated branch may lag origin/dev. Advance it before setup,
     whose reusable freshener permits an ordinary merge; making that merge a
     no-op is how this runner keeps its stricter fast-forward-only contract. */
  requireCommand(runner, "git", ["merge", "--ff-only", "origin/dev"], "advancing the recreated runner branch");

  /* Linked before setup, so setup finds it: the primary's file, read where it
     lives, as the deploy's gate worktree reads it (261007k § 3). */
  linkRunnerEnvLocal(runner, primary);
  const setup = runSetup(runner);
  if (!commandSucceeded(setup)) throw new Error(`runner worktree setup failed: ${usefulOutput(setup)}`);
  const setupOutput = `${setup.stdout}\n${setup.stderr}`;
  if (!setupHasEnv(setupOutput)) {
    throw new Error("runner worktree setup did not confirm `ok .env.local is here`; refusing to record a red check about setup");
  }
  requireRunnerAtDev(runner, nowIso, "after creating and setting up the runner worktree");
  return runner;
}

/**
 * **The runner reads the primary's `.env.local`, through a symlink** — the
 * same file the deploy's gate worktree links (scripts/deploy.ts § gatesAt).
 *
 * It used to be a copy taken when the runner was created, on 2026-09-09, and
 * by 2026-10-07 it lacked two keys the primary had. A suite that skips when a
 * key is absent then passes here and runs in the deploy, and a deploy reusing
 * this run's result would be standing on a test that never ran. GPT Sol and
 * docs/plans/261007k § 3.
 *
 * Called before a requested run, after checking the checkout is idle. Throws
 * when the primary has none: a run without one is not a run the deploy could
 * have made.
 */
export function linkRunnerEnvLocal(runner: string, primary: string): void {
  const source = path.join(primary, ".env.local");
  const target = path.join(runner, ".env.local");
  if (!existsSync(source)) {
    throw new Error(`${source} is missing, so the runner has no .env.local to read; refusing to run checks without one`);
  }
  let current: string | null = null;
  try {
    current = lstatSync(target).isSymbolicLink() ? readlinkSync(target) : "";
  } catch {
    current = null;
  }
  if (current === source) return;
  if (current !== null) rmSync(target, { force: true });
  symlinkSync(source, target);
}

/**
 * **`data/` and `output/` as the commit has them, and nothing else** —
 * deleted and copied again from its tracked corpus, immediately before each
 * check.
 *
 * The deploy's gate worktree starts empty and copies the corpus once, so
 * that is the state a reused result must have been made in. The runner used
 * to copy it once, at creation, and every run since had been writing under
 * it: a fixture the commit deleted stayed, and a test the commit broke could
 * still find it. Refuses unless both halves were copied, because
 * `materialiseCorpus` reports a missing half rather than throwing.
 *
 * Done only for a requested run, after the live-check guard and preparation.
 */
export function refreshRunnerCorpus(runner: string): void {
  for (const half of CORPUS_HALVES) rmSync(path.join(runner, half), { recursive: true, force: true });
  const result = materialiseCorpus(runner);
  if (result.copied.length !== CORPUS_HALVES.length) {
    throw new Error(`refreshing the runner's corpus: ${describeMaterialise(result)}`);
  }
}

/**
 * What the loop tells the wrapper it did, as the environment variable the
 * wrapper reads. Taken after the corpus refresh, so the `.env.local` hash is of
 * the file the run is about to read.
 */
export function preparationEnv(runner: string, sha: string): NodeJS.ProcessEnv {
  const preparation: Preparation = {
    by: "readiness-loop",
    version: PREPARATION_VERSION,
    sha,
    envLocalSha256: createHash("sha256").update(readFileSync(path.join(runner, ".env.local"))).digest("hex"),
  };
  return { [READINESS_PREPARATION_ENV]: JSON.stringify(preparation) };
}

export type PreparationDeps = {
  exec: (cwd: string, command: string, args: readonly string[], sourceEnv?: NodeJS.ProcessEnv) => CommandResult;
  databaseEnv: (runner: string) => NodeJS.ProcessEnv;
  /** A sha only names the prepared files when the clean tree is still there. */
  stamp: (cwd: string) => TreeStamp;
};

function preparationChanges(
  runner: string,
  preparedFor: string | null,
  target: string,
  exec: PreparationDeps["exec"],
): readonly string[] | null {
  if (preparedFor === null) return null;
  const diff = exec(runner, "git", ["diff", "--name-only", preparedFor, target, "--", ...PREPARATION_PATHSPEC]);
  if (commandSucceeded(diff)) {
    return diff.stdout.split("\n").map((line) => line.trim()).filter((line) => line !== "");
  }
  console.error(
    `readiness-loop: could not classify preparation changes from ${preparedFor} to ${target}: ` +
      `${usefulOutput(diff)}; preparing everything`,
  );
  return null;
}

function latchPreparation(
  preparation: PreparationState,
  target: string,
  tree: TreeStamp,
): void {
  if (tree.kind === "known" && !tree.dirty && tree.sha === target) {
    /* The sha is evidence only after every preparation step succeeded and
       the files they read are still a clean checkout of that exact sha. */
    preparation.preparedFor = target;
    return;
  }
  preparation.preparedFor = null;
  const found = tree.kind === "unknown"
    ? `the tree could not be stamped: ${tree.why}`
    : `the tree was at ${tree.sha}${tree.dirty ? " and dirty" : ""}`;
  throw new Error(`readiness-loop: preparation for ${target} was not latched because ${found}; everything will be prepared next time`);
}

export function prepareRunner(
  runner: string,
  preparation: PreparationState,
  /** The sha to prepare for, or null when a failed fast-forward or unknown
      stamp means this tick must not advance the latch. */
  target: string | null,
  deps: PreparationDeps = {
    exec: (cwd, command, args, sourceEnv) =>
      runCommand(cwd, command, args, COMMAND_TIMEOUT_MS, sourceEnv),
    databaseEnv: runnerLocalDatabaseEnv,
    stamp: stampTree,
  },
): void {
  if (target === null) return;
  const shouldPrepare = preparation.preparedFor !== target;
  if (shouldPrepare) {
    const changed = preparationChanges(runner, preparation.preparedFor, target, deps.exec);
    preparation.needs = preparationAfterChanges(preparation.needs, changed);
    if (preparation.needs.dependencies) {
      /* The two flags are for a setting that arrives in an npmrc, which the
         scrubbed environment does not cover: a flag on the command line beats
         both. Either setting makes `npm ci` exit 0 having installed nothing, or
         having skipped every lifecycle script. They do not make the install
         independent of an npmrc in general — `script-shell` in one would
         still hollow it, and has no flag here. */
      const installed = deps.exec(runner, "npm", ["ci", "--prefer-offline", "--dry-run=false", "--ignore-scripts=false"]);
      if (!commandSucceeded(installed)) {
        throw new Error(`installing dependencies for the runner checkout failed: ${usefulOutput(installed)}`);
      }
    }
    if (preparation.needs.migrations) {
      /* This deterministic runner is local-only: the injected environment
         strips the shell values that can select and authorise a remote
         database. A failed migration stays pending because the migrator's own
         ledger preflight is the authority on whether retrying may change it. */
      const migrated = deps.exec(runner, "npm", ["run", "db:migrate"], deps.databaseEnv(runner));
      if (!commandSucceeded(migrated)) {
        throw new Error(`applying local database migrations failed: ${usefulOutput(migrated)}`);
      }
    }
  }

  // Asked even at an already-prepared sha: the tree may have been edited since.
  latchPreparation(preparation, target, deps.stamp(runner));
  /* Keep every classified need pending until the whole attempt latches.
     Otherwise B can install successfully, fail later, then leave its
     modules under an A latch; an A..C diff that happens to be empty would
     wrongly bless C without repairing B's partial derived state. */
  if (shouldPrepare) preparation.needs = { dependencies: false, migrations: false };
}

function databaseProblem(result: CommandResult): string | null {
  return commandSucceeded(result) ? null : `npm run --silent db:check ${usefulOutput(result)}`;
}

function nominalWorkers(): number {
  /* resolveParallelWorkers deliberately consumes the env override because the
     Vitest config must hide it from its serial lane. This is only a preview of
     that later decision, so put it back for the child that will make the real
     one. */
  const override = process.env.VITEST_MAX_WORKERS;
  try {
    return resolveParallelWorkers();
  } finally {
    if (override !== undefined) process.env.VITEST_MAX_WORKERS = override;
  }
}

/**
 * The worker count to launch the check with, as an environment to spread in:
 * empty when the box is not quiet, or when whoever started the loop already
 * chose. `VITEST_MAX_WORKERS` rather than `--maxWorkers`, because
 * vitest.config.ts takes the variable away before vitest can apply it to the
 * serial private-postgres lane (docs/project/testing.md).
 */
export function checkWorkersEnv(
  box: { load1: number; cores: number; deployRunning: boolean },
  explicit = process.env.VITEST_MAX_WORKERS,
): NodeJS.ProcessEnv {
  if (explicit?.trim()) return {};
  const workers = quietBoxWorkers({ ...box, wanted: halfTheMachine() });
  return workers === null ? {} : { VITEST_MAX_WORKERS: String(workers) };
}

function decisionLine(nowIso: string, dev: DevSnapshot, decision: TickDecision): string {
  const sha = dev.kind === "known" ? dev.devSha.slice(0, 12) : "unknown-sha";
  const sentence =
    decision.kind === "run" ? "A full check was asked for, and the box gates permit it." : decision.why;
  return `${nowIso} ${sha} ${decision.kind}: ${sentence.replace(/\s+/g, " ")}`;
}

function pruneRunLogs(dir: string): void {
  const logs = readdirSync(dir)
    .filter((name) => /^\d{4}-\d{2}-\d{2}T.*-[0-9a-f]{12}\.log$/.test(name))
    .sort()
    .reverse();
  for (const name of logs.slice(RUN_LOGS_KEPT)) unlinkSync(path.join(dir, name));
}

function elapsed(durationMs: number): string {
  const seconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes === 0 ? `${seconds}s` : `${minutes}m ${seconds % 60}s`;
}

let activeChild: ChildProcess | null = null;

async function runReadinessCheck(
  runner: string,
  sha: string,
  store: ReadinessStore,
  extraEnv: NodeJS.ProcessEnv,
  spendRequests: () => void,
): Promise<void> {
  const startedMs = Date.now();
  const logDir = path.join(runner, RUN_LOG_DIR);
  mkdirSync(logDir, { recursive: true });
  const timestamp = new Date(startedMs).toISOString();
  const logPath = path.join(logDir, `${timestamp}-${sha.slice(0, 12)}.log`);
  const fd = openSync(logPath, "w");

  let result: ReadinessChildResult;
  let stopWatching = (): void => {};
  try {
    const env = { ...readinessCheckEnv(runner), ...extraEnv };
    /* The last thing before the launch. Earlier, a failed setup would lose the
       request; later, a crash in between would run it twice. */
    spendRequests();
    const child = spawn("npx", ["tsx", "scripts/readiness-run.ts", "check"], {
      cwd: runner,
      env,
      stdio: ["ignore", fd, fd],
      detached: process.platform !== "win32",
    });
    activeChild = child;
    stopWatching = watchProgress(
      () => fstatSync(fd).size,
      (line) => console.log(`${new Date().toISOString()} ${sha.slice(0, 12)} ${line} log ${logPath}`),
    );
    result = await waitForReadinessChild(child);
  } finally {
    stopWatching();
    activeChild = null;
    closeSync(fd);
  }

  const readAt = Date.now();
  const latest = store
    .read({ sinceMs: startedMs - 1000, nowMs: readAt })
    .readings.filter((reading) => {
      const record = reading.record;
      return (
        record.source === "wrapper" &&
        record.check === "check" &&
        record.cwd === runner &&
        record.treeAtStart.kind === "known" &&
        record.treeAtStart.sha === sha &&
        Date.parse(record.startedAt) >= startedMs - 1000
      );
    })
    .sort((a, b) => b.atMs - a.atMs)[0];
  const outcome =
    (latest === undefined ? undefined : describeReadingOutcome(latest)) ??
    (result.error !== null
      ? `not started (${result.error.message})`
      : result.signal !== null
        ? `killed by ${result.signal}`
        : `not recorded (exit ${result.code ?? "unknown"})`);
  pruneRunLogs(logDir);
  console.log(
    `${new Date(readAt).toISOString()} ${sha.slice(0, 12)} outcome: ${outcome}; ` +
      `duration ${elapsed(readAt - startedMs)}; log ${logPath}`,
  );
}

/**
 * **Bring the runner up to `origin/dev`, or say why not.** The opening of every
 * tick: the guard, then the fetch, then the fast-forward, in that order and
 * each only if the one before it passed.
 *
 * Its own function so that the order can be tested by running it. It used to
 * be the first lines of `tick`, which spawns too much to drive from a test, so
 * the only check on it read this file's source for the position of three
 * strings — and that cannot see `expectedRepository` being dropped from the
 * guard's arguments, which leaves a worktree of some other repository free to
 * be fetched and fast-forwarded (GPT Sol's R724-04, 2026-09-09). A test now
 * hands this a worktree of a foreign repository and counts the fetches.
 *
 * Returns the reason the runner was not advanced, or null when it was.
 */
export function advanceRunner(
  runner: string,
  expectedRepository: string,
  exec: typeof runCommand = runCommand,
): string | null {
  const problem = runnerWorktreeProblem(runner, exec, expectedRepository);
  if (problem !== null) return problem;
  const fetch = exec(runner, "git", ["fetch", "origin", "dev"]);
  if (!commandSucceeded(fetch)) return `git fetch origin dev failed: ${usefulOutput(fetch)}`;
  const merge = exec(runner, "git", ["merge", "--ff-only", "origin/dev"]);
  if (!commandSucceeded(merge)) return `git merge --ff-only origin/dev failed: ${usefulOutput(merge)}`;
  return null;
}

/** I/O boundaries for exercising a tick without starting a suite or changing a checkout. */
const tickDeps = {
  ensureRunnerWorktree,
  advanceRunner,
  linkRunnerEnvLocal,
  snapshotDev,
  stampTree,
  prepareRunner,
  runCommand,
  runnerLocalDatabaseEnv,
  readBoxHealth,
  readMemorySnapshot,
  readReserveBytes,
  nominalWorkers,
  refreshRunnerCorpus,
  preparationEnv,
  checkWorkersEnv,
  runReadinessCheck,
  envLocalHash: (file: string): string | null =>
    existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex") : null,
};
export type TickDeps = typeof tickDeps;

export async function tick(
  runner: string,
  expectedRepository: string,
  store: ReadinessStore,
  readinessDir: string,
  preparation: PreparationState,
  assertLock: () => void,
  deps: TickDeps = tickDeps,
): Promise<void> {
  assertLock();
  const tickMs = Date.now();
  const nowIso = new Date(tickMs).toISOString();
  const requests = readRequests(readinessDir);
  const newest = requests.at(-1);
  if (newest === undefined) {
    console.log(`${nowIso} idle: nobody has asked for a full run (npm run readiness:request).`);
    return;
  }
  const readHistory = (nowMs: number) => store.read({ sinceMs: nowMs - WINDOW_HOURS * 3_600_000, nowMs });
  /* Before anything here touches the runner: a check outlives a loop that was
     killed, and advancing its checkout would change the tree under it. */
  const before = readHistory(tickMs);
  /* The whole store, not one bad record: that would hold up every request for
     the week it is kept, and the deploy already refuses to reuse beside one. */
  if (before.filesInWindow === 0 && before.unreadable.length > 0) {
    console.log(`${nowIso} waiting: ${before.unreadable[0]?.why ?? "the readiness store would not read"}, so the runner cannot be known idle.`);
    return;
  }
  if (before.readings.some((r) => r.state === "running" && r.record.cwd === runner)) {
    console.log(`${nowIso} waiting: a check is still running in the runner's checkout. Asked for by ${describeRequests(requests)}.`);
    return;
  }
  // Before preparation, whose own install and builds are not the box being busy.
  const load1 = loadavg()[0] ?? Number.POSITIVE_INFINITY;
  deps.ensureRunnerWorktree(expectedRepository, nowIso);
  const fastForwardProblem = deps.advanceRunner(runner, expectedRepository);
  const dev = deps.snapshotDev(runner, nowIso);
  const readDecision = (dbProblem: string | null = null) => {
    const tree = deps.stampTree(runner);
    const history = readHistory(Date.now());
    const nowMs = Date.now(); // After the read: a run may have finished since the tick began.
    const health = deps.readBoxHealth();
    /* Held rather than read inline, for the reason vitest.config.ts states: the
       journal records the readings this decision was made on, and re-reading at
       record time would write a later sample under their name. */
    const snapshot = deps.readMemorySnapshot();
    const reserveBytes = deps.readReserveBytes();
    const envLocal = path.join(expectedRepository, ".env.local");
    const evidence =
      dev.kind === "known"
        ? testEvidenceFor({
            sha: dev.devSha,
            readings: history.readings,
            unreadable: history.unreadable.length,
            nowMs,
            runnerCwd: readinessRunnerPath(expectedRepository),
            envLocalSha256: deps.envLocalHash(envLocal),
          })
        : null;
    const decision = decideTick({
      nowMs,
      requestedAtMs: newest.atMs,
      deployablePass: evidence?.kind === "reuse" ? evidence.sentence : null,
      fastForwardProblem,
      dev,
      runnerTree: tree,
      history,
      admission: { nominalWorkers: deps.nominalWorkers(), snapshot, reserveBytes },
      health,
      databaseProblem: dbProblem,
    });
    return { decision, snapshot, reserveBytes };
  };
  // An existing runner needs no install, migration or database probe to answer
  // a request or wait for box gates. A restart must not npm-ci before deciding.
  let { decision, snapshot, reserveBytes } = readDecision();
  if (decision.kind === "run") {
    deps.linkRunnerEnvLocal(runner, expectedRepository);
    const target = preparationTarget(fastForwardProblem, deps.stampTree(runner), dev);
    deps.prepareRunner(runner, preparation, target);
    const db = deps.runCommand(runner, "npm", ["run", "--silent", "db:check"], COMMAND_TIMEOUT_MS, deps.runnerLocalDatabaseEnv(runner));
    ({ decision, snapshot, reserveBytes } = readDecision(databaseProblem(db)));
  }
  console.log(`${decisionLine(nowIso, dev, decision)} Asked for by ${describeRequests(requests)}.`);
  if (decision.kind === "satisfied") {
    assertLock();
    takeRequests(readinessDir, requests);
  }
  if (decision.kind === "skip" && decision.cause === "memory-admission") {
    recordRefusal({ source: "readiness-precheck", policyVersion: ADMISSION_POLICY_VERSION, snapshot, reserveBytes });
  }
  if (decision.kind === "run") {
    assertLock();
    deps.refreshRunnerCorpus(runner);
    /* Stamped only when preparation latched at exactly this sha; otherwise the
       run is still recorded, and simply cannot stand in for a deploy's gate. */
    const stamped = preparation.preparedFor === decision.sha ? deps.preparationEnv(runner, decision.sha) : {};
    const workers = deps.checkWorkersEnv({ load1, cores: availableParallelism(), deployRunning: liveDeploy() !== null });
    console.log(
      `${nowIso} ${decision.sha.slice(0, 12)} workers: ${workers.VITEST_MAX_WORKERS ?? "not set by the loop, the box's own cap applies"} (load ${load1.toFixed(1)} before preparation)`,
    );
    await deps.runReadinessCheck(runner, decision.sha, store, { ...stamped, ...workers }, () => { assertLock(); takeRequests(readinessDir, requests); });
  }
}

const HELP = [
  "readiness-loop — run the full check on origin/dev when npm run readiness:request asks for it",
  "",
  "  npx tsx scripts/readiness-loop.ts",
  "  npx tsx scripts/readiness-loop.ts --once",
  "",
  "--once considers pending requests once, then exits. It does not create a request.",
].join("\n");

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(HELP);
    return 0;
  }
  if (argv.some((arg) => arg !== "--once") || argv.filter((arg) => arg === "--once").length > 1) {
    console.error(HELP);
    return 1;
  }
  const once = argv.includes("--once");

  const root = repoRoot();
  const rootProblem = runnerWorktreeProblem(root);
  if (rootProblem !== null) {
    console.error(`readiness-loop: the checkout containing this script is not internally consistent: ${rootProblem}`);
    return 1;
  }
  const primary = primaryCheckout(root);
  if ("why" in primary) {
    console.error(`readiness-loop: could not find the primary checkout: ${primary.why}`);
    return 1;
  }

  const readinessDir = readinessDirFromEnv();
  const opened = openReadinessStore(readinessDir);
  if (opened.kind !== "open") {
    console.error(`readiness-loop: ${opened.why}`);
    return 1;
  }

  const lockPath = path.join(readinessDir, LOOP_LOCK);
  const claimed = takeLock(lockPath, () => new Date());
  if (!claimed.ok) {
    console.error(describeLockRefusal(claimed.refusal, lockPath));
    return 1;
  }

  let held: HeldLock | null = claimed.lock;
  const release = (): void => {
    if (held === null) return;
    const lock = held;
    held = null;
    releaseLock(lock, lockPath);
  };
  const stop = (signal: NodeJS.Signals): void => {
    if (activeChild !== null) signalReadinessChild(activeChild, signal);
    release();
    process.exit(signal === "SIGINT" ? 130 : 143);
  };
  const onSigint = (): void => stop("SIGINT");
  const onSigterm = (): void => stop("SIGTERM");
  process.once("SIGINT", onSigint);
  process.once("SIGTERM", onSigterm);

  try {
    // Creation and repair belong to a requested tick, after its live-check guard.
    const runner = readinessRunnerPath(primary.path);
    const preparation = initialPreparationState();
    const assertLock = (): void => {
      if (held === null) throw new LostLoopLockError(`this process no longer holds ${lockPath}`);
      requireHeldLoopLock(held, lockPath);
    };
    let anotherTick = true;
    while (anotherTick) {
      /**
       * **One bad tick must not end the loop.**
       *
       * `tick` throws on failed preparation such as `npm ci`, and this used
       * to let that reach the outer catch — which returns, so a single
       * transient failure would stop the runner for every later request and
       * leave the tab silently ageing into `unknown` with nothing to say why.
       * A periodic runner that stops on the first hiccup is worse than none,
       * because its output looks the same as one that is simply idle.
       *
       * So a throw is logged and the loop waits for the next tick. The store
       * and lock setup stay fatal; checkout setup belongs to the tick and
       * leaves its request pending on failure. Under `--once` a failed tick
       * still surfaces as a non-zero exit, because a
       * person who asked for one tick wants its status.
       */
      const startedMs = Date.now();
      try {
        await tick(runner, primary.path, opened.store, readinessDir, preparation, assertLock);
      } catch (error) {
        if (once || error instanceof LostLoopLockError) throw error;
        console.error(`${new Date().toISOString()} tick failed, carrying on: ${(error as Error).message}`);
      }
      anotherTick = !once;
      if (!anotherTick) break;
      /* No rest after a run: requests bound how often one starts, and one made
         during a run is waiting for exactly this. */
      const waitMs = startedMs + TICK_INTERVAL_MS - Date.now();
      if (waitMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
    }
    return 0;
  } catch (error) {
    console.error(`readiness-loop: ${(error as Error).message}`);
    return 1;
  } finally {
    process.off("SIGINT", onSigint);
    process.off("SIGTERM", onSigterm);
    release();
  }
}

function isMain(): boolean {
  const invoked = process.argv[1];
  if (invoked === undefined) return false;
  return path.resolve(invoked) === path.resolve(fileURLToPath(import.meta.url));
}

if (isMain()) {
  void main().then((code) => {
    process.exitCode = code;
  });
}
