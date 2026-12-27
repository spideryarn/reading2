// @vitest-environment jsdom
/**
 * **Simple — Summary's plain-words levels**, on the client
 * (docs/plans/260930i-simple-summaries-eli15-sub-mode.md stage 2, and the
 * slider and levels of
 * docs/plans/261001b-summary-controls-in-one-row-and-two-plain-words-levels-shaped-by-profile-and-goal.md).
 *
 * Three parts:
 *
 *  1. **The view.** The chosen level's paragraphs, each plain text followed by
 *     a `BlockRef` door per id; no description line (7B); *stale* draws the
 *     notice and *outdated* draws nothing; a changed profile offers a rewrite;
 *     a visitor gets the stored paragraphs and no verb, or a line saying none
 *     has been made.
 *  2. **The press.** The real `SummaryControls` — Brief | Fuller | Thread since
 *     2026-10-03 (plan 261003l), a slider before — over the real `useSimple`,
 *     under `<StrictMode>`, counting job requests the way
 *     tests/modes-that-start-themselves.test.tsx does: choosing a length with
 *     nothing stored buys exactly one run; arriving on one (a pasted link, a
 *     Back step, a restore — all the same setter) buys nothing; a second press
 *     recovers from a failed read; and Thread buys nothing here at all.
 *  3. **The band**: the real `SummaryBand` and `VisitorSummaryBand` on an old
 *     outline link, which must land on the default level with no Parts |
 *     Sections anywhere (plan 261001p).
 */
import { act, createElement, type ReactElement, StrictMode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Article, BlockId, Job, SimpleLevel, SimpleSummary } from "../src/types.js";
import type { SummaryView } from "../src/web/params.js";
import type { UseSimple } from "../src/web/useSimple.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/* ------------------------------------------------------------ the network -- */

const gets: string[] = [];
const posts: { slug: string; steps: string[]; force?: string[] }[] = [];
/** What `GET /api/simple/:slug` answers: 404 is "nobody has asked for one yet". */
let artefactStatus = 404;
/** Whether the GET rejects outright — a dead network, not a 404. */
let artefactFails = false;

/* Real ids: `ID_PATTERN` rejects `1`, `i`, `l` and `o`. docs/project/block-ids.md. */
const EARLY = "spya-f4q7tw" as BlockId;
const MIDDLE = "spya-k3m9qt" as BlockId;
const LATER = "spya-r8z3nh" as BlockId;

const WHAT = "This essay asks whether a machine could ever be conscious, and says probably not.";
const WHY = "It matters because people are starting to treat chatbots as if they had feelings.";

const FULLER_TEXT = "The fuller one keeps the essay's own term, the hard problem, and says what it means.";
const OLD_MIDDLE_TEXT = "The removed middle level is still in this historical row.";

function artefact(): SimpleSummary {
  return {
    version: "simple/2",
    generator: "test",
    slug: "a-piece",
    sourceHash: "hash",
    generatedAt: "2026-09-30T09:00:00.000Z",
    elapsedMs: 1,
    profileHash: null,
    levels: {
      brief: [
        { text: WHAT, ids: [EARLY, MIDDLE] },
        { text: WHY, ids: [LATER] },
      ],
      fuller: [
        { text: FULLER_TEXT, ids: [EARLY] },
        { text: WHY, ids: [LATER] },
        { text: "And it says where the argument stops.", ids: [MIDDLE] },
      ],
      /* The owner's GET may still carry this old key. Nothing draws it. */
      ...{ simple: [
        { text: OLD_MIDDLE_TEXT, ids: [EARLY] },
        { text: "Why the old middle version mattered.", ids: [LATER] },
      ] },
    },
  };
}

/**
 * When set, the GET waits for it before it answers: a read that is under way
 * and has not landed. What it answers is decided when it lands, as a server's
 * would be.
 */
let artefactGate: Promise<void> | null = null;

vi.mock("../src/web/lib/api.js", () => ({
  apiFetch: async (url: string) => {
    gets.push(url);
    if (artefactGate) await artefactGate;
    if (artefactFails) throw new Error("network");
    return artefactStatus === 404
      ? new Response(null, { status: 404 })
      : new Response(JSON.stringify({ simpleSummary: artefact(), stale: false, outdated: false, profileChanged: false }), {
          status: 200,
        });
  },
  readJson: async (res: Response) => res.json(),
  fetchOk: async () => new Response(null, { status: 204 }),
  failure: async (res: Response) => new Error(String(res.status)),
}));

let nextJobId = 0;
/**
 * The polled job list. **Replaced, never edited**, as the engine's is: the
 * hook under it memoises on the array, so a test that changes what is queued
 * assigns a new one and draws again (`showJobs`).
 */
let jobs: Job[] = [];
/** The completion listener the mounted hook registered — `useStepJob`'s `announce`. */
let finished: ((job: Job) => void) | undefined;
/** What a press on Retry does: the ids asked for, and the job the queue answers with. */
const retried: string[] = [];
let retryAnswer: Job | null = null;
vi.mock("../src/web/useJobs.js", async () => {
  const actual = await vi.importActual<typeof import("../src/web/useJobs.js")>("../src/web/useJobs.js");
  return {
    ...actual,
    useJobs: (_cadence: unknown, onFinished?: (job: Job) => void) => {
      finished = onFinished;
      return {
        jobs,
        loaded: true,
        error: null,
        driverFailures: {},
        lastFailure: () => "The queue said no.",
        run: async (request: { slug: string; steps: string[]; force?: string[] }) => {
          posts.push(request);
          nextJobId += 1;
          return { id: `job${nextJobId}` };
        },
        cancel: async () => {},
        add: async () => null,
        addUpload: async () => null,
        retry: async (id: string) => {
          retried.push(id);
          return retryAnswer;
        },
        forget: async () => {},
      };
    },
  };
});

const { SIMPLE_OTHER_LENGTH, SIMPLE_FULLER_NOT_WRITTEN, SIMPLE_FULLER_PENDING, SIMPLE_NONE_OWNER, SIMPLE_NONE_VISITOR, SimplePanel } = await import(
  "../src/web/SimplePanel.js"
);
const { BlockLinkProvider } = await import("../src/web/BlockLinkCard.js");
const { SummaryBand, SummaryControls, VisitorSummaryBand } = await import(
  "../src/web/modes/summary/SummaryMode.js"
);
const { useSimple } = await import("../src/web/useSimple.js");
const { resetActivations } = await import("../src/web/activation.js");
const { jobEngine } = await import("../src/web/jobEngine.js");

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  gets.length = 0;
  posts.length = 0;
  jobs = [];
  finished = undefined;
  retried.length = 0;
  retryAnswer = null;
  nextJobId = 0;
  artefactStatus = 404;
  artefactFails = false;
  artefactGate = null;
  resetActivations();
  jobEngine.reset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

/* ---------------------------------------------------------------- the view -- */

