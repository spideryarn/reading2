/**
 * The app's readiness documents, as the control plane reads them: an answer that
 * contradicts itself is refused whole. Field-by-field reading let "I could not
 * read the store" and "dev is ready to deploy" through in one document, and the
 * watchdog then said `ok`. The real commands are in tests/app-commands.test.ts.
 */
import { describe, expect, it } from "vitest";

import { parseSnapshotReport, parseStreakReport } from "../tools/fleet/readiness-wire.js";

const SHA = "a".repeat(40);
const OTHER = "b".repeat(40);
const AT = "2026-12-24T10:00:00.000Z";
const OPEN = { kind: "open", dir: "/s/runs" };
const ABSENT = { kind: "absent", dir: "/s/runs" };
const REFUSED = { kind: "refused", why: "EACCES" };

const run = (sha: string) => ({
  runId: "r1", startedAt: AT, check: "test", scope: "full", source: "wrapper", commandLine: null, state: "finished", durationMs: 1, counts: null,
  treeAtStart: { kind: "known", sha, branch: null, dirty: false }, treeAtEnd: { kind: "known", sha, branch: null, dirty: false }, logPath: null, failedTestFiles: null,
});
const evidence = (state = "pass", sha = SHA) => ({ check: "test", state, why: "it said so", record: run(sha) });
const reading = { record: run(SHA), state: "pass", atMs: 1, why: null };
const LAST = { sha: OTHER, untilMs: 1, how: "moved" };

describe("the snapshot", () => {
  const ready = { kind: "ready", sha: SHA, evidence: [evidence()], caveat: "" };
  const red = { kind: "not-ready", sha: SHA, failing: [evidence("fail")], evidence: [evidence("fail")], caveat: "" };
  const unknown = { kind: "unknown", why: "x", sha: SHA, evidence: [] };
  const devKnown = { kind: "known", devSha: SHA, primarySha: null, primaryBehind: null, trunkGap: null, observedAt: AT, caveat: "" };
  const devUnknown = { kind: "unknown", why: "git", observedAt: AT };
  const doc = ({ store = OPEN as unknown, verdict = ready as unknown, dev = devKnown as unknown, readings = [reading] as unknown[], ...diagnostics }: Record<string, unknown> & { readings?: unknown[] } = {}) => ({
    schema: 1, kind: "readiness-snapshot", store, windowHours: 24,
    snapshot: {
      collectedAt: AT, readings, verdict, dev,
      diagnostics: {
        unreadableRecords: [], unreadableLogs: [], unreadableRoots: [], scanTruncated: false, rootsTruncated: false,
        logsSkippedForBudget: 0, dedupedAgainstWrapper: 0, checkoutsScanned: 1, storeRefused: null, tmuxWhy: null, ...diagnostics,
      },
    },
  });

  it.each([
    ["ready, with its evidence", doc()],
    ["red", doc({ verdict: red })],
    ["unknown, nobody has run it", doc({ verdict: unknown })],
    ["a refused store that claims nothing", doc({ store: REFUSED, storeRefused: "EACCES", readings: [], verdict: unknown })],
    ["a store never written", doc({ store: ABSENT, readings: [], verdict: unknown })],
    ["a dev git could not name", doc({ dev: devUnknown, verdict: { ...unknown, sha: null } })],
  ])("takes %s", (_name, raw) => {
    expect(parseSnapshotReport(raw)).toMatchObject({ ok: true });
  });

  it.each([
    ["a refused store with a verdict", doc({ store: REFUSED, storeRefused: "EACCES", readings: [] })],
    ["a refused store with a red verdict", doc({ store: REFUSED, storeRefused: "EACCES", readings: [], verdict: red })],
    ["a refused store with records from it", doc({ store: REFUSED, storeRefused: "EACCES", verdict: unknown })],
    ["a refused store its diagnostics call open", doc({ store: REFUSED, readings: [], verdict: unknown })],
    ["an open store its diagnostics call refused", doc({ storeRefused: "EACCES", verdict: unknown })],
    ["a store never written, with a verdict", doc({ store: ABSENT, readings: [] })],
    ["unreadable records with a verdict", doc({ unreadableRecords: [{ file: "f", why: "torn" }] })],
    ["a dev nobody could name, with a verdict", doc({ dev: devUnknown })],
    ["a verdict about another commit", doc({ dev: { ...devKnown, devSha: OTHER } })],
    ["ready with no evidence", doc({ verdict: { ...ready, evidence: [] } })],
    ["ready over a check that failed", doc({ verdict: { ...ready, evidence: [evidence(), evidence("fail")] } })],
    ["ready on evidence with no run behind it", doc({ verdict: { ...ready, evidence: [{ ...evidence(), record: null }] } })],
    ["ready on a run of another commit", doc({ verdict: { ...ready, evidence: [evidence("pass", OTHER)] } })],
    ["red with nothing failing", doc({ verdict: { ...red, failing: [] } })],
  ])("refuses %s", (_name, raw) => {
    expect(parseSnapshotReport(raw)).toMatchObject({ ok: false, why: expect.stringContaining("contradict") });
  });
});

describe("the streak", () => {
  const ready = { kind: "ready", sha: SHA, evidence: [evidence()] };
  const doc = (store: unknown, streak: unknown) => ({ schema: 1, kind: "readiness-streak", devSha: SHA, store, windowMs: 1, streak, notReleasePaths: ["a"] });
  const known = (head: unknown, lastReady: unknown = null) => ({ kind: "known", head, lastReady });

  it.each([
    ["a ready head", doc(OPEN, known(ready))],
    ["a red head after a ready one", doc(OPEN, known({ kind: "red", why: "x", sinceMs: 1 }, LAST))],
    ["a refused store that claims nothing", doc(REFUSED, { kind: "unknown", why: "EACCES" })],
  ])("takes %s", (_name, raw) => {
    expect(parseStreakReport(raw, SHA)).toMatchObject({ ok: true });
  });

  it.each([
    ["a refused store with a ready head", doc(REFUSED, known(ready))],
    ["a store never written with a red head", doc(ABSENT, known({ kind: "red", why: "x", sinceMs: 1 }))],
    ["ready without a commit", doc(OPEN, known({ kind: "ready", evidence: [evidence()] }))],
    ["ready about another commit", doc(OPEN, known({ ...ready, sha: OTHER }))],
    ["ready without evidence", doc(OPEN, known({ kind: "ready", sha: SHA, evidence: [] }))],
    ["ready on a run of another commit", doc(OPEN, known({ ...ready, evidence: [evidence("pass", OTHER)] }))],
    ["ready now, and also ready no longer", doc(OPEN, known(ready, LAST))],
  ])("refuses %s", (_name, raw) => {
    expect(parseStreakReport(raw, SHA)).toMatchObject({ ok: false });
  });
});
