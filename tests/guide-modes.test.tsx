// @vitest-environment jsdom
/**
 * **The modes as big buttons in the guide's greeting, and the tour under them**
 * — src/web/GuideModes.tsx, GuideTour.tsx, GuideAnswers.tsx; plan
 * docs/plans/261224b-first-open-guide-modes-as-buttons-and-a-tour.md.
 *
 * Drawing them runs nothing; a press goes through the guide's own `mode` door;
 * and every word about a mode comes from the table that already owns it.
 */
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODE_CATALOG } from "../src/mode-catalog.js";
import { MODES, type Mode } from "../src/modes.js";
import { MODE_LABEL } from "../src/title-text.js";
import type { ActionOutcome } from "../src/web/command-match.js";
import type { CommandExecutor } from "../src/web/command-proposal.js";
import { modeDoor } from "../src/web/command-runners.js";

let experimentalOn = false;
vi.mock("../src/web/useExperimental.js", () => ({ useExperimental: () => ({ on: experimentalOn }) }));

const { ChatCommands } = await import("../src/web/CommandChip.js");
const { ModeCards, CAN_WAIT } = await import("../src/web/GuideModes.js");
const { GuideTour } = await import("../src/web/GuideTour.js");
const { TOUR_QUESTIONS } = await import("../src/web/GuideAnswers.js");
const { GUIDE_MODES, GuideGreeting } = await import("../src/web/GuideGreeting.js");
const { visibleModes } = await import("../src/web/Dock.js");
const { MODE_DOES, MODE_WHEN } = await import("../src/web/help/help-mode-when.js");
const { HELP_FAQ_PAGES } = await import("../src/web/help/help-pages.js");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  experimentalOn = false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function paint(what: ReactElement, doors: readonly Mode[], outcome: ActionOutcome | Promise<ActionOutcome> = { kind: "close" }) {
  const mode = vi.fn((_p: { key: string }) => outcome);
  const door = modeDoor(doors.map((mode) => ({ kind: "mode", mode })), { mode: () => {}, sub: () => {} });
  const executor: CommandExecutor = { runners: { mode }, sources: { modes: door.targets } };
  act(() => root.render(<ChatCommands executor={executor}>{what}</ChatCommands>));
  return mode;
}
const cards = () => [...host.querySelectorAll<HTMLButtonElement>("button.guide-mode")];
const names = () => cards().map((b) => b.querySelector(".guide-mode-name")?.firstChild?.nextSibling?.textContent);

describe("the greeting's mode buttons", () => {
  it("puts the modes and an operable tour in the greeting without sending a question", async () => {
    const ask = vi.fn();
    paint(createElement(GuideGreeting, {
      greeting: { paragraphs: [], invitesProfile: false }, starts: true, onAsk: ask,
    }), MODES);
    expect(names()).toEqual(["Structure", "Summary", "Glossary", "Learn", "Plain"]);
    const how = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("How Spideryarn works"));
    expect(how?.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector(".guide-tour")).toBeNull();
    await act(async () => how?.click());
    expect(how?.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector(".guide-tour")).not.toBeNull();
    await act(async () => how?.click());
    expect(how?.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector(".guide-tour")).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });

  it("draw each mode with its sketch and shared words, and run nothing until pressed", async () => {
    const run = paint(createElement(ModeCards, { modes: GUIDE_MODES }), GUIDE_MODES);
    expect(names()).toEqual(GUIDE_MODES.map((m) => MODE_LABEL[m]));
    expect(cards()[0]?.textContent).toContain(MODE_DOES.structure);
    expect(host.querySelectorAll("svg.mode-sketch")).toHaveLength(GUIDE_MODES.length);
    expect(run).not.toHaveBeenCalled();
    await act(async () => cards()[0]?.click());
    expect(run.mock.calls).toEqual([[{ id: "mode", key: "mode:structure" }]]);
  });

  it("say which may start work, and only those", () => {
    paint(createElement(ModeCards, { modes: GUIDE_MODES }), GUIDE_MODES);
    expect(cards().filter((b) => b.textContent?.includes(CAN_WAIT)).map((b) => b.textContent)).toEqual([
      expect.stringContaining(MODE_LABEL.summary),
      expect.stringContaining(MODE_LABEL.glossary),
    ]);
  });

  it("draw none this reader cannot open here", () => {
    paint(createElement(ModeCards, { modes: GUIDE_MODES }), ["structure"]);
    expect(names()).toEqual([MODE_LABEL.structure]);
  });

  it("say so when a press is refused", async () => {
    paint(createElement(ModeCards, { modes: ["structure"] }), ["structure"], { kind: "stay", message: "Not here." });
    await act(async () => cards()[0]?.click());
    expect(host.querySelector('[role="status"]')?.textContent).toBe("Not here.");
  });

  it("reports a runner failure and lets the reader try again", async () => {
    const run = paint(createElement(ModeCards, { modes: ["structure"] }), ["structure"]);
    run.mockImplementationOnce(() => { throw new Error("navigation failed"); });
    /* React reports an uncaught event handler error to window, rather than
       throwing it from click(). Observe that path as well as the message. */
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => { errors.push(event.error); event.preventDefault(); };
    window.addEventListener("error", onError);
    try {
      await act(async () => cards()[0]?.click());
      expect(errors).toEqual([]);
      expect(host.querySelector('[role="status"]')?.textContent).toContain("didn’t open");
      await act(async () => cards()[0]?.click());
      expect(run).toHaveBeenCalledTimes(2);
      expect(host.querySelector('[role="status"]')).toBeNull();
    } finally {
      window.removeEventListener("error", onError);
    }
  });

  it("allows one pending press and reports its rejection", async () => {
    let reject!: (error: Error) => void;
    const pending = new Promise<ActionOutcome>((_resolve, refuse) => { reject = refuse; });
    const run = paint(createElement(ModeCards, { modes: ["structure"] }), ["structure"], pending);
    try {
      act(() => { cards()[0]?.click(); cards()[0]?.click(); });
      expect(run).toHaveBeenCalledTimes(1);
      expect(cards()[0]?.getAttribute("aria-busy")).toBe("true");
      await act(async () => reject(new Error("opening failed")));
      expect(host.querySelector('[role="status"]')?.textContent).toContain("didn’t open");
      expect(cards()[0]?.disabled).toBe(false);
    } finally {
      /* Also release a failed assertion's deferred runner. */
      await act(async () => reject(new Error("cleanup")));
      await pending.catch(() => {});
    }
  });

  it("are modes everybody's bar has", () => {
    expect(GUIDE_MODES.filter((m) => MODE_CATALOG[m].experimental)).toEqual([]);
  });
});

