/**
 * How long dev has been undeployable, from the readiness loop's own records: what
 * the Overseer's watchdog says beside "production is N hours behind dev". It gets
 * this by running `scripts/readiness-report.ts streak`; the judging of the lag is
 * the watchdog's (scripts/overseer-watchdog-checks.ts).
 */
import { primaryCheckout } from "./readiness-git.js";
import { openReadinessStoreForRead, type ReadOnlyStore } from "./readiness-store.js";
import { readinessVerdict } from "./readiness-verdict.js";
import { readinessRunnerPath, type Reading } from "./readiness.js";

const HOUR = 60 * 60_000;

/** How far back to look for observed failures. The store's retention is 7 days. */
export const READINESS_WINDOW_MS = 72 * HOUR;

/** How far ahead of this clock a record may be before it is not believed. */
const FUTURE_SLACK_MS = 5 * 60_000;

/** What the readiness loop's records say about dev, or why they could not be read. */
export type ReadinessStreak =
  /** The store could not be read, or holds nothing from the loop: an input failure. */
  | { kind: "unknown"; why: string }
  | {
      kind: "known";
      head: HeadReadiness;
      /**
       * When dev last stopped having a commit the loop had shown ready, and
       * why it stopped; null when the head is ready, or when no commit in the
       * window was ever ready. See {@link lastReadyInterval}.
       */
      lastReady: ReadyInterval | null;
    };

/** A commit readinessVerdict called ready, when it last did, and why it stopped: what that said next, or that dev moved. */
export type ReadyInterval = { sha: string; untilMs: number; how: "not-ready" | "unknown" | "moved" | "last-seen" };

/**
 * **readinessVerdict's answer about dev's head, and nobody else's**: `kind` is the
 * kind it gave. What counts as a pass is decided there and nowhere after it.
 */
export type HeadReadiness =
  | { kind: "ready"; sha: string }
  /**
   * `sinceMs` is the first observation in the head's ongoing red interval: a
   * lower bound, since the store has no record of when origin/dev moved.
   */
  | { kind: "not-ready"; sha: string; why: string; sinceMs: number }
  /**
   * Not shown either way yet — usually a head the loop has not reached. That
   * is the ordinary state for half an hour after every push, so it is not an
   * input failure and does not make the check unknown.
   */
  | { kind: "unknown"; sha: string; why: string };

/**
 * Replay the shared verdict over chronological prefixes, grouping equal times
 * so input order never decides anything, and call `visit` with each prefix's
 * verdict. Sticky failures, whole-check decomposition and unfinished runs keep
 * exactly readinessVerdict's semantics.
 */
function replay(ordered: readonly Reading[], sha: string, visit: (verdict: ReturnType<typeof readinessVerdict>, atMs: number) => void): void {
  for (let end = 0; end < ordered.length; ) {
    const atMs = ordered[end]?.atMs ?? 0;
    do end += 1;
    while (end < ordered.length && ordered[end]?.atMs === atMs);
    visit(readinessVerdict({ readings: ordered.slice(0, end), devSha: sha, caveat: "", unreadable: 0 }), atMs);
  }
}

/**
 * Two facts from the loop's records: where dev's head stands now (and, when
 * red, since when at least), and the last time any dev commit was shown ready.
 * Only runs in the loop's own checkout count — the exact path, which is also
 * the deploy evidence reader's boundary; a pass in some agent's worktree is
 * about a commit that may never have been dev's head.
 */
