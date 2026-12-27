// @vitest-environment jsdom
/**
 * Bibliography mode's panel: the five orders, the bar, and the one thing a row
 * must never blur — whether its link is an address the article gave or a
 * search we built. docs/project/bibliography.md, src/web/BibliographyPanel.tsx.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { helpModeReadingWords, helpWords } from "./helpers/help-words.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODE_CATALOG } from "../src/mode-catalog.js";
import type { PublicBibliography } from "../src/public-types.js";
import type { BlockId, Bibliography, CitedWork, InvestigatedPaper, Job } from "../src/types.js";
import type { UseBibliography } from "../src/web/useBibliography.js";
import type { CiteOrder } from "../src/web/params.js";
import { citePassageKey } from "../src/web/rows.js";
import { INFLUENCE_VERSION } from "../src/citation-effective-influence.js";
import { citedByWords } from "../src/registry-work.js";
import { DELAY } from "../src/web/Tooltip.js";
import {
  BLURB_ASK_IN_CHAT,
  BLURB_FOUND_BY_TITLE,
  blurbBasis,
  CITE_LIST_READ_ABSTRACTS,
  CITE_LIST_WEB_NOTES,
} from "../src/citation-blurb-words.js";

const {
  CAPPED_NOTE_OPENING,
  cappedNote,
  CITE_FROM_TEXT_LABEL,
  BIBLIOGRAPHY_NONE,
  CITE_LIST_NOT_READ,
  CITE_DOES_LABEL,
  CITE_PAGE_FOUND,
  CITE_QUOTE_LABEL,
  CITE_VERDICT_LABEL,
  CITE_WHY_LABEL,
  CITATION_BAR_DEFAULT,
  CITED_BY_NOTE,
  CITING_WORDS_MAX,
  BibliographyPanel,
  citedByLine,
  citedByNote,
  INFLUENCE_NOTE,
  INFLUENCE_WEB_NOTE,
  INFLUENCE_UNKNOWN_NOTE,
  barTop,
  barMax,
  barToReveal,
  citingWordsOf,
  quotedCitingWords,
  byLineOf,
  byLineRepeatsTitle,
  shortAuthors,
  canPrioritise,
  citeReadAssessed,
  citeReadNoExtract,
  citeReadNotIdentified,
  citeReadPaper,
  citeReadUnreadable,
  effectiveOrder,
  influenceIsUnknown,
  orderWorks,
  priorityOf,
  publicationYear,
  readNoteOf,
  scoresOf,
  sourceOf,
  verdictText,
  visibleWorks,
} = await import("../src/web/BibliographyPanel.js");

/* Real ids: `ID_PATTERN` rejects `1`, `i`, `l` and `o`. docs/project/block-ids.md. */
const FIRST = "spya-k3m9qt" as BlockId;
const LATER = "spya-p7w2dn" as BlockId;

function work(over: Partial<CitedWork> & Pick<CitedWork, "id" | "title">): CitedWork {
  return {
    key: `work:${over.title}`,
    why: "What the piece uses it for.",
    mentions: [],
    citedAt: [FIRST],
    firstCited: FIRST,
    citedInBody: true,
    url: "https://doi.org/10.1000/xyz",
    linkFrom: "doi",
    ...over,
  };
}

/* In first-cited order, as the artefact stores them. Priorities:
   central 0.80, famous 0.50 — (2·0.3 + 0.9)/3 — passing 0.20, and unknown 0.60:
   its influence is unknown, so it is judged on its relevance alone (plan
   261003m). BARE has no relevance either, and is the one row with no priority;
   it is outside WORKS so the drawn list keeps its four rows. */
const CENTRAL = work({ id: "spya-a2b3c4", title: "Central", relevance: 0.8, influence: 0.8 });
const FAMOUS = work({ id: "spya-d5e6f7", title: "Famous", relevance: 0.3, influence: 0.9 });
const PASSING = work({ id: "spya-g8h9j2", title: "Passing", relevance: 0.2, influence: 0.2 });
const UNKNOWN = work({ id: "spya-k2m3n4", title: "Unknown", relevance: 0.6 });
const BARE = work({ id: "spya-b2r3e5", title: "Bare" });
const WORKS = [CENTRAL, FAMOUS, PASSING, UNKNOWN];

const RUNNING: Job = {
  id: "job-bibliography",
  ownerId: "owner" as Job["ownerId"],
  slug: "a-piece",
  status: "running",
  createdAt: "2026-09-29T00:00:00.000Z",
  startedAt: "2026-09-29T00:00:01.000Z",
  steps: [{ name: "bibliography", label: "Finding the citations", status: "running" }],
};

const titles = (ws: CitedWork[]) => ws.map((w) => w.title);

describe("the prioritised score", () => {
  it("is two parts relevance to one part influence", () => {
    expect(priorityOf(CENTRAL)).toBeCloseTo(0.8);
    expect(priorityOf(FAMOUS)).toBeCloseTo(0.5);
  });

  it("is the relevance alone when the influence is unknown, and nothing without a relevance", () => {
    expect(priorityOf(UNKNOWN)).toBe(0.6);
    expect(priorityOf(work({ id: "spya-z3r4s5", title: "Zero", relevance: 0 })), "zero is a score").toBe(0);
    expect(priorityOf(BARE)).toBeUndefined();
    /* An influence with no relevance is still unscored: the bar is mostly relevance. */
    expect(priorityOf(work({ id: "spya-f3m4s5", title: "Fame only", influence: 0.9 }))).toBeUndefined();
  });

  it("hides what is under the bar, keeps first-cited order, and never hides a work with no relevance", () => {
    const list = [...WORKS, BARE];
    expect(titles(orderWorks(list, "prioritised", 0.4))).toEqual(["Central", "Famous", "Unknown", "Bare"]);
    expect(titles(orderWorks(list, "prioritised", 1))).toEqual(["Bare"]);
    expect(titles(orderWorks(list, "prioritised", 0))).toEqual(titles(list));
  });

  it("thresholds an unknown-influence work on its relevance: 0.2 is hidden at 0.25, and 0.3 shows", () => {
    const low = work({ id: "spya-u3k4n5", title: "Unknown low", relevance: 0.2 });
    const high = work({ id: "spya-u3k4n6", title: "Unknown high", relevance: 0.3 });
    /* Sol's F8, pinned as the intended direction: at relevance 0.3 a work known
       to be minor scores (0.6 + 0.1) / 3 = 0.23 and goes; the unknown one stays. */
    const minor = work({ id: "spya-m3n4r5", title: "Known minor", relevance: 0.3, influence: 0.1 });
    const out = visibleWorks([low, high, minor], CITATION_BAR_DEFAULT);
    expect(titles(out.visible)).toEqual(["Unknown high"]);
    expect(out.hiddenCount).toBe(2);
    expect(out.unscoredCount, "an unknown influence with a relevance IS scored by the bar").toBe(0);
    expect(visibleWorks([low, BARE], 1).unscoredCount).toBe(1);
    /* A list of unknowns can be prioritised at all, which it could not before. */
    expect(canPrioritise([low, high])).toBe(true);
  });

  it("is inclusive at the bar", () => {
    expect(titles(orderWorks([FAMOUS], "prioritised", 0.5))).toEqual(["Famous"]);
  });

  it("falls back to first cited when no position of the bar would hide anything", () => {
    const flat = [work({ id: "spya-q2r3s4", title: "A", relevance: 0.5, influence: 0.5 })];
    expect(canPrioritise(flat)).toBe(false);
    expect(effectiveOrder(flat, "prioritised")).toBe("document");
    expect(effectiveOrder(WORKS, "prioritised")).toBe("prioritised");
    expect(effectiveOrder(WORKS, "relevance")).toBe("relevance");
  });

  it("falls back from a relevance order no row can honour, as the menu that omits it does (Sol F14)", () => {
    const fameOnly = work({ id: "spya-f3m4s6", title: "Fame only", influence: 0.9 });
    expect(effectiveOrder([BARE, fameOnly], "relevance")).toBe("document");
    expect(effectiveOrder([], "relevance")).toBe("document");
    expect(effectiveOrder([BARE, UNKNOWN], "relevance")).toBe("relevance");
  });

  it("falls back from an unavailable influence order, including a saved URL on an all-unknown list", () => {
    const low = { ...UNKNOWN, relevance: 0.1 };
    expect(effectiveOrder([low, BARE, UNKNOWN], "influence")).toBe("document");
    expect(effectiveOrder([CENTRAL, UNKNOWN], "influence")).toBe("influence");
    expect(effectiveOrder([], "influence")).toBe("document");
  });

  it("uses relevance for an all-unknown track, keeps a URL's high bar, and has no useful track for a flat list", () => {
    const low = { ...UNKNOWN, relevance: 0.2 };
    expect(barTop([low, UNKNOWN, BARE])).toBe(0.6);
    expect(barMax([low, UNKNOWN], 0.9)).toBe(0.9);
    expect(barMax([BARE], 0)).toBe(0.01);
    expect(canPrioritise([UNKNOWN, { ...UNKNOWN, relevance: 0.6 }, BARE])).toBe(false);
    expect(effectiveOrder([UNKNOWN, BARE], "prioritised")).toBe("document");
  });
});

describe("the score orders", () => {
  it("qualifies threshold advice by the order where a threshold applies", () => {
    expect(INFLUENCE_UNKNOWN_NOTE).toMatch(/in (?:the )?prioritised order/i);
    expect(INFLUENCE_NOTE).toMatch(/in (?:the )?prioritised order/i);
  });

  it("Help distinguishes new confident scores from older lists and treats absence as no usable score", () => {
    const modes = helpModeReadingWords("sources");
    expect(modes).toMatch(/new lists/i);
    expect(modes).toMatch(/older lists/i);
    expect(modes).toMatch(/relevance was scored/i);
    const faq = helpWords("faq-beyond-the-article");
    expect(faq).toMatch(/no usable.*score/i);
  });

  it("Help says whose count a row's citation count is, what it leaves out, and that it is not influence", () => {
    /* Plan 261005i. The row's own words, so a reader can match the sentence to what they see. */
    const modes = helpModeReadingWords("sources");
    expect(modes).toContain("cited 357 times · Crossref");
    expect(modes).toMatch(/DOI/);
    expect(modes).toMatch(/lower than Google Scholar/);
    expect(modes).toMatch(/no citations recorded/);
    expect(modes).toMatch(/does not change the order/);
    const faq = helpWords("faq-beyond-the-article");
    expect(faq).toMatch(/Crossref/);
  });
  it("sort descending, with a work missing that score last", () => {
    expect(titles(orderWorks([...WORKS, BARE], "relevance"))).toEqual(["Central", "Unknown", "Famous", "Passing", "Bare"]);
    expect(titles(orderWorks(WORKS, "influence"))).toEqual(["Famous", "Central", "Passing", "Unknown"]);
  });

  it("influence: known first, then the unknown by relevance, no relevance last, first cited on a tie", () => {
    const u = (id: string, title: string, relevance?: number) =>
      work({ id, title, ...(relevance === undefined ? {} : { relevance }) });
    const list = [
      u("spya-u4a5b6", "Unknown 0.2", 0.2),
      BARE,
      PASSING,
      u("spya-u4a5b7", "Unknown 0.7 first", 0.7),
      u("spya-u4a5b8", "Unknown 0.9", 0.9),
      FAMOUS,
      u("spya-u4a5b9", "Unknown 0.7 second", 0.7),
    ];
    expect(titles(orderWorks(list, "influence"))).toEqual([
      "Famous",
      "Passing",
      "Unknown 0.9",
      "Unknown 0.7 first",
      "Unknown 0.7 second",
      "Unknown 0.2",
      "Bare",
    ]);
    /* A known influence of 0.2 still comes before an unknown at relevance 0.9:
       the tail is ordered among itself, never mixed into the known. */
  });

  it("break ties in first-cited order", () => {
    const a = work({ id: "spya-t2u3v4", title: "A", relevance: 0.5, influence: 0.5 });
    const b = work({ id: "spya-w2x3y4", title: "B", relevance: 0.5, influence: 0.5 });
    expect(titles(orderWorks([a, b], "relevance"))).toEqual(["A", "B"]);
  });

  it("first cited is the artefact's own order, untouched", () => {
    expect(orderWorks(WORKS, "document")).toEqual(WORKS);
  });
});

/* spya-xpxmjn, Greg, 2026-10-01: "In Citations mode, add a `sort` option for
   publication-date." Oldest first, as Reception's date order is; the year is the
   one the row draws, so the order cannot disagree with the by-line. */
describe("the date order", () => {
  const OLD = work({ id: "spya-b2c3d4", title: "Old", year: "1932" });
  const SUFFIXED = work({ id: "spya-c2d3e4", title: "Suffixed", year: "2017a" });
  const UNDATED = work({ id: "spya-e3f4g5", title: "Undated", year: "n.d." });
  const BLANK = work({ id: "spya-f3g4h5", title: "Blank" });
  const FILLED = work({
    id: "spya-g3h4j5",
    title: "Filled",
    registry: { kind: "found", source: "crossref", title: "Filled", authors: [], year: 1999 },
  });
  const ALSO_2017 = work({ id: "spya-h3j4k5", title: "Also 2017", year: "2017" });
  /* First-cited order, deliberately not the date order. */
  const LIST = [UNDATED, SUFFIXED, BLANK, FILLED, ALSO_2017, OLD];

  it("puts the oldest first, reads the year out of its string, and keeps first-cited order among ties", () => {
    expect(titles(orderWorks(LIST, "date"))).toEqual(["Old", "Filled", "Suffixed", "Also 2017", "Undated", "Blank"]);
  });

  it("dates a work by the registry only where the article gives no year, as the by-line does", () => {
    const disagree = work({
      id: "spya-j3k4m5",
      title: "Disagree",
      year: "2020",
      registry: { kind: "found", source: "crossref", title: "Disagree", authors: [], year: 1900 },
    });
    expect(titles(orderWorks([disagree, OLD], "date"))).toEqual(["Old", "Disagree"]);
  });

  it("reads any four-digit year from 1000 to 9999, the first of a range, and nothing longer", () => {
    const at = (year: string) => publicationYear({ year });
    expect(at("2100")).toBe(2100);
    expect(at("2019–2020")).toBe(2019);
    expect(at("c. 1066")).toBe(1066);
    expect(at("12345")).toBeNull();
    expect(at("0999")).toBeNull();
    expect(at("in press")).toBeNull();
  });

  it("draws the list in that order, presses date, and shows no threshold", async () => {
    const scored = [...LIST, CENTRAL, FAMOUS];
    await draw(owner({ bibliography: artefact(scored) }), null, () => {}, "date");
    const drawn = [...host.querySelectorAll<HTMLElement>("[data-citation-id]")].map((el) => el.dataset.citationId);
    expect(drawn).toEqual(orderWorks(scored, "date").map((w) => w.id));
    expect(drawn[0]).toBe(OLD.id);
    const pressed = [...host.querySelectorAll(".gloss-sort-btn[aria-pressed=true]")].map((b) => b.textContent);
    expect(pressed).toEqual(["date"]);
    expect(host.querySelector(".gloss-gate")).toBeNull();
  });

  it("orders a visitor's rows by the same year, a registry-filled one included", async () => {
    const pub = (id: string, title: string, over: object) => ({
      id,
      title,
      why: "Cited.",
      mentions: [],
      citedAt: [FIRST],
      firstCited: FIRST,
      citedInBody: true,
      url: "https://doi.org/10.1000/x",
      linkFrom: "doi" as const,
      ...over,
    });
    await drawVisitor(
      {
        capped: false,
        citations: [
          pub("spya-v3w4x5", "Late", { year: "2020" }),
          pub("spya-w3x4y5", "Registry", {
            registry: { kind: "found", source: "crossref", title: "Registry", authors: [], year: 1950 },
          }),
          pub("spya-x3y4z5", "Undated", {}),
        ],
      },
      "date",
    );
    const drawn = [...host.querySelectorAll<HTMLElement>("[data-citation-id]")].map((el) => el.dataset.citationId);
    expect(drawn).toEqual(["spya-w3x4y5", "spya-v3w4x5", "spya-x3y4z5"]);
  });

  it("falls back to first cited when no work has a year", () => {
    expect(effectiveOrder([UNDATED, BLANK], "date")).toBe("document");
    expect(effectiveOrder(LIST, "date")).toBe("date");
  });

  it("offers the button only when some work has a year", async () => {
    await draw(owner({ bibliography: artefact([UNDATED, BLANK, CENTRAL]) }));
    const labels = () => [...host.querySelectorAll(".gloss-sort-btn")].map((b) => b.textContent);
    expect(labels(), "the order row is drawn, so its missing button means something").toContain("relevance");
    expect(labels()).not.toContain("date");
    await draw(owner({ bibliography: artefact([UNDATED, OLD]) }));
    expect(labels()).toContain("date");
  });
});

