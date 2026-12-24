/**
 * What `scripts/readiness-report.ts` in the app prints, as this tool reads it.
 *
 * The app's own types live in `tools/readiness/` and are not imported: the two
 * halves are to be in different repos. `tests/app-reports-contract.test.ts` runs
 * the real command through these readers, and checks the types against each other.
 *
 * **No runtime imports**: `web/src/readiness-client.ts` shares
 * {@link asFailedTestFiles}, so this file is bundled into the browser.
 *
 * Strict: one malformed field refuses the whole document. The app writes these
 * bytes in one go at a version both sides name, so a bad field means the two
 * disagree, and a reading that was quietly dropped could be the newest failure.
 * Fields the page does not use are passed on unchecked.
 *
 * **And an answer that contradicts itself is refused whole**: a store it could
 * not read beside a verdict from that store, or `ready` without the commit and
 * the passing runs that make it so.
 */
import type { Parsed } from "./parsed.js";

export const READINESS_REPORT_SCHEMA = 1;

export type TreeStamp = { kind: "known"; sha: string; branch: string | null; dirty: boolean } | { kind: "unknown"; why: string };

/** Never an empty list: `null` where this is used means the names are not known. */
export type FailedTestFiles = { files: [string, ...string[]]; total: number };

type RunCommon = {
  runId: string;
  startedAt: string;
  check: string;
  scope: "full" | "narrowed" | "unknown";
  source: "wrapper" | "tmux-log";
  commandLine: string | null;
  treeAtStart: TreeStamp;
};

export type RunRecord =
  | (RunCommon & { state: "started" })
  | (RunCommon & {
      state: "finished";
      durationMs: number | null;
      counts: unknown;
      treeAtEnd: TreeStamp;
      logPath: string | null;
      failedTestFiles: FailedTestFiles | null;
    });

export type Reading = { record: RunRecord; state: "pass" | "fail" | "void" | "running"; atMs: number; why: string | null };

export type Evidence = { check: string; state: Reading["state"] | "missing"; why: string; record: RunRecord | null };

export type Verdict =
  | { kind: "ready"; sha: string; evidence: Evidence[]; caveat: string }
  | { kind: "not-ready"; sha: string; failing: Evidence[]; evidence: Evidence[]; caveat: string }
  | { kind: "unknown"; why: string; sha: string | null; evidence: Evidence[] };

export type DevSnapshot =
  | {
      kind: "known";
      devSha: string;
      primarySha: string | null;
      primaryBehind: number | null;
      trunkGap: number | null;
      observedAt: string;
      caveat: string;
    }
  | { kind: "unknown"; why: string; observedAt: string };

export type ReadinessSnapshot = {
  /** When the app computed this. */
  collectedAt: string;
  /** Everything in the window, oldest first. */
  readings: Reading[];
  verdict: Verdict;
  dev: DevSnapshot;
  diagnostics: {
    unreadableRecords: { file: string; why: string }[];
    unreadableLogs: { file: string; why: string }[];
    unreadableRoots: { root: string; why: string }[];
    scanTruncated: boolean;
    rootsTruncated: boolean;
    logsSkippedForBudget: number;
    dedupedAgainstWrapper: number;
    checkoutsScanned: number;
    /** Null when the store opened or has never been written; otherwise why it could not be read. */
    storeRefused: string | null;
    tmuxWhy: string | null;
  };
};

/** "Nothing has ever been recorded" (`absent`) is not "could not read" (`refused`). */
export type StoreState = { kind: "open" | "absent"; dir: string } | { kind: "refused"; why: string };

export type SnapshotReport = { store: StoreState; windowHours: number; snapshot: ReadinessSnapshot };

/** How long dev has been undeployable. The app's `tools/readiness/readiness-streak.ts` says what each field means. */
export type ReadyInterval = { sha: string; untilMs: number; how: "failed" | "moved" | "last-seen" };
export type HeadReadiness =
  | { kind: "ready"; sha: string; evidence: Evidence[] }
  | { kind: "red"; why: string; sinceMs: number } | { kind: "unsettled"; why: string };
export type ReadinessStreak = { kind: "unknown"; why: string } | { kind: "known"; head: HeadReadiness; lastReady: ReadyInterval | null };

export type StreakReport = { store: StoreState; windowMs: number; streak: ReadinessStreak; notReleasePaths: string[] };

/* ------------------------------------------------------------------ */

type Fields = Record<string, unknown>;

const isRecord = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isCount = (v: unknown): boolean => isNumber(v) && Number.isInteger(v) && v >= 0;
const orNull = (v: unknown, is: (v: unknown) => boolean): boolean => v === null || is(v);
const isSha = (v: unknown): v is string => isString(v) && /^[0-9a-f]{40}$/.test(v);
const isDate = (v: unknown): boolean => isString(v) && !Number.isNaN(Date.parse(v));
const isListOf = (v: unknown, is: (v: unknown) => boolean): v is unknown[] => Array.isArray(v) && v.every(is);