function owner(over: Partial<UseSimple> = {}): UseSimple {
  return {
    status: "ready",
    simple: artefact(),
    stale: false,
    outdated: false,
    profiled: false,
    profileChanged: false,
    slug: "a-piece",
    error: null,
    job: null,
    failed: null,
    stalled: false,
    starting: false,
    rewriting: false,
    preview: null,
    retryRead: async () => {},
    ensure: async () => {},
    regenerate: async () => {},
    refresh: async () => {},
    cancel: () => {},
    ...over,
  };
}

const jumps: BlockId[] = [];

async function draw(
  access: Parameters<typeof SimplePanel>[0]["access"],
  level: SimpleLevel = "brief",
): Promise<void> {
  jumps.length = 0;
  await act(async () =>
    root.render(createElement(SimplePanel, { access, level, onJump: (id: BlockId) => void jumps.push(id) })),
  );
}

const text = (): string => host.textContent ?? "";

/** The foot Greg asked to go (SPIDERYARN-READING2-7B). */
const NO_FOOT = "Written by AI";

describe("the Simple view", () => {
  it("draws each paragraph as text, followed by a door for each of its passages", async () => {
    await draw({ kind: "owner", owner: owner() });
    const paras = [...host.querySelectorAll(".simple-para")];
    expect(paras).toHaveLength(2);
    expect(paras[0]?.querySelector(".simple-text")?.textContent).toBe(WHAT);
    expect(
      [...(paras[0]?.querySelectorAll("a.block-ref") ?? [])].map((a) => a.getAttribute("data-block-link")),
    ).toEqual([EARLY, MIDDLE]);
    expect(
      [...(paras[1]?.querySelectorAll("a.block-ref") ?? [])].map((a) => a.getAttribute("data-block-link")),
    ).toEqual([LATER]);
    expect(text()).not.toContain(NO_FOOT);
  });

  it("jumps to the passage when a door is clicked", async () => {
    await draw({ kind: "owner", owner: owner() });
    const door = host.querySelector<HTMLAnchorElement>(`a.block-ref[data-block-link="${LATER}"]`);
    expect(door).not.toBeNull();
    await act(async () => {
      door?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(jumps).toEqual([LATER]);
  });

  it("opens the cited passage's card from a paragraph door", async () => {
    class FakeResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const index = new Map([
      [EARLY, { text: "The opening evidence for the first paragraph.", section: "The question" }],
      [MIDDLE, { text: "The second piece of evidence.", section: "The question" }],
      [LATER, { text: "The passage explaining why it matters.", section: "Why it matters" }],
    ]);
    await act(async () => {
      root.render(
        <BlockLinkProvider index={index}>
          <SimplePanel
            access={{ kind: "owner", owner: owner() }}
            level="brief"
            onJump={(id: BlockId) => void jumps.push(id)}
          />
        </BlockLinkProvider>,
      );
    });
    const door = host.querySelector<HTMLAnchorElement>(`a.block-ref[data-block-link="${LATER}"]`);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      door?.focus();
      await Promise.resolve();
    });
    const card = document.querySelector<HTMLElement>(".tooltip-anchor");
    expect(card?.textContent).toContain("Why it matters");
    expect(card?.textContent).toContain("The passage explaining why it matters.");
  });

  it("renders a paragraph's markup as the characters, never as HTML", async () => {
    const simple = artefact();
    simple.levels.brief[0] = { text: "<b>bold</b> **stars**", ids: [EARLY] };
    await draw({ kind: "owner", owner: owner({ simple }) });
    expect(host.querySelector(".simple-text b")).toBeNull();
    expect(host.querySelector(".simple-text")?.textContent).toBe("<b>bold</b> **stars**");
  });

  it("says so when the article has moved, and offers to write it again", async () => {
    await draw({ kind: "owner", owner: owner({ stale: true }) });
    expect(host.querySelector(".gloss-stale")).not.toBeNull();
    expect(text()).toContain("older version of the article");
    expect(text()).toContain("Write it again");
    /* The paragraphs are still there under the notice. */
    expect(text()).toContain(WHAT);
  });

  it("draws the level the slider has chosen, and only that one", async () => {
    await draw({ kind: "owner", owner: owner() }, "brief");
    expect(text()).toContain(WHAT);
    expect(text()).not.toContain(FULLER_TEXT);
    await draw({ kind: "owner", owner: owner() }, "fuller");
    expect(text()).toContain(FULLER_TEXT);
    expect(text()).not.toContain(WHAT);
    expect(host.querySelectorAll(".simple-para")).toHaveLength(3);
    await draw({ kind: "visitor", simple: { levels: artefact().levels } }, "brief");
    expect(text()).toContain(WHAT);
    expect(text()).not.toContain(FULLER_TEXT);
  });

  it("offers to write it again once the reader has changed their profile, without a notice line", async () => {
    await draw({ kind: "owner", owner: owner({ profiled: true, profileChanged: true }) });
    expect(text()).toContain("Write it again");
    expect(host.querySelector(".gloss-stale")).toBeNull();
    expect(text()).toContain(WHAT);
    /* And not while the profile is the one they were written for. */
    await draw({ kind: "owner", owner: owner({ profiled: true, profileChanged: false }) });
    expect(text()).not.toContain("Write it again");
  });

  it("says nothing when only the prompt is older", async () => {
    await draw({ kind: "owner", owner: owner({ outdated: true }) });
    expect(host.querySelector(".gloss-stale")).toBeNull();
    expect(text()).not.toContain("older version");
    expect(text()).not.toContain("Write it again");
    expect(text()).toContain(WHAT);
  });

  it("does not say nobody has asked while the press's own run is starting", async () => {
    /* Since 2026-10-02 opening Summary starts the run (plan 261002a), so the
       empty state is drawn with a job under way; "Nobody has asked" beside
       "Writing it in plain words" read as a contradiction in the browser check. */
    await draw({ kind: "owner", owner: owner({ status: "none", simple: null, starting: true }) });
    expect(text()).not.toContain(SIMPLE_NONE_OWNER);
    /* Brief is shown first since 2026-10-04 (plan 261004f stage 2), so the hint
       no longer says the two arrive together, or in half a minute. */
    expect(text()).toContain("Brief appears first. Fuller follows, and can take up to about a minute.");
    expect(text()).toContain("Written once and kept");
    expect(text()).not.toContain("written together");
    expect(text()).not.toContain("half a minute");
  });

  it("offers to write it when there is none, and shows why a run failed", async () => {
    await draw({ kind: "owner", owner: owner({ status: "none", simple: null }) });
    expect(text()).toContain(SIMPLE_NONE_OWNER);
    expect(text()).toContain("Write it");

    await draw({
      kind: "owner",
      owner: owner({
        status: "none",
        simple: null,
        failed: { message: "The AI service is busy right now.", retryable: true, retry: null },
      }),
    });
    expect(text()).toContain("The AI service is busy right now.");
    /* A way to try again: the run button is still drawn for a retryable failure. */
    expect([...host.querySelectorAll("button")].some((b) => b.textContent?.includes("Write it"))).toBe(
      true,
    );
  });

  it("offers to read again after a failed read, without offering a run", async () => {
    await draw({ kind: "owner", owner: owner({ status: "error", simple: null, error: "Could not reach the server." }) });
    expect(text()).toContain("Could not reach the server.");
    expect(text()).toContain("Try again");
    expect(text()).not.toContain("Write it");
  });

  it("gives a visitor the stored paragraphs and their doors, and nothing to press", async () => {
    await draw({ kind: "visitor", simple: { levels: artefact().levels } });
    expect(host.querySelectorAll(".simple-para")).toHaveLength(2);
    expect(host.querySelectorAll("a.block-ref")).toHaveLength(3);
    expect(text()).not.toContain(NO_FOOT);
    expect(host.querySelectorAll("button")).toHaveLength(0);
  });

  /* ---- ask about a paragraph in chat (plan 261004a) ---- */

  const ASK = "Ask about this paragraph in chat";
  const askButtons = () =>
    [...host.querySelectorAll<HTMLButtonElement>(`.simple-para .simple-refs button[aria-label="${ASK}"]`)];
  /** The panel with a handler, which `draw` does not pass. */
  async function drawAsking(
    access: Parameters<typeof SimplePanel>[0]["access"],
    level: SimpleLevel = "brief",
  ): Promise<string[]> {
    const asked: string[] = [];
    await act(async () =>
      root.render(
        createElement(SimplePanel, {
          access,
          level,
          onJump: () => {},
          onAskChat: (paragraph: string) => void asked.push(paragraph),
        }),
      ),
    );
    return asked;
  }

  it("gives the owner one ask button per paragraph, and a press hands over that paragraph's words", async () => {
    const asked = await drawAsking({ kind: "owner", owner: owner() });
    expect(host.querySelectorAll(".simple-para")).toHaveLength(2);
    const buttons = askButtons();
    expect(buttons, "one per paragraph, at the end of its doors row").toHaveLength(2);
    expect(buttons.map((b) => b.type)).toEqual(["button", "button"]);
    /* The second, so a handler wired to the first paragraph or to the whole
       level would be caught. */
    await act(async () => buttons[1]?.click());
    expect(asked).toEqual([WHY]);
    await act(async () => buttons[0]?.click());
    expect(asked).toEqual([WHY, WHAT]);
  });

  it("hands over the paragraph's whole text when it is drawn as sentences", async () => {
    const simple = artefact();
    simple.levels.brief[0] = {
      text: WHAT,
      ids: [EARLY, MIDDLE],
      sentences: [
        { text: "This essay asks whether a machine could ever be conscious,", id: MIDDLE },
        { text: "and says probably not.", id: null },
      ],
    };
    const asked = await drawAsking({ kind: "owner", owner: owner({ simple }) });
    expect(host.querySelector(".simple-text a.simple-sentence"), "drawn as sentences").not.toBeNull();
    await act(async () => askButtons()[0]?.click());
    expect(asked).toEqual([WHAT]);
  });

  it("draws the ask button on Brief and Fuller alike", async () => {
    await drawAsking({ kind: "owner", owner: owner() }, "brief");
    expect(askButtons()).toHaveLength(2);
    await drawAsking({ kind: "owner", owner: owner() }, "fuller");
    expect(askButtons()).toHaveLength(3);
  });

  it("draws no ask button for the owner when nobody is listening for it", async () => {
    await draw({ kind: "owner", owner: owner() });
    expect(host.querySelectorAll(".simple-para")).toHaveLength(2);
    expect(askButtons()).toHaveLength(0);
    expect(host.querySelectorAll(".simple-para button")).toHaveLength(0);
  });

  it("draws a visitor no ask button, even if a handler is passed: a visitor has no chat", async () => {
    const asked = await drawAsking({ kind: "visitor", simple: { levels: artefact().levels } });
    expect(host.querySelectorAll(".simple-para")).toHaveLength(2);
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(asked).toEqual([]);
  });

  /* ---- sentences that point at their passage (plan 261002e) ---- */

  const ASKS = "This essay asks whether a machine could ever be conscious,";
  const SAYS = "and says probably not.";
  const ASKS_SAYS = `${ASKS} ${SAYS}`;
  /** The first Brief paragraph, cut into a linked and an unlinked sentence. */
  function withSentences(sentences: unknown, text = ASKS_SAYS): SimpleSummary {
    const simple = artefact();
    simple.levels.brief[0] = { text, ids: [EARLY, MIDDLE], sentences };
    return simple;
  }
  const LINKED = [
    { text: ASKS, id: MIDDLE },
    { text: SAYS, id: null },
  ];
  const sentenceLinks = () => [...host.querySelectorAll<HTMLAnchorElement>(".simple-text a.simple-sentence")];
  const doors = (para: Element | undefined) =>
    [...(para?.querySelectorAll(".simple-refs a.block-ref") ?? [])].map((a) => a.getAttribute("data-block-link"));

  it("draws a sentence that names its passage as a block link, the rest as plain words, and the doors after", async () => {
    await draw({ kind: "owner", owner: owner({ simple: withSentences(LINKED) }) });
    const para = host.querySelector(".simple-para");
    /* The same words the guard checked, with one space between the sentences. */
    expect(para?.querySelector(".simple-text")?.textContent).toBe(ASKS_SAYS);
    const links = sentenceLinks();
    expect(links.map((a) => [a.textContent, a.getAttribute("data-block-link")])).toEqual([[ASKS, MIDDLE]]);
    expect(links[0]?.classList.contains("block-ref")).toBe(true);
    /* Its own words name it — not the bare id a chip is read as. */
    expect(links[0]?.hasAttribute("aria-label")).toBe(false);
    expect(doors(para ?? undefined)).toEqual([EARLY, MIDDLE]);
  });

  it("is lit by the band's on-screen rule when its passage is on screen, and not otherwise", async () => {
    const { onScreenLinkCss } = await import("../src/web/on-screen.js");
    host.classList.add("mode-band");
    await draw({ kind: "owner", owner: owner({ simple: withSentences(LINKED) }) });
    const selectorOf = (css: string) => css.slice(0, css.indexOf("{"));
    const [sentence] = sentenceLinks();
    expect(sentence?.matches(selectorOf(onScreenLinkCss([MIDDLE])))).toBe(true);
    expect(sentence?.matches(selectorOf(onScreenLinkCss([EARLY, LATER])))).toBe(false);
  });

  it("jumps to a sentence's passage when the sentence is clicked", async () => {
    await draw({ kind: "owner", owner: owner({ simple: withSentences(LINKED) }) });
    await act(async () => {
      sentenceLinks()[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(jumps).toEqual([MIDDLE]);
  });

  it("opens the sentence's passage, under its section, in the shared card", async () => {
    class FakeResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const index = new Map([
      [EARLY, { text: "The opening evidence.", section: "The question" }],
      [MIDDLE, { text: "Machines and minds, the second passage.", section: "The question" }],
      [LATER, { text: "Why it matters.", section: "Why it matters" }],
    ]);
    await act(async () => {
      root.render(
        <BlockLinkProvider index={index}>
          <SimplePanel
            access={{ kind: "owner", owner: owner({ simple: withSentences(LINKED) }) }}
            level="brief"
            onJump={(id: BlockId) => void jumps.push(id)}
          />
        </BlockLinkProvider>,
      );
    });
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      sentenceLinks()[0]?.focus();
      await Promise.resolve();
    });
    const card = document.querySelector<HTMLElement>(".tooltip-anchor");
    expect(card?.textContent).toContain("The question");
    expect(card?.textContent).toContain("Machines and minds, the second passage.");
  });

  it("gives a visitor the same sentence links", async () => {
    await draw({ kind: "visitor", simple: { levels: withSentences(LINKED).levels } });
    expect(sentenceLinks().map((a) => a.getAttribute("data-block-link"))).toEqual([MIDDLE]);
  });

  /* ---- bold and bullets (plan 261004b) ---- */

  const LEAD = "The essay gives three reasons:";
  const ONE = "Brains are alive and machines are not.";
  const TWO = "A simulation of a storm is not wet.";
  const BULLETS = [
    { text: LEAD, id: null },
    { text: ONE, id: MIDDLE, key: "alive" },
    { text: TWO, id: null },
  ];
  /** The first Brief paragraph as a list: a lead-in and two bullets. */
  function withList(sentences: unknown = BULLETS, list: unknown = true): SimpleSummary {
    const simple = withSentences(sentences, (sentences as { text: string }[]).map((s) => s.text).join(" "));
    simple.levels.brief[0] = { ...simple.levels.brief[0]!, list };
    return simple;
  }

  it("draws a list paragraph as its lead-in and a bullet for each later sentence, still linked", async () => {
    await draw({ kind: "owner", owner: owner({ simple: withList() }) });
    const para = host.querySelector(".simple-para");
    expect(para?.querySelector("p.simple-text")?.textContent).toBe(LEAD);
    const items = [...(para?.querySelectorAll("ul.simple-list > li") ?? [])];
    expect(items.map((li) => li.textContent)).toEqual([ONE, TWO]);
    /* A bullet is one sentence: the linked one is the same block link, so it
       hovers, jumps and lights up with no code of its own. */
    const link = items[0]?.querySelector<HTMLAnchorElement>("a.simple-sentence.block-ref");
    expect(link?.getAttribute("data-block-link")).toBe(MIDDLE);
    expect(link?.textContent).toBe(ONE);
    expect(sentenceLinks()).toContain(link);
    expect(items[1]?.querySelector("a")).toBeNull();
    await act(async () => {
      link?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(jumps).toEqual([MIDDLE]);
    /* The doors still follow the paragraph. */
    expect(doors(para ?? undefined)).toEqual([EARLY, MIDDLE]);
    /* The other paragraph is untouched. */
    expect(host.querySelectorAll("ul.simple-list")).toHaveLength(1);
  });

  it("draws a list of only two sentences, and one that is not `true`, as prose", async () => {
    await draw({ kind: "owner", owner: owner({ simple: withList(BULLETS.slice(0, 2)) }) });
    expect(host.querySelector("ul.simple-list")).toBeNull();
    expect(host.querySelector(".simple-text")?.textContent).toBe(`${LEAD} ${ONE}`);
    await draw({ kind: "owner", owner: owner({ simple: withList(BULLETS, "true") }) });
    expect(host.querySelector("ul.simple-list")).toBeNull();
  });

  it("draws a sentence's key as one strong, with exactly the key's words, inside the link", async () => {
    const sentences = [
      { text: ASKS, id: MIDDLE, key: "a machine" },
      /* Twice in the sentence: only the first is bold. */
      { text: "Not now and not later.", id: null, key: "not" },
    ];
    const simple = withSentences(sentences, `${ASKS} Not now and not later.`);
    await draw({ kind: "owner", owner: owner({ simple }) });
    const strongs = [...host.querySelectorAll(".simple-text strong")];
    expect(strongs.map((s) => s.textContent)).toEqual(["a machine", "not"]);
    expect(strongs[0]?.closest("a.simple-sentence")?.getAttribute("data-block-link")).toBe(MIDDLE);
    expect(strongs[1]?.closest("a")).toBeNull();
    /* The words are unchanged: bold wraps them, it adds none. */
    expect(host.querySelector(".simple-text")?.textContent).toBe(`${ASKS} Not now and not later.`);
    expect(strongs[1]?.previousSibling?.textContent).toBe("Not now and ");
  });

  it("draws no strong for a key that is not its sentence's words", async () => {
    const sentences = [
      { text: ASKS, id: MIDDLE, key: "a toaster" },
      { text: SAYS, id: null, key: SAYS },
    ];
    await draw({ kind: "owner", owner: owner({ simple: withSentences(sentences) }) });
    expect(host.querySelector(".simple-text strong")).toBeNull();
    expect(host.querySelector(".simple-text")?.textContent).toBe(ASKS_SAYS);
  });

  it("renders markup in a sentence, a bullet or a key as the characters, never as HTML", async () => {
    const sentences = [
      { text: "Three <b>bold</b> things:", id: null },
      { text: "**stars** and <i>tags</i> stay.", id: MIDDLE, key: "<i>tags</i>" },
      { text: "- a dash is a dash.", id: null, key: "**stars**" },
    ];
    await draw({ kind: "owner", owner: owner({ simple: withList(sentences) }) });
    const para = host.querySelector(".simple-para");
    expect(para?.querySelector("b, i, em")).toBeNull();
    expect(para?.querySelector("p.simple-text")?.textContent).toBe("Three <b>bold</b> things:");
    expect([...(para?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([
      "**stars** and <i>tags</i> stay.",
      "- a dash is a dash.",
    ]);
    /* The one strong is the valid key, as characters; the other key is not in its sentence. */
    expect([...(para?.querySelectorAll("strong") ?? [])].map((s) => s.textContent)).toEqual(["<i>tags</i>"]);
  });

  it("dismisses a sentence's old passage card when a rewrite changes only its target", async () => {
    class FakeResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    /* The article stays the same; only the rewritten summary's link changes. */
    const index = new Map([
      [EARLY, { text: "The opening evidence.", section: "The question" }],
      [MIDDLE, { text: "Machines and minds, the second passage.", section: "The question" }],
      [LATER, { text: "Why it matters.", section: "Why it matters" }],
    ]);
    const show = async (id: BlockId) => {
      await act(async () => root.render(
        <BlockLinkProvider index={index}>
          <SimplePanel
            access={{ kind: "owner", owner: owner({ simple: withSentences([{ text: ASKS, id }, { text: SAYS, id: null }]) }) }}
            level="brief"
            onJump={(target: BlockId) => void jumps.push(target)}
          />
        </BlockLinkProvider>,
      ));
    };
    const focus = async () => {
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
        sentenceLinks()[0]?.focus();
        await Promise.resolve();
      });
    };
    const cardText = () => document.querySelector(".tooltip-anchor")?.textContent ?? "";
    await show(MIDDLE);
    await focus();
    expect(cardText()).toContain("Machines and minds, the second passage.");
    await show(EARLY);
    expect(sentenceLinks()[0]?.getAttribute("data-block-link")).toBe(EARLY);
    await settle();
    /* The shared card keeps its words through an 80 ms closing animation. */
    await act(async () => new Promise((resolve) => setTimeout(resolve, 150)));
    expect(cardText()).not.toContain("Machines and minds, the second passage.");
    await focus();
    expect(cardText()).toContain("The opening evidence.");
    await act(async () => sentenceLinks()[0]?.click());
    expect(jumps).toEqual([EARLY]);
  });

  it.each([
    ["words that are not the paragraph's text", LINKED, `${ASKS} And something the guard never read.`],
    ["an id the paragraph does not cite", [{ text: ASKS, id: LATER }, { text: SAYS, id: null }], ASKS_SAYS],
    ["an empty list", [], ASKS_SAYS],
    ["a malformed entry", [{ text: ASKS, id: MIDDLE }, SAYS], ASKS_SAYS],
  ])("draws the paragraph exactly as before for %s, owner and visitor alike", async (_label, sentences, words) => {
    for (const access of [
      { kind: "owner" as const, owner: owner({ simple: withSentences(sentences, words) }) },
      { kind: "visitor" as const, simple: { levels: withSentences(sentences, words).levels } },
    ]) {
      await draw(access);
      expect(sentenceLinks()).toHaveLength(0);
      const para = host.querySelector(".simple-para");
      const p = para?.querySelector(".simple-text");
      expect(p?.textContent).toBe(words);
      expect(p?.children).toHaveLength(0);
      expect(doors(para ?? undefined)).toEqual([EARLY, MIDDLE]);
    }
  });

  it("tells a visitor none has been made yet", async () => {
    await draw({ kind: "visitor", simple: null });
    expect(text()).toContain(SIMPLE_NONE_VISITOR);
    expect(host.querySelectorAll("button")).toHaveLength(0);
  });
});

/* --------------------------------------------------------------- the press -- */

/** The owner's band, reduced: the real control and, under it, the real hook. */
function SimpleProbe({ slug }: { slug: string }): ReactElement {
  const view = useSimple(slug);
  return createElement("div", { "data-band": "simple" }, view.starting ? "starting" : view.status);
}

/** The address-bar setter, which is what a pasted link, Back and a restore all reach. */
let arrive: (next: SummaryView) => void = () => {};

function Band({ slug, start }: { slug: string; start: SummaryView }): ReactElement {
  const [view, setView] = useState<SummaryView>(start);
  arrive = setView;
  return createElement(
    "div",
    null,
    createElement(SummaryControls, { slug, value: view, onChange: setView }),
    /* One element for both lengths, so moving between them keeps the hook
       mounted — as `OwnerSimple` does in the real band. Left mounted on Thread
       too, which the real band does not do, **on purpose**: it is what would
       claim and spend a `simple` token if the Thread segment ever armed one. */
    createElement(SimpleProbe, { slug }),
  );
}

async function open(start: SummaryView): Promise<void> {
  await act(async () => {
    root.render(createElement(StrictMode, null, createElement(Band, { slug: "a-piece", start })));
  });
  await settle();
}

const segments = (): HTMLButtonElement[] => [
  ...host.querySelectorAll<HTMLButtonElement>('.summ-views [role="radio"]'),
];

/** The view the control says is chosen. */
function chosen(): string | null {
  return segments().find((b) => b.getAttribute("aria-checked") === "true")?.textContent ?? null;
}

/** A press on one segment — the one showing, or another. */
async function pressSegment(label: "Brief" | "Fuller" | "Thread"): Promise<void> {
  const found = segments().find((b) => b.textContent === label);
  if (!found) throw new Error(`no ${label} segment`);
  await act(async () => found.click());
  await settle();
}

const simpleGets = (): string[] => gets.filter((u) => u.startsWith("/api/simple/"));

describe("choosing a plain-words length", () => {
  it("writes them when nothing is stored, once", async () => {
    await open("fuller");
    expect(posts, "arriving buys nothing").toEqual([]);
    await pressSegment("Fuller");
    expect(simpleGets().length).toBeGreaterThan(0);
    expect(posts).toEqual([{ slug: "a-piece", steps: ["simple"] }]);
  });

  it("writes them once when the reader goes straight to Fuller", async () => {
    await open("brief");
    await pressSegment("Fuller");
    expect(chosen()).toBe("Fuller");
    expect(posts).toEqual([{ slug: "a-piece", steps: ["simple"] }]);
  });

  it("does not write them a second time when pressed again, or moved to the other length", async () => {
    await open("fuller");
    await pressSegment("Fuller");
    await pressSegment("Fuller");
    await pressSegment("Brief");
    expect(chosen()).toBe("Brief");
    expect(posts, "one run writes every level").toEqual([{ slug: "a-piece", steps: ["simple"] }]);
  });

  it("writes nothing when they are already stored", async () => {
    artefactStatus = 200;
    await open("brief");
    await pressSegment("Brief");
    await pressSegment("Fuller");
    expect(simpleGets().length).toBeGreaterThan(0);
    expect(posts).toEqual([]);
  });

  it("recovers from a failed read on a second press", async () => {
    artefactFails = true;
    await open("brief");
    await pressSegment("Brief");
    expect(posts, "a failed read is not an answer").toEqual([]);

    artefactFails = false;
    await pressSegment("Brief");
    expect(posts).toEqual([{ slug: "a-piece", steps: ["simple"] }]);
  });

  it("writes nothing for Thread, even with the plain-words hook there to claim a press", async () => {
    /* The thread writes on arrival, from its own band (useArticleThread.ts); pressing
       its segment must arm nothing for the lengths. */
    await open("brief");
    await pressSegment("Thread");
    expect(chosen()).toBe("Thread");
    expect(simpleGets().length).toBeGreaterThan(0);
    expect(posts).toEqual([]);
  });
});

describe("arriving at a length without choosing it", () => {
  it("spends nothing on a pasted link or a restore", async () => {
    await open("fuller");
    /* The read settled — so "no POST" is about a panel that knows it is empty. */
    expect(simpleGets().length).toBeGreaterThan(0);
    expect(host.querySelector('[data-band="simple"]')?.textContent).toBe("none");
    expect(posts).toEqual([]);
  });

  it("spends nothing on a Back step into it", async () => {
    await open("brief");
    await act(async () => arrive("fuller"));
    await settle();
    expect(simpleGets().length).toBeGreaterThan(0);
    expect(posts).toEqual([]);
  });
});

/* ------------------------------------------------------------ the band -- */

const ARTICLE: Article = {
  highPowerSince: null,
  titleOverridden: false,
  meta: { slug: "a-piece", title: "A piece", url: "https://example.com/piece" },
  blocks: [],
  assets: undefined,
  navLabelStatus: "ready",
  sourceGuess: undefined,
  tree: { rootId: "spya-root", nodes: {} } as unknown as Article["tree"],
};

/**
 * **Summary is the control and the paragraphs (or the thread), and nothing
 * else** — Greg, 2026-10-01 (spya-b3ggv4): *"let's just get rid of parts and
 * sections"*. docs/plans/261001p-summary-loses-parts-and-sections-a-touch-wider.md.
 *
 * The real bands, under the real address bar, on the address an old link
 * carries: `?summary=gists&deep=2` was the outline at Sections. It must land
 * on the default plain-words length, with no Parts | Sections pair and no
 * outline anywhere in the band, for the owner and for a visitor.
 */
describe("Summary's band, arriving on an old link", () => {
  const OLD_LINK = "/read/a-piece?mode=summary&summary=gists&deep=2";

  const visitorBand = (): ReactElement =>
    createElement(VisitorSummaryBand, {
      slug: "a-piece",
      simple: { levels: artefact().levels },
      thread: undefined,
      article: ARTICLE,
      onJump: () => {},
    });

  async function band(which: "owner" | "visitor"): Promise<void> {
    history.replaceState(null, "", OLD_LINK);
    const { NuqsAdapter } = await import("nuqs/adapters/react");
    const inner =
      which === "owner"
        ? createElement(SummaryBand, { slug: "a-piece", article: ARTICLE, onJump: () => {} })
        : visitorBand();
    await act(async () => {
      root.render(createElement(NuqsAdapter, null, inner));
    });
    await settle();
  }

  function noOutline(): void {
    const labels = [...host.querySelectorAll("button, legend")].map((el) => el.textContent?.trim());
    expect(labels, "no Parts | Sections pair").not.toContain("Parts");
    expect(labels).not.toContain("Sections");
    expect(labels, "no outline group").not.toContain("Outline");
    expect(host.querySelector(".summ-pill"), "no pills").toBeNull();
    expect(host.querySelector(".summ-list"), "no gist outline").toBeNull();
    expect(host.querySelectorAll(".mode-band.summ"), "one Summary band").toHaveLength(1);
    expect(host.querySelectorAll(".summ-controls"), "one row of controls").toHaveLength(1);
  }

  it("draws the owner the default plain-words length, not the outline", async () => {
    await band("owner");
    noOutline();
    /* Brief, the default since 8N (plan 261002c). */
    expect(chosen()).toBe("Brief");
    /* The plain-words body, at its empty state — the GET answered 404. */
    expect(text()).toContain(SIMPLE_NONE_OWNER);
    expect(posts, "arriving on a link spends nothing").toEqual([]);
  });

  it("draws a visitor the stored paragraphs at the default length", async () => {
    await band("visitor");
    noOutline();
    expect(chosen()).toBe("Brief");
    expect(text()).toContain(WHAT);
    expect(text()).not.toContain(FULLER_TEXT);
    expect(gets, "a visitor's band reads nothing").toEqual([]);
  });

  /* Greg, 2026-10-01 (8N, spya-zw479b): "In summary mode, default to the
     brief summary when it opens for the first time." No `?summary=` selects
     that default; an explicit Fuller is remembered in the address. */
  it("opens on Brief when the address names no view, and on Fuller only when it says so", async () => {
    const { NuqsAdapter } = await import("nuqs/adapters/react");
    history.replaceState(null, "", "/read/a-piece?mode=summary");
    await act(async () => {
      root.render(createElement(NuqsAdapter, null, visitorBand()));
    });
    await settle();
    expect(chosen()).toBe("Brief");
    expect(text()).toContain(WHAT);
    expect(text()).not.toContain(FULLER_TEXT);
    await act(async () => {
      root.unmount();
    });
    root = createRoot(host);
    history.replaceState(null, "", "/read/a-piece?mode=summary&summary=fuller");
    await act(async () => {
      root.render(createElement(NuqsAdapter, null, visitorBand()));
    });
    await settle();
    expect(chosen()).toBe("Fuller");
    expect(text()).toContain(FULLER_TEXT);
    /* Back to Brief, the default: nuqs drops it from the address (plan, Sol P2). */
    await pressSegment("Brief");
    for (let i = 0; i < 50 && new URLSearchParams(location.search).has("summary"); i += 1) {
      await act(async () => {
        await new Promise((go) => setTimeout(go, 10));
      });
    }
    expect(chosen()).toBe("Brief");
    expect(new URLSearchParams(location.search).has("summary")).toBe(false);
  });

  /* The Simple level was a view until 2026-10-03 and stopped being written on
     2026-10-04 (plan 261004f). A link that names it degrades to the default
     like any unknown value. */
  it.each(["owner", "visitor"] as const)("reads an old ?summary=simple as Brief and never draws its stored middle level (%s)", async (which) => {
    const { NuqsAdapter } = await import("nuqs/adapters/react");
    artefactStatus = 200;
    history.replaceState(null, "", "/read/a-piece?mode=summary&summary=simple");
    await act(async () => {
      const inner = which === "owner"
        ? createElement(SummaryBand, { slug: "a-piece", article: ARTICLE, onJump: () => {} })
        : visitorBand();
      root.render(createElement(NuqsAdapter, null, inner));
    });
    await settle();
    expect(chosen()).toBe("Brief");
    expect(text()).toContain(WHAT);
    expect(text()).not.toContain(FULLER_TEXT);
    expect(text()).not.toContain(OLD_MIDDLE_TEXT);
    expect(posts, "a stored historical row is never rewritten on arrival").toEqual([]);
  });

  it("names its three choices in words, in one row", async () => {
    await band("owner");
    expect(host.querySelector("input[type=range]"), "the slider is gone").toBeNull();
    expect(host.querySelector(".summ-controls")?.textContent).toBe("BriefFullerThread");
  });
});

/* ------------------------------------------- the button to the other length -- */

/**
 * **Under the last paragraph, a button to the other length** — Greg,
 * 2026-11-24 (spya-aga3yj): *"when they get to the bottom and they want more
 * information"*. docs/plans/261224e-a-button-under-the-summary-to-the-other-length.md.
 */
describe("the button to the other length", () => {
  const button = (): HTMLButtonElement | null => host.querySelector("button.simple-other-length");

  async function mount(which: "owner" | "visitor", search = "?mode=summary"): Promise<void> {
    const { NuqsAdapter } = await import("nuqs/adapters/react");
    history.replaceState(null, "", `/read/a-piece${search}`);
    const inner =
      which === "owner"
        ? createElement(SummaryBand, { slug: "a-piece", article: ARTICLE, onJump: () => {} })
        : createElement(VisitorSummaryBand, {
            slug: "a-piece",
            simple: { levels: artefact().levels },
            thread: undefined,
            article: ARTICLE,
            onJump: () => {},
          });
    await act(async () => root.render(createElement(NuqsAdapter, null, inner)));
    await settle();
  }

  /** nuqs writes the address late: unwaited, it lands in a later test and moves its view. */
  async function addressSays(summary: string | null): Promise<void> {
    await vi.waitFor(() => expect(new URLSearchParams(location.search).get("summary")).toBe(summary));
  }

  it.each(["owner", "visitor"] as const)(
    "goes to Fuller and back, each from its top, and asks the model nothing (%s)",
    async (which) => {
      artefactStatus = 200;
      await mount(which);
      for (const [from, to, words] of [
        ["brief", "Fuller", FULLER_TEXT],
        ["fuller", "Brief", WHAT],
      ] as const) {
        expect(button()?.textContent).toBe(SIMPLE_OTHER_LENGTH[from].label);
        /* After the last paragraph, not above them. */
        const last = [...host.querySelectorAll(".simple-para")].at(-1) as Element;
        expect(last.compareDocumentPosition(button() as Element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        const scroller = host.querySelector(".simple-scroll") as HTMLElement;
        scroller.scrollTop = 400;
        await act(async () => button()?.click());
        await settle();
        expect(chosen()).toBe(to);
        expect(text()).toContain(words);
        expect(scroller.scrollTop, "the new length starts at its top").toBe(0);
        expect(document.activeElement).toBe(host.querySelector(".simple-paras"));
      }
      await addressSays(null);
      expect(posts).toEqual([]);
    },
  );

  it("leaves the top control's own press where the reader was", async () => {
    artefactStatus = 200;
    await mount("owner");
    const scroller = host.querySelector(".simple-scroll") as HTMLElement;
    scroller.scrollTop = 400;
    await pressSegment("Fuller");
    await settle();
    expect(chosen()).toBe("Fuller");
    expect(scroller.scrollTop).toBe(400);
    await addressSays("fuller");
  });

  it("is not there with nothing stored, on the early Brief, or after a failed first write", async () => {
    const onOtherLength = () => {};
    const failed = { message: "It stopped.", retryable: true, retry: null };
    const none = { status: "none", simple: null } as const;
    for (const over of [
      none,
      { ...none, preview: artefact().levels.brief, starting: true },
      { ...none, preview: artefact().levels.brief, failed },
    ]) {
      await act(async () =>
        root.render(
          <SimplePanel access={{ kind: "owner", owner: owner(over) }} level="brief" onJump={() => {}} onOtherLength={onOtherLength} />,
        ),
      );
      expect(button()).toBeNull();
    }
    /* A failed rewrite keeps both stored lengths, so it keeps the button. */
    await act(async () =>
      root.render(
        <SimplePanel access={{ kind: "owner", owner: owner({ failed }) }} level="brief" onJump={() => {}} onOtherLength={onOtherLength} />,
      ),
    );
    expect(button()).not.toBeNull();
  });
});

/* -------------------------------------------------------- Brief first -- */

/**
 * **Brief is shown as soon as it is written, while Fuller is still on its way**
 * (docs/plans/261004f-stop-writing-the-simple-summary-level.md § Stage 2, and
 * GPT Sol's S3 on that stage's plan).
 *
 * The real `SummaryBand`, so the real `useSimple` and `useStepJob`, over the
 * stubbed queue and the stubbed GET. What moves between the cases is what a
 * poll and a read would move: the job list, the completion the engine
 * announces, and when the stored summary's GET lands.
 *
 * **Mutation, watched red on 2026-10-04.** `keptPreview` in
 * src/web/useSimple.ts made to forget the preview when no job is current: the
 * deferred-read, failed-read and failed-job cases go red, and the Fuller case
 * at its failed half; the rest stay green.
 */
describe("Brief, before Fuller is written", () => {
  const NEW_BRIEF = "A newer Brief that has not been stored.";
  const RUNNING_LABEL = "Writing it in plain words";

  /** The job as the poll shows it while `simple` runs, with Brief on its step or not. */
  function writing(id: string, paragraphs: SimpleSummary["levels"]["brief"] | null): Job {
    return {
      id,
      ownerId: "owner" as Job["ownerId"],
      slug: "a-piece",
      status: "running",
      createdAt: "2026-10-04T09:00:00.000Z",
      startedAt: "2026-10-04T09:00:01.000Z",
      steps: [
        {
          name: "simple",
          label: RUNNING_LABEL,
          status: "running",
          startedAt: "2026-10-04T09:00:01.000Z",
          ...(paragraphs ? { preview: { kind: "simple-brief" as const, paragraphs } } : {}),
        },
      ],
    };
  }

  /** The same job once it is over: off the running set, and with no preview on its row. */
  function ended(job: Job, status: "done" | "error", error?: string): Job {
    return {
      ...job,
      status,
      finishedAt: "2026-10-04T09:01:00.000Z",
      ...(error ? { error } : {}),
      steps: job.steps.map(({ preview: _gone, ...step }) => ({
        ...step,
        status,
        ...(error ? { error } : {}),
      })),
    };
  }

  /** A fresh element each time, of the same types: React draws the same band again rather than bailing out. */
  let bandElement: () => ReactElement = () => createElement("div");

  async function ownerBand(view: "brief" | "fuller"): Promise<void> {
    history.replaceState(null, "", `/read/a-piece?mode=summary${view === "fuller" ? "&summary=fuller" : ""}`);
    const { NuqsAdapter } = await import("nuqs/adapters/react");
    bandElement = () =>
      createElement(
        NuqsAdapter,
        null,
        createElement(SummaryBand, { slug: "a-piece", article: ARTICLE, onJump: () => {} }),
      );
    await act(async () => root.render(bandElement()));
    await settle();
  }

  /** What the next poll shows: a new list, and the band drawn again over it. */
  async function showJobs(next: Job[]): Promise<void> {
    jobs = next;
    await act(async () => root.render(bandElement()));
    await settle();
  }

  /** The engine announcing a finished job, which is what makes the hook read again. */
  async function announce(job: Job): Promise<void> {
    await act(async () => finished?.(job));
    await settle();
  }

  const paras = (): string[] => [...host.querySelectorAll(".simple-para .simple-text")].map((p) => p.textContent ?? "");
  const buttons = (): string[] => [...host.querySelectorAll("button")].map((b) => b.textContent?.trim() ?? "");

  it("draws Brief's paragraphs, doors and all, with the progress under them", async () => {
    await ownerBand("brief");
    expect(text()).toContain(SIMPLE_NONE_OWNER);
    await showJobs([writing("job-a", null)]);
    expect(paras(), "nothing to show before Brief is written").toEqual([]);

    await showJobs([writing("job-a", artefact().levels.brief)]);
    expect(paras()).toEqual([WHAT, WHY]);
    expect(
      [...host.querySelectorAll(".simple-para a.block-ref")].map((a) => a.getAttribute("data-block-link")),
    ).toEqual([EARLY, MIDDLE, LATER]);
    expect(text()).toContain(RUNNING_LABEL);
    expect(buttons()).toContain("Stop");
    expect(text()).not.toContain(SIMPLE_NONE_OWNER);
    expect(text(), "the empty state's hint is not drawn over the paragraphs").not.toContain("Brief appears first");
    expect(posts, "showing it spends nothing").toEqual([]);
  });

  it("on Fuller, says Brief is ready and draws none of Brief's text", async () => {
    await ownerBand("fuller");
    await showJobs([writing("job-a", artefact().levels.brief)]);
    expect(text()).toContain(SIMPLE_FULLER_PENDING);
    expect(text()).toContain(RUNNING_LABEL);
    expect(text()).not.toContain(WHAT);
    expect(paras()).toEqual([]);

    /* And when the write fails, it stops saying Fuller is on its way. */
    const failed = ended(writing("job-a", null), "error", "The AI service is busy right now.");
    await showJobs([failed]);
    expect(text()).toContain(SIMPLE_FULLER_NOT_WRITTEN);
    expect(text()).not.toContain(SIMPLE_FULLER_PENDING);
    expect(text()).toContain("The AI service is busy right now.");
    expect(text()).not.toContain(WHAT);
  });

  it("keeps Brief on screen from the job finishing until the stored summary has loaded", async () => {
    await ownerBand("brief");
    const job = writing("job-a", artefact().levels.brief);
    await showJobs([job]);
    expect(paras()).toEqual([WHAT, WHY]);

    /* The job is over and its read has gone out and not come back. */
    let land: () => void = () => {};
    artefactGate = new Promise<void>((resolve) => {
      land = resolve;
    });
    artefactStatus = 200;
    const before = simpleGets().length;
    await showJobs([ended(job, "done")]);
    await announce(ended(job, "done"));
    expect(simpleGets().length, "the completion has to have started a read").toBe(before + 1);
    expect(paras(), "an empty band between the job and the read").toEqual([WHAT, WHY]);
    expect(text()).not.toContain(SIMPLE_NONE_OWNER);

    /* It lands: the stored summary, whose Brief is the same words. */
    await act(async () => land());
    await settle();
    expect(paras()).toEqual([WHAT, WHY]);
    expect(text()).not.toContain(RUNNING_LABEL);
    /* And it is the stored one now: Fuller is there to move to. */
    await pressSegment("Fuller");
    expect(text()).toContain(FULLER_TEXT);
    expect(text()).not.toContain(SIMPLE_FULLER_PENDING);
    expect(posts).toEqual([]);
  });

  it("keeps Brief on screen beside the read error when the completion read fails", async () => {
    await ownerBand("brief");
    const job = writing("job-a", artefact().levels.brief);
    await showJobs([job]);

    artefactFails = true;
    await showJobs([ended(job, "done")]);
    await announce(ended(job, "done"));
    expect(host.querySelector(".read-error"), "the failed read is said").not.toBeNull();
    expect(paras()).toEqual([WHAT, WHY]);
  });

  it("keeps Fuller legible while the completion read is pending, with a read-only retry", async () => {
    await ownerBand("fuller");
    const job = writing("job-a", artefact().levels.brief);
    await showJobs([job]);
    let land = () => {};
    artefactGate = new Promise<void>((resolve) => { land = resolve; });
    artefactStatus = 200;
    await showJobs([ended(job, "done")]);
    await announce(ended(job, "done"));
    expect(text()).toContain("The summary hasn't loaded yet.");
    expect(text()).not.toContain(SIMPLE_FULLER_PENDING);
    expect(buttons()).toContain("Try again");
    expect(buttons()).not.toContain("Write it");
    const before = simpleGets().length;
    await act(async () => host.querySelector<HTMLButtonElement>(".read-error button")?.click());
    expect(posts).toEqual([]);
    await act(async () => land());
    await settle();
    expect(simpleGets().length).toBeGreaterThan(before);
    expect(text()).toContain(FULLER_TEXT);
  });

  it("keeps Brief visible during a retry of a failed completion read", async () => {
    await ownerBand("brief");
    const job = writing("job-a", artefact().levels.brief);
    await showJobs([job]);
    artefactFails = true;
    await showJobs([ended(job, "done")]);
    await announce(ended(job, "done"));
    artefactFails = false;
    let land = () => {};
    artefactGate = new Promise<void>((resolve) => { land = resolve; });
    artefactStatus = 200;
    await act(async () => host.querySelector<HTMLButtonElement>(".read-error button")?.click());
    expect(paras()).toEqual([WHAT, WHY]);
    await act(async () => land());
    await settle();
    expect(paras()).toEqual([WHAT, WHY]);
    expect(posts).toEqual([]);
  });

  it("drops the remembered Brief when the same job is requeued for a new attempt", async () => {
    await ownerBand("brief");
    const job = writing("job-a", artefact().levels.brief);
    await showJobs([job]);
    expect(paras()).toEqual([WHAT, WHY]);
    const queued = { ...writing("job-a", null), status: "queued" as const, requeues: 1 };
    await showJobs([queued]);
    expect(paras()).toEqual([]);
    await showJobs([{ ...writing("job-a", null), requeues: 1 }]);
    expect(paras()).toEqual([]);
  });

  it("keeps Brief when a later step is paused and simple itself is already done", async () => {
    await ownerBand("brief");
    await showJobs([writing("job-a", artefact().levels.brief)]);
    const paused = writing("job-a", null);
    paused.steps[0]!.status = "done";
    paused.status = "queued";
    paused.requeues = 1;
    await showJobs([paused]);
    expect(paras(), "the new attempt will keep the finished simple step").toEqual([WHAT, WHY]);
    await showJobs([{ ...paused, status: "running" }]);
    expect(paras()).toEqual([WHAT, WHY]);
  });

  it("keeps Brief beside the failure when the job fails, and drops it when a retry starts", async () => {
    await ownerBand("brief");
    const job = writing("job-a", artefact().levels.brief);
    await showJobs([job]);

    await showJobs([ended(job, "error", "The AI service is busy right now.")]);
    expect(paras(), "Brief was shown, so it stays").toEqual([WHAT, WHY]);
    expect(text()).toContain("The AI service is busy right now.");
    expect(buttons()).toContain("Retry");

    /* The retry is a new job, and it writes both levels again. */
    const successor = { ...writing("job-b", null), status: "queued" as const };
    retryAnswer = successor;
    const retry = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Retry");
    await act(async () => retry?.click());
    await settle();
    expect(retried).toEqual(["job-a"]);
    await showJobs([successor, ended(job, "error", "The AI service is busy right now.")]);
    expect(paras(), "the failed attempt's Brief under the new attempt").toEqual([]);
    expect(text()).not.toContain(WHAT);

    /* And it does not come back when the successor leaves the list. */
    await showJobs([ended(job, "error", "The AI service is busy right now.")]);
    expect(text()).not.toContain(WHAT);
  });

  it("goes on drawing the stored summary while a forced rewrite carries a newer Brief", async () => {
    artefactStatus = 200;
    await ownerBand("brief");
    expect(paras()).toEqual([WHAT, WHY]);

    await showJobs([writing("job-a", [{ text: NEW_BRIEF, ids: [EARLY] }])]);
    expect(paras(), "the old summary stays until both new levels are stored").toEqual([WHAT, WHY]);
    expect(text()).not.toContain(NEW_BRIEF);
  });

  it("never shows a visitor a preview", async () => {
    jobs = [writing("job-a", [{ text: NEW_BRIEF, ids: [EARLY] }])];
    history.replaceState(null, "", "/read/a-piece?mode=summary");
    const { NuqsAdapter } = await import("nuqs/adapters/react");
    await act(async () => {
      root.render(
        createElement(
          NuqsAdapter,
          null,
          createElement(VisitorSummaryBand, {
            slug: "a-piece",
            simple: undefined,
            thread: undefined,
            article: ARTICLE,
            onJump: () => {},
          }),
        ),
      );
    });
    await settle();
    expect(text()).toContain(SIMPLE_NONE_VISITOR);
    expect(text()).not.toContain(NEW_BRIEF);
    expect(paras()).toEqual([]);
    expect(gets, "a visitor's band reads nothing").toEqual([]);
  });
});