describe("a row's numbers and its source", () => {
  it("draws the two raw scores and never the combination", () => {
    expect(scoresOf(FAMOUS).map((s) => [s.key, s.value])).toEqual([
      ["relevance", 0.3],
      ["influence", 0.9],
    ]);
    expect(scoresOf(UNKNOWN).map((s) => s.key)).toEqual(["relevance"]);
    expect(scoresOf(work({ id: "spya-z2a3b4", title: "None" }))).toEqual([]);
  });

  it("tells an address the article gave from a search we built", () => {
    expect(sourceOf(CENTRAL)).toEqual({
      kind: "address",
      url: "https://doi.org/10.1000/xyz",
      host: "doi.org",
      how: "DOI in the article",
    });
    const searched = work({
      id: "spya-c2d3e4",
      title: "Searched",
      url: "https://scholar.google.com/scholar?q=Searched",
      linkFrom: "search",
    });
    expect(sourceOf(searched).kind).toBe("search");
  });
});

/* ---------------------------------------------------------------- render -- */

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

function artefact(citations: CitedWork[], capped = false): Bibliography {
  return {
    version: "test",
    generator: "test",
    slug: "a-piece",
    sourceHash: "hash",
    citations,
    capped,
    generatedAt: "2026-09-11T09:00:00.000Z",
    elapsedMs: 1,
  };
}

function owner(over: Partial<UseBibliography> = {}): UseBibliography {
  return {
    status: "ready",
    bibliography: artefact(WORKS),
    stale: false,
    outdated: false,
    slug: "a-piece",
    error: null,
    retryRead: async () => {},
    job: null,
    failed: null,
    stalled: false,
    starting: false,
    automatic: false,
    ensure: async () => {},
    regenerate: async () => {},
    cancel: () => {},
    rewriting: false,
    refresh: async () => {},
    findNote: null,
    investigating: null,
    investigateStage: null,
    investigateDraft: null,
    investigateFailed: null,
    investigate: async () => {},
    webNoting: null,
    webNoteStage: null,
    webNoteNone: null,
    webNoteFailed: null,
    findWebNote: async () => {},
    ...over,
  };
}

async function draw(
  o: UseBibliography,
  bar: number | null = null,
  onJump: (id: BlockId, passage?: string) => void = () => {},
  order: CiteOrder = "prioritised",
) {
  await act(async () =>
    root.render(
      createElement(BibliographyPanel, {
        head: null,
        access: { kind: "owner", owner: o },
        order,
        onOrder: () => {},
        bar,
        onBar: () => {},
        onJump,
      }),
    ),
  );
}

async function drawVisitor(citations: PublicBibliography, order: CiteOrder = "prioritised") {
  await act(async () =>
    root.render(
      createElement(BibliographyPanel, {
        head: null,
        access: { kind: "visitor", bibliography: citations },
        order,
        onOrder: () => {},
        bar: null,
        onBar: () => {},
        onJump: () => {},
      }),
    ),
  );
}

/**
 * What the band's (i) says, opened and closed again — `""` when the band has
 * no (i), which is a list still loading or one with nothing in it.
 */
async function aboutText(): Promise<string> {
  const about = host.querySelector<HTMLButtonElement>(".mode-band > .band-about");
  if (!about) return "";
  await act(async () => about.click());
  const text = document.querySelector('[role="tooltip"], [role="dialog"]')?.textContent ?? "";
  await act(async () => about.click());
  return text;
}

function row(id: string): HTMLElement {
  const el = host.querySelector<HTMLElement>(`[data-citation-id="${id}"]`);
  if (!el) throw new Error(`no row ${id}`);
  return el;
}

/* ------------------------------------------------- the Find it hover card --
   Borrowed from tests/referee-tooltips.test.tsx, which borrowed `cardFor` from
   tests/diagram-panel-hover.test.tsx. Kept small here: this file owns one
   control's card, not thirty. */

interface Card {
  head: string;
  headHidden: boolean;
  body: string;
  what: string;
  how: string;
}

/**
 * **Open the card and read it**, then shut it again.
 *
 * Three things here are load-bearing and every one of them was found the hard
 * way next door rather than reasoned out — see the long version in
 * tests/referee-tooltips.test.tsx:
 *
 *  - **the card is portalled to the end of `<body>`**, not into `host`, so it is
 *    looked for in the document; **exactly one** must be open, or a neighbour's
 *    card left up would be read as this control's;
 *  - **opening and closing do not take the same event.** A native `mouseleave`
 *    on the trigger leaves the card up; what closes it is React's synthetic
 *    `onMouseLeave`, synthesised from a *bubbling* `mouseout`. Both are sent, so
 *    this does not depend on which route closes it;
 *  - **two waits to close, not one long one**, because closing is two timers in
 *    series with a React render between them, and inside a single `act` the
 *    queued state update is not applied until the block exits.
 */
async function cardFor(el: Element): Promise<Card> {
  /* A faked clock from the first card to the end of the case (2026-10-04: a
     real second a card, until then); `afterEach` hands it back. */
  vi.useFakeTimers();
  el.dispatchEvent(new MouseEvent("mouseenter"));
  await act(async () => {
    vi.advanceTimersByTime(DELAY.open);
  });
  const cards = document.querySelectorAll('[role="tooltip"], [role="dialog"]');
  expect(cards, "hovering this control opened no card, or more than one").toHaveLength(1);
  const card = cards[0];
  const headElement = card?.querySelector(".tip-soon-head") ?? null;
  const head = headElement?.textContent ?? "";
  const body = (card?.textContent ?? "").slice(head.length);
  /* The two paragraphs separately, not one blob: `ControlTip`'s rule is about
     the relationship between them, and a check that reads them concatenated
     cannot see the failure the rule exists to prevent. */
  const paras = [...(card?.querySelectorAll("p") ?? [])].map((n) =>
    (n.textContent ?? "").replace(/\s+/g, " ").trim(),
  );
  el.dispatchEvent(new MouseEvent("mouseleave"));
  el.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
  for (const _ of [0, 1]) {
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
  }
  expect(
    document.querySelectorAll('[role="tooltip"], [role="dialog"]'),
    "the card did not close, so the next one read here would be this one",
  ).toHaveLength(0);
  return {
    head,
    headHidden: headElement?.getAttribute("aria-hidden") === "true",
    body,
    what: paras[0] ?? "",
    how: paras[1] ?? "",
  };
}

