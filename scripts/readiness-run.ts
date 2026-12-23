#!/usr/bin/env -S npx tsx
/**
 * **Run one check and write down what happened**, so the Readiness tab has
 * something honest to show.
 *
 *     npx tsx scripts/readiness-run.ts test
 *     npx tsx scripts/tmux-job.ts npx tsx scripts/readiness-run.ts check
 *
 * The second form is the one to use for anything long: `tmux-job.ts` keeps the
 * output and survives the disconnect, and this records the verdict.
 * docs/plans/260909b-readiness-tab-latest-tests-and-typecheck-on-dev-with-24h-graphs.md.
 *
 * ## Why this is a separate script rather than a flag on tmux-job.ts
 *
 * `tmux-job.ts` takes an argv and forks a subshell, and its entire correctness
 * argument is that it does nothing but redirect — the log is opened before the
 * command runs and the command's stdout goes straight into it. Teaching it to
 * tee and parse would put a parser inside the one file that must not have one.
 * And not every check goes through tmux: a typecheck is run directly a dozen
 * times a night. This composes with it instead of competing.
 *
 * ## THE PENDING RECORD, WHICH IS THE WHOLE POINT OF THE ORDERING
 *
 * The record is written **before** the child is spawned and replaced afterwards.
 * A wrapper that only records at the end can spot a signal-killed child but
 * cannot record its own death — and its own death is a *box* failure, the
 * loudest thing this tab could have to say:
 *
 * > dev's previous run passed → a new run starts → the wrapper is selected by
 * > the OOM killer before append → the store contains no evidence of the
 * > attempt → the dashboard continues displaying the old pass as the latest
 * > readiness result.
 * >
 * > — GPT Sol, 2026-09-09
 *
 * ## The exit contract, and why each clause is here
 *
 *  - a child killed by a signal exits **128 + signal**, never 0. `tmux-job.ts`
 *    writes our `$?` into the log as `EXIT=`, and the backfill reads that whole
 *    range as *killed* (see `SIGNALLED_EXIT_MIN`/`MAX` — it reaches 192, because
 *    Linux's real-time signals run past 31), so passing a signal through as 0
 *    would launder an OOM kill into a passing suite one layer up.
 *  - **failing to record is failing.** Disk full, directory unwritable: this
 *    exits non-zero and says so even when the check itself passed. Otherwise
 *    the suite passes, nothing is written, and the dashboard goes on showing
 *    yesterday's green — a silent success inside the tool built to catch them.
 */
import { spawn } from "node:child_process";
import { constants, hostname, tmpdir } from "node:os";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  footerRequired,
  joinEnds,
  makeAdmissionRefusalCapture,
  makeFailedTestFilesCapture,
  outcomeAfterAdmissionRefusal,
  parseBanner,
  parseOutput,
  scopeOf,
  type Banner,
} from "../tools/readiness/readiness-parse.js";
import { openReadinessStore, procStartToken, readinessDirFromEnv } from "../tools/readiness/readiness-store.js";
import { runnerChildEnv, stampTree } from "../tools/readiness/readiness-git.js";
import {
  CHECK_KINDS,
  READINESS_PREPARATION_ENV,
  SCRIPT_FOR_KIND,
  asPreparation,
  describeFailedTestFiles,
  failedTestFilesForOutcome,
  outcomeFromExit,
  type CheckKind,
  type FinishedRecord,
  type Preparation,
  type StartedRecord,
  type TreeStamp,
} from "../tools/readiness/readiness.js";
import { testOutcomeFrom, TEST_OUTCOME_VERSION } from "../tools/readiness/test-outcome.js";
import { READINESS_ADMISSION_TOKEN_ENV } from "../vitest-admission.js";
import { TEST_OUTCOME_FILE_ENV } from "./vitest-outcome-reporter.js";

/** How much of the child's output we keep for the parsers. The rest is passed through and forgotten. */
const HEAD_BYTES = 8 * 1024;
const TAIL_BYTES = 64 * 1024;

/** Exit status for "the check may well have been fine, but we could not write it down". */
export const EXIT_NOT_RECORDED = 70;