/** Copied from the app's `tools/readiness/readiness.ts`, which says why it is all or nothing. */
export function asFailedTestFiles(v: unknown): FailedTestFiles | null {
  const CAP = 20;
  if (!isRecord(v)) return null;
  const { files: raw, total } = v;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > CAP) return null;
  if (typeof total !== "number" || !Number.isInteger(total) || total < raw.length) return null;
  if (total > raw.length && raw.length !== CAP) return null;
  const files: string[] = [];
  for (const item of raw) {
    if (!isString(item) || item.length > 200 || item.startsWith("/") || !/^[\x21-\x7e]+$/.test(item) || files.includes(item)) return null;
    files.push(item);
  }
  const [first, ...rest] = files;
  return first === undefined ? null : { files: [first, ...rest], total };
}

function isTree(v: unknown): boolean {
  if (!isRecord(v)) return false;
  if (v["kind"] === "known") return isSha(v["sha"]) && orNull(v["branch"], isString) && typeof v["dirty"] === "boolean";
  return v["kind"] === "unknown" && isString(v["why"]);
}

function isRun(v: unknown): boolean {
  if (!isRecord(v)) return false;
  const common =
    isString(v["runId"]) &&
    isDate(v["startedAt"]) &&
    isString(v["check"]) &&
    (v["scope"] === "full" || v["scope"] === "narrowed" || v["scope"] === "unknown") &&
    (v["source"] === "wrapper" || v["source"] === "tmux-log") &&
    orNull(v["commandLine"], isString) &&
    isTree(v["treeAtStart"]);
  if (!common) return false;
  if (v["state"] === "started") return true;
  return (
    v["state"] === "finished" &&
    orNull(v["durationMs"], isNumber) &&
    isTree(v["treeAtEnd"]) &&
    orNull(v["logPath"], isString) &&
    orNull(v["failedTestFiles"], (names) => asFailedTestFiles(names) !== null)
  );
}

const isState = (v: unknown): boolean => v === "pass" || v === "fail" || v === "void" || v === "running";
const isReading = (v: unknown): boolean =>
  isRecord(v) && isState(v["state"]) && isNumber(v["atMs"]) && orNull(v["why"], isString) && isRun(v["record"]);
const isEvidence = (v: unknown): boolean =>
  isRecord(v) && isString(v["check"]) && (isState(v["state"]) || v["state"] === "missing") && isString(v["why"]) && orNull(v["record"], isRun);

function isVerdict(v: unknown): boolean {
  if (!isRecord(v) || !isListOf(v["evidence"], isEvidence)) return false;
  switch (v["kind"]) {
    case "ready":
      return isSha(v["sha"]) && isString(v["caveat"]);
    case "not-ready":
      return isSha(v["sha"]) && isString(v["caveat"]) && isListOf(v["failing"], isEvidence);
    case "unknown":
      return isString(v["why"]) && orNull(v["sha"], isSha);
    default:
      return false;
  }
}

function isDev(v: unknown): boolean {
  if (!isRecord(v) || !isDate(v["observedAt"])) return false;
  if (v["kind"] === "unknown") return isString(v["why"]);
  return (
    v["kind"] === "known" &&
    isSha(v["devSha"]) &&
    orNull(v["primarySha"], isSha) &&
    orNull(v["primaryBehind"], isCount) &&
    orNull(v["trunkGap"], isCount) &&
    isString(v["caveat"])
  );
}

function isDiagnostics(v: unknown): boolean {
  const named = (key: string) => (item: unknown): boolean => isRecord(item) && isString(item[key]) && isString(item["why"]);
  return (
    isRecord(v) &&
    isListOf(v["unreadableRecords"], named("file")) &&
    isListOf(v["unreadableLogs"], named("file")) &&
    isListOf(v["unreadableRoots"], named("root")) &&
    typeof v["scanTruncated"] === "boolean" &&
    typeof v["rootsTruncated"] === "boolean" &&
    isCount(v["logsSkippedForBudget"]) &&
    isCount(v["dedupedAgainstWrapper"]) &&
    isCount(v["checkoutsScanned"]) &&
    orNull(v["storeRefused"], isString) &&
    orNull(v["tmuxWhy"], isString)
  );
}

function isStore(v: unknown): boolean {
  if (!isRecord(v)) return false;
  return v["kind"] === "refused" ? isString(v["why"]) : (v["kind"] === "open" || v["kind"] === "absent") && isString(v["dir"]);
}

/** The first field that is not what this build reads, or null. */
function firstBad(fields: readonly (readonly [string, boolean])[]): string | null {
  return fields.find(([, good]) => !good)?.[0] ?? null;
}

function document(raw: unknown, kind: string): Parsed<Fields> {
  if (!isRecord(raw)) return { ok: false, why: "the app's answer was not an object" };
  if (raw["schema"] !== READINESS_REPORT_SCHEMA) {
    return { ok: false, why: `the app speaks readiness report schema ${JSON.stringify(raw["schema"])} and this build reads ${READINESS_REPORT_SCHEMA}` };
  }
  if (raw["kind"] !== kind) return { ok: false, why: `the app answered with ${JSON.stringify(raw["kind"])}, not ${kind}` };
  return { ok: true, value: raw };
}