describe("BibliographyPanel", () => {
  it("links the title to the article's address, in a new tab", async () => {
    await draw(owner());
    const a = row(CENTRAL.id).querySelector(".cite-title a");
    expect(a?.getAttribute("href")).toBe("https://doi.org/10.1000/xyz");
    expect(a?.getAttribute("target")).toBe("_blank");
    expect(a?.getAttribute("rel")).toContain("noopener");
    expect(row(CENTRAL.id).textContent).toContain("doi.org · DOI in the article");
  });

  it("draws a search as a search: the title is not a link, and the one link says so", async () => {
    const searched = work({
      id: "spya-e2f3g4",
      title: "Searched",
      relevance: 0.9,
      influence: 0.9,
      url: "https://scholar.google.com/scholar?q=Searched",
      linkFrom: "search",
    });
    await draw(owner({ bibliography: artefact([searched, PASSING]) }));
    const r = row(searched.id);
    expect(r.querySelector(".cite-title a")).toBeNull();
    const links = [...r.querySelectorAll("a[target=_blank]")];
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toContain("search Scholar");
    expect(links[0]?.getAttribute("href")).toBe("https://scholar.google.com/scholar?q=Searched");
  });

  /* GPT Sol F17 (second code review) and SPIDERYARN-READING2-3K pinned the
     copy of the row's *Dig deeper* card: no promised search count, a card and
     not a `title`, what a press costs and keeps. The button went on 2026-10-09
     (plan 261009k), and with it the card; what is pinned now is that no row
     offers it, and that the mode's own description no longer does either. */
  it("offers no Dig deeper on any row, and the mode's description does not promise one (261009k)", async () => {
    const searched = work({
      id: "spya-e2f3g4",
      title: "Searched",
      relevance: 0.9,
      influence: 0.9,
      url: "https://scholar.google.com/scholar?q=Searched",
      linkFrom: "search",
    });
    await draw(owner({ bibliography: artefact([searched, PASSING, { ...CENTRAL, investigation: INVESTIGATION }]) }));
    expect(host.querySelector(".cite-investigate, .cite-inv-again")).toBeNull();
    expect(host.querySelector(".mode-band, .cite-list")?.textContent ?? "").not.toMatch(/Dig deeper|Digging deeper/);
    expect(MODE_CATALOG.sources.how).not.toMatch(/Dig deeper/);
  });

  it("starts the bar at the default, hides what is under it, and says how many", async () => {
    await draw(owner());
    /* 0.25 since 2026-09-15 (docs/plans/260915d-…). PASSING's (2 × 0.2 + 0.2) / 3
       = 0.20 is still under it, which is what the next line needs. */
    expect(CITATION_BAR_DEFAULT).toBe(0.25);
    expect(host.querySelector(`[data-citation-id="${PASSING.id}"]`)).toBeNull();
    expect(host.textContent).toContain("1 citation hidden.");
    /* A row with a relevance is scored by the bar even when its influence is
       unknown, so it no longer carries the "not scored" title; a row with no
       relevance still does. */
    expect(row(UNKNOWN.id).getAttribute("data-tip")).toBeNull();
    await draw(owner({ bibliography: artefact([...WORKS, BARE]) }));
    expect(row(BARE.id).getAttribute("data-tip")).toContain("Not scored");
  });

  it("says `influence unknown` in words where a row has a relevance and no influence", async () => {
    await draw(owner({ bibliography: artefact([...WORKS, BARE]) }));
    const unknown = row(UNKNOWN.id).querySelector(".cite-influence-unknown");
    expect(unknown?.textContent).toBe("influence unknown");
    /* After the relevance bar, on the quiet line; never a bar at zero. */
    const meta = row(UNKNOWN.id).querySelector(".cite-meta")!;
    const bars = meta.querySelector(".score-bars")!;
    expect(bars.querySelectorAll(".score-bar")).toHaveLength(1);
    expect(bars.getAttribute("aria-label")).not.toMatch(/influence/);
    expect(bars.compareDocumentPosition(unknown!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    /* A known influence is a bar and no words; a row with neither score says
       nothing, as before. */
    expect(row(FAMOUS.id).querySelector(".cite-influence-unknown")).toBeNull();
    expect(row(FAMOUS.id).textContent).not.toContain("influence unknown");
    expect(row(BARE.id).querySelector(".cite-influence-unknown")).toBeNull();
    expect(row(BARE.id).querySelector(".score-bars")).toBeNull();
    /* The card says why. It said Dig deeper looks for it on the web from plan
       261003m stage 2 until that button went on 2026-10-09 (plan 261009k), so
       it must not offer it now. */
    const card = await cardFor(unknown!);
    const said = `${card.head} ${card.body}`;
    expect(said).toMatch(/not confident/i);
    expect(said).toMatch(/no usable.*score/i);
    expect(said).not.toMatch(/dig deeper/i);
  });

  it("a visitor's row says it too", async () => {
    const { key: _key, ...shared } = UNKNOWN;
    await drawVisitor({ capped: false, citations: [shared] } as PublicBibliography);
    expect(row(UNKNOWN.id).querySelector(".cite-influence-unknown")?.textContent).toBe("influence unknown");
    /* The owner's sentence, which a visitor never had. */
    const card = await cardFor(row(UNKNOWN.id).querySelector(".cite-influence-unknown")!);
    expect(card.body).toMatch(/no usable.*score/i);
    expect(`${card.head} ${card.body}`).not.toMatch(/dig deeper/i);
  });

  it("an all-unknown list filters and counts on relevance for owners and visitors", async () => {
    const low = { ...UNKNOWN, id: "spya-u3k4n5", relevance: 0.2 };
    const list = [low, UNKNOWN, BARE];
    for (const visitor of [false, true]) {
      if (visitor) await drawVisitor({ capped: false, citations: list } as PublicBibliography);
      else await draw(owner({ bibliography: artefact(list) }));
      const slider = host.querySelector<HTMLInputElement>("#cite-bar")!;
      expect(slider.value).toBe("0.25");
      expect(slider.max).toBe("0.6");
      expect(host.querySelector(".gloss-gate-value")?.textContent).toBe("0.25 · 2 of 3");
      expect(host.querySelector(".gloss-gate-note")?.textContent).toContain("1 citation hidden");
      expect(host.querySelector(`[data-citation-id="${low.id}"]`)).toBeNull();
      expect(row(BARE.id).getAttribute("data-tip")).toContain("Not scored");
    }
  });

  it("a saved influence order with no known scores draws first cited, and presses its offered button", async () => {
    const low = { ...UNKNOWN, id: "spya-u3k4n5", relevance: 0.2 };
    const list = [low, UNKNOWN, BARE];
    for (const visitor of [false, true]) {
      if (visitor) await drawVisitor({ capped: false, citations: list } as PublicBibliography, "influence");
      else await draw(owner({ bibliography: artefact(list) }), null, undefined, "influence");
      expect([...host.querySelectorAll(".cite-item")].map((r) => r.getAttribute("data-citation-id"))).toEqual(list.map((w) => w.id));
      expect(host.querySelector('.gloss-sort-btn[aria-pressed="true"]')?.textContent).toBe("first cited");
      expect(host.querySelector("#cite-bar")).toBeNull();
    }
  });

  it("does not invent why an old or rejected score is absent, and qualifies threshold advice outside prioritised", async () => {
    await draw(owner({ bibliography: { ...artefact([UNKNOWN, CENTRAL]), version: "citations/5" } }), null, undefined, "document");
    const card = await cardFor(row(UNKNOWN.id).querySelector(".cite-influence-unknown")!);
    expect(card.body).toMatch(/no usable.*score/i);
    expect(card.body).not.toMatch(/The model was not confident|so it gave no score/);
    expect(card.body).toMatch(/in (?:the )?prioritised order/i);
  });

  it("opens an unknown-influence explanation on touch, including an iPad's mouse click, and dismisses on scroll", async () => {
    await draw(owner({ bibliography: artefact([UNKNOWN]) }));
    const label = row(UNKNOWN.id).querySelector(".cite-influence-unknown")!;
    await press(label, "touch", "mouse");
    expect(document.querySelector('[role="tooltip"]')?.textContent).toMatch(/no usable.*score/i);
    await act(async () => document.dispatchEvent(new Event("scroll")));
    for (const _ of [0, 1]) await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });

  it("draws the raw scores on a row, and not the number it was barred on", async () => {
    await draw(owner());
    /* Drawn as bars (src/web/ScoreBars.tsx), the numbers in the label a screen
       reader reads and in the tooltip — as the Glossary and Quotes rows are. */
    const bars = row(FAMOUS.id).querySelector('[role="img"].score-bars');
    const spoken = bars?.getAttribute("aria-label") ?? "";
    expect(spoken).toContain("relevance to this piece 30 out of 100");
    expect(spoken).toContain("90 out of 100");
    /* (2 × 0.3 + 0.9) / 3 = 0.50 is what the bar gates on; it is never shown. */
    expect(spoken).not.toContain("50 out of 100");
    expect(row(FAMOUS.id).textContent ?? "").not.toContain("rel·");
  });

  it("offers no re-run under a fresh or outdated list — only a stale one asks again", async () => {
    /* The costly press stays out of the ordinary foot: Greg took the same
       button out of the Glossary and Quotes. The stale banner still carries it;
       an outdated list (older prompt, same article) is not announced — Greg,
       2026-09-29 (SPIDERYARN-READING2-55), plan 260929c. */
    await draw(owner());
    expect(host.textContent).not.toContain("Find them again");
    await draw(owner({ outdated: true }));
    expect(host.querySelector(".gloss-stale")).toBeNull();
    expect(host.textContent).not.toContain("older version of the prompt");
    expect(host.textContent).not.toContain("Find them again");
    await draw(owner({ stale: true }));
    expect(host.textContent).toContain("Find them again");
  });

  it("offers a forced foot run after a refused start on a current list", async () => {
    const regenerate = vi.fn(async () => {});
    await draw(owner({
      regenerate,
      failed: { message: "Couldn't start the job.", retryable: true, retry: null },
    }));
    const again = host.querySelector<HTMLButtonElement>(".cite-foot button");
    expect(again?.textContent).toContain("Find them again");
    expect(again?.disabled).toBe(false);
    await act(async () => again?.click());
    expect(regenerate).toHaveBeenCalledOnce();
  });

  it("shows a Metadata-started job and failure on an outdated list without adding a second foot", async () => {
    await draw(owner({ outdated: true, job: RUNNING }));
    expect(host.querySelectorAll(":scope > aside > .cite-foot")).toHaveLength(1);
    expect(host.querySelector(".cite-foot")?.textContent).toContain("Stop");

    await draw(
      owner({
        outdated: true,
        failed: { message: "The citations could not be found.", retryable: false, retry: null },
      }),
    );
    expect(host.querySelectorAll(":scope > aside > .cite-foot")).toHaveLength(1);
    expect(host.querySelector(".cite-foot")?.textContent).toContain(
      "The citations could not be found.",
    );
  });

  it("says the list was capped only when the model said so", async () => {
    /* Both notes are behind the (i) since plan 261001l (`spya-nca765`), in
       the band's corner since 261001m, so what is read is the card it opens. */
    const card = async () => {
      const about = host.querySelector<HTMLButtonElement>(".mode-band > .band-about");
      expect(about, "no (i) to open").not.toBeNull();
      await act(async () => about?.click());
      const text = document.querySelector('[role="tooltip"], [role="dialog"]')?.textContent ?? "";
      await act(async () => about?.click());
      return text;
    };
    await draw(owner());
    let text = await card();
    expect(text).not.toContain(CAPPED_NOTE_OPENING);
    expect(text).toContain(INFLUENCE_NOTE);
    /* The owner's (i) says what a kept web estimate is (plan 261003m stage 2),
       and since 261009k offers no Dig deeper to make one. */
    expect(text).toContain(INFLUENCE_WEB_NOTE);
    expect(INFLUENCE_WEB_NOTE).toMatch(/an AI estimate/);
    expect(INFLUENCE_WEB_NOTE).not.toMatch(/dig deeper/i);
    expect(INFLUENCE_NOTE).not.toMatch(/dig deeper/i);
    await draw(owner({ bibliography: artefact(WORKS, true) }));
    text = await card();
    /* Four rows, not 80: the note counts what the list holds (plan 261027b). */
    expect(text).toContain(cappedNote(WORKS.length, 0));
    /* Neither the cap nor the rule: a stored list may be `citations/7`'s 80
       by relevance or `citations/8`'s 300 in order (plan 261101c). */
    expect(cappedNote(WORKS.length, 0)).toBe(
      `This piece cites more works than this list holds. The model that made it listed ${WORKS.length} works.`,
    );
  });

  /* Plan 261027b (feedback spya-ez2vus): a capped list that code also filled
     from the text holds more than 80, so "these are the 80" would be false. */
  it("says how many code added when a capped list was also filled from the text", async () => {
    const fromText = work({ id: "spya-t0t0t0", title: "Levine (2021)", listedBy: "text" });
    delete (fromText as { why?: string }).why;
    delete (fromText as { relevance?: number }).relevance;
    delete (fromText as { influence?: number }).influence;
    await draw(owner({ bibliography: artefact([...WORKS, fromText], true) }));
    const about = host.querySelector<HTMLButtonElement>(".mode-band > .band-about");
    await act(async () => about?.click());
    const text = document.querySelector('[role="tooltip"], [role="dialog"]')?.textContent ?? "";
    await act(async () => about?.click());
    expect(text).toContain(`The model that made it listed ${WORKS.length} works;`);
    expect(cappedNote(WORKS.length, 1)).toBe(
      `This piece cites more works than this list holds. The model that made it listed ${WORKS.length} works; 1 more, found in the article's text, is listed by name only.`,
    );
    const fromTextRow = [...host.querySelectorAll(".cite-item")].find((r) => r.textContent?.includes("Levine (2021)"));
    expect(fromTextRow?.querySelector(".cite-from-text")?.textContent).toBe(CITE_FROM_TEXT_LABEL);
  });

  /* Synesthesia's list said `capped: true` over 44 rows: "these are the 80"
     was false before any row came from the text (plan 261027b, code review). */
  it("says how many the model listed when it said capped, whatever the cap was", () => {
    expect(cappedNote(44, 0)).toBe("This piece cites more works than this list holds. The model that made it listed 44 works.");
    expect(cappedNote(1, 0)).toBe("This piece cites more works than this list holds. The model that made it listed 1 work.");
    for (const note of [cappedNote(80, 0), cappedNote(300, 2)]) expect(note).not.toMatch(/more than \d+|leans on most/);
  });

  it("treats a piece that cites nothing as an answer, with no retry", async () => {
    await draw(owner({ bibliography: artefact([]) }));
    expect(host.textContent).toContain(BIBLIOGRAPHY_NONE);
    expect(host.textContent).not.toContain("Find them again");
    expect(host.textContent).not.toContain(INFLUENCE_NOTE);
  });

  it("offers to find them when nobody has", async () => {
    await draw(owner({ status: "none", bibliography: null }));
    expect(host.textContent).toContain("Find the citations");
    expect(host.querySelector(".gloss-sort")).toBeNull();
  });

  it("jumps to where a work is first cited, or says it is only in the references", async () => {
    const listed = work({
      id: "spya-h2j3k4",
      title: "Listed",
      relevance: 0.9,
      influence: 0.9,
      firstCited: LATER,
      citedAt: [],
      citedInBody: false,
    });
    await draw(owner({ bibliography: artefact([CENTRAL, listed]) }));
    expect(row(CENTRAL.id).querySelector(".cite-first")?.textContent).toContain("first cited");
    expect(row(CENTRAL.id).querySelector(".block-ref")?.textContent).toBe("k3m9qt");
    expect(row(listed.id).querySelector(".cite-first")?.textContent).toContain("only in the references");
  });

  /* SPIDERYARN-READING2-6J: one paragraph can cite three works, so the row
     names the words it is cited with, and the jump carries the key that lands
     the flash on that work's mark rather than the paragraph (plan 260930i). */
  it("names the citing words and jumps to that work's mark, not the paragraph", async () => {
    const cited = work({
      id: "spya-t2v3w4",
      title: "Shared memories",
      relevance: 0.9,
      influence: 0.9,
      mentions: [{ blockId: FIRST, quote: "TV episodes [8]", start: 40 }],
    });
    const jumps: [BlockId, string | undefined][] = [];
    await draw(owner({ bibliography: artefact([cited]) }), null, (id, passage) => jumps.push([id, passage]));
    const link = row(cited.id).querySelector<HTMLAnchorElement>(".cite-first .block-ref");
    expect(link?.textContent).toBe("“TV episodes [8]”");
    await act(async () => link?.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })));
    expect(jumps).toEqual([[FIRST, citePassageKey(cited.id)]]);
  });

  it("keeps the block id when no citing words are in that block", async () => {
    const viaNote = work({
      id: "spya-x2y3z4",
      title: "Via a note",
      relevance: 0.9,
      influence: 0.9,
      mentions: [{ blockId: LATER, quote: "a footnote's words", start: 0 }],
    });
    const jumps: [BlockId, string | undefined][] = [];
    await draw(owner({ bibliography: artefact([viaNote]) }), null, (id, passage) => jumps.push([id, passage]));
    const link = row(viaNote.id).querySelector<HTMLAnchorElement>(".cite-first .block-ref");
    expect(link?.textContent).toBe("k3m9qt");
    await act(async () => link?.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 })));
    expect(jumps).toEqual([[FIRST, undefined]]);
  });
});

/* SPIDERYARN-READING2-7W: "If they're the same, don't show the bottom line" —
   an author–year label as the title, and the by-line saying it again.
   docs/plans/261001m-citations-duplicate-by-line-and-a-flash-you-can-see.md. */
