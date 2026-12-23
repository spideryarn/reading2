/**
 * What `scripts/admission-report.ts` in the app prints, as this tool reads it.
 * The same arrangement as readiness-wire.ts: a copy of the shape, held to the
 * app's by `tests/app-reports-contract.test.ts`, and one bad field refuses it all.
 */
import type { Parsed } from "./parsed.js";
import type { AdmissionRefusalEntry, AdmissionRefusalJournal } from "./wire.js";

export const ADMISSION_REPORT_SCHEMA = 1;

export type AdmissionDecision =
  | { kind: "not-applicable"; why: string }
  | { kind: "admit"; workers: number; capacity: number; availableBytes: number; reserveBytes: number }
  | { kind: "refuse"; message: string };

export type AdmissionReport = {
  computedAtMs: number;
  policyVersion: number;
  forecast: { kind: "decided"; nominalWorkers: number; decision: AdmissionDecision } | { kind: "unknown"; why: string };
  journal: AdmissionRefusalJournal;
};

type Fields = Record<string, unknown>;

const isRecord = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isPositive = (v: unknown): v is number => isCount(v) && v > 0;
const bytesOrNull = (v: unknown): boolean => v === null || isCount(v);

function isDecision(v: unknown, nominalWorkers: number): boolean {
  if (!isRecord(v)) return false;
  switch (v["kind"]) {
    case "not-applicable":
      return isText(v["why"]);
    case "refuse":
      return isText(v["message"]);
    case "admit":
      return (
        isPositive(v["workers"]) &&
        isPositive(v["capacity"]) &&
        v["workers"] <= Math.min(v["capacity"], nominalWorkers) &&
        isCount(v["availableBytes"]) &&
        isCount(v["reserveBytes"])
      );
    default:
      return false;
  }
}

function isForecast(v: unknown): boolean {
  if (!isRecord(v)) return false;
  if (v["kind"] === "unknown") return isText(v["why"]);
  return v["kind"] === "decided" && isPositive(v["nominalWorkers"]) && isDecision(v["decision"], v["nominalWorkers"]);
}

function isEntry(v: unknown): v is AdmissionRefusalEntry {
  return (
    isRecord(v) &&
    isText(v["at"]) &&
    Number.isFinite(Date.parse(v["at"])) &&
    (v["source"] === "test-run" || v["source"] === "readiness-precheck") &&
    isCount(v["policyVersion"]) &&
    bytesOrNull(v["availableBytes"]) &&
    bytesOrNull(v["reserveBytes"]) &&
    bytesOrNull(v["swapTotalBytes"]) &&
    bytesOrNull(v["swapFreeBytes"]) &&
    isPositive(v["pid"]) &&
    isText(v["host"])
  );
}

function isJournal(v: unknown): boolean {
  if (!isRecord(v)) return false;
  switch (v["kind"]) {
    case "directory-absent":
      return true;
    case "unreadable":
      return isText(v["why"]);
    case "read":
      return Array.isArray(v["entries"]) && v["entries"].every(isEntry) && isCount(v["unparseableLines"]);
    default:
      return false;
  }
}

export function parseAdmissionReport(raw: unknown): Parsed<AdmissionReport> {
  if (!isRecord(raw)) return { ok: false, why: "the app's answer was not an object" };
  if (raw["schema"] !== ADMISSION_REPORT_SCHEMA) {
    return { ok: false, why: `the app speaks admission report schema ${JSON.stringify(raw["schema"])} and this build reads ${ADMISSION_REPORT_SCHEMA}` };
  }
  if (raw["kind"] !== "admission") return { ok: false, why: `the app answered with ${JSON.stringify(raw["kind"])}, not admission` };
  const { computedAtMs, policyVersion, forecast, journal } = raw;
  const fields = { computedAtMs: isCount(computedAtMs), policyVersion: isCount(policyVersion), forecast: isForecast(forecast), journal: isJournal(journal) };
  const bad = Object.entries(fields).find(([, good]) => !good)?.[0];
  if (bad !== undefined) return { ok: false, why: `the app's answer had an unreadable ${bad}` };
  return { ok: true, value: { computedAtMs, policyVersion, forecast, journal } as AdmissionReport };
}
