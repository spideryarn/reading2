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
import type { CommandExecutor, ModeTarget } from "../src/web/command-proposal.js";

let experimentalOn = false;
vi.mock("../src/web/useExperimental.js", () => ({ useExperimental: () => ({ on: experimentalOn }) }));

const { ChatCommands } = await import("../src/web/CommandChip.js");
const { ModeCards, CAN_WAIT } = await import("../src/web/GuideModes.js");
const { GuideTour } = await import("../src/web/GuideTour.js");
const { TOUR_QUESTIONS } = await import("../src/web/GuideAnswers.js");
const { GUIDE_MODES } = await import("../src/web/GuideGreeting.js");
const { visibleModes } = await import("../src/web/Dock.js");
const { MODE_DOES, MODE_WHEN } = await import("../src/web/help/help-mode-when.js");
const { HELP_FAQ_PAGES } = await import("../src/web/help/help-pages.js");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  experimentalOn = false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const target = (mode: Mode): [string, ModeTarget] => [
  `mode:${mode}`,
  { key: `mode:${mode}`, label: MODE_LABEL[mode], description: MODE_CATALOG[mode].description, generates: mode === "summary" },
];

function paint(what: ReactElement, doors: readonly Mode[], outcome: ActionOutcome = { kind: "close" }) {
  const mode = vi.fn((_p: { key: string }) => outcome);
  const executor: CommandExecutor = { runners: { mode }, sources: { modes: new Map(doors.map(target)) } };
  act(() => root.render(createElement(ChatCommands, { executor, children: what })));
  return mode;
}
const cards = () => [...host.querySelectorAll<HTMLButtonElement>("button.guide-mode")];
const names = () => cards().map((b) => b.querySelector(".guide-mode-name")?.firstChild?.nextSibling?.textContent);

describe("the greeting's mode buttons", () => {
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
});
