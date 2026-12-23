/**
 * The admission route as production has it, minus the child process: the app's
 * own report over injected readers, through JSON and the tool's validator.
 */
import { admissionReport, REAL_READERS, type AdmissionReaders } from "../../scripts/admission-report.js";
import { parseAdmissionReport } from "../../tools/fleet/admission-wire.js";
import type { AdmissionRouteDeps } from "../../tools/fleet/routes-admission.js";
import type { AdmissionCensusState } from "../../tools/fleet/wire.js";
import { FIXED_RUN_PEAK_BYTES, PER_WORKER_PEAK_BYTES } from "../../vitest-admission.js";

const AT = 1_789_000_000_000;

export function fixtureReaders(over: Partial<AdmissionReaders> = {}): AdmissionReaders {
  return {
    ...REAL_READERS,
    nowMs: () => AT,
    readMemorySnapshot: () => ({ kind: "linux", availableBytes: FIXED_RUN_PEAK_BYTES + 10 * PER_WORKER_PEAK_BYTES, swapTotalBytes: 0, swapFreeBytes: 0 }),
    readReserveBytes: () => 1,
    resolveParallelWorkers: () => 2,
    readRefusals: () => ({ kind: "read", entries: [], unparseableLines: 0 }),
    ...over,
  };
}

/** One answer from the app, as the tool holds it. */
export function answered(over: Partial<AdmissionReaders> = {}): ReturnType<AdmissionRouteDeps["latest"]> {
  const parsed = parseAdmissionReport(JSON.parse(JSON.stringify(admissionReport(fixtureReaders(over)))));
  if (!parsed.ok) throw new Error(parsed.why);
  return { kind: "answered", answer: { ok: true, value: parsed.value, tookMs: 1 }, atMs: AT };
}

type RouteOnly = Pick<AdmissionRouteDeps, "latest" | "readCensus" | "censusCadenceMs">;

export function admissionDeps(over: Partial<AdmissionReaders & RouteOnly> = {}): AdmissionRouteDeps {
  const census: AdmissionCensusState = { kind: "not-yet-computed", label: "observed", startedAtMs: AT };
  const { latest, readCensus, censusCadenceMs, ...readers } = over;
  const answer = latest?.() ?? answered({ ...readers, nowMs: () => AT });
  return { nowMs: readers.nowMs ?? (() => AT), latest: () => answer, readCensus: readCensus ?? (() => census), censusCadenceMs: censusCadenceMs ?? 30_000 };
}
