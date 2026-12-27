/**
 * The two commands the control plane asks this app by, run as it runs them.
 * Its own suite reads them through its own readers (tests/app-commands.test.ts);
 * this is what tells somebody changing the app that they have broken one.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, expect, it } from "vitest";

import { readinessLastRuns, readinessReport } from "../scripts/readiness-report.js";
import { openReadinessStore } from "../tools/readiness/readiness-store.js";
import { resolveRecord, type FinishedRecord, type Reading, type RunRecord, type StartedRecord } from "../tools/readiness/readiness.js";
import { git, pathWithTmuxStandIn, temporaryCheckout } from "./helpers/temporary-checkout.js";

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "app-report-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/* A copy, so that neither this checkout's own logs nor its worktrees are read. */
const APP = temporaryCheckout(path.join(scratch, "app"), "git@github.com:spideryarn/reading2.git", ["scripts/readiness-report.ts", "scripts/admission-report.ts"]);
git(APP, "update-ref", "refs/remotes/origin/dev", "HEAD");

const PATH_HERE = pathWithTmuxStandIn(scratch);

/** What the control plane allows a snapshot: tools/fleet/app-reports.ts. Node's own default is 1 MiB. */
const MAX_BYTES = 32 * 1024 * 1024;

function ask({ home = mkdtempSync(path.join(scratch, "home-")) }: { home?: string }, ...args: string[]) {
  const run = spawnSync(path.join(APP, "node_modules/.bin/tsx"), args, {
    cwd: APP,
    encoding: "utf8",
    env: { PATH: PATH_HERE, HOME: home, TMPDIR: tmpdir(), TMUX_TMPDIR: scratch, SPIDERYARN_WORKTREE_ROOT: path.join(scratch, "worktrees") },
    timeout: 60_000,
    maxBuffer: MAX_BYTES,
  });
  return { ...run, home };
}

it("reads no tmux session and no worktree but the ones it is pointed at", () => {
  mkdirSync(path.join(scratch, "worktrees", "a-tree"), { recursive: true });
  const { snapshot } = JSON.parse(ask({}, "scripts/readiness-report.ts", "snapshot").stdout);
  expect(snapshot.diagnostics).toMatchObject({ checkoutsScanned: 2, tmuxWhy: expect.stringContaining(`stand-in tmux, sockets in ${scratch}`) });
}, 90_000);

it.each([
  [["scripts/readiness-report.ts", "snapshot"], { schema: 2, kind: "readiness-snapshot", store: { kind: "absent" } }],
  [["scripts/readiness-report.ts", "streak", "--dev-sha", "0".repeat(40)], { schema: 2, kind: "readiness-streak", devSha: "0".repeat(40) }],
  [["scripts/readiness-report.ts", "last-runs"], { schema: 2, kind: "readiness-last-runs", runs: [] }],
  [["scripts/admission-report.ts"], { schema: 1, kind: "admission", journal: { kind: "directory-absent" } }],
])("%s prints one document at the schema its readers know, and writes nothing", (args, document) => {
  const run = ask({}, ...args);
  expect(run.status, run.stderr).toBe(0);
  expect(JSON.parse(run.stdout)).toMatchObject(document);
  expect(readdirSync(run.home)).toEqual([]);
}, 90_000);

it.each([["snapshot"], ["streak", "--dev-sha", "0".repeat(40)]])("%s looks at the store once: what it says of the store and what it read there are one reading", (...args) => {
  let opened = 0;
  const report = readinessReport(args, APP, () => {
    opened += 1;
    return opened === 1 ? { kind: "refused", why: "the first look failed" } : { kind: "open", dir: "/s", read: () => ({ readings: [], unreadable: [], filesInWindow: 0 }) };
  });
  expect(opened).toBe(1);
  expect(report.store).toEqual({ kind: "refused", why: "the first look failed" });
  if (report.kind === "readiness-streak") expect(report.streak).toEqual({ kind: "unknown", why: "the first look failed" });
  else expect(report.snapshot).toMatchObject({ verdict: { kind: "unknown" }, diagnostics: { storeRefused: "the first look failed" } });
});

