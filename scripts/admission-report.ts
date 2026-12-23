#!/usr/bin/env -S npx tsx
/**
 * What the vitest memory gate would say right now, and its recent refusals, as
 * one JSON document on stdout. **Read-only**: it reserves nothing and prunes
 * nothing.
 *
 *   npx tsx scripts/admission-report.ts
 *
 * The other half of the seam `scripts/readiness-report.ts` describes. The gate
 * (`vitest-admission.ts`) stays the only owner of its arithmetic: this carries
 * its decision and its own message, and the fleet dashboard draws them
 * (tools/fleet/admission-wire.ts reads this and refuses a schema it does not know).
 *
 * Exit 0 means a document was printed; anything else, a reason on stderr.
 */
import { readRefusals, type RefusalRead } from "../admission-journal.js";
import { isMain } from "../src/is-main.js";
import {
  ADMISSION_POLICY_VERSION,
  decideAdmission,
  readMemorySnapshot,
  readReserveBytes,
  resolveParallelWorkers,
  type AdmissionDecision,
  type MemorySnapshot,
} from "../vitest-admission.js";

export const ADMISSION_REPORT_SCHEMA = 1;

export type AdmissionReport = {
  schema: typeof ADMISSION_REPORT_SCHEMA;
  kind: "admission";
  computedAtMs: number;
  policyVersion: number;
  /** `unknown` is a reading the gate needs that could not be taken; the gate was not asked. */
  forecast: { kind: "decided"; nominalWorkers: number; decision: AdmissionDecision } | { kind: "unknown"; why: string };
  journal: RefusalRead;
};

export type AdmissionReaders = {
  nowMs(): number;
  policyVersion: number;
  resolveParallelWorkers(): number;
  readMemorySnapshot(): MemorySnapshot;
  readReserveBytes(): number | undefined;
  readRefusals(): RefusalRead;
  decideAdmission: typeof decideAdmission;
};

export const REAL_READERS: AdmissionReaders = {
  nowMs: () => Date.now(),
  policyVersion: ADMISSION_POLICY_VERSION,
  resolveParallelWorkers: () => resolveParallelWorkers(),
  readMemorySnapshot: () => readMemorySnapshot(),
  readReserveBytes: () => readReserveBytes(),
  readRefusals: () => readRefusals(),
  decideAdmission,
};

function message(cause: unknown): string {
  if (cause instanceof Error) return cause.message.trim() || cause.name.trim() || "unknown failure";
  try {
    const rendered = String(cause);
    return rendered.trim() === "" ? "unknown failure" : `unexpected failure (thrown value: ${rendered})`;
  } catch {
    return "unknown failure";
  }
}

/**
 * The machine's default worker count, not this process's. `resolveParallelWorkers`
 * reads VITEST_MAX_WORKERS and deletes it, so it is hidden first and put back.
 */
function machineWorkers(readers: AdmissionReaders): number {
  const override = process.env.VITEST_MAX_WORKERS;
  delete process.env.VITEST_MAX_WORKERS;
  try {
    return readers.resolveParallelWorkers();
  } finally {
    if (override === undefined) delete process.env.VITEST_MAX_WORKERS;
    else process.env.VITEST_MAX_WORKERS = override;
  }
}

function forecast(readers: AdmissionReaders): AdmissionReport["forecast"] {
  try {
    // The order vitest.config.ts reads them in, so the same broken input is named.
    const nominalWorkers = machineWorkers(readers);
    const snapshot = readers.readMemorySnapshot();
    const reserveBytes = readers.readReserveBytes();
    return { kind: "decided", nominalWorkers, decision: readers.decideAdmission({ nominalWorkers, snapshot, reserveBytes }) };
  } catch (cause) {
    return { kind: "unknown", why: message(cause) };
  }
}

export function admissionReport(readers: AdmissionReaders = REAL_READERS): AdmissionReport {
  const answer = forecast(readers);
  let journal: RefusalRead;
  try {
    journal = readers.readRefusals();
  } catch (cause) {
    journal = { kind: "unreadable", why: `reading the refusal journal threw: ${message(cause)}` };
  }
  return { schema: ADMISSION_REPORT_SCHEMA, kind: "admission", computedAtMs: readers.nowMs(), policyVersion: readers.policyVersion, forecast: answer, journal };
}

if (isMain(import.meta.url)) {
  try {
    process.stdout.write(`${JSON.stringify(admissionReport())}\n`);
  } catch (cause) {
    console.error(`admission-report: ${message(cause)}`);
    process.exitCode = 1;
  }
}