const { signals } = constants;

const RUNNABLE = CHECK_KINDS.filter((k) => k !== "other");

const HELP = [
  "readiness-run — run one check and record the result for the Readiness tab",
  "",
  `  npx tsx scripts/readiness-run.ts <${RUNNABLE.join("|")}>`,
  "",
  "  npx tsx scripts/tmux-job.ts npx tsx scripts/readiness-run.ts test",
  "",
  "Runs the npm script of that name, passes its output straight through, and",
  "writes one record to ~/.fleet-readiness/runs/. Exits with the check's own",
  `status — or ${EXIT_NOT_RECORDED} if the check ran but could not be recorded.`,
].join("\n");

/**
 * A rolling tail that never grows past its bound.
 *
 * **Not `spawnSync`'s buffered output.** A full `npm run check` prints
 * megabytes, and holding all of it in a wrapper whose job is to observe an
 * out-of-memory-prone box is a way for the measurement to kill the thing it is
 * measuring — or to hit `maxBuffer` and truncate the run itself. GPT Sol's P2.
 */
function makeCapture(): { push(chunk: string): void; head(): string; text(): string } {
  let head = "";
  let tail = "";
  /* **The count is what makes the two ends joinable.** Without it, output
     shorter than the two bounds together is held in BOTH windows and every line
     reaches the parsers twice — which is how a typecheck of four projects
     reported eight on this wrapper's first real run. See `joinEnds`. */
  let total = 0;
  return {
    push(chunk) {
      total += chunk.length;
      if (head.length < HEAD_BYTES) head = (head + chunk).slice(0, HEAD_BYTES);
      tail = (tail + chunk).slice(-TAIL_BYTES);
    },
    head: () => head,
    text: () => joinEnds(head, tail, total),
  };
}

/**
 * The checkout this script belongs to — **the tree that will actually be
 * tested**, and therefore the one stamped and recorded. Derived from this
 * file's own location rather than from `cwd`, which may be anywhere.
 */
function repoRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
}

/**
 * The script bodies from `package.json`, so `scopeOf` can tell a full run from a
 * narrowed one without a second copy of them living in the source.
 */