/* No allowance is made for a record dated ahead of the reader, so the reader must take its time after the read. */
it.each([["snapshot"], ["streak"]])("%s believes a pass that finished while it was reading the store", (kind) => {
  const sha = git(APP, "rev-parse", "HEAD");
  const tree = { kind: "known", sha, branch: null, dirty: false } as const;
  const finishedJustNow = (check: "test" | "typecheck"): Reading => {
    const began = Date.now();
    while (Date.now() < began + 5);
    const at = new Date().toISOString();
    return resolveRecord({
      schema: 1, runId: `aabbccdd-${check}`, startedAt: new Date(began - 60_000).toISOString(), pid: 1, host: "box", procStartToken: null, cwd: path.join(APP, ".claude/worktrees/readiness-checks"),
      check, scope: "full", commandLine: null, treeAtStart: tree, source: "wrapper", state: "finished", at, durationMs: 60_000, outcome: "pass", exit: 0,
      counts: { kind: "typecheck", projects: null, errors: null }, treeAtEnd: tree, logPath: null, why: null, failedTestFiles: null,
    }, Date.now(), () => false);
  };
  const report = readinessReport(kind === "streak" ? ["streak", "--dev-sha", sha] : ["snapshot"], APP, () => ({
    kind: "open", dir: "/s", read: () => ({ readings: [finishedJustNow("test"), finishedJustNow("typecheck")], unreadable: [], filesInWindow: 2 }),
  }));
  expect(report).toMatchObject(report.kind === "readiness-streak" ? { streak: { head: { kind: "ready" } } } : { snapshot: { verdict: { kind: "ready" } } });
});

/**
 * **The command is the only judge of ready**, so nothing after it looks again
 * (Astra's second review of Stage 1, finding 1). Each of these once read as ready to the watchdog.
 */
it("calls dev ready on two whole, clean passes, and on nothing that falls short of that", () => {
  const sha = git(APP, "rev-parse", "HEAD");
  const tree = { kind: "known", sha, branch: null, dirty: false } as const;
  const run = (check: "test" | "typecheck" | "lint", over: Partial<FinishedRecord> = {}): FinishedRecord => ({
    schema: 1, runId: `aabbccdd-${check}`, startedAt: new Date(Date.now() - 120_000).toISOString(), pid: 1, host: "box", procStartToken: null,
    cwd: path.join(APP, ".claude/worktrees/readiness-checks"), check, scope: "full", commandLine: null, treeAtStart: tree, source: "wrapper",
    state: "finished", at: new Date(Date.now() - 60_000).toISOString(), durationMs: 60_000, outcome: "pass", exit: 0,
    counts: check === "test" ? { kind: "vitest", files: null, tests: null } : { kind: "typecheck", projects: null, errors: null },
    treeAtEnd: tree, logPath: null, why: null, failedTestFiles: null, ...over,
  });
  const started = (): StartedRecord => {
    const { state: _s, at: _a, durationMs: _d, outcome: _o, exit: _e, counts: _c, treeAtEnd: _t, logPath: _l, why: _w, failedTestFiles: _f, ...common } = run("test");
    return { ...common, state: "started" };
  };
  const verdicts = (records: readonly RunRecord[]): string[] => {
    const home = mkdtempSync(path.join(scratch, "store-"));
    const store = openReadinessStore(path.join(home, ".fleet-readiness"));
    if (store.kind !== "open") throw new Error(store.why);
    for (const one of records) store.store.put(one);
    const { snapshot } = JSON.parse(ask({ home }, "scripts/readiness-report.ts", "snapshot").stdout);
    const { streak } = JSON.parse(ask({ home }, "scripts/readiness-report.ts", "streak", "--dev-sha", sha).stdout);
    return [snapshot.verdict.kind, String(streak.head?.kind), String(streak.lastReady)];
  };
  expect(verdicts([run("test"), run("typecheck")]), "both passed").toEqual(["ready", "ready", "null"]);
  expect(verdicts([run("test")]), "no typecheck").toEqual(["unknown", "unknown", "null"]);
  expect(verdicts([started(), run("typecheck")]), "only started").toEqual(["unknown", "unknown", "null"]);
  expect(verdicts([run("test", { scope: "narrowed" }), run("typecheck")]), "narrowed").toEqual(["unknown", "unknown", "null"]);
  expect(verdicts([run("test", { treeAtEnd: { ...tree, dirty: true } }), run("typecheck")]), "dirty at the end").toEqual(["unknown", "unknown", "null"]);
  const ahead = (ms: number) => ({ startedAt: new Date(Date.now() + ms - 60_000).toISOString(), at: new Date(Date.now() + ms).toISOString() });
  const [minutes, years] = [4 * 60_000, 10 * 365 * 24 * 3_600_000];
  const other = { ...tree, sha: "0".repeat(40) };
  expect(verdicts([run("test"), run("typecheck"), run("lint", { ...ahead(years), treeAtStart: other, treeAtEnd: other })]), "another commit's lint, in the future").toEqual(["ready", "ready", "null"]);
  expect(verdicts([run("test", ahead(minutes)), run("typecheck")]), "a pass in the future").toEqual(["unknown", "unknown", "null"]);
  for (const ms of [minutes, years]) {
    expect(verdicts([run("test", { runId: "aabbccdd-red", outcome: "fail", exit: 1 }), run("test", ahead(ms)), run("typecheck")]), `a failure, and a pass ${ms} ms ahead`).toEqual(["not-ready", "not-ready", "null"]);
  }
  expect(verdicts([run("test", { testOutcome: { kind: "unusable", why: "never finalised" }, testOutcomeVersion: 3 }), run("typecheck")]), "teardown never ended").toEqual(["unknown", "unknown", "null"]);
  expect(verdicts([run("test", { outcome: "fail", exit: 1 }), run("typecheck")]), "failed").toEqual(["not-ready", "not-ready", "null"]);
}, 240_000);