export function readinessStreak(
  read: { readings: readonly Reading[]; unreadable: number },
  devSha: string,
  nowMs: number,
  windowMs: number,
  runnerCwd: string,
): ReadinessStreak {
  if (read.unreadable > 0) {
    return { kind: "unknown", why: `${read.unreadable} readiness record(s) could not be read, and the newest may be the one that matters` };
  }
  const readings = read.readings.filter((r) => r.record.cwd === runnerCwd);
  if (readings.length === 0) {
    return { kind: "unknown", why: `the readiness loop recorded nothing in the last ${Math.round(windowMs / HOUR)} hours` };
  }
  // A read can race a finishing run; the pacer's clock slack covers that.
  if (readings.some((r) => !Number.isFinite(r.atMs) || r.atMs > nowMs + FUTURE_SLACK_MS)) {
    return { kind: "unknown", why: "the readiness loop has a record with an invalid or future observation time" };
  }
  const ordered = readings.filter((r) => r.atMs >= nowMs - windowMs).sort((a, b) => a.atMs - b.atMs);

  let head: HeadReadiness;
  const now = readinessVerdict({ readings: ordered, devSha, caveat: "", unreadable: 0 });
  if (now.kind === "ready") head = { kind: "ready", sha: now.sha };
  else if (now.kind === "unknown") head = { kind: "unknown", sha: devSha, why: now.why };
  else {
    let sinceMs: number | null = null;
    replay(ordered, devSha, (verdict, atMs) => {
      sinceMs = verdict.kind === "not-ready" ? (sinceMs ?? Math.min(atMs, nowMs)) : null;
    });
    head = { kind: "not-ready", sha: now.sha, why: now.failing.map((e) => `${e.check}: ${e.why}`).join("; "), sinceMs: sinceMs ?? nowMs };
  }

  return { kind: "known", head, lastReady: head.kind === "ready" ? null : lastReadyInterval(ordered) };
}

const shaOf = (r: Reading): string | null => (r.record.treeAtStart.kind === "known" ? r.record.treeAtStart.sha : null);

/**
 * The ready interval that ended most recently, over all commits the loop ran.
 *
 * Each commit's verdict is replayed over its own readings, so a later failure
 * cannot erase the time it was ready. An interval ends when the commit is
 * ready no longer, or when dev moves on — seen as the loop's first run on another commit
 * after it became ready, since the loop only ever tests dev's head. One with
 * no later evidence either way ends at the newest reading: it was still ready
 * then, and nothing says for how much longer.
 */
function lastReadyInterval(ordered: readonly Reading[]): ReadyInterval | null {
  const bySha = new Map<string, Reading[]>();
  for (const r of ordered) {
    const sha = shaOf(r);
    if (sha === null) continue;
    bySha.set(sha, [...(bySha.get(sha) ?? []), r]);
  }
  const newestMs = ordered.at(-1)?.atMs ?? 0;
  let best: ReadyInterval | null = null;
  for (const [sha, list] of bySha) {
    let fromMs: number | null = null;
    let end: Omit<ReadyInterval, "sha"> | null = null;
    replay(list, sha, (verdict, atMs) => {
      if (verdict.kind === "ready") {
        if (fromMs === null) fromMs = atMs;
        end = null;
      } else if (fromMs !== null) {
        end = { untilMs: atMs, how: verdict.kind };
        fromMs = null;
      }
    });
    if (fromMs !== null) {
      const readyFrom: number = fromMs;
      const next = ordered.find((r) => shaOf(r) !== null && shaOf(r) !== sha && Date.parse(r.record.startedAt) >= readyFrom);
      end = next !== undefined ? { untilMs: Date.parse(next.record.startedAt), how: "moved" } : { untilMs: newestMs, how: "last-seen" };
    }
    const ended: Omit<ReadyInterval, "sha"> | null = end;
    if (ended !== null && (best === null || ended.untilMs > best.untilMs)) best = { sha, ...ended };
  }
  return best;
}

/** The store's own reader over the window. Writes nothing. `checkout` is any checkout of this repo. */
export function readReadinessStreak(checkout: string, devSha: string, nowMs: number, store: ReadOnlyStore = openReadinessStoreForRead(), windowMs: number = READINESS_WINDOW_MS): ReadinessStreak {
  if (store.kind === "absent") return { kind: "unknown", why: `there is no readiness store at ${store.dir}, so nothing has ever been recorded` };
  if (store.kind === "refused") return { kind: "unknown", why: store.why };
  const read = store.read({ sinceMs: nowMs - windowMs, nowMs });
  const primary = primaryCheckout(checkout);
  if ("why" in primary) return { kind: "unknown", why: primary.why };
  return readinessStreak({ readings: read.readings, unreadable: read.unreadable.length }, devSha, nowMs, windowMs, readinessRunnerPath(primary.path));
}