describe("a by-line that repeats the title", () => {
  it("is the same words, whatever the punctuation", () => {
    expect(byLineRepeatsTitle("Bartlett (1932)", "Bartlett · 1932")).toBe(true);
    expect(byLineRepeatsTitle("Santoro et al 2016", "Santoro et al. · 2016")).toBe(true);
    expect(byLineRepeatsTitle("Smith & Jones (2001)", "Smith and Jones · 2001")).toBe(true);
    expect(byLineRepeatsTitle("Gödel (1931)", "Godel · 1931")).toBe(true);
  });

  it("is different when any word differs, and never matches an empty line", () => {
    expect(byLineRepeatsTitle("Bartlett (1932)", "Bartlett · 1933")).toBe(false);
    expect(byLineRepeatsTitle("Remembering (1932)", "Bartlett · 1932")).toBe(false);
    expect(byLineRepeatsTitle("Bartlett (1932) Remembering", "Bartlett · 1932")).toBe(false);
    /* One author is not two: hyphens, apostrophes and name commas stay (Sol). */
    expect(byLineRepeatsTitle("Smith-Jones (2001)", "Smith, Jones · 2001")).toBe(false);
    expect(byLineRepeatsTitle("O’Neil (2001)", "O, Neil · 2001")).toBe(false);
    expect(byLineRepeatsTitle("Bartlett, 1932", "Bartlett · 1932")).toBe(true);
    expect(byLineRepeatsTitle("Bartlett (1932)", "")).toBe(false);
    expect(byLineRepeatsTitle("", "")).toBe(false);
  });

  it("is not drawn under a label title, and its card opens from the title instead", async () => {
    const entry = "Bartlett, F. C. (1932). Remembering: A study in experimental and social psychology. CUP.";
    const label = work({ id: "spya-b2a3r4", title: "Bartlett (1932)", authors: "Bartlett", year: "1932", entry, relevance: 0.9, influence: 0.9 });
    const titled = work({ id: "spya-t2i3t4", title: "Remembering", authors: "Bartlett", year: "1932", relevance: 0.9, influence: 0.9 });
    await draw(owner({ bibliography: artefact([label, titled]) }));
    expect(row(label.id).querySelector(".cite-by")).toBeNull();
    expect(row(titled.id).querySelector(".cite-by")?.textContent).toBe("Bartlett · 1932");
    /* The entry is where an author–year work's real title lives: kept. */
    const title = row(label.id).querySelector(".cite-title") as Element;
    const link = title.querySelector("a") as HTMLAnchorElement;
    expect(link.getAttribute("data-tip")).toBeNull();
    const card = await cardFor(link);
    expect(card.what).toBe(entry);
    expect(card.body).toContain("opens doi.org in a new tab");
    expect(card.headHidden, "the visual author–year repeat is not spoken too").toBe(true);
    /* Opening by hover or focus makes Tooltip attach its description. The
       title/by-line must not then be spoken twice, and neither may the entry
       come from a second hidden copy beside the link. `textContent` alone
       cannot check that because the visually drawn duplicate stays in the DOM. */
    link.dispatchEvent(new MouseEvent("mouseenter"));
    await act(async () => {
      vi.advanceTimersByTime(DELAY.open);
    });
    const accessibleText = (el: Element): string => {
      const copy = el.cloneNode(true) as Element;
      for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
      return copy.textContent ?? "";
    };
    const descriptions = (link.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null)
      .map(accessibleText)
      .join(" ");
    expect(descriptions.match(new RegExp(entry.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))).toHaveLength(1);
    expect(descriptions).not.toContain("Bartlett · 1932");
    expect(descriptions).toContain("opens doi.org in a new tab");
    link.dispatchEvent(new MouseEvent("mouseleave"));
    link.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
    for (const _ of [0, 1]) {
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
    }
    /* A titled row's link keeps its native title and has no card. */
    expect(row(titled.id).querySelector(".cite-title a")?.getAttribute("data-tip")).toContain("opens doi.org");
  });

  it("folds cleanly with no card, but keeps a registry-filled line visible", async () => {
    const plain = work({
      id: "spya-p2l3a4",
      title: "Bartlett (1932)",
      authors: "Bartlett",
      year: "1932",
      relevance: 0.9,
      influence: 0.9,
    });
    const filled = work({
      id: "spya-f2l3d4",
      title: "Bartlett (1932)",
      registry: {
        kind: "found",
        source: "crossref",
        title: "Remembering",
        authors: [{ family: "Bartlett" }],
        year: 1932,
      },
      relevance: 0.9,
      influence: 0.9,
    });
    const shortened = work({
      id: "spya-s2h3r4",
      title: "Porter et al. (2019)",
      authors: "Porter, Vollrath, Shao",
      year: "2019",
      relevance: 0.9,
      influence: 0.9,
    });
    await draw(owner({ bibliography: artefact([plain, filled, shortened]) }));
    expect(row(plain.id).querySelector(".cite-by")).toBeNull();
    expect(row(plain.id).querySelector(".cite-title a")?.getAttribute("data-tip")).toContain("opens doi.org");
    expect(row(filled.id).querySelector(".cite-by")?.textContent).toContain("from Crossref");
    expect(row(shortened.id).querySelector(".cite-by")).toBeNull();
    const shortenedCard = await cardFor(row(shortened.id).querySelector(".cite-title a") as Element);
    expect(shortenedCard.head).toBe("Porter, Vollrath, Shao · 2019");
    expect(shortenedCard.headHidden, "the full author list remains available to a screen reader").toBe(false);
  });

  it("on a finger, the first tap on the title shows the card and the second follows the link", async () => {
    const entry = "Bartlett, F. C. (1932). Remembering. CUP.";
    const label = work({ id: "spya-b2a3r5", title: "Bartlett (1932)", authors: "Bartlett", year: "1932", entry, relevance: 0.9, influence: 0.9 });
    await draw(owner({ bibliography: artefact([label]) }));
    const link = row(label.id).querySelector(".cite-title a") as HTMLAnchorElement;
    const tap = async () => {
      await act(async () => {
        fire(link, "pointerdown", "touch");
        fire(link, "pointerup", "touch");
      });
      const click = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 });
      /* iOS 18.2+ reports a finger's click as `mouse`; the pointerdown is the
         trustworthy half (touch.md, WebKit 282988). */
      Object.defineProperty(click, "pointerType", { value: "mouse" });
      await act(async () => {
        link.dispatchEvent(click);
      });
      return click.defaultPrevented;
    };
    expect(await tap(), "the first tap opens the card, not the link").toBe(true);
    expect(document.querySelector('[role="tooltip"], [role="dialog"]')?.textContent).toContain("Tap again to open the link.");
    expect(await tap(), "the second tap follows the link").toBe(false);
  });

  it("does not swallow keyboard, ctrl-click, or middle-click activation", async () => {
    const label = work({
      id: "spya-a2c3t4",
      title: "Bartlett (1932)",
      authors: "Bartlett",
      year: "1932",
      entry: "Bartlett, F. C. (1932). Remembering. CUP.",
      relevance: 0.9,
      influence: 0.9,
    });
    await draw(owner({ bibliography: artefact([label]) }));
    const link = row(label.id).querySelector(".cite-title a") as HTMLAnchorElement;

    const keyboard = new MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 });
    await act(async () => link.dispatchEvent(keyboard));
    expect(keyboard.defaultPrevented, "Enter follows the link on its first activation").toBe(false);

    await act(async () => fire(link, "pointerdown", "mouse"));
    const modified = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      detail: 1,
      ctrlKey: true,
    });
    await act(async () => link.dispatchEvent(modified));
    expect(modified.defaultPrevented, "ctrl-click keeps the browser's new-tab behaviour").toBe(false);

    const middle = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1, detail: 1 });
    await act(async () => link.dispatchEvent(middle));
    expect(middle.defaultPrevented, "middle-click keeps the browser's new-tab behaviour").toBe(false);
  });
});

/* SPIDERYARN-READING2-6K: authors "even if in somewhat truncated form, and
   also the date", and the entry — journal, conference — behind the by-line. */
describe("the by-line", () => {
  it("keeps two names as given and shortens more to the first and et al.", () => {
    expect(shortAuthors("Tulving")).toBe("Tulving");
    expect(shortAuthors("Ben-Yakov and Henson")).toBe("Ben-Yakov and Henson");
    expect(shortAuthors("Porter, Vollrath, Shao")).toBe("Porter et al.");
    expect(shortAuthors("Chen et al.")).toBe("Chen et al.");
    expect(shortAuthors("Chen, Leong et al")).toBe("Chen et al.");
    expect(byLineOf({ authors: "Porter, Vollrath, Shao", year: "2019" })).toBe("Porter et al. · 2019");
    expect(byLineOf({ year: "2019" })).toBe("2019");
    expect(byLineOf({})).toBe("");
  });

  it("draws the short form on the row, and the entry for a screen reader", async () => {
    const entry = "8. Chen, J. et al. (2017) Shared memories reveal shared structure in neural activity across individuals. Nat. Neurosci. 20, 115–125";
    const listed = work({
      id: "spya-e2n3t4",
      title: "Shared memories reveal shared structure in neural activity across individuals",
      authors: "Chen et al.",
      year: "2017",
      entry,
      relevance: 0.9,
      influence: 0.9,
    });
    const bare = work({ id: "spya-b2r3e4", title: "Bare", authors: "Tulving", year: "1983", relevance: 0.9, influence: 0.9 });
    await draw(owner({ bibliography: artefact([listed, bare]) }));
    const by = row(listed.id).querySelector(".cite-by");
    expect(by?.classList.contains("cite-by-more")).toBe(true);
    expect(by?.textContent).toBe(`Chen et al. · 2017 — ${entry}`);
    expect(by?.querySelector(".sr-only")?.textContent).toBe(` — ${entry}`);
    const card = await cardFor(by as Element);
    expect(card.head).toBe("Chen et al. · 2017");
    expect(card.what).toBe(entry);
    expect(card.how).toContain("article's own reference list");
    /* Nothing shortened and no entry: no card, no affordance promising one. */
    const plain = row(bare.id).querySelector(".cite-by");
    expect(plain?.textContent).toBe("Tulving · 1983");
    expect(plain?.classList.contains("cite-by-more")).toBe(false);
  });

  it("draws an entry from a visitor's public citation row", async () => {
    const id = "spya-v2e3n4";
    const entry = "Chen, J. et al. (2017) Shared memories. Nat. Neurosci. 20, 115–125";
    await drawVisitor({
      capped: false,
      citations: [
        {
          id,
          title: "Shared memories",
          authors: "Chen et al.",
          year: "2017",
          why: "Cited for the method.",
          entry,
          mentions: [],
          citedAt: [FIRST],
          firstCited: FIRST,
          citedInBody: true,
          url: "https://doi.org/10.1000/shared",
          linkFrom: "doi",
        },
      ],
    });

    const by = row(id).querySelector(".cite-by");
    expect(by?.textContent).toBe(`Chen et al. · 2017 — ${entry}`);
    expect((await cardFor(by as Element)).what).toBe(entry);
  });

  it("keeps the full author list in the accessibility tree when the visible by-line is shortened", async () => {
    const listed = work({
      id: "spya-f2u3l4",
      title: "Many authors",
      authors: "Porter, Vollrath, Shao",
      year: "2019",
      relevance: 0.9,
      influence: 0.9,
    });
    await draw(owner({ bibliography: artefact([listed]) }));
    const by = row(listed.id).querySelector(".cite-by");
    expect(by?.querySelector(".sr-only")?.textContent).toContain("Porter, Vollrath, Shao");
  });
});

describe("quotedCitingWords", () => {
  it("quotes the words once, even when they are a quoted title already", () => {
    expect(quotedCitingWords("TV episodes [8]")).toBe("“TV episodes [8]”");
    expect(quotedCitingWords("“Scaling Hypothesis Revisited”")).toBe("“Scaling Hypothesis Revisited”");
  });
});

