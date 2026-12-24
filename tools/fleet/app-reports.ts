/** The questions this tool asks the app, and how long it will wait for each. */
import { ADMISSION_REPORT_SCHEMA, parseAdmissionReport, type AdmissionReport } from "./admission-wire.js";
import type { AppCommand } from "./app-command.js";
import { parseSnapshotReport, parseStreakReport, READINESS_REPORT_SCHEMA, type SnapshotReport, type StreakReport } from "./readiness-wire.js";

/**
 * Longer than the command's own worst case, which is tmux at 3 s, six git calls at
 * 5 s and a scan of every checkout's logs, so a slow git comes back as an answer
 * that says so rather than as no answer. Shorter than the 120 s between refreshes.
 */
const READINESS_TIMEOUT_MS = 60_000;

/** A record is at most 64 KiB and a day is about a hundred of them, plus the scanned logs. */
const READINESS_MAX_BYTES = 32 * 1024 * 1024;

/** Where the store is, where worktrees are, and which tmux server to ask. */
const READINESS_ENV = ["FLEET_READINESS_DIR", "SPIDERYARN_WORKTREE_ROOT", "TMUX", "TMUX_TMPDIR"] as const;

export const readinessSnapshotCommand: AppCommand<SnapshotReport> = {
  what: `the app's readiness (readiness-report v${READINESS_REPORT_SCHEMA})`,
  script: "readiness-report.ts",
  args: ["snapshot"],
  timeoutMs: READINESS_TIMEOUT_MS,
  maxBytes: READINESS_MAX_BYTES,
  env: READINESS_ENV,
  parse: parseSnapshotReport,
};

export function readinessStreakCommand(devSha: string): AppCommand<StreakReport> {
  return {
    what: `the app's readiness (readiness-report v${READINESS_REPORT_SCHEMA})`,
    script: "readiness-report.ts",
    args: ["streak", "--dev-sha", devSha],
    timeoutMs: READINESS_TIMEOUT_MS,
    maxBytes: 1024 * 1024,
    env: READINESS_ENV,
    parse: (raw) => parseStreakReport(raw, devSha),
  };
}

/** It reads three small files and at most 256 refusals of a kilobyte, so 20 s is a box in trouble. */
export const admissionCommand: AppCommand<AdmissionReport> = {
  what: `the app's test admission (admission-report v${ADMISSION_REPORT_SCHEMA})`,
  script: "admission-report.ts",
  args: [],
  timeoutMs: 20_000,
  maxBytes: 4 * 1024 * 1024,
  parse: parseAdmissionReport,
};
