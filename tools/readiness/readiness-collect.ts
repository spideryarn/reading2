/**
 * One readiness collection: the store, the tmux-log scan, `tmux ls` and git, put
 * together into the snapshot the Readiness tab draws.
 *
 * It runs inside `scripts/readiness-report.ts`, a short-lived command, so it
 * blocks freely and writes nothing. Until 2026-12-23 it ran inside the fleet
 * dashboard, on that server's one thread. The dashboard now runs the command,
 * and its timeout is what bounds a git or tmux that will not die.
 */
import { spawnSync } from "node:child_process";

import { checkoutRoots, scanLogs, scriptBodiesFor, type ScanResult } from "./readiness-backfill.js";
import { snapshotDev, type DevSnapshot } from "./readiness-git.js";
import { openReadinessStoreForRead, type ReadOnlyStore } from "./readiness-store.js";
import { readinessVerdict, type Verdict } from "./readiness-verdict.js";
import type { Reading } from "./readiness.js";

/** How far back the tab looks. Greg asked for a day. */
export const WINDOW_HOURS = 24;

const TMUX_TIMEOUT_MS = 3_000;

export type ReadinessSnapshot = {
  /** When this was computed, by this box's clock. */
  collectedAt: string;
  /** Everything in the window, oldest first — wrapper records and scanned logs together. */
  readings: Reading[];
  verdict: Verdict;
  dev: DevSnapshot;
  /**
   * **How the answer was assembled**, carried whether or not anything went
   * wrong. A page that only heard about a truncated scan when it broke would
   * have no way to say "and it is fine", and a chart quietly missing an hour
   * with no explanation available is a manufactured outage.
   */
  diagnostics: {
    /** Records in the store that would not parse. Non-zero forces the verdict to unknown. */
    unreadableRecords: { file: string; why: string }[];
    /** Logs that looked like checks and would not parse. */
    unreadableLogs: { file: string; why: string }[];
    unreadableRoots: { root: string; why: string }[];
    scanTruncated: boolean;
    rootsTruncated: boolean;
    logsSkippedForBudget: number;
    dedupedAgainstWrapper: number;
    checkoutsScanned: number;
    /** Null when the store opened; otherwise why nothing is being recorded at all. */
    storeRefused: string | null;
    /** Null when tmux answered; otherwise why liveness is unknown for scanned logs. */
    tmuxWhy: string | null;
  };
};

/**
 * Which tmux sessions exist, so a quiet log can be told from a killed one.
 *
 * Returns null — meaning **"we did not look"** — rather than an empty set when
 * tmux will not answer. An empty set would say *every* session is gone, which
 * would turn the whole board void in one stroke on a box where tmux happened to
 * be busy. `readingFromLog` treats null as "fall back to the quiet window".
 */
export function liveSessionNames(timeoutMs = TMUX_TIMEOUT_MS): LiveSessions {
  const ran = spawnSync("tmux", ["list-sessions", "-F", "#{session_name}"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    maxBuffer: 1024 * 1024,
  });
  if (ran.error === undefined && ran.status === 0) {
    return { names: new Set(ran.stdout.split("\n").map((s) => s.trim()).filter((s) => s !== "")) };
  }
  /* No server running is a normal state and not a fault — but it is still
     "we could not ask", because `tmux list-sessions` exits non-zero for it. So
     is a tmux that timed out. The caller falls back rather than concluding. */
  const why = ran.error?.message ?? (ran.stderr.trim() || `it exited ${ran.status ?? "on a signal"}`);
  return { why: `tmux would not list its sessions: ${why}` };
}

export type LiveSessions = { names: Set<string> } | { why: string };

/**
 * A tmux-job log's session name is its basename: `scripts/tmux-job.ts` names the
 * log after the session it starts, and nothing else touches either name.
 */
export function sessionNameForLog(logPath: string): string {
  const base = logPath.slice(logPath.lastIndexOf("/") + 1);
  return base.endsWith(".log") ? base.slice(0, -4) : base;
}

