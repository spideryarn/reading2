/**
 * **An id in our format that a page shipped is not an id of ours** — Greg's
 * reply `spya-karu69` to q-ecprm5, 2027-01-01; plan 270102a § 2.
 *
 * Until then stage 3 reused any `id="spya-…"` it found in the document, so a
 * page could name the id of somebody else's paragraph and take every comment
 * on it. Ids come from the previous run, matched by words, or are minted.
 */
import { JSDOM } from "jsdom";
import type { AgreedReplacement } from "../src/types.js";
import { describe, expect, it } from "vitest";

import { IdsNotCarried, NoBlocksProduced, ReplacementChanged, blocksArtefact, replacementOf, runBlocks, splitIntoBlocks } from "../src/blocks.js";
import { STEPS } from "../src/pipeline.js";
import { nullCheckpointStore } from "../src/store/checkpoints.js";
import { memoryArtefacts } from "./helpers/memory-artefacts.js";

const FIRST = "The opening paragraph, which a reader has commented on.";
const SECOND = "A second paragraph, about something else entirely.";
const page = (body: string) => `<!doctype html><html><head><title>T</title></head><body><article>${body}</article></body></html>`;
const ORIGINAL = page(`<p>${FIRST}</p><p>${SECOND}</p>`);

describe("an id in our format, in a page we fetched", () => {
  it("removes forged names and ids even from nested template fragments", () => {
    const forged = "spya-abcdef";
    const result = splitIntoBlocks(page(
      `<p>Text <template><template><span id="${forged}" name="${forged}">t</span></template></template></p>`,
    ));
    expect(result.html).not.toContain(forged);
    expect(result.blocks[0]!.html).not.toContain(forged);
  });

  it("cannot move a comment to another paragraph", () => {
    const before = splitIntoBlocks(ORIGINAL).blocks;
    const [a, b] = [before[0]!.id, before[1]!.id];
    /* The page swaps the two labels and leaves the words where they were. */
    const after = splitIntoBlocks(page(`<p id="${b}">${FIRST}</p><p id="${a}">${SECOND}</p>`), before);
    expect(after.blocks.map((x) => [x.id, x.text])).toEqual([[a, FIRST], [b, SECOND]]);
  });

  it("cannot hand an old id to new words, or keep the real paragraph from its own", () => {
    const before = splitIntoBlocks(ORIGINAL).blocks;
    const a = before[0]!.id;
    const after = splitIntoBlocks(page(`<p id="${a}">Something the site would like the comment to be about.</p><p>${FIRST}</p>`), before);
    expect(after.blocks[0]!.id).not.toBe(a);
    expect(after.blocks[1]!.id).toBe(a);
  });

  it("is not believed on a first import either", () => {
    const { blocks, html } = splitIntoBlocks(page(`<p id="spya-k3m9qt">${FIRST}</p>`));
    expect(blocks[0]!.id).not.toBe("spya-k3m9qt");
    expect(html).not.toContain("spya-k3m9qt");
  });

  it("is left on nothing, where a link to the paragraph would land first", () => {
    const before = splitIntoBlocks(ORIGINAL).blocks;
    const a = before[0]!.id;
    const forged = page(`<div id="${a}"><p>Decoy <span id="${a}">one</span> <a name="${a}">two</a></p></div><p>${FIRST}</p>`);
    const after = splitIntoBlocks(forged, before);
    expect(after.blocks[1]!.id).toBe(a);
    const doc = new JSDOM(after.html).window.document;
    expect([...doc.querySelectorAll(`[id="${a}"], [name="${a}"]`)].map((el) => el.textContent)).toEqual([FIRST]);
  });

  /* A copy saved out of Spideryarn and added again links to its own paragraphs by these names. */
  it("still works as the page's own link target", () => {
    const { blocks } = splitIntoBlocks(page(`<p>See <a href="#spya-k3m9qt">below</a>.</p><p id="spya-k3m9qt">${SECOND}</p>`));
    expect(blocks[0]!.html).toContain(`href="#${blocks[1]!.id}"`);
  });

  /* Five production articles hold our ids in stage 2's own column, from before
     the two documents were separate. Their ids come from the baseline. */
  it("costs an old stored document none of its ids", () => {
    const first = splitIntoBlocks(ORIGINAL);
    const again = splitIntoBlocks(first.html, first.blocks);
    expect(again.blocks).toEqual(first.blocks);
    expect(again.html).toBe(first.html);
    expect(again.stats).toMatchObject({ carried: 2, minted: 0 });
  });
});

describe("the one agreed replacement", () => {
  const previous = splitIntoBlocks(ORIGINAL).blocks;
  const rewritten = page("<p>Not one word of this was there before.</p>");
  const agreed = replacementOf(previous, splitIntoBlocks(rewritten).blocks);
  const run = (agreed?: AgreedReplacement, extractedHtml = rewritten, was = previous) =>
    runBlocks({ slug: "a", extractedHtml, previous: was, agreed });

  it("is refused without the owner's word, and allowed with it", () => {
    expect(() => run()).toThrow(IdsNotCarried);
    expect(run(agreed).blocks.map((b) => b.text)).toEqual(["Not one word of this was there before."]);
  });

  it("is refused when the article is no longer the one the owner was asked about", () => {
    /* One character, so the paragraph keeps its id: comparing ids alone missed it (Sol F4). */
    const edited = previous.map((b, i) => (i === 0 ? { ...b, text: `${b.text}!` } : b));
    expect(() => run(agreed, rewritten, edited)).toThrow(IdsNotCarried);
  });

  it("is refused when the same page is read differently from what the owner was shown", () => {
    expect(() => run(agreed, page("<p>Not one word of this was there before, or agreed to.</p>"))).toThrow(IdsNotCarried);
  });

  it("checks a changed reading even when a paragraph now carries", () => {
    const different = page(`<p>${FIRST}</p><p>New and unseen.</p>`);
    expect(() => run(agreed, different)).toThrow(ReplacementChanged);
    expect(run(undefined, different).blocks[0]!.id).toBe(previous[0]!.id);
  });

  it("checks a changed baseline even when it now contains the proposed text", () => {
    const changed = splitIntoBlocks(page(`<p>${FIRST}</p><p>Not one word of this was there before.</p>`), previous);
    expect(() => run(agreed, rewritten, changed.blocks)).toThrow(ReplacementChanged);
  });

  it("does not turn a changed title into an ordinary re-fetch when a paragraph carries", async () => {
    const store = memoryArtefacts();
    store.plant("a", "blocks", "blocks", blocksArtefact(previous));
    store.plant("a", "extract", "extractedHtml", ORIGINAL);
    store.plant("a", "extract", "meta", { slug: "a", title: "Different title" });
    await expect(STEPS.blocks.run({
      slug: "a", power: "standard", report: () => {}, preview: () => {},
      signal: new AbortController().signal, cacheArticle: false,
      replacing: { raw: {}, title: "Shown title", agreed },
    }, store, nullCheckpointStore())).rejects.toThrow("[jb-replacement-changed]");
  });

  it("never lets an empty page through", () => {
    expect(() => run(agreed, page(""))).toThrow(IdsNotCarried);
    expect(() => run(replacementOf(previous, []), page(""))).toThrow(NoBlocksProduced);
  });
});