describe("citingWordsOf", () => {
  it("keeps a short quote whole", () => {
    expect(citingWordsOf("TV episodes [8]")).toBe("TV episodes [8]");
  });
  it("keeps the end of a long quote that ends in its marker", () => {
    const q =
      "simple neural network models to explore how interactions between memory systems can support adaptive behavior (e.g., [16,17])";
    const out = citingWordsOf(q);
    expect(out.startsWith("…")).toBe(true);
    expect(out.endsWith("(e.g., [16,17])")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(CITING_WORDS_MAX + 1);
  });
  it("keeps the start of a long quote that does not", () => {
    const q = "Tulving (1983) argued that episodic memory is a system distinct from semantic memory in its own right";
    const out = citingWordsOf(q);
    expect(out.startsWith("Tulving (1983)")).toBe(true);
    expect(out.endsWith("…")).toBe(true);
  });
});

/* ------------------------------------------ what we have and have not read --
   Plan 260929g stage 1. Greg, 2026-09-29: *"be really careful to be clear
   about whether you could get the actual paper, so that we can be sure you're
   not hallucinating"*. `why` is the article's use of the work, never a summary
   of the work. The band says once, above the list, that we have read none of
   the works (Greg, 2026-10-10, spya-rbp55k: *"over and over and over again.
   It doesn't really add much"*, plan 261011c); a row says something only when
   it differs — a page Find it matched, which is still not a page we checked
   is the paper (260929g's R-1), a lookup's extract, the paper read. Asserted
   on the element, not on the row's whole text, which a tooltip's words could
   satisfy. */

/** A row *Find it* upgraded: a result whose title matched, attached at read time. */
const FOUND = work({
  id: "spya-f2g3h4",
  title: "Found",
  relevance: 0.9,
  influence: 0.9,
  url: "https://arxiv.org/abs/2001.08361",
  linkFrom: "web",
  found: {
    title: "Found — a page",
    host: "arxiv.org",
    searches: 1,
    model: "test",
    at: "2026-09-29T09:00:00.000Z",
  },
});

describe("what a row says we have read", () => {
  it("says once, in the band's (i), that we have not read the works, and nothing on a row nobody looked up", async () => {
    await draw(owner());
    const r = row(CENTRAL.id);
    expect(r.querySelector(".cite-read")).toBeNull();
    expect(CITE_LIST_NOT_READ).toMatch(/read none/i);
    /* Not in the band any more: above the list until 2026-10-17, and then
       into the (i) for the room (Greg, spya-m53cdk, plan 261017h). */
    expect(host.textContent).not.toContain(CITE_LIST_NOT_READ);
    const about = await aboutText();
    /* Once, and first of what the panel adds after the mode's own words:
       before the notes about the scores. */
    expect(about.split(CITE_LIST_NOT_READ)).toHaveLength(2);
    expect(about.indexOf(CITE_LIST_NOT_READ)).toBeLessThan(about.indexOf(INFLUENCE_NOTE));
    /* And nothing the model wrote about the work: `why` is a paraphrase of
       the citing paragraph, and on a row nothing has checked it reads as what
       the paper says (Greg, spya-zmdb7y, plan 261003j). */
    expect(r.querySelector(".cite-why")).toBeNull();
    expect(r.textContent).not.toContain(CENTRAL.why);
    expect(CITE_WHY_LABEL).toMatch(/article/);
  });

  it("omits the list-wide default when no visible row needs it", async () => {
    /* A saved threshold can sit above every scored work. There is then no row
       for the sentence to qualify. */
    await draw(owner(), 1);
    expect(host.querySelectorAll(".cite-item")).toHaveLength(0);
    let about = await aboutText();
    expect(about, "the (i) is there").toContain(INFLUENCE_NOTE);
    expect(about).not.toContain(CITE_LIST_NOT_READ);

    /* Nor does it add a vacuous default to a list whose every row has its own,
       more specific line. */
    await draw(owner({ bibliography: artefact([FOUND]) }), null, undefined, "document");
    expect(row(FOUND.id).querySelector(".cite-read")?.textContent).toBe(CITE_PAGE_FOUND);
    about = await aboutText();
    expect(about, "the (i) is there").toContain(INFLUENCE_NOTE);
    expect(about).not.toContain(CITE_LIST_NOT_READ);
  });

  it("draws the default for a stale ready list, but not while loading or for an empty answer", async () => {
    await draw(owner({ stale: true }));
    expect(await aboutText()).toContain(CITE_LIST_NOT_READ);

    await draw(owner({ status: "loading" }));
    expect(await aboutText()).not.toContain(CITE_LIST_NOT_READ);
    expect(host.textContent).not.toContain(CITE_LIST_NOT_READ);

    await draw(owner({ bibliography: artefact([]) }));
    expect(await aboutText()).not.toContain(CITE_LIST_NOT_READ);
    expect(host.textContent).not.toContain(CITE_LIST_NOT_READ);
  });

  it("shows why, labelled as the article's, once something was checked against it", async () => {
    /* The verdict says "supports what the article uses it for", and a kept
       Dig deeper answer opens "Does it back the claim?": each needs the claim
       beside it. */
    const dug = work({ id: "spya-d2g3h4", title: "Dug", why: "The distinct claim checked by Dig deeper.", relevance: 0.9, influence: 0.9, investigation: INVESTIGATION });
    await draw(owner({ bibliography: artefact([LOOKED, dug, CENTRAL]) }));
    for (const w of [LOOKED, dug]) {
      const why = row(w.id).querySelector(".cite-why");
      expect(why?.querySelector(".cite-why-label")?.textContent).toContain(CITE_WHY_LABEL);
      expect(why?.textContent).toContain(w.why);
    }
    expect(row(CENTRAL.id).querySelector(".cite-why")).toBeNull();
  });

  it("does not reveal why, or draw anything live, for a run the hook still reports (261009k)", async () => {
    /* Nothing on a row starts a dig since 2026-10-09; the hook's state is the
       server half's, left in place (plan 261009k, D5). A row draws only what
       is kept. */
    await draw(owner({
      bibliography: artefact([CENTRAL, FAMOUS]),
      investigating: FAMOUS.id,
      investigateStage: "searching",
      investigateDraft: { id: CENTRAL.id, text: "discarded answer" },
      investigateFailed: { id: CENTRAL.id, message: "It stopped.", previousAt: null, previousLookupAt: null, lookupKept: false },
      findNote: { id: CENTRAL.id, kind: "no-match", message: "No page the search found was clearly this work's own." },
    }));
    for (const id of [CENTRAL.id, FAMOUS.id]) {
      expect(row(id).querySelector(".cite-inv, .cite-inv-wait, .cite-inv-error, .cite-inv-draft, .cite-find-note")).toBeNull();
      expect(row(id).querySelector(".cite-why")).toBeNull();
    }
  });

  it("says only that a page matching the title was found, never that it is the paper", async () => {
    await draw(owner({ bibliography: artefact([FOUND, CENTRAL]) }));
    const said = row(FOUND.id).querySelector(".cite-read")?.textContent ?? "";
    expect(said).toBe(CITE_PAGE_FOUND);
    expect(said).toMatch(/not read/i);
    expect(said).toMatch(/title/i);
    expect(said).not.toMatch(/verif|confirm|from the (paper|work)|is the (paper|work)/i);
    /* The other rows say nothing; the band said it once. */
    expect(row(CENTRAL.id).querySelector(".cite-read")).toBeNull();
  });

  it("is one function over linkFrom, so the band and the hover card say the same", () => {
    expect(readNoteOf(FOUND)).toBe(CITE_PAGE_FOUND);
    for (const linkFrom of ["doi", "arxiv", "article", "search"] as const) {
      expect(readNoteOf({ linkFrom })).toBeNull();
    }
  });

  it("says it to a visitor too, whose list never carries a Find it result", async () => {
    await act(async () =>
      root.render(
        createElement(BibliographyPanel, {
          head: null,
          access: {
            kind: "visitor",
            bibliography: {
              capped: false,
              citations: [
                {
                  id: "spya-v2w3x4",
                  title: "Public",
                  why: "What the piece uses it for.",
                  mentions: [],
                  citedAt: [FIRST],
                  firstCited: FIRST,
                  citedInBody: true,
                  url: "https://doi.org/10.1000/xyz",
                  linkFrom: "doi",
                },
              ],
            },
          },
          order: "document",
          onOrder: () => {},
          bar: null,
          onBar: () => {},
          onJump: () => {},
        }),
      ),
    );
    expect(row("spya-v2w3x4").querySelector(".cite-read")).toBeNull();
    expect(await aboutText()).toContain(CITE_LIST_NOT_READ);
    expect(row("spya-v2w3x4").querySelector(".cite-find")).toBeNull();
  });

});

/* ---------------------------------------------------- after Look it up --
   Plan 260929g stage 2. A lookup reads one search result's extract — never the
   work — so every state's line says what was read and from where, the verdict
   is labelled as the AI's reading of that extract, each quote is labelled as
   the extract's, and no wording ever says the work does not support the
   claim. Asserted on the elements, not the row's text, which the sr-only
   tooltip spans also feed. */

const LOOKUP_BASE = {
  host: "arxiv.org",
  searches: 1,
  model: "test",
  at: "2026-09-29T09:00:00.000Z",
  contextHash: "ctx",
  evidenceHash: "ev",
};

const SUPPORT_QUOTE = "we find that loss scales as a power law with model size";
const DOES_QUOTE = "we study empirical scaling laws for language model performance";

const ASSESSED: NonNullable<CitedWork["lookup"]> = {
  ...LOOKUP_BASE,
  state: "assessed",
  excerptWords: 310,
  verdict: { support: "supports", quote: SUPPORT_QUOTE },
  paperDoes: { says: "It measures how loss falls as models grow.", quote: DOES_QUOTE },
};

const NOT_IN_EXTRACT: NonNullable<CitedWork["lookup"]> = {
  ...LOOKUP_BASE,
  state: "assessed",
  excerptWords: 120,
  verdict: { support: "not-in-extract" },
};

/** A row the article linked by DOI, looked up anyway. */
const LOOKED = work({ id: "spya-r2s3t4", title: "Looked", relevance: 0.9, influence: 0.9, lookup: ASSESSED });

describe("what a row says after Look it up", () => {
  it("says one line for each state, naming the host, and never that it read the work", () => {
    const cases: [NonNullable<CitedWork["lookup"]>, string][] = [
      [ASSESSED, citeReadAssessed(310, "arxiv.org")],
      [{ ...LOOKUP_BASE, state: "no-extract" }, citeReadNoExtract("arxiv.org")],
      [{ ...LOOKUP_BASE, state: "not-identified" }, citeReadNotIdentified("arxiv.org")],
      [{ ...LOOKUP_BASE, state: "unreadable" }, citeReadUnreadable("arxiv.org")],
    ];
    for (const [lookup, line] of cases) {
      const said = readNoteOf({ linkFrom: "doi", lookup });
      expect(said).toBe(line);
      expect(said).toContain("arxiv.org");
      expect(said).not.toMatch(/verif|confirmed|from the paper|does not support/i);
    }
    expect(citeReadAssessed(310, "arxiv.org")).toMatch(/not read the work itself/);
    expect(citeReadAssessed(310, "arxiv.org")).toContain("310 words");
    expect(citeReadUnreadable("arxiv.org")).toMatch(/not read the work itself/);
    expect(citeReadUnreadable("arxiv.org")).toMatch(/show nothing from that extract/);
    for (const [, line] of cases.slice(1)) expect(line).toMatch(/nothing/);
    /* No lookup: the found page's line, or nothing (the band says it once). */
    expect(readNoteOf({ linkFrom: "doi" })).toBeNull();
    expect(readNoteOf({ linkFrom: "web" })).toBe(CITE_PAGE_FOUND);
  });

  it("says the paper itself was read once Dig deeper read it, and only then (plan 261001a)", () => {
    const readAt = "2026-10-01T01:00:00.000Z";
    const investigated = (paper: unknown) => ({ paper }) as unknown as CitedWork["investigation"];
    const read = investigated({ state: "read", host: "arxiv.org", words: 11200, readAt });
    const said = readNoteOf({ linkFrom: "doi", lookup: ASSESSED, investigation: read });
    expect(said).toBe(citeReadPaper(11200, "arxiv.org", readAt));
    expect(said).toMatch(/read the paper itself on 1 October 2026/);
    expect(said).toContain("11,200 words");
    /* Every other paper state, and an answer from before stage 3, leave the line as it was. */
    for (const paper of [
      { state: "unreadable", host: "nature.com", readAt },
      { state: "not-confirmed", host: "x.org", readAt },
      { state: "identity-conflict", host: "doi.org", readAt },
      { state: "no-address", readAt },
      undefined,
    ]) {
      expect(readNoteOf({ linkFrom: "doi", lookup: ASSESSED, investigation: investigated(paper) })).toBe(
        citeReadAssessed(310, "arxiv.org"),
      );
    }
  });

  it("draws an assessed row's verdict and quotes, each labelled as the extract's and the AI's", async () => {
    await draw(owner({ bibliography: artefact([LOOKED, CENTRAL]) }));
    const r = row(LOOKED.id);
    expect(r.querySelector(".cite-read")?.textContent).toBe(citeReadAssessed(310, "arxiv.org"));

    const verdict = r.querySelector(".cite-verdict");
    expect(verdict?.querySelector(".cite-lookup-label")?.textContent).toContain(CITE_VERDICT_LABEL);
    expect(verdict?.querySelector(".cite-verdict-text")?.textContent).toBe(verdictText("supports"));
    expect(CITE_VERDICT_LABEL).toMatch(/AI's reading/);

    const quotes = [...r.querySelectorAll(".cite-quote")];
    expect(quotes).toHaveLength(2);
    expect(quotes[0]?.querySelector("blockquote")?.textContent).toContain(SUPPORT_QUOTE);
    expect(quotes[1]?.querySelector("blockquote")?.textContent).toContain(DOES_QUOTE);
    for (const q of quotes) expect(q.querySelector("figcaption")?.textContent).toBe(CITE_QUOTE_LABEL);

    const does = r.querySelector(".cite-does");
    expect(does?.querySelector(".cite-lookup-label")?.textContent).toContain(CITE_DOES_LABEL);
    expect(does?.textContent).toContain("It measures how loss falls as models grow.");

    /* A row with no lookup draws none of it. */
    expect(row(CENTRAL.id).querySelector(".cite-lookup")).toBeNull();
    /* No wording anywhere in the reading claims more than the extract. */
    const reading = r.querySelector(".cite-lookup")?.textContent ?? "";
    expect(reading).not.toMatch(/verified|confirmed|from the paper/i);
  });

  it("never reads not-in-extract as the work not supporting it", async () => {
    const quiet = work({ id: "spya-u2v3w4", title: "Quiet", relevance: 0.9, influence: 0.9, lookup: NOT_IN_EXTRACT });
    await draw(owner({ bibliography: artefact([quiet]) }));
    const r = row(quiet.id);
    const said = r.querySelector(".cite-verdict-text")?.textContent ?? "";
    expect(said).toBe(verdictText("not-in-extract"));
    expect(said).toMatch(/extract/);
    expect(said).toMatch(/though the full work might$/);
    for (const s of ["supports", "partly", "not-in-extract"] as const) {
      expect(verdictText(s)).not.toMatch(/does not support|doesn't support|unsupported|contradict/i);
    }
    /* No quote to show, and none is invented. */
    expect(r.querySelector(".cite-quote")).toBeNull();
  });

  it("shows nothing under the line for a state that read nothing", async () => {
    const none = work({
      id: "spya-x2y3z4",
      title: "None read",
      relevance: 0.9,
      influence: 0.9,
      lookup: { ...LOOKUP_BASE, state: "no-extract" },
    });
    await draw(owner({ bibliography: artefact([none]) }));
    const r = row(none.id);
    expect(r.querySelector(".cite-read")?.textContent).toBe(citeReadNoExtract("arxiv.org"));
    expect(r.querySelector(".cite-lookup")).toBeNull();
  });

  /* Plan 260930d: Look it up became Dig deeper's first step, so no row had a
     Look it up button of its own; since plan 261009k no row has Dig deeper
     either. Without the owner's chats bundle a row has no button at all. */
  it("offers no Look it up and no Dig deeper on any row", async () => {
    let pressed = 0;
    await draw(
      owner({
        bibliography: artefact([CENTRAL, LOOKED]),
        investigate: async () => {
          pressed++;
        },
      }),
    );
    for (const id of [CENTRAL.id, LOOKED.id]) {
      expect(row(id).querySelector(".cite-find"), "a Look it up button came back").toBeNull();
      expect(row(id).querySelector(".cite-investigate"), "Dig deeper came back").toBeNull();
      expect(row(id).querySelectorAll(".cite-meta .gloss-btn")).toHaveLength(0);
    }
    expect(row(CENTRAL.id).textContent).not.toMatch(/Look it up|Dig deeper/);
    expect(pressed).toBe(0);
  });

});

/* ------------------------------------------------- a kept Dig deeper answer --
   Plan 260930a stage 2 built the button, the answer streaming into its row,
   and the failure; those went on 2026-10-09 (plan 261009k: Greg, *"we don't
   need the dig deeper button"*). What is left is the kept answer, folded to
   its first part, and what was read said by code. */

const {
  INVESTIGATION_LABEL,
  INVESTIGATION_LABEL_WITH_PAPER,
  investigationProvenance,
  noPassagesSentence,
  PAPER_PASSAGES_LABEL,
  paperReadSentence,
} = await import("../src/web/CitationInvestigation.js");

const INVESTIGATION: NonNullable<CitedWork["investigation"]> = {
  answer:
    "Does it back the claim?\nThe abstract on arxiv.org says the model does this.\n\nHow else it bears on this article\nIt also extends the method in a second direction.",
  sources: [
    { url: "https://arxiv.org/abs/1234", title: "The paper's page" },
    { url: "https://www.nature.com/articles/x" },
  ],
  extractsRead: 2,
  longestExtractWords: 310,
  matchedHost: null,
  searches: 1,
  searchesFrom: "usage.server_tool_use.web_search_requests",
  model: "test",
  at: "2026-09-30T09:00:00.000Z",
  contextHash: "ctx",
  promptVersion: "1",
};

describe("a kept Dig deeper answer", () => {
  it("is drawn on the owner's row, with no Dig deeper and no Dig deeper again", async () => {
    await draw(owner({ bibliography: artefact([{ ...CENTRAL, investigation: INVESTIGATION }, FAMOUS]) }));
    const r = row(CENTRAL.id);
    expect(r.querySelector(".cite-inv .cite-inv-text")?.textContent).toBe(
      "The abstract on arxiv.org says the model does this.",
    );
    expect(r.querySelector(".cite-investigate, .cite-inv-again")).toBeNull();
    expect(r.textContent).not.toMatch(/Dig deeper|Digging deeper/);
    expect(row(FAMOUS.id).querySelector(".cite-inv"), "nothing kept, nothing drawn").toBeNull();
  });

  it("is on no visitor row", async () => {
    await act(async () =>
      root.render(
        createElement(BibliographyPanel, {
          head: null,
          access: {
            kind: "visitor",
            bibliography: {
              capped: false,
              citations: [
                {
                  id: "spya-v2w3x4",
                  title: "Public",
                  why: "What the piece uses it for.",
                  mentions: [],
                  citedAt: [FIRST],
                  firstCited: FIRST,
                  citedInBody: true,
                  url: "https://doi.org/10.1000/xyz",
                  linkFrom: "doi",
                },
              ],
            },
          },
          order: "document",
          onOrder: () => {},
          bar: null,
          onBar: () => {},
          onJump: () => {},
        }),
      ),
    );
    expect(row("spya-v2w3x4").querySelector(".cite-investigate")).toBeNull();
    expect(row("spya-v2w3x4").querySelector(".cite-inv")).toBeNull();
  });

  it("folds a kept answer to its first part, and opens to every part, what was read, the sources and the date", async () => {
    await draw(owner({ bibliography: artefact([{ ...CENTRAL, investigation: INVESTIGATION }]) }));
    const r = row(CENTRAL.id);
    expect([...r.querySelectorAll(".cite-inv-lead")].map((n) => n.textContent)).toEqual(["Does it back the claim?"]);
    expect(r.querySelector(".cite-inv-prov")).toBeNull();
    const toggle = r.querySelector<HTMLButtonElement>(".cite-inv-toggle");
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");

    await act(async () => toggle?.click());
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    expect([...r.querySelectorAll(".cite-inv-lead")].map((n) => n.textContent)).toEqual([
      "Does it back the claim?",
      "How else it bears on this article",
    ]);
    expect(r.querySelector(".cite-inv-prov")?.textContent).toBe(investigationProvenance(INVESTIGATION));
    const links = [...r.querySelectorAll<HTMLAnchorElement>(".cite-inv-sources a")];
    expect(links.map((a) => a.textContent)).toEqual(["arxiv.org", "nature.com"]);
    for (const a of links) {
      expect(a.getAttribute("target")).toBe("_blank");
      expect(a.getAttribute("rel")).toContain("noopener");
    }
    expect(r.querySelector(".cite-inv-sources")?.textContent).toContain("The paper's page");
    /* *· Dig deeper again* followed the date until 2026-10-09 (plan 261009k). */
    expect(r.querySelector(".cite-inv-foot")?.textContent).toMatch(/^Researched \S+$/);
    expect(r.querySelector(".cite-inv-again")).toBeNull();
    /* Plan 260930d: the offer of Look it up went with its button. */
    expect(r.querySelector(".cite-inv-offer")).toBeNull();
    expect(r.querySelectorAll(".cite-find")).toHaveLength(0);
    expect(r.querySelector(".cite-inv-prov")?.textContent).toMatch(/We could not confirm that any result is this work itself\.$/);
  });

  it("on a looked-up row with no matching extract, says so rather than 'could not confirm'", async () => {
    await draw(owner({ bibliography: artefact([{ ...LOOKED, investigation: INVESTIGATION }]) }));
    const r = row(LOOKED.id);
    await act(async () => r.querySelector<HTMLButtonElement>(".cite-inv-toggle")?.click());
    const prov = r.querySelector(".cite-inv-prov")?.textContent ?? "";
    expect(prov).toBe(investigationProvenance(INVESTIGATION, ASSESSED));
    expect(prov).toMatch(
      /An earlier quick check matched a page on arxiv\.org; this search did not return an extract from it\.$/,
    );
    expect(prov).not.toMatch(/could not confirm/);
    /* The lookup's own reading is still drawn once, by the row. */
    expect(r.querySelectorAll(".cite-verdict")).toHaveLength(1);
  });

  it("draws a read paper: the label names it, its passages are the paper's words with page and the AI's reading, then what was read (plan 261001a stage 3)", async () => {
    const paper: InvestigatedPaper = {
      state: "read",
      requestedUrl: "https://arxiv.org/pdf/2001.08361",
      finalUrl: "https://arxiv.org/pdf/2001.08361",
      host: "arxiv.org",
      words: 11200,
      sentWords: 4900,
      chunks: ["c1", "c2", "c7"],
      matchedBy: "arxiv",
      evidenceSha: "b".repeat(64),
      selectionVersion: "paper-selection/1",
      readAt: "2026-10-01T12:00:00.000Z",
      passages: [{ chunk: "c7", page: 4, text: "The loss scales as a power-law with model size.", bears: "supports" }],
    };
    await draw(owner({ bibliography: artefact([{ ...CENTRAL, investigation: { ...INVESTIGATION, paper } }]) }));
    const r = row(CENTRAL.id);
    expect(r.querySelector(".cite-inv .cite-lookup-label")?.textContent).toBe(`${INVESTIGATION_LABEL_WITH_PAPER}:`);
    expect(r.querySelector(".cite-inv .cite-quote"), "passages show only when opened").toBeNull();
    await act(async () => r.querySelector<HTMLButtonElement>(".cite-inv-toggle")?.click());
    const said = [...r.querySelectorAll(".cite-inv-prov")].map((n) => n.textContent);
    expect(said).toEqual([
      `${PAPER_PASSAGES_LABEL}:`,
      paperReadSentence(paper),
      investigationProvenance({ ...INVESTIGATION, paper }),
    ]);
    const quote = r.querySelector(".cite-inv .cite-quote");
    expect(quote?.querySelector("blockquote")?.textContent).toBe("“The loss scales as a power-law with model size.”");
    expect(quote?.querySelector("figcaption")?.textContent).toBe("page 4 · the AI's reading: supports the claim");
  });

  it("draws each paper state's sentence, and a read paper with no passage says so rather than 'does not support'", async () => {
    const AT = "2026-10-01T12:00:00.000Z";
    for (const paper of [
      { state: "no-address", readAt: AT },
      { state: "unreadable", requestedUrl: "https://doi.org/10.1/x", host: "nature.com", unreadableWhy: "refused", readAt: AT },
      { state: "not-the-full-text", requestedUrl: "https://doi.org/10.1/x", finalUrl: "https://p.example/x", host: "p.example", readAt: AT },
      { state: "not-confirmed", requestedUrl: "https://arxiv.org/pdf/1", finalUrl: "https://arxiv.org/pdf/1", host: "arxiv.org", readAt: AT },
      { state: "identity-conflict", requestedUrl: "https://doi.org/10.1/z", host: "doi.org", readAt: AT },
    ] as InvestigatedPaper[]) {
      await draw(owner({ bibliography: artefact([{ ...CENTRAL, investigation: { ...INVESTIGATION, paper } }]) }));
      const r = row(CENTRAL.id);
      expect(r.querySelector(".cite-inv .cite-lookup-label")?.textContent).toBe(`${INVESTIGATION_LABEL}:`);
      /* The same row re-rendered keeps its open state from the last turn. */
      const toggle = r.querySelector<HTMLButtonElement>(".cite-inv-toggle");
      if (toggle?.getAttribute("aria-expanded") !== "true") await act(async () => toggle?.click());
      const said = [...r.querySelectorAll(".cite-inv-prov")].map((n) => n.textContent);
      expect(said, paper.state).toEqual([paperReadSentence(paper), investigationProvenance({ ...INVESTIGATION, paper })]);
    }
    const none: InvestigatedPaper = {
      state: "read",
      requestedUrl: "https://arxiv.org/pdf/1",
      finalUrl: "https://arxiv.org/pdf/1",
      host: "arxiv.org",
      words: 900,
      sentWords: 900,
      chunks: ["c1"],
      matchedBy: "title-author",
      evidenceSha: "c".repeat(64),
      selectionVersion: "paper-selection/1",
      readAt: AT,
      passages: [],
    };
    await draw(owner({ bibliography: artefact([{ ...CENTRAL, investigation: { ...INVESTIGATION, paper: none } }]) }));
    const r = row(CENTRAL.id);
    const toggle = r.querySelector<HTMLButtonElement>(".cite-inv-toggle");
    if (toggle?.getAttribute("aria-expanded") !== "true") await act(async () => toggle?.click());
    expect(r.querySelector(".cite-inv-prov")?.textContent).toBe(noPassagesSentence([]));
    expect(r.textContent).not.toMatch(/does not support/);
  });

  it("renders answer and source titles as text, and links only to http(s) sources", async () => {
    const unsafe = {
      ...INVESTIGATION,
      answer: "Does it back the claim?\n<img src=x onerror=alert(1)> is model text.",
      sources: [
        { url: "javascript:alert(1)", title: "<img src=x onerror=alert(2)>" },
        { url: "https://safe.example/paper", title: "<b>Source title</b>" },
      ],
    };
    await draw(owner({ bibliography: artefact([{ ...CENTRAL, investigation: unsafe }]) }));
    const r = row(CENTRAL.id);
    expect(r.querySelector("img, b")).toBeNull();
    expect(r.querySelector(".cite-inv-text")?.textContent).toContain("<img src=x onerror=alert(1)>");

    await act(async () => r.querySelector<HTMLButtonElement>(".cite-inv-toggle")?.click());
    const links = [...r.querySelectorAll<HTMLAnchorElement>(".cite-inv-sources a")];
    expect(links.map((link) => link.href)).toEqual(["https://safe.example/paper"]);
    expect(links[0]?.getAttribute("target")).toBe("_blank");
    expect(links[0]?.getAttribute("rel")).toContain("noopener");
    expect(r.querySelector(".cite-inv-source-title")?.textContent).toContain("<b>Source title</b>");
  });
});

/* ------------------------------------------------------- a finger's press --
   A row's paid button (Dig deeper, until plan 261009k) carried a card saying
   what a press costs, and on a touch screen the tap that opened the card was
   also the tap that spent the money (plan 260930a § Review log, Browser
   check). The info cards below open the same way: a finger's tap reveals.
   docs/project/touch.md.

   The pointer is read off the press's `pointerdown`, never off the click: on
   iOS 18.2 and later a finger's click says `mouse` (WebKit bug 282988), so the
   iPad case below sends exactly that. jsdom has no PointerEvent, so these are
   MouseEvents carrying `pointerType`, as tests/spine-hover.test.tsx sends. */

function fire(el: Element, type: string, pointerType: string) {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 });
  Object.defineProperty(ev, "pointerType", { value: pointerType });
  Object.defineProperty(ev, "pointerId", { value: 1 });
  el.dispatchEvent(ev);
}

/** One press: down, up, click. `click` is what the click itself reports. */
async function press(el: Element, down: "touch" | "mouse", click: string = down) {
  await act(async () => {
    fire(el, "pointerdown", down);
    fire(el, "pointerup", down);
    fire(el, "click", click);
  });
}


/* The describe that pinned a finger's first tap on the row's paid button
   (Dig deeper) revealing its card went with the button (plan 261009k). The
   helpers above stay: the info cards below use them. */

/* ------------------------------------ already an article here, plan 260930b -- */

describe("a row whose work is already an article here", () => {
  it("links to the reader's own copy in this tab, and says how it matched in the tooltip", async () => {
    const owned = work({
      ...CENTRAL,
      inSpideryarn: { slug: "my-copy-spya-a2b3c4", whose: "yours", matchedBy: "doi", title: "My copy" },
    });
    await draw(owner({ bibliography: artefact([owned, FAMOUS]) }));
    const a = row(owned.id).querySelector<HTMLAnchorElement>(".cite-here a");
    expect(a?.textContent).toBe("In your library");
    expect(a?.getAttribute("href")).toBe("/read/my-copy-spya-a2b3c4");
    expect(a?.getAttribute("target")).toBeNull();
    expect(a?.getAttribute("data-tip")).toContain("My copy");
    expect(a?.getAttribute("data-tip")).toContain("the same DOI");
    /* A DOI match is identity, so the row does not repeat the title. */
    expect(row(owned.id).querySelector(".cite-here-how")).toBeNull();
    /* A matched article does not mean we read the cited work: the band's
       line in its (i) still covers it, and the row claims nothing more. */
    expect(row(owned.id).querySelector(".cite-read")).toBeNull();
    expect(await aboutText()).toContain(CITE_LIST_NOT_READ);
    expect(row(FAMOUS.id).querySelector(".cite-here")).toBeNull();
  });

  it("names the article a title match found, on the row, so the reader can check it", async () => {
    const shared = work({
      ...CENTRAL,
      inSpideryarn: { slug: "theirs-spya-d5e6f7", whose: "public", matchedBy: "title", title: "Central, as shared" },
    });
    await draw(owner({ bibliography: artefact([shared]) }));
    const line = row(shared.id).querySelector(".cite-here");
    expect(line?.querySelector("a")?.textContent).toBe("On the public shelf");
    expect(line?.querySelector(".cite-here-how")?.textContent).toContain("matched by title");
    expect(line?.querySelector(".cite-here-how")?.textContent).toContain("Central, as shared");
  });

  it("says an archived copy is archived, and an upload's match is by the id we found (plan 261001i)", async () => {
    const archived = work({
      ...CENTRAL,
      inSpideryarn: { slug: "old-spya-k2m3n4", whose: "yours", matchedBy: "arxiv", title: "Old copy", archived: true },
    });
    const uploaded = work({
      ...FAMOUS,
      inSpideryarn: { slug: "pdf-spya-p5q6r7", whose: "yours", matchedBy: "guessed-id", title: "My PDF" },
    });
    await draw(owner({ bibliography: artefact([archived, uploaded]) }));
    expect(row(archived.id).querySelector(".cite-here a")?.textContent).toBe("In your library · archived");
    const a = row(uploaded.id).querySelector<HTMLAnchorElement>(".cite-here a");
    expect(a?.textContent).toBe("In your library");
    expect(a?.getAttribute("data-tip")).toContain("we found for your uploaded PDF");
  });

  it("never renders an owner attachment on a visitor's row, even from a malformed payload", async () => {
    const leaked = work({
      ...CENTRAL,
      inSpideryarn: { slug: "private-spya-g8h9j2", whose: "yours", matchedBy: "doi", title: "Private copy" },
    });
    /* PublicCitedWork cannot name this field. The cast models a wire payload
       that violated that type, so the panel's visitor arm is independently
       pinned rather than trusting a compile-time promise about JSON. */
    const citations = { citations: [leaked], capped: false } as unknown as PublicBibliography;
    await drawVisitor(citations);
    expect(row(leaked.id).querySelector(".cite-here")).toBeNull();
    expect(host.textContent).not.toContain("Private copy");
  });
});

/* Plan 261003m stage 2: *Dig deeper* may keep an influence read from one page
   of its web search. Everything that reads a work's influence — the bar, the
   threshold, the influence order, whether that order is offered — reads the
   effective one (src/citation-effective-influence.ts), and the row says where
   it came from. */
describe("an influence Dig deeper found on the web", () => {
  const WEB = {
    value: 0.9,
    quote: "widely cited as a seminal work on scaling in deep learning",
    sourceUrl: "https://en.wikipedia.org/wiki/Scaling_laws",
    sourceTitle: "Scaling Laws - Wikipedia",
    version: INFLUENCE_VERSION,
  };
  /** Unknown on the list; found on the web. Priority (2 × 0.2 + 0.9) / 3 = 0.43, not the 0.2 its relevance alone gives. */
  const DUG = work({ id: "spya-w2e3b4", title: "Dug on the web", relevance: 0.2, investigation: { ...INVESTIGATION, influence: WEB } });
  /** Known on the list as minor; the web says otherwise, and wins. */
  const DUG_KNOWN = work({
    id: "spya-w2e3b5",
    title: "Dug and known",
    relevance: 0.3,
    influence: 0.1,
    investigation: { ...INVESTIGATION, influence: WEB },
  });
  /** A number from an older prompt or older checks: not read. */
  const DUG_STALE = work({
    id: "spya-w2e3b6",
    title: "Dug, stale",
    relevance: 0.2,
    investigation: { ...INVESTIGATION, influence: { ...WEB, version: "citation-influence/0" } },
  });

  it("feeds the threshold: the web number is the influence in (2r + i) / 3", () => {
    expect(priorityOf(DUG)).toBeCloseTo((2 * 0.2 + 0.9) / 3);
    expect(priorityOf(DUG_KNOWN), "the web one replaces the list's 0.1").toBeCloseTo((2 * 0.3 + 0.9) / 3);
    expect(priorityOf(DUG_STALE), "a stale version is not read").toBe(0.2);
    /* At the default bar, relevance 0.2 alone is hidden; with the web influence it shows. */
    expect(titles(orderWorks([DUG, DUG_STALE], "prioritised"))).toEqual(["Dug on the web"]);
  });

  it("feeds the influence order, and makes it available on a list with no other influence", () => {
    expect(effectiveOrder([UNKNOWN, DUG], "influence")).toBe("influence");
    expect(effectiveOrder([UNKNOWN, DUG_STALE], "influence")).toBe("document");
    expect(titles(orderWorks([UNKNOWN, PASSING, DUG], "influence"))).toEqual(["Dug on the web", "Passing", "Unknown"]);
    expect(titles(orderWorks([FAMOUS, DUG_KNOWN, CENTRAL], "influence")), "0.9 from the web ties Famous's 0.9; first cited breaks it").toEqual([
      "Famous",
      "Dug and known",
      "Central",
    ]);
  });

  it("draws the web number as the influence bar, labelled as an estimate from web evidence", () => {
    expect(scoresOf(DUG_KNOWN)).toEqual([
      { key: "relevance", label: "relevance to this piece", value: 0.3 },
      { key: "influence", label: "influence in its field (an AI estimate from web evidence)", value: 0.9 },
    ]);
    expect(scoresOf(FAMOUS)[1]?.label).toBe("influence in its field (the model's memory)");
    expect(influenceIsUnknown(DUG)).toBe(false);
    expect(influenceIsUnknown(DUG_STALE)).toBe(true);
  });

  it("says *from the web* beside the bar, and nothing of the kind on a row with the list's own or none", async () => {
    await draw(owner({ bibliography: artefact([DUG, FAMOUS, UNKNOWN, DUG_STALE]) }), 0);
    const meta = row(DUG.id).querySelector(".cite-meta")!;
    const bars = meta.querySelector(".score-bars")!;
    expect(bars.querySelectorAll(".score-bar")).toHaveLength(2);
    expect(bars.getAttribute("aria-label")).toContain("influence in its field (an AI estimate from web evidence) 90 out of 100");
    const from = meta.querySelector(".cite-influence-web");
    expect(from?.textContent).toBe("from the web");
    expect(bars.compareDocumentPosition(from!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(row(DUG.id).querySelector(".cite-influence-unknown")).toBeNull();
    expect(row(FAMOUS.id).querySelector(".cite-influence-web")).toBeNull();
    expect(row(UNKNOWN.id).querySelector(".cite-influence-web")).toBeNull();
    /* A stale one is drawn as unknown, with the answer still kept beside it. */
    expect(row(DUG_STALE.id).querySelector(".cite-influence-web")).toBeNull();
    expect(row(DUG_STALE.id).querySelector(".cite-influence-unknown")?.textContent).toBe("influence unknown");
    expect(row(DUG_STALE.id).querySelector(".cite-inv")).not.toBeNull();
  });

  it("its card says an AI estimate from web evidence, the host, the page's words and the day", async () => {
    await draw(owner({ bibliography: artefact([DUG]) }), 0);
    const card = await cardFor(row(DUG.id).querySelector(".cite-influence-web")!);
    const said = `${card.head} ${card.body}`;
    expect(said).toContain("an AI estimate from web evidence");
    expect(said).toContain("en.wikipedia.org");
    expect(said).toContain(WEB.quote);
    expect(said).toContain("30 September 2026");
    expect(said).not.toContain("https://");
  });

  it("marks the quoted words as the page's, inside our sentence", async () => {
    await draw(owner({ bibliography: artefact([DUG]) }), 0);
    const label = row(DUG.id).querySelector(".cite-influence-web")!;
    await press(label, "mouse");
    const quote = document.querySelector('[role="tooltip"] q.cite-influence-quote');
    expect(quote?.textContent).toBe(WEB.quote);
    await act(async () => document.dispatchEvent(new Event("scroll")));
    for (const _ of [0, 1]) await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
  });

  it("opens by touch and by keyboard focus's click, and closes on scroll", async () => {
    await draw(owner({ bibliography: artefact([DUG]) }), 0);
    const label = row(DUG.id).querySelector(".cite-influence-web")!;
    expect(label.tagName).toBe("BUTTON");
    await press(label, "touch", "mouse");
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("an AI estimate from web evidence");
    await act(async () => document.dispatchEvent(new Event("scroll")));
    for (const _ of [0, 1]) await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });

  it("offers the influence order when the only influence on the list came from the web", async () => {
    await draw(owner({ bibliography: artefact([UNKNOWN, DUG]) }), 0, undefined, "influence");
    const labels = [...host.querySelectorAll(".gloss-sort-btn")].map((b) => b.textContent);
    expect(labels).toContain("influence");
    expect(host.querySelector('.gloss-sort-btn[aria-pressed="true"]')?.textContent).toBe("influence");
    expect([...host.querySelectorAll(".cite-item")].map((r) => r.getAttribute("data-citation-id"))).toEqual([DUG.id, UNKNOWN.id]);
  });

  it("a visitor's row, which never has a Dig deeper answer, draws the list's own", async () => {
    const { key: _key, investigation: _inv, ...shared } = DUG_KNOWN;
    await drawVisitor({ capped: false, citations: [shared] } as PublicBibliography);
    expect(row(DUG_KNOWN.id).querySelector(".cite-influence-web")).toBeNull();
    expect(row(DUG_KNOWN.id).querySelector(".score-bars")?.getAttribute("aria-label")).toContain("(the model's memory) 10 out of 100");
  });
});

/* Report `spya-c2qmbg`, plan 261004b: something outside the band (the prose card's *Dig deeper* until plan 261009k) opens this
   band on the work's row. The row has to be drawn before it can be scrolled to,
   and the prioritised order may be hiding it. */
describe("Crossref's citation count on a row (plan 261005i)", () => {
  /* Midday UTC, so the local day `dayOf` prints is the 4th in any time zone a test runs in. */
  const READ = "2026-10-04T12:00:00.000Z";
  type Registry = NonNullable<CitedWork["registry"]>;
  const found = (count: number, over: object = {}): Registry =>
    ({
      kind: "found",
      source: "crossref",
      title: "Counted",
      authors: [{ family: "Somebody" }],
      citedBy: { count, readAt: READ },
      ...over,
    }) as Registry;
  const counted = (count: number, over: Partial<CitedWork> = {}) =>
    work({ id: "spya-c2t3d4", title: "Counted", relevance: 0.6, registry: found(count), ...over });
  const said = (id = "spya-c2t3d4") => row(id).querySelector(".cite-cited-by");

  it("says the number, in words, with its source", () => {
    expect(citedByWords(357)).toBe("cited 357 times");
    expect(citedByWords(12_480)).toBe("cited 12,480 times");
    expect(citedByWords(2)).toBe("cited 2 times");
    expect(citedByWords(1)).toBe("cited once");
    /* Zero is a statement about Crossref's records, not about the work. */
    expect(citedByWords(0)).toBe("no citations recorded");
    expect(citedByLine(357)).toBe("cited 357 times · Crossref");
    expect(citedByLine(0)).toBe("no citations recorded · Crossref");
  });

  it("draws it on the quiet line beside the scores, as words and never a bar", async () => {
    await draw(owner({ bibliography: artefact([counted(12_480, { influence: 0.9 }), CENTRAL]) }));
    const line = said();
    expect(line?.textContent).toBe("cited 12,480 times · Crossref");
    const meta = row("spya-c2t3d4").querySelector(".cite-meta")!;
    expect(meta.contains(line)).toBe(true);
    const bars = meta.querySelector(".score-bars")!;
    /* The model's influence is still its own bar: the count sits alongside, it does not replace it. */
    expect(bars.querySelectorAll(".score-bar")).toHaveLength(2);
    expect(bars.getAttribute("aria-label")).not.toMatch(/cited|Crossref/);
    expect(bars.compareDocumentPosition(line!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(row(CENTRAL.id).querySelector(".cite-cited-by")).toBeNull();
  });

  it("sits alongside *influence unknown* rather than answering it", async () => {
    await draw(owner({ bibliography: artefact([counted(357)]) }));
    expect(row("spya-c2t3d4").querySelector(".cite-influence-unknown")?.textContent).toBe("influence unknown");
    expect(said()?.textContent).toBe("cited 357 times · Crossref");
  });

  it("says once, and says zero as Crossref recording none", async () => {
    await draw(owner({ bibliography: artefact([counted(1)]) }));
    expect(said()?.textContent).toBe("cited once · Crossref");
    await draw(owner({ bibliography: artefact([counted(0)]) }));
    expect(said()?.textContent).toBe("no citations recorded · Crossref");
    expect(row("spya-c2t3d4").textContent).not.toContain("cited 0 times");
  });

  it("gives the day it was read and what the number leaves out, in the card", async () => {
    await draw(owner({ bibliography: artefact([counted(357)]) }));
    const card = await cardFor(said()!);
    const text = `${card.head} ${card.body}`;
    expect(text).toContain("Crossref’s count on 4 October 2026.");
    expect(text).toMatch(/reference lists publishers have deposited with Crossref/);
    expect(text).toMatch(/lower than Google Scholar/);
    expect(text).toMatch(/not comparable across fields or ages/);
    expect(text).toBe(` ${citedByNote(READ)}`);
  });

  it("opens that card for a finger, and closes it on scroll", async () => {
    await draw(owner({ bibliography: artefact([counted(357)]) }));
    await press(said()!, "touch", "mouse");
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("4 October 2026");
    expect(said()?.getAttribute("aria-expanded")).toBe("true");
    await act(async () => document.dispatchEvent(new Event("scroll")));
    for (const _ of [0, 1]) await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });

  it("is drawn for a visitor too: a public count of a public DOI", async () => {
    const { key: _key, ...shared } = counted(357);
    await drawVisitor({ capped: false, citations: [shared] } as PublicBibliography);
    expect(said()?.textContent).toBe("cited 357 times · Crossref");
  });

  it("draws nothing for a record with no count, a conflict, a DataCite record, or a malformed count", async () => {
    for (const registry of [
      found(357, { citedBy: undefined }),
      { kind: "conflict", source: "crossref", citedBy: { count: 357, readAt: READ } },
      found(357, { source: "datacite" }),
      found(357, { citedBy: { count: -3, readAt: READ } }),
      found(357, { citedBy: { count: 357, readAt: "some day" } }),
      undefined,
    ] as (Registry | undefined)[]) {
      const { registry: _none, ...bare } = counted(357);
      await draw(owner({ bibliography: artefact([registry === undefined ? bare : { ...bare, registry }]) }));
      expect(said(), JSON.stringify(registry)).toBeNull();
      expect(row("spya-c2t3d4").textContent).not.toMatch(/cited \d|no citations recorded/);
    }
  });

  it("does not move the bar or the orders: a row is still judged on the model's two scores", () => {
    const quiet = counted(0, { relevance: 0.2, influence: 0.2 });
    const loud = counted(99_999, { id: "spya-c2t3d5", relevance: 0.2, influence: 0.2 });
    expect(priorityOf(loud)).toBe(priorityOf(quiet));
    expect(titles(orderWorks([quiet, loud], "influence"))).toEqual(titles(orderWorks([quiet, loud], "document")));
    expect(scoresOf(loud)).toEqual(scoresOf(quiet));
  });

  it("says in the band's (i) whose count it is, to owner and visitor alike", async () => {
    expect(CITED_BY_NOTE).toMatch(/Crossref/);
    expect(CITED_BY_NOTE).toMatch(/DOI/);
    expect(CITED_BY_NOTE).toMatch(/separate from influence/);
    for (const visitor of [false, true]) {
      if (visitor) {
        const { key: _key, ...shared } = counted(357);
        await drawVisitor({ capped: false, citations: [shared] } as PublicBibliography);
      } else {
        await draw(owner({ bibliography: artefact([counted(357)]) }));
      }
      const about = host.querySelector<HTMLButtonElement>(".mode-band > .band-about");
      expect(about, "no (i) to open").not.toBeNull();
      await act(async () => about?.click());
      expect(document.querySelector('[role="tooltip"], [role="dialog"]')?.textContent).toContain(CITED_BY_NOTE);
      await act(async () => about?.click());
    }
  });
});

describe("opening the band on one work", () => {
  it("barToReveal lowers the bar to a hidden work's priority, floored to the step", () => {
    /* PASSING is 0.20, under the default bar. */
    expect(visibleWorks(WORKS, CITATION_BAR_DEFAULT).visible).not.toContain(PASSING);
    expect(barToReveal(WORKS, PASSING.id, "prioritised", CITATION_BAR_DEFAULT)).toBe(0.2);
    /* Off the grid: (2·0.2 + 0.1)/3 = 0.1667, and 0.17 would hide it again. */
    const off = work({ id: "spya-q2w3e4", title: "Off the grid", relevance: 0.2, influence: 0.1 });
    const lowered = barToReveal([...WORKS, off], off.id, "prioritised", CITATION_BAR_DEFAULT);
    expect(lowered).toBe(0.16);
    expect(visibleWorks([...WORKS, off], lowered ?? 1).visible).toContain(off);
  });

  it("barToReveal leaves the bar alone when nothing is hiding the work", () => {
    expect(barToReveal(WORKS, CENTRAL.id, "prioritised", CITATION_BAR_DEFAULT)).toBeNull();
    /* Another order draws every row, so a dormant bar must not move. */
    expect(barToReveal(WORKS, PASSING.id, "document", CITATION_BAR_DEFAULT)).toBeNull();
    /* No priority: shown regardless of the bar. */
    expect(barToReveal([...WORKS, BARE], BARE.id, "prioritised", CITATION_BAR_DEFAULT)).toBeNull();
    expect(barToReveal(WORKS, "spya-zzzzzz", "prioritised", CITATION_BAR_DEFAULT)).toBeNull();
  });

  /**
   * Draw the panel asked to land on `id`, with the band's geometry posed —
   * jsdom has no layout. The list's scroller (`.tl-scroll`, made to scroll by
   * a stylesheet, as the real one is) shows 0–200px; every row sits at
   * 500–540px, below it. `landed` is the scroller's `scrollTop` after the
   * render, and the row is left in the DOM for its flash to be read.
   */
  async function drawFocused(id: string, bar: number | null) {
    const bars: (number | null)[] = [];
    let taken = 0;
    const rect = (top: number, bottom: number) =>
      ({ top, bottom, left: 0, right: 300, width: 300, height: bottom - top, x: 0, y: top }) as DOMRect;
    const style = document.createElement("style");
    style.textContent = ".tl-scroll { overflow-y: auto; }";
    document.head.append(style);
    const rects = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.classList.contains("tl-scroll")) return rect(0, 200);
      if (this.hasAttribute("data-citation-id")) return rect(500, 540);
      return rect(0, 0);
    });
    const heights = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("tl-scroll") ? 200 : 0;
    });
    const windowScroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const scrolled: string[] = [];
    const had = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
      scrolled.push(this.getAttribute("data-citation-id") ?? "?");
    };
    try {
      await act(async () =>
        root.render(
          createElement(BibliographyPanel, {
            head: null,
            access: { kind: "owner", owner: owner() },
            order: "prioritised",
            onOrder: () => {},
            bar,
            onBar: (b: number | null) => bars.push(b),
            onJump: () => {},
            focus: { id, n: 1 },
            onFocusTaken: () => {
              taken += 1;
            },
          }),
        ),
      );
      return {
        bars,
        taken: () => taken,
        landed: host.querySelector<HTMLElement>(".tl-scroll")?.scrollTop ?? 0,
        windowScrolled: windowScroll.mock.calls.length,
        scrolled,
      };
    } finally {
      rects.mockRestore();
      heights.mockRestore();
      windowScroll.mockRestore();
      style.remove();
      if (had) Object.defineProperty(Element.prototype, "scrollIntoView", had);
      else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  }

  /* Greg, spya-m53cdk: *"can we scroll to the right source (perhaps centred
     in the scrollable area), and flash it"*. The list's own scroller, never
     `scrollIntoView`, which scrolls every scrollable ancestor — the page
     included (plan 261017h, GPT Sol's F1). */
  it("centres a drawn row in the list's own scroller, flashes it, and says the focus is taken", async () => {
    const seen = await drawFocused(CENTRAL.id, null);
    /* The row's centre (500 + 20) at the scroller's centre (100). */
    expect(seen.landed).toBe(420);
    expect(seen.scrolled, "not scrollIntoView, which scrolls every ancestor").toEqual([]);
    expect(seen.windowScrolled, "never the page").toBe(0);
    expect(row(CENTRAL.id).classList.contains("element-flash")).toBe(true);
    expect(seen.taken()).toBe(1);
    expect(seen.bars).toEqual([]);
  });

  it("flashes it still for a reader who asked for reduced motion", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") }) as MediaQueryList);
    try {
      await drawFocused(CENTRAL.id, null);
      expect(row(CENTRAL.id).classList.contains("element-flash-still")).toBe(true);
      expect(row(CENTRAL.id).classList.contains("element-flash")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("lowers the bar for a hidden row, and keeps the focus until the row is drawn", async () => {
    const seen = await drawFocused(PASSING.id, null);
    expect(seen.bars).toEqual([0.2]);
    expect(seen.landed).toBe(0);
    expect(seen.taken()).toBe(0);
    /* The URL has caught up on the same mounted panel: now the row is there
       to scroll to. Remounting here would miss a broken effect retry. */
    const after = await drawFocused(PASSING.id, 0.2);
    expect(after.bars).toEqual([]);
    expect(after.landed).toBe(420);
    expect(row(PASSING.id).classList.contains("element-flash")).toBe(true);
    expect(after.taken()).toBe(1);
  });

  it("drops a focus on a work the list does not have", async () => {
    const seen = await drawFocused("spya-zzzzzz", null);
    expect(seen.landed).toBe(0);
    expect(host.querySelector(".element-flash")).toBeNull();
    expect(seen.taken()).toBe(1);
  });

  it("takes nothing while the list is still loading", async () => {
    let taken = 0;
    await act(async () =>
      root.render(
        createElement(BibliographyPanel, {
          head: null,
          access: { kind: "owner", owner: owner({ status: "loading", bibliography: null }) },
          order: "prioritised",
          onOrder: () => {},
          bar: null,
          onBar: () => {},
          onJump: () => {},
          focus: { id: CENTRAL.id, n: 1 },
          onFocusTaken: () => {
            taken += 1;
          },
        }),
      ),
    );
    expect(taken).toBe(0);
  });

  /* Two tests pinned that a row being dug kept the bar low enough to stay
     drawn (GPT Sol's plan review of 261004b, F1), and that a reader who raised
     the bar afterwards was not fought. Nothing on the client starts a dig since
     plan 261009k, so the effect and its tests went. */
});

/* -------------------------------------------- a note from the abstract --
   Plan 261017h stage 3c (design § 4, § 7 item 10). The row draws the note in
   the model's face, a quiet label says where it came from, and the label's
   card says what the note is and is not, with the words of the abstract code
   checked it against. A row with no note draws nothing; the (i) changes its
   sentence once a row on screen has one. */

const NOTE: NonNullable<CitedWork["blurb"]> = {
  sentences: [
    { text: "It shows that loss falls as a power of model size.", quote: "The loss scales as a power-law with model size" },
  ],
  kind: "author-abstract",
  source: "datacite",
  via: "id",
  workId: "arxiv:2001.08361",
  url: "https://arxiv.org/abs/2001.08361",
  readAt: "2026-10-18T08:00:00.000Z",
};
const NOTED = { ...CENTRAL, blurb: NOTE };

describe("a cited work's note from its abstract", () => {
  it("draws the note under the by-line, with a quiet label saying where it came from", async () => {
    await draw(owner({ bibliography: artefact([NOTED, FAMOUS]) }));
    const r = row(NOTED.id);
    expect(r.querySelector(".cite-blurb-text")?.textContent).toBe(NOTE.sentences[0]!.text);
    expect(r.querySelector(".cite-blurb-basis")?.textContent).toBe("From the abstract · arXiv");
    /* Nothing on a row with no note: not a placeholder, not a label. */
    expect(row(FAMOUS.id).querySelector(".cite-blurb")).toBeNull();
  });

  it("names Crossref, DataCite, or OpenAlex's copy, by where the abstract came from", () => {
    expect(blurbBasis({ ...NOTE, source: "crossref", workId: "doi:10.1000/x" })).toBe("From the abstract · Crossref");
    expect(blurbBasis({ ...NOTE, source: "datacite", workId: "doi:10.5281/x" })).toBe("From the abstract · DataCite");
    expect(blurbBasis({ ...NOTE, source: "openalex", kind: "registry-reconstruction", workId: "doi:10.1000/x" })).toBe(
      "From OpenAlex's copy of the abstract",
    );
  });

  it("opens a card that says what the note is and is not, which catalogue and day, and the quote it rests on", async () => {
    await draw(owner({ bibliography: artefact([NOTED]) }));
    const label = row(NOTED.id).querySelector(".cite-blurb-basis")!;
    await press(label, "touch", "mouse");
    const card = document.querySelector('[role="dialog"]');
    const text = card?.textContent ?? "";
    expect(text).toContain("A short note an AI wrote from this work's abstract, as arXiv holds it, read on 18 October 2026.");
    expect(text).toContain("not a web search and not a reading of the paper itself, so it can be wrong");
    expect(card?.querySelector(".cite-blurb-quote q")?.textContent).toBe(NOTE.sentences[0]!.quote);
    /* The link is the one code built from the identifier. */
    expect(card?.querySelector("a")?.getAttribute("href")).toBe("https://arxiv.org/abs/2001.08361");
    expect(text).toContain(BLURB_ASK_IN_CHAT);
    expect(text).not.toContain(BLURB_FOUND_BY_TITLE);
  });

  /* Plan 261018o stage 1: the label names Semantic Scholar, and its card links
     back to the paper's page there with `utm_source=api`, as its licence asks. */
  it("names Semantic Scholar, and its card links to the paper's page there as well as to the DOI", async () => {
    const PAPER_ID = "649def34f8be52c8b66281af98ae884c09aef38b";
    const s2: NonNullable<CitedWork["blurb"]> = {
      ...NOTE,
      source: "semantic-scholar",
      workId: "doi:10.1000/x",
      url: "https://doi.org/10.1000/x",
      paperId: PAPER_ID,
    };
    expect(blurbBasis(s2)).toBe("From the abstract · Semantic Scholar");
    await draw(owner({ bibliography: artefact([{ ...NOTED, blurb: s2 }]) }));
    await press(row(NOTED.id).querySelector(".cite-blurb-basis")!, "touch", "mouse");
    const card = document.querySelector('[role="dialog"]');
    expect(card?.textContent).toContain("A short note an AI wrote from this work's abstract, as Semantic Scholar holds it");
    const links = [...(card?.querySelectorAll("a") ?? [])];
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "https://doi.org/10.1000/x",
      `https://www.semanticscholar.org/paper/${PAPER_ID}?utm_source=api`,
    ]);
    expect(links[1]?.textContent).toContain("Semantic Scholar");
    expect(links[1]?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("adds the title-match caveat when the work was found by its title", async () => {
    await draw(owner({ bibliography: artefact([{ ...NOTED, blurb: { ...NOTE, via: "title" } }]) }));
    await press(row(NOTED.id).querySelector(".cite-blurb-basis")!, "touch", "mouse");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(BLURB_FOUND_BY_TITLE);
  });

  it("says once, in the (i), what a note is — and the old sentence while no row on screen has one", async () => {
    await draw(owner({ bibliography: artefact([NOTED, FAMOUS]) }));
    let about = await aboutText();
    expect(about.split(CITE_LIST_READ_ABSTRACTS)).toHaveLength(2);
    expect(about).not.toContain(CITE_LIST_NOT_READ);
    expect(CITE_LIST_READ_ABSTRACTS).toMatch(/written by an AI from that work's abstract alone/);
    expect(CITE_LIST_READ_ABSTRACTS).toMatch(/no abstract we could be sure was its own/);

    await draw(owner({ bibliography: artefact([CENTRAL, FAMOUS]) }));
    about = await aboutText();
    expect(about).toContain(CITE_LIST_NOT_READ);
    expect(about).not.toContain(CITE_LIST_READ_ABSTRACTS);

    /* The note's row hidden by the bar: the sentence follows the rows on screen. */
    await draw(owner({ bibliography: artefact([{ ...PASSING, blurb: NOTE }, CENTRAL]) }));
    about = await aboutText();
    expect(about).toContain(CITE_LIST_NOT_READ);
  });

  it("draws a visitor's note too, with no line about asking in chat", async () => {
    await drawVisitor({
      citations: [
        {
          id: NOTED.id,
          title: NOTED.title,
          why: NOTED.why!,
          relevance: 0.8,
          influence: 0.8,
          mentions: [],
          citedAt: [FIRST],
          firstCited: FIRST,
          citedInBody: true,
          url: NOTED.url,
          linkFrom: "doi",
          blurb: NOTE,
        },
      ],
      capped: false,
    });
    const r = row(NOTED.id);
    expect(r.querySelector(".cite-blurb-text")?.textContent).toBe(NOTE.sentences[0]!.text);
    await press(r.querySelector(".cite-blurb-basis")!, "touch", "mouse");
    const text = document.querySelector('[role="dialog"]')?.textContent ?? "";
    expect(text).toContain("A short note an AI wrote");
    expect(text).not.toContain(BLURB_ASK_IN_CHAT);
  });
});

/* Plan 261018o stage 2: a note from one web search, the owner's press of the
   prose card's *Open in Sources* on a row with no note. The same component as
   the abstract note, its own label and card; the row says what the search is
   doing while it runs, and that it found nothing when it did. */
const WEB_NOTE: NonNullable<CitedWork["webNote"]> = {
  sentences: [
    { text: "It finds that loss falls as a power law in size, data and compute.", quote: "The loss scales as a power-law with model size" },
  ],
  url: "https://arxiv.org/abs/2001.08361",
  host: "arxiv.org",
  title: "Scaling Laws for Neural Language Models",
  readAt: "2026-10-19T08:00:00.000Z",
  pageKind: "own",
};

describe("a cited work's note from one web search", () => {
  it("draws the note with its own label, and a card saying it is a page's extract, not the paper", async () => {
    await draw(owner({ bibliography: artefact([{ ...CENTRAL, webNote: WEB_NOTE }]) }));
    const r = row(CENTRAL.id);
    expect(r.querySelector(".cite-blurb-text")?.textContent).toBe(WEB_NOTE.sentences[0]!.text);
    expect(r.querySelector(".cite-blurb-basis")?.textContent).toBe("From a web search · arxiv.org");
    await press(r.querySelector(".cite-blurb-basis")!, "touch", "mouse");
    const card = document.querySelector('[role="dialog"]');
    const text = card?.textContent ?? "";
    expect(text).toContain(
      "A short note an AI wrote from one web search for this work: the search engine's extract of its own page at arxiv.org, read on 19 October 2026.",
    );
    expect(text).toContain("It is not a reading of the paper, and a web page can say more or less than the paper, so it can be wrong.");
    expect(text).toContain("Code checked that it rests on these words of the page:");
    expect(card?.querySelector(".cite-blurb-quote q")?.textContent).toBe(WEB_NOTE.sentences[0]!.quote);
    const link = card?.querySelector("a");
    expect(link?.getAttribute("href")).toBe(WEB_NOTE.url);
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer nofollow");
    expect(text).toContain(BLURB_ASK_IN_CHAT);
  });

  it("labels a note from a page that only looks like the work's own as possibly someone else's (261025d)", async () => {
    const lookalike = { ...WEB_NOTE, url: "https://philpapers.org/rec/KAPSLF", host: "philpapers.org", pageKind: "looks-like" as const };
    await draw(owner({ bibliography: artefact([{ ...CENTRAL, webNote: lookalike }]) }));
    const r = row(CENTRAL.id);
    expect(r.querySelector(".cite-blurb-basis")?.textContent).toBe("From a web search · philpapers.org · may not be the work's own page");
    await press(r.querySelector(".cite-blurb-basis")!, "touch", "mouse");
    const text = document.querySelector('[role="dialog"]')?.textContent ?? "";
    expect(text).toContain(
      "the search engine's extract of a page at philpapers.org whose title matches this work's and which names its first author.",
    );
    expect(text).toContain("it may be someone else's description of it, such as a catalogue entry, a publisher's blurb or a review.");
    expect(text).not.toContain("its own page at");
  });

  it("draws the abstract note and not the web note when a row somehow has both", async () => {
    await draw(owner({ bibliography: artefact([{ ...NOTED, webNote: WEB_NOTE }]) }));
    expect(row(NOTED.id).querySelectorAll(".cite-blurb")).toHaveLength(1);
    expect(row(NOTED.id).querySelector(".cite-blurb-basis")?.textContent).toBe("From the abstract · arXiv");
  });

  it("explains the web note in the (i) even when every visible row already has its own read-status line", async () => {
    await draw(owner({ bibliography: artefact([{ ...CENTRAL, linkFrom: "web", webNote: WEB_NOTE }]) }));
    const about = await aboutText();
    expect(readNoteOf({ ...CENTRAL, linkFrom: "web" })).not.toBeNull();
    expect(about).toContain(CITE_LIST_WEB_NOTES);
  });

  it("says what the search is doing while it runs, by stage, on that row only", async () => {
    await draw(owner({ bibliography: artefact([CENTRAL, FAMOUS]), webNoting: CENTRAL.id, webNoteStage: "searching" }));
    expect(row(CENTRAL.id).querySelector(".cite-web-note-progress")?.textContent).toBe(
      "Looking for this work's page on the web…",
    );
    expect(row(FAMOUS.id).querySelector(".cite-web-note-progress")).toBeNull();
    await draw(owner({ bibliography: artefact([CENTRAL, FAMOUS]), webNoting: CENTRAL.id, webNoteStage: "checking" }));
    expect(row(CENTRAL.id).querySelector(".cite-web-note-progress")?.textContent).toBe("Checking the note against the page…");
  });

  it("says that the search found no page it could be sure of", async () => {
    await draw(owner({ bibliography: artefact([CENTRAL]), webNoteNone: CENTRAL.id }));
    expect(row(CENTRAL.id).querySelector(".cite-web-note-none")?.textContent).toBe(
      "We searched the web for this work's page and found none we could use.",
    );
  });

  it("is never drawn on a visitor's row, even if one carried it", async () => {
    await drawVisitor(artefact([{ ...CENTRAL, webNote: WEB_NOTE }]) as unknown as PublicBibliography);
    expect(row(CENTRAL.id).querySelector(".cite-blurb")).toBeNull();
  });
});