it("last-runs gives the loop's own last two full runs, newest first, with one that ended with no verdict", () => {
  const at = (minute: number): string => new Date(Date.UTC(2026, 11, 20, 10, minute)).toISOString();
  const loop = { by: "readiness-loop", version: 2, sha: "a".repeat(40), envLocalSha256: "b".repeat(64) } as const;
  const reading = (runId: string, minute: number, outcome: "pass" | "fail" | "void", over: Partial<FinishedRecord> = {}): Reading => {
    const tree = { kind: "known", sha: "a".repeat(40), branch: null, dirty: false } as const;
    const record: FinishedRecord = {
      schema: 1, runId, startedAt: at(minute), pid: 1, host: "box", procStartToken: null, cwd: "/x", check: "check", scope: "full", commandLine: null, treeAtStart: tree, source: "wrapper", preparation: loop,
      state: "finished", at: at(minute), durationMs: 1, outcome, exit: 1, counts: { kind: "vitest", files: null, tests: null }, treeAtEnd: tree, logPath: null, why: null, failedTestFiles: null, ...over,
    };
    return { record, state: outcome, atMs: Date.parse(at(minute)), why: null };
  };
  const readings = [
    reading("older", 1, "pass"),
    reading("second", 2, "void"),
    reading("newest", 3, "fail", { failedTestFiles: { files: ["tests/one.test.ts"], total: 1 } }),
    reading("by-hand", 4, "pass", { preparation: null }),
    reading("one-file", 5, "pass", { scope: "narrowed" }),
    { ...reading("going", 6, "pass"), state: "running" as const },
  ];
  const open = (unreadable: { file: string; why: string }[]) => ({ kind: "open" as const, dir: "/s", read: () => ({ readings, unreadable, filesInWindow: 6 }) });
  expect(readinessLastRuns(open([])).runs).toMatchObject([
    { runId: "newest", state: "fail", failedFiles: ["tests/one.test.ts"] },
    { runId: "second", state: "void" },
  ]);
  // The record that will not parse may be the newest, so there is no answer.
  expect(() => readinessLastRuns(open([{ file: "x.json", why: "bad" }]))).toThrow("x.json");
  expect(() => readinessLastRuns({ kind: "refused", why: "EACCES" })).toThrow("EACCES");
});
