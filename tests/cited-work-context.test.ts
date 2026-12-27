/**
 * **What one cited work is, as the article gives it, and the page matched to
 * it** — src/cited-work-context.ts, which chat's `read_cited_work` aims its
 * paper read with. No network, no database.
 */
import { describe, expect, it } from "vitest";

import { CITED_WORK_PASSAGE_CAP, citedWorkContext, matchedPageUrlOf } from "../src/cited-work-context.js";
import type { BlockId, CitationFind, CitationLookup, CitedWork } from "../src/types.js";

const A = "spya-aaaaaa" as BlockId;
const B = "spya-bbbbbb" as BlockId;
const C = "spya-cccccc" as BlockId;
const D = "spya-dddddd" as BlockId;

const BLOCKS = [
  { id: A, text: "First paragraph cites Kaplan." },
  { id: B, text: "Second paragraph cites Kaplan again." },
  { id: C, text: "Third." },
  { id: D, text: "A fourth citing paragraph, past the cap of three." },
];

function work(over: Partial<CitedWork> = {}): CitedWork {
  return {
    id: "spya-nvstga",
    key: "k",
    title: "Scaling Laws",
    authors: "Kaplan",
    year: "2020",
    why: "The curve.",
    reference: { blockId: D, quote: "Kaplan 2020", start: 0 },
    mentions: [],
    citedAt: [A, B, C, D],
    firstCited: A,
    citedInBody: true,
    url: "https://arxiv.org/abs/2001.08361",
    linkFrom: "arxiv",
    ...over,
  };
}

const textOf = (blocks: typeof BLOCKS) => (id: string) => blocks.find((b) => b.id === id)?.text;

describe("the cited work's context", () => {
  it("sends the first-cited paragraph and up to two more, each capped", () => {
    const long = [{ id: A, text: "x".repeat(CITED_WORK_PASSAGE_CAP + 50) }, ...BLOCKS.slice(1)];
    const context = citedWorkContext(work(), textOf(long));
    expect(context.passages).toHaveLength(3);
    expect(context.passages[0]).toHaveLength(CITED_WORK_PASSAGE_CAP);
    expect(context.passages[1]).toBe("Second paragraph cites Kaplan again.");
    expect(context.reference).toBe("Kaplan 2020");
  });

  it("uses the article's whole reference-list entry when one was recovered", () => {
    const context = citedWorkContext(
      work({ entry: "Kaplan et al. Scaling Laws for Neural Language Models. 2020." }),
      textOf(BLOCKS),
    );
    expect(context.reference).toBe("Kaplan et al. Scaling Laws for Neural Language Models. 2020.");
  });
});

describe("the matched page", () => {
  const LOOKUP: CitationLookup = {
    state: "unreadable",
    host: "arxiv.org",
    searches: 1,
    model: "m",
    at: "2026-09-30T00:00:00.000Z",
    contextHash: "ctx",
    evidenceHash: "evi",
  };
  const FIND: CitationFind = {
    url: "https://arxiv.org/abs/2001.08361",
    host: "arxiv.org",
    searches: 1,
    model: "m",
    at: "2026-09-30T00:00:00.000Z",
    lookup: LOOKUP,
  };

  it("is the stored find's address while the row's lookup is the one stored on it", () => {
    expect(matchedPageUrlOf(work({ lookup: LOOKUP }), FIND)).toBe("https://arxiv.org/abs/2001.08361");
  });

  it("is nothing when the row has no current lookup, or the find is missing or carries none", () => {
    const { lookup: _lookup, ...bare } = FIND;
    expect(matchedPageUrlOf(work(), FIND)).toBeNull();
    expect(matchedPageUrlOf(work({ lookup: LOOKUP }), null)).toBeNull();
    expect(matchedPageUrlOf(work({ lookup: LOOKUP }), bare)).toBeNull();
  });

  it("is nothing when the find has been replaced since the row was read", () => {
    for (const other of [{ contextHash: "other" }, { evidenceHash: "other" }]) {
      expect(matchedPageUrlOf(work({ lookup: LOOKUP }), { ...FIND, lookup: { ...LOOKUP, ...other } })).toBeNull();
    }
  });

  it("is nothing for a page that was not identified as the work, or gave no extract", () => {
    for (const state of ["not-identified", "no-extract"] as const) {
      const lookup: CitationLookup = { ...LOOKUP, state };
      expect(matchedPageUrlOf(work({ lookup }), { ...FIND, lookup })).toBeNull();
    }
  });
});