const unusable = (field: string): { ok: false; why: string } => ({ ok: false, why: `the app's answer had an unreadable ${field}` });

/** Passing runs of `sha`, at least one, and nothing else. */
const showsReady = (evidence: readonly Evidence[], sha: string): boolean =>
  evidence.length > 0 &&
  evidence.every(({ state, record }) => state === "pass" && record !== null && record.treeAtStart.kind === "known" && record.treeAtStart.sha === sha);

/** What a snapshot says twice and differently, or null. */
function snapshotContradiction({ store, snapshot }: SnapshotReport): string | null {
  const { verdict, dev, diagnostics, readings } = snapshot;
  const judged = verdict.kind !== "unknown";
  if ((store.kind === "refused") !== (diagnostics.storeRefused !== null)) return "it says both that the store was refused and that it was not";
  if (store.kind !== "open" && (judged || readings.some((r) => r.record.source === "wrapper"))) return `the store was ${store.kind}, and it reports what was in it`;
  if (judged && diagnostics.unreadableRecords.length > 0) return `${verdict.kind}, with records it could not read`;
  if (verdict.sha !== (dev.kind === "known" ? dev.devSha : null)) return "its verdict is not about the dev commit it names";
  if (verdict.kind === "ready" && !showsReady(verdict.evidence, verdict.sha)) return "ready, without passing runs of that commit to show for it";
  if (verdict.kind === "not-ready" && !(verdict.failing.length > 0 && verdict.failing.every((e) => e.state === "fail"))) return "not ready, with nothing failing";
  return null;
}

function streakContradiction({ store, streak }: StreakReport, devSha: string): string | null {
  if (streak.kind === "unknown") return null;
  if (store.kind !== "open") return `the store was ${store.kind}, and it reports what was in it`;
  const { head, lastReady } = streak;
  if (head.kind !== "ready") return null;
  if (head.sha !== devSha) return `ready, but about ${head.sha}`;
  if (!showsReady(head.evidence, devSha)) return "ready, without passing runs of that commit to show for it";
  return lastReady === null ? null : "ready, and also ready no longer";
}

const settled = <T>(value: T, contradiction: string | null): Parsed<T> =>
  contradiction === null ? { ok: true, value } : { ok: false, why: `the app's answer contradicts itself: ${contradiction}` };

export function parseSnapshotReport(raw: unknown): Parsed<SnapshotReport> {
  const doc = document(raw, "readiness-snapshot");
  if (!doc.ok) return doc;
  const { store, windowHours, snapshot } = doc.value;
  if (!isRecord(snapshot)) return unusable("snapshot");
  const bad = firstBad([
    ["store", isStore(store)],
    ["windowHours", isNumber(windowHours) && windowHours > 0],
    ["snapshot.collectedAt", isDate(snapshot["collectedAt"])],
    ["snapshot.readings", isListOf(snapshot["readings"], isReading)],
    ["snapshot.verdict", isVerdict(snapshot["verdict"])],
    ["snapshot.dev", isDev(snapshot["dev"])],
    ["snapshot.diagnostics", isDiagnostics(snapshot["diagnostics"])],
  ]);
  if (bad !== null) return unusable(bad);
  const report = { store, windowHours, snapshot } as unknown as SnapshotReport;
  return settled(report, snapshotContradiction(report));
}

function isStreak(v: unknown): boolean {
  if (!isRecord(v)) return false;
  if (v["kind"] === "unknown") return isString(v["why"]);
  const { head, lastReady } = v;
  if (v["kind"] !== "known" || !isRecord(head)) return false;
  const headGood =
    (head["kind"] === "ready" && isSha(head["sha"]) && isListOf(head["evidence"], isEvidence)) ||
    (head["kind"] === "red" && isString(head["why"]) && isNumber(head["sinceMs"])) ||
    (head["kind"] === "unsettled" && isString(head["why"]));
  const interval = (i: unknown): boolean =>
    isRecord(i) && isSha(i["sha"]) && isNumber(i["untilMs"]) && (i["how"] === "failed" || i["how"] === "moved" || i["how"] === "last-seen");
  return headGood && orNull(lastReady, interval);
}

/** `devSha` is the commit that was asked about; an answer about another is refused. */
export function parseStreakReport(raw: unknown, devSha: string): Parsed<StreakReport> {
  const doc = document(raw, "readiness-streak");
  if (!doc.ok) return doc;
  const { store, windowMs, streak, notReleasePaths } = doc.value;
  if (doc.value["devSha"] !== devSha) return { ok: false, why: `the app answered about ${JSON.stringify(doc.value["devSha"])}, not ${devSha}` };
  const bad = firstBad([
    ["store", isStore(store)],
    ["windowMs", isNumber(windowMs) && windowMs > 0],
    ["streak", isStreak(streak)],
    // Empty would mean "no file is bookkeeping", which the app never says.
    ["notReleasePaths", isListOf(notReleasePaths, (p) => isString(p) && p !== "") && notReleasePaths.length > 0],
  ]);
  if (bad !== null) return unusable(bad);
  const report = { store, windowMs, streak, notReleasePaths } as unknown as StreakReport;
  return settled(report, streakContradiction(report, devSha));
}