export type ReadinessDeps = {
  /** The primary checkout, whose worktrees are scanned alongside it. */
  primary: string;
  /** The other place worktrees live; null for none. Unset means the box's own, scripts/worktree-roots.ts — so a test sets it, or it scans real trees. */
  externalRoot?: string | null | undefined;
  dir?: string | undefined;
  /** Already opened, by a caller that reports on the store as well. Wins over `dir`. */
  store?: ReadOnlyStore | undefined;
  nowMs?: number | undefined;
  /** Injected by tests, so a scan can be driven without a tmux server. */
  liveSessions?: (() => LiveSessions) | undefined;
};

export function collectReadiness(deps: ReadinessDeps): ReadinessSnapshot {
  const startedMs = deps.nowMs ?? Date.now();
  const sinceMs = startedMs - WINDOW_HOURS * 60 * 60 * 1000;

  /* The store first, because its run ids are what stop the scan
     reconstructing a weaker duplicate of every wrapper run. */
  const store = deps.store ?? openReadinessStoreForRead(deps.dir);
  const held = store.kind === "open" ? store.read({ sinceMs, nowMs: startedMs }) : null;
  const knownRunIds = new Set((held?.readings ?? []).map((r) => r.record.runId));

  const roots = deps.externalRoot === undefined ? checkoutRoots(deps.primary) : checkoutRoots(deps.primary, deps.externalRoot);
  const live = deps.liveSessions?.() ?? liveSessionNames();
  const bodies = new Map<string, Readonly<Record<string, string>>>();

  const scan: ScanResult = scanLogs({
    roots: roots.roots,
    sinceMs,
    nowMs: startedMs,
    knownRunIds,
    /* Read once per checkout and remembered: a scan touches a dozen roots
       and would otherwise parse the same `package.json` two hundred times. */
    scriptBodiesFor: (root) => {
      const cached = bodies.get(root);
      if (cached !== undefined) return cached;
      const read = scriptBodiesFor(root);
      bodies.set(root, read);
      return read;
    },
    isSessionLive:
      "names" in live ? (logPath) => live.names.has(sessionNameForLog(logPath)) : () => undefined,
  });

  const readings = [...(held?.readings ?? []), ...scan.readings].sort((a, b) => a.atMs - b.atMs);
  const at = deps.nowMs ?? Date.now(); // Again: a run may have finished during the read.
  const dev = snapshotDev(deps.primary, new Date(at).toISOString());

  return {
    collectedAt: new Date(at).toISOString(),
    readings,
    verdict: readinessVerdict({
      readings,
      nowMs: at,
      devSha: dev.kind === "known" ? dev.devSha : null,
      caveat: dev.kind === "known" ? dev.caveat : "",
      /**
       * **A store that would not open counts as unreadable**, not as empty.
       * Otherwise the one state where nothing is being recorded at all
       * renders identically to a quiet day.
       *
       * **`scan.unreadable` is deliberately NOT added.** A tmux log that
       * would not parse is history we could not read, and history can never
       * vote — so it cannot shadow a pass the way an unreadable *record*
       * can. Counting it here would make the verdict permanently `unknown`
       * for as long as one odd log sat in a directory a dozen agents write
       * to, which is a tab that has stopped answering rather than one being
       * careful. It is reported in `diagnostics` instead, where a gap in the
       * graph belongs.
       */
      unreadable: (held?.unreadable.length ?? 0) + (store.kind === "refused" ? 1 : 0),
    }),
    dev,
    diagnostics: {
      unreadableRecords: held?.unreadable ?? [],
      unreadableLogs: scan.unreadable,
      unreadableRoots: [
        ...scan.unreadableRoots,
        ...(roots.why === null ? [] : [{ root: deps.primary, why: roots.why }]),
      ],
      scanTruncated: scan.discoveryTruncated,
      rootsTruncated: roots.truncated,
      logsSkippedForBudget: scan.skippedForBudget,
      dedupedAgainstWrapper: scan.dedupedAgainstWrapper,
      checkoutsScanned: roots.roots.length,
      storeRefused: store.kind === "refused" ? store.why : null,
      tmuxWhy: "why" in live ? live.why : null,
    },
  };
}
