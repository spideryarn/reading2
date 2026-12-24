/**
 * What the daily worktree sweep says to the Overseer, and that it says it once.
 * The app's half of what tests/box-jobs.test.ts used to hold: the sweep removes
 * this repo's worktrees, and borrows the box's notifier to say so.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { FetchLike } from "../scripts/box-notify.js";
import { deliverSweepPending, NAMED_MAX, queueSweepMessage, sweepMessage, unowned, unownedToSay, withoutUndelivered } from "../scripts/worktree-sweep-daily.js";
import type { SweepOutcome } from "../scripts/worktree-sweep.js";

const NOW_ISO = "2026-10-10T02:00:00.000Z";
const NOW = Date.parse(NOW_ISO);

const overseer = {
  id: "$2514",
  name: "Overseer",
  paneId: "%2517",
  panePid: 4039570,
  claudeSessionId: "af18a711-60cd-41c7-a02c-401f88fdfb74",
  status: { kind: "working" },
  role: { kind: "overseer" },
};
const SNAPSHOT = { schema: 1, error: null, collectedAt: NOW_ISO, servedAt: NOW_ISO, rows: [overseer] };

type Answer = "throw" | { status: number; body: unknown };

/** A fetch that serves the snapshot for GET /api/state and the scripted answers, in order, for each POST. */
function scriptedFetch(posts: Answer[], state: Answer = { status: 200, body: SNAPSHOT }): { fetch: FetchLike; posted: string[] } {
  const posted: string[] = [];
  const fetch: FetchLike = async (url, init) => {
    const answer = url.endsWith("/api/state") ? state : posts.shift();
    if (init?.method === "POST") posted.push(init.body ?? "");
    if (answer === undefined) throw new Error("the script ran out of answers");
    if (answer === "throw") throw new Error("socket hang up");
    return { status: answer.status, text: async () => JSON.stringify(answer.body) };
  };
  return { fetch, posted };
}

const SENT = { status: 200, body: { ok: true, op: "message", verified: {}, sent: [["send-keys", "-t", "%2517", "-l", "--", "x"]] } };
const replay = (state: string, pending = false) => ({ status: 200, body: { ok: true, op: "receipt", replay: true, receipt: { state, pending } } });

describe("worktree-sweep-daily", () => {
  const removed = (name: string): SweepOutcome => ({ kind: "removed", name, steps: ["removed"] });
  const look = (name: string): SweepOutcome => ({ kind: "needs-a-look", name, reasons: ["3 uncommitted or untracked files"] });
  const owned = (name: string): SweepOutcome => ({
    kind: "in-use",
    name,
    reasons: ["its Claude session is still running — x, pid 1 (claude)", "a process is running inside it — pid 1 (claude)"],
  });
  const leftover = (name: string): SweepOutcome => ({ kind: "in-use", name, reasons: ["a process is running inside it — pid 9 (vite)"] });

  it("calls an in-use tree unowned only when no live Claude session holds it", () => {
    expect(unowned(owned("a"))).toBe(false);
    expect(unowned(leftover("b"))).toBe(true);
    expect(unowned(look("c"))).toBe(false);
  });

  it("says an unowned in-use tree once, on the second sweep in a row that finds it", () => {
    const day1 = unownedToSay([leftover("dev-server")], { seen: [], said: [] });
    expect(day1.say).toEqual([]);
    const day2 = unownedToSay([leftover("dev-server")], day1.next);
    expect(day2.say.map((o) => o.name)).toEqual(["dev-server"]);
    const day3 = unownedToSay([leftover("dev-server")], day2.next);
    expect(day3.say).toEqual([]);
    // Gone, then back: a new episode, said again on its own second day.
    const gone = unownedToSay([], day3.next);
    expect(gone.next).toEqual({ seen: [], said: [] });
  });

  it("does not consume the once-only state when notification is disabled", () => {
    const say = [leftover("dev-server")];
    expect(withoutUndelivered({ seen: ["dev-server"], said: ["dev-server", "already-said"] }, say)).toEqual({
      seen: ["dev-server"],
      said: ["already-said"],
    });
  });

  it("says nothing when every tree was removed or is held by a live session", () => {
    expect(sweepMessage([removed("a"), owned("b")], [])).toBeNull();
  });

  it("names what needs judging, how many were removed, and the next step", () => {
    const text = sweepMessage([removed("a"), look("b")], [leftover("c")]) ?? "";
    expect(text).toContain("removed 1");
    expect(text).toContain("b (needs-a-look: 3 uncommitted or untracked files)");
    expect(text).toContain("c (in-use: a process is running inside it");
    expect(text).toContain("worktree:check");
    expect(text).not.toMatch(/[\n\r]/);
  });

  it(`names at most ${NAMED_MAX} trees and counts the rest`, () => {
    const many = Array.from({ length: NAMED_MAX + 3 }, (_, i) => look(`t${i}`));
    expect(sweepMessage(many, [])).toContain(", and 3 more");
  });

  it("persists the sweep's exact envelope and reuses it after an uncertain post", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sweep-delivery-"));
    try {
      const file = path.join(dir, "state.json");
      const { fetch, posted } = scriptedFetch(["throw", replay("keys-submitted")]);
      const first = await queueSweepMessage(file, { seen: [], said: [] }, "needs judging", { seen: ["a"], said: ["a"] }, { fetch, now: () => NOW, tries: 1, gapMs: 0 }, () => {});
      expect(first.outcome.kind).toBe("uncertain");
      const onDisk = JSON.parse(readFileSync(file, "utf8"));
      expect(onDisk.pending.phase).toBe("ready");
      const second = await deliverSweepPending(file, onDisk, { fetch, tries: 1, gapMs: 0 }, () => {});
      expect(second.outcome.kind).toBe("sent");
      expect(posted).toHaveLength(2);
      expect(posted[1]).toBe(posted[0]);
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ seen: ["a"], said: ["a"], pending: null });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does not post a sweep message when its pending intent cannot be written", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sweep-delivery-"));
    try {
      const blocker = path.join(dir, "not-a-directory");
      writeFileSync(blocker, "x");
      const { fetch, posted } = scriptedFetch([SENT]);
      await expect(queueSweepMessage(path.join(blocker, "state.json"), { seen: [], said: [] }, "x", { seen: [], said: [] }, { fetch }, () => {})).rejects.toThrow();
      expect(posted).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