function scriptBodies(root: string): Record<string, string> {
  try {
    const pkg: unknown = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    const scripts = (pkg as { scripts?: unknown }).scripts;
    if (typeof scripts !== "object" || scripts === null) return {};
    const out: Record<string, string> = {};
    for (const [name, body] of Object.entries(scripts as Record<string, unknown>)) {
      if (typeof body === "string") out[name] = body;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * The environment `npm run <check>` is launched with: this process's own, minus
 * git's inherited location overrides and every inherited `npm_config_*`
 * (`runnerChildEnv` says which of those make `npm run` exit 0 having run
 * nothing), plus the one-run admission token.
 *
 * The scrub is here as well as in the loop that usually starts this wrapper
 * because **this script is also run by hand**, from a shell whose environment
 * nobody audited. Relying on the caller to have scrubbed is how the loop's own
 * check spawn came to be the one that was missed — GPT Sol's F1, 2026-09-09.
 */
/** The outcome reporter's file, then gone; null when it never wrote one. */
function readOutcome(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  } finally {
    rmSync(file, { force: true });
  }
}

export function checkChildEnv(admissionToken: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...runnerChildEnv(process.env), [READINESS_ADMISSION_TOKEN_ENV]: admissionToken };
  // This wrapper consumes the one-run statement. A descendant wrapper must
  // not inherit it after the suite has changed the prepared corpus.
  delete env[READINESS_PREPARATION_ENV];
  return env;
}

/**
 * The loop's {@link Preparation}, from the variable it sets, or null — for no
 * variable, one that does not parse, or one about a commit other than the one
 * this run is on, or a hash that does not match its current `.env.local`.
 * Checked at both ends: the loop's hash precedes the wrapper's launch, and a
 * symlink's contents can change without making the Git tree dirty.
 */
export function preparationFromEnv(
  raw: string | undefined,
  tree: TreeStamp,
  envLocalSha256: string | null,
): Preparation | null {
  if (raw === undefined || raw === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const preparation = asPreparation(parsed);
  if (preparation === null) return null;
  if (tree.kind !== "known" || tree.dirty || tree.sha !== preparation.sha) return null;
  if (envLocalSha256 === null || envLocalSha256 !== preparation.envLocalSha256) return null;
  // Verification is this wrapper's statement at finish, not an assertion an
  // incoming loop variable may make about a check that has not run yet.
  const { envLocalVerified: _incomingVerification, ...statement } = preparation;
  return statement;
}

function envLocalHash(cwd: string): string | null {
  try {
    return createHash("sha256").update(readFileSync(path.join(cwd, ".env.local"))).digest("hex");
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const asked = argv[0];
  if (asked === undefined || asked === "--help" || asked === "-h") {
    console.log(HELP);
    process.exit(asked === undefined ? 1 : 0);
  }
  if (!(RUNNABLE as readonly string[]).includes(asked)) {
    console.error(`readiness-run: '${asked}' is not one of ${RUNNABLE.join(", ")}`);
    process.exit(1);
  }
  const check = asked as Exclude<CheckKind, "other">;
  const script = SCRIPT_FOR_KIND[check];

  /**
   * **ONE root, used for everything.**
   *
   * This recorded and stamped `process.cwd()` while running npm in
   * `repoRoot()`, and those are not the same directory when the script is
   * invoked by path from somewhere else. GPT Sol's P0.2:
   *
   * > invoke `/readiness-tab/scripts/readiness-run.ts` while cwd is clean
   * > checkout A at the dev SHA; the script lives in checkout B, which is dirty
   * > or on another commit. Both stamps inspect A. The suite executes in B. A
   * > passing record votes as clean evidence about A.
   *
   * The tree that gets tested is the one npm runs in, which is the checkout
   * this script belongs to — so that is the one stamped, recorded and used for
   * `package.json`. `cwd` is now irrelevant to the result, which is the property
   * that makes the record mean something.
   */
  const root = repoRoot();
  const cwd = root;
  const runId = randomBytes(6).toString("hex");
  const admissionToken = randomBytes(16).toString("hex");
  const startedAt = new Date();
  const startedMono = process.hrtime.bigint();

  const opened = openReadinessStore(readinessDirFromEnv());
  if (opened.kind === "refused") {
    console.error(`readiness-run: not recording — ${opened.why}`);
    process.exit(EXIT_NOT_RECORDED);
  }
  const store = opened.store;

  /* **The first line of our own output, so it lands in the tmux log.** The
     backfill scans those logs and would otherwise reconstruct a second, weaker
     copy of this very run — with no sha — and stamp it a moment later, so the
     duplicate would win on recency. This marker is how it knows to skip. */
  console.log(`readiness-run ${runId} ${check}`);

  const common = {
    schema: 1 as const,
    runId,
    startedAt: startedAt.toISOString(),
    pid: process.pid,
    host: hostname(),
    /* Taken now, of ourselves: it is what lets a reader tell "that pid is this
       run" from "that pid is somebody else's process wearing the same number". */
    procStartToken: procStartToken(process.pid),
    cwd,
    check: check as CheckKind,
    /* Full by construction — we run the bare script with no extra arguments —
       and **re-derived from npm's banner below anyway**, which is why this
       script does not pass `--silent`. A claim checked against the same
       evidence the backfill uses is worth more than one asserted here, and it
       means the scope parser is exercised by every wrapper run rather than only
       by its own fixtures. The banner also lands in the tmux log, where it is
       the only thing that can tell a targeted run from a full one.

       What neither can detect is a narrowing written INTO the npm script:
       `scopeOf` compares the banner against that same body, so both sides would
       carry it and every run would still read `full`. Nothing local closes
       that; noticing the script changed is what would. */
    scope: "full" as const,
    commandLine: null as string | null,
    treeAtStart: stampTree(cwd),
    source: "wrapper" as const,
    preparation: null as Preparation | null,
  };
  /* The loop's statement about this checkout, kept only when it is about the
     commit this run is actually on. A hand run has none, and says so. */
  common.preparation = preparationFromEnv(process.env[READINESS_PREPARATION_ENV], common.treeAtStart, envLocalHash(cwd));

  const pending: StartedRecord = { ...common, state: "started" };
  try {
    store.put(pending);
  } catch (err) {
    console.error(
      `readiness-run: could not write the pending record, so this run would be invisible if it died — ${(err as Error).message}`,
    );
    process.exit(EXIT_NOT_RECORDED);
  }

  const capture = makeCapture();
  /* A full check runs Vitest in the middle, so its refusal can be pushed out of
     both bounded output windows by later advisories. Latch the sentence while
     it passes rather than pretending the retained fragment is the whole log. */
  /* Keep the streams separate. A line split across two stderr chunks must not
     have an unrelated stdout chunk spliced into its middle by arrival order. */
  const stdoutAdmissionRefusal = makeAdmissionRefusalCapture(admissionToken);
  const stderrAdmissionRefusal = makeAdmissionRefusalCapture(admissionToken);
  /* The same problem, for the names of the test files that failed: vitest's
     failure summary is in the middle of a full check's output and in neither
     retained window. A stream per pipe, for the reason given just above. It
     cannot throw and it cannot change the outcome — it only ever fills in
     `failedTestFiles` on a run that has already been judged a failure. */
  const failedTestFilesSeen = makeFailedTestFilesCapture();
  const stdoutFailedTestFiles = failedTestFilesSeen.stream();
  const stderrFailedTestFiles = failedTestFilesSeen.stream();
  /* Where vitest's outcome reporter writes which files failed, for a later
     deploy to rerun only those (scripts/vitest-outcome-reporter.ts,
     docs/plans/261008h). A fresh name per run, so a file left by another run
     cannot be read as this one's. */
  const outcomeFile = check === "test" || check === "check" ? path.join(tmpdir(), `spideryarn-test-outcome-${runId}.json`) : null;
  const child = spawn("npm", ["run", script], {
    cwd: root,
    env: { ...checkChildEnv(admissionToken), ...(outcomeFile ? { [TEST_OUTCOME_FILE_ENV]: outcomeFile } : {}) },
    stdio: ["ignore", "pipe", "pipe"],
  });

  /* Passed through as well as captured: this process usually sits inside
     `tmux-job.ts`, whose log is the thing a person tails. Swallowing the output
     to parse it would make the wrapper strictly worse than running the check
     directly. */
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (c: string) => {
    capture.push(c);
    stdoutAdmissionRefusal.push(c);
    stdoutFailedTestFiles.push(c);
    process.stdout.write(c);
  });
  child.stderr.on("data", (c: string) => {
    capture.push(c);
    stderrAdmissionRefusal.push(c);
    stderrFailedTestFiles.push(c);
    process.stderr.write(c);
  });

  const ended = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.on("error", () => resolve({ code: null, signal: null }));
    child.on("close", (code, signal) => resolve({ code, signal }));
  });

  const finishedAt = new Date();
  const durationMs = Number((process.hrtime.bigint() - startedMono) / 1_000_000n);
  const text = capture.text();
  const parsed = parseOutput(check, text);
  let counts = parsed.counts;
  const { hasFooter } = parsed;

  /**
   * Scope, read back off npm's own banner rather than taken on trust.
   *
   * It should always agree with the `full` we asserted above — we ran the bare
   * script. If it ever does not, the banner wins: it is evidence about what npm
   * actually did, and the assertion is only about what we meant. A disagreement
   * would mean the `test` script had grown arguments of its own, in which case
   * every run is genuinely narrower than the name suggests.
   */
  const banner: Banner | null = parseBanner(capture.head());
  const scope = banner === null ? common.scope : scopeOf(banner, scriptBodies(root));
  const commandLine = banner?.commandLine ?? null;

  let outcome: FinishedRecord["outcome"];
  let why: string | null;
  let exit: number | null;

  if (ended.signal !== null) {
    exit = null;
    outcome = "void";
    why = `the check was killed by ${ended.signal} — it did not finish, whatever its output says`;
  } else if (ended.code === null) {
    exit = null;
    outcome = "void";
    why = "npm could not be started, so the check never ran";
  } else {
    const read = outcomeFromExit(ended.code);
    exit = ended.code;
    outcome = read.outcome;
    why = read.why;
    /* **`EXIT=0` alone is not a pass.** A nested process can die while the
       outer one exits 0; without the check's own terminal footer there is no
       evidence it reached a conclusion. Only ever downgrades. */
    if (outcome === "pass" && footerRequired(check) && !hasFooter) {
      outcome = "void";
      why =
        `it exited 0, but its own summary is not in the output — a ${check} run that never printed its ` +
        "conclusion has not been shown to have reached one";
    }
  }

  /* Authenticate `vitest.config.ts`'s refusal rather than trusting ordinary
     output. A direct test refusal becomes void. For a full check, the test row
     becomes did-not-run while any earlier real gate failure remains a fail. */
  ({ outcome, why, counts } = outcomeAfterAdmissionRefusal(
    { outcome, why },
    stdoutAdmissionRefusal.why() ?? stderrAdmissionRefusal.why(),
    check,
    counts,
  ));

  const treeAtEnd = stampTree(cwd);
  const finishedPreparation = preparationFromEnv(JSON.stringify(common.preparation), treeAtEnd, envLocalHash(cwd));
  const finished: FinishedRecord = {
    ...common,
    preparation: finishedPreparation === null ? null : { ...finishedPreparation, envLocalVerified: true },
    scope,
    commandLine,
    state: "finished",
    at: finishedAt.toISOString(),
    durationMs,
    outcome,
    exit,
    counts,
    treeAtEnd,
    logPath: null,
    why,
    /* Decided AFTER the outcome and from nothing the outcome reads, so the
       names can be wrong without the verdict being wrong. Null is "not known". */
    failedTestFiles: failedTestFilesForOutcome(outcome, failedTestFilesSeen.result()),
    ...(outcomeFile === null || outcome === "void" ? {} : { testOutcome: testOutcomeFrom(readOutcome(outcomeFile)), testOutcomeVersion: TEST_OUTCOME_VERSION }),
  };

  try {
    store.put(finished);
    store.sweep(finishedAt.getTime());
  } catch (err) {
    console.error(
      `readiness-run: the check finished ${outcome} but could not be recorded — ${(err as Error).message}`,
    );
    process.exit(EXIT_NOT_RECORDED);
  }

  /* The last thing in the log, so whoever opens a 14 MB one to find out which
     file failed can read its final lines instead. Said only when known: silence
     here means the names were not recorded, not that nothing failed. */
  if (finished.failedTestFiles !== null) {
    console.error(`readiness-run: ${describeFailedTestFiles(finished.failedTestFiles)}`);
  }

  /* A signal becomes 128+n rather than 0, so the layer above sees a kill.
     `os.constants.signals` is the real table — the hand-written one this used to
     carry turned SIGABRT, SIGSEGV, SIGPIPE and everything else into SIGTERM. */
  if (ended.signal !== null) {
    const number = (signals as Record<string, number | undefined>)[ended.signal];
    process.exit(128 + (number ?? 15));
  }

  /**
   * **A recorded `void` must not exit 0**, even when the child did.
   *
   * The child exiting 0 without printing its own footer is exactly the
   * silent-success case the footer rule exists for — and passing its 0 through
   * meant tmux wrote `EXIT=0`, the caller saw success, and only the record
   * disagreed. GPT Sol's P1.1. The record and the exit status now say the same
   * thing.
   */
  if (outcome === "void") {
    console.error(`readiness-run: recorded VOID — ${why ?? "the run did not reach a conclusion"}`);
    process.exit(EXIT_NOT_RECORDED);
  }
  process.exit(ended.code ?? EXIT_NOT_RECORDED);
}

function isMain(): boolean {
  const invoked = process.argv[1];
  if (!invoked) return false;
  return path.resolve(invoked) === path.resolve(fileURLToPath(import.meta.url));
}

if (isMain()) {
  void main();
}
