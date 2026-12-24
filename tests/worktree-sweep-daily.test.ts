/**
 * What the daily worktree sweep says to the Overseer, and that it says it once.
 * How it reaches the control plane's notifier is tests/control-plane.test.ts.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { deliverSweepPending, NAMED_MAX, queueSweepMessage, type StoredSweepState, sweepMessage, unowned, unownedToSay, withoutUndelivered } from "../scripts/worktree-sweep-daily.js";
import type { SweepOutcome } from "../scripts/worktree-sweep.js";
import type { NotifyOutcome, Prepared, SweepEnvelope, SweepNotifier } from "../scripts/worktree-sweep-notify.js";

/** A notifier that answers `prepare` with a new envelope each time, and `post` from the script, in order. */
function scripted(posts: NotifyOutcome[], prepared?: Prepared): { notify: SweepNotifier; posted: SweepEnvelope[]; texts: string[] } {
  const posted: SweepEnvelope[] = [];
  const texts: string[] = [];
  return {
    posted,
    texts,
    notify: {
      prepare(text) {
        texts.push(text);
        return prepared ?? { kind: "ready", envelope: { text, requestId: `rq-${texts.length}` }, to: "Overseer" };
      },
      post(envelope) {
        posted.push(envelope);
        const answer = posts.shift();
        if (answer === undefined) throw new Error("the script ran out of answers");
        return answer;
      },
    },
  };
}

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

  function inScratch(body: (file: string, onDisk: () => StoredSweepState) => void): void {
    const dir = mkdtempSync(path.join(tmpdir(), "sweep-delivery-"));
    const file = path.join(dir, "state.json");
    try {
      body(file, () => JSON.parse(readFileSync(file, "utf8")) as StoredSweepState);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const BEFORE = { seen: [], said: [] };
  const AFTER = { seen: ["a"], said: ["a"] };

  it("persists the sweep's exact envelope and reuses it after an uncertain post", () => {
    inScratch((file, onDisk) => {
      const { notify, posted, texts } = scripted([{ kind: "uncertain", why: "no answer" }, { kind: "sent", to: "Overseer" }]);
      const said: string[] = [];
      const first = queueSweepMessage(file, BEFORE, "needs judging", AFTER, notify, (line) => said.push(line));
      expect(first.outcome.kind).toBe("uncertain");
      expect(said).toEqual(["delivery to the Overseer UNCERTAIN — no answer"]);
      expect(onDisk().pending?.phase).toBe("ready");
      const second = deliverSweepPending(file, onDisk(), notify, () => {});
      expect(second.outcome.kind).toBe("sent");
      expect(texts).toEqual(["needs judging"]);
      expect(posted).toHaveLength(2);
      expect(JSON.stringify(posted[1])).toBe(JSON.stringify(posted[0]));
      expect(onDisk()).toEqual({ ...AFTER, pending: null });
    });
  });

  it("sends an abandoned message afresh, since a repeat is harmless and a lost one is never named again", () => {
    inScratch((file, onDisk) => {
      const { notify, posted } = scripted([
        { kind: "uncertain", why: "no answer" },
        { kind: "abandoned", why: "too old" },
        { kind: "sent", to: "Overseer" },
      ]);
      queueSweepMessage(file, BEFORE, "needs judging", AFTER, notify, () => {});
      expect(deliverSweepPending(file, onDisk(), notify, () => {}).outcome.kind).toBe("sent");
      expect(posted.map((e) => (e as { requestId?: string }).requestId)).toEqual(["rq-1", "rq-1", "rq-2"]);
      expect(onDisk()).toEqual({ ...AFTER, pending: null });
    });
  });

  it("keeps an abandoned message when the fresh one cannot be sent, or is abandoned too", () => {
    for (const last of [{ kind: "not-sent", why: "no box" }, { kind: "abandoned", why: "odd clock" }] as const) {
      inScratch((file, onDisk) => {
        const { notify } = scripted([{ kind: "uncertain", why: "no answer" }, { kind: "abandoned", why: "too old" }, last]);
        queueSweepMessage(file, BEFORE, "needs judging", AFTER, notify, () => {});
        expect(deliverSweepPending(file, onDisk(), notify, () => {}).outcome.kind).toBe(last.kind);
        expect(onDisk()).toEqual({ ...BEFORE, pending: { phase: "waiting", text: "needs judging", after: AFTER } });
      });
    }
  });

  it("keeps a message nobody could be addressed about, says so, and consumes nothing", () => {
    inScratch((file, onDisk) => {
      const { notify, posted } = scripted([], { kind: "not-sent", why: "no dashboard" });
      const said: string[] = [];
      expect(queueSweepMessage(file, BEFORE, "needs judging", AFTER, notify, (line) => said.push(line)).outcome.kind).toBe("not-sent");
      expect(said).toEqual(["NOT told the Overseer, nothing typed — no dashboard"]);
      expect(posted).toEqual([]);
      expect(onDisk()).toEqual({ ...BEFORE, pending: { phase: "waiting", text: "needs judging", after: AFTER } });
    });
  });

  it("does not post a sweep message when its pending intent cannot be written", () => {
    inScratch((file) => {
      writeFileSync(file, "x");
      const { notify, posted, texts } = scripted([]);
      expect(() => queueSweepMessage(path.join(file, "state.json"), BEFORE, "x", BEFORE, notify, () => {})).toThrow();
      expect([posted, texts]).toEqual([[], []]);
    });
  });
});