describe("How Spideryarn works", () => {
  it("lists the reader's own bar, in its order, with Help's line on each", async () => {
    /* The guide's door offers Referee whatever the switch says; the bar does not. */
    paint(createElement(GuideTour), MODES);
    await act(async () => {});
    const bar = visibleModes(false, undefined).map((m) => m.mode);
    expect(bar).not.toContain("referee");
    expect(names()).toEqual(bar.map((m) => MODE_LABEL[m]));
    expect(host.textContent).toContain(`When ${MODE_WHEN.quotes}.`);
  });

  it("includes the experimental modes once the switch is on", async () => {
    experimentalOn = true;
    paint(createElement(GuideTour), MODES);
    await act(async () => {});
    expect(names()).toContain(MODE_LABEL.referee);
  });

  it("answers with Help's own pages", async () => {
    paint(createElement(GuideTour), MODES);
    await vi.waitFor(() => expect(host.querySelectorAll(".guide-tour-answer")).toHaveLength(TOUR_QUESTIONS.length));
    /* After the modes, which are the first thing to open. */
    expect([...host.querySelectorAll("summary")].slice(1).map((s) => s.textContent)).toEqual(
      TOUR_QUESTIONS.map((id) => HELP_FAQ_PAGES[id].title),
    );
    expect(host.querySelector(".guide-tour-answer")?.textContent).toContain("not to read it instead of you");
  });

  /* The chunk fails in here, never in the conversation around it. */
  it("keeps the modes and points at Help when the answers do not load", async () => {
    vi.resetModules();
    vi.doMock("../src/web/GuideAnswers.js", () => {
      throw new Error("chunk gone");
    });
    paint(createElement(GuideTour), MODES);
    await vi.waitFor(() => expect(host.textContent).toContain("The answers didn’t load"));
    expect(cards().length).toBeGreaterThan(4);
    expect(host.querySelector('a[href^="/help"]')).not.toBeNull();
    vi.doUnmock("../src/web/GuideAnswers.js");
  });

  it("announces a delayed load, then draws the answers", async () => {
    vi.resetModules();
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    vi.doMock("../src/web/GuideAnswers.js", async () => {
      await waiting;
      return { GuideAnswers: () => createElement("p", null, "The answers arrived") };
    });
    try {
      paint(createElement(GuideTour), MODES);
      expect(host.querySelector('[role="status"]')?.textContent).toContain("Loading answers");
      await act(async () => release());
      await vi.waitFor(() => expect(host.textContent).toContain("The answers arrived"));
      expect(host.querySelector('[role="status"]')).toBeNull();
    } finally {
      await act(async () => release());
      await vi.waitFor(() => expect(host.textContent).toContain("The answers arrived"));
      vi.doUnmock("../src/web/GuideAnswers.js");
    }
  });

  it("retries a failed answer load on a press without losing the modes", async () => {
    vi.resetModules();
    vi.doMock("../src/web/GuideAnswers.js", () => { throw new Error("offline"); });
    try {
      paint(createElement(GuideTour), MODES);
      await vi.waitFor(() => expect(host.textContent).toContain("The answers didn’t load"));
      expect(host.querySelector('[role="status"]')?.textContent).toContain("The answers didn’t load");
      const retry = [...host.querySelectorAll("button")].find((b) => b.textContent === "Try again");
      expect(retry).toBeDefined();
      vi.doMock("../src/web/GuideAnswers.js", () => ({
        GuideAnswers: () => createElement("p", null, "The retry answered"),
      }));
      await act(async () => retry?.click());
      await vi.waitFor(() => expect(host.textContent).toContain("The retry answered"));
      expect(host.textContent).not.toContain("The answers didn’t load");
      expect(cards().length).toBeGreaterThan(4);
    } finally {
      vi.doUnmock("../src/web/GuideAnswers.js");
    }
  });
});
