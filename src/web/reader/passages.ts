/**
 * **Which passages the article is marked with, and which of them is rung —
 * decided once, for every mode.**
 *
 * Five bands resolve passages and push a `Found[]` up to `Reader`: Ideas,
 * Quotes, Timeline, Referee and Search. They keep five separate slots on
 * purpose — an outgoing band's cleanup must not erase an incoming band's
 * publication, and the history of that is in `Reader` beside each `useState`
 * and in docs/plans/260826ac-ideas-mode.md. This file is the other half: given
 * the mode, **which slot is the page actually drawing from**.
 *
 * ## Why it is a function, and why it is total
 *
 * It was two independent ternary chains inside `Reader` until 2026-09-06:
 *
 * ```ts
 * const passages    = mode === "ideas" ? ideaFound : … : found;
 * const openPassage = mode === "ideas" ? openOccurrence : … : openHit;
 * ```
 *
 * Two things were wrong with that, and only one of them was cosmetic.
 *
 * - **They agreed by coincidence.** Two chains testing `mode` in the same order
 *   and ending in the same slot is a convention, not a check, so a mode added
 *   to one and not the other would have marked one band's passages and rung
 *   another band's key. Returning both halves together makes that unsayable:
 *   `buildHitMarks(found, openKey, …)` can only ever be handed one slot's pair.
 * - **Nine modes inherited Search's results.** Both chains ended `: found` /
 *   `: openHit`, so Plain, Hierarchy, Chat, Glossary, Summary, Diagram,
 *   Learn, Outline and Debate were all reading Search's slot. That drew one
 *   painted frame of Search's marks on the way into Plain until 2026-09-06,
 *   when `usePassageLifecycle` made every producer's unmount clear a *layout*
 *   cleanup — so **the frame was already gone before this file existed**. What
 *   was left is worse-wearing than a frame: the modes that are correct only
 *   because a producer in another file says goodbye properly. The switch below
 *   answers `NOTHING` for each of them, so they no longer depend on it.
 *
 * The `never` default is the idiom in visitor.ts § `visitorGap`: a fifteenth
 * mode is a compile error here rather than a mode that quietly shows the last
 * band's marks. That, and the exhaustive `modeBand()` switch in Reader.tsx, are what
 * docs/project/mode.md now sends a maintainer to.
 *
 * docs/plans/260906c-separate-article-access-reader-composition-and-mode-controllers.md
 * § Stage 4b, and docs/plans/260905e-main-app-architecture-review.md § A3.
 */
import type { BandMode } from "../../modes.js";
import type { Found } from "../search-hits.js";
import { GENERIC_RAIL_MARKS, type RailMarks, SEARCH_RAIL_MARKS } from "../spine-key.js";

/**
 * One producer's pair: the passages it has published, and which of them the
 * reader last pressed.
 *
 * `openKey` is `null` for a band that has nothing rung — and for Promises, which
 * has no key at all, that is the only value it can take. The two fields travel
 * together everywhere, which is the point of the type.
 */
export interface PassageSlot {
  readonly found: Found[];
  readonly openKey: string | null;
}

/**
 * The five slots `Reader` holds, named by the mode that writes each one.
 *
 * `referee` is written by two bands — Criteria and Promises — which is the one
 * slot shared by a pair of producers, and why the passage lifecycle clears in a
 * layout cleanup (docs/postmortems/260906d-one-publication-slot-two-producers-two-commit-phases.md).
 * `search` is the slot whose band names its half `openHit`/`onOpenHit`; the
 * name stops at the band's props, and here it is a key like the others.
 */
export interface PassageSlots {
  readonly ideas: PassageSlot;
  readonly quotes: PassageSlot;
  readonly timeline: PassageSlot;
  readonly referee: PassageSlot;
  readonly search: PassageSlot;
  /**
   * The Skim's current stop, and only it: one quote's passage, rung.
   * Published by `SkimBand` through `usePassageLifecycle`, so leaving
   * the mode clears it (src/web/modes/skim/SkimMode.tsx).
   */
  readonly skim: PassageSlot;
}

/**
 * **No passages, as one array for the life of the module.**
 *
 * Not a fresh `[]` per call, and this is a performance fact rather than
 * tidiness: `hitMarks`, `hitStrength`, `hitHues` and `hitBlocks` are all memos
 * keyed on this array by identity, so a new empty array every render would
 * rebuild every block's marks on every render — in Plain, where there is
 * nothing to draw at all. Same rule as `NO_EVENTS`, `NO_QUOTES`, `NO_TERMS` and
 * `NO_SEARCHES`, and the same rule the empty slots in reader-capability.ts
 * follow.
 *
 * Exported so a test can assert that every non-producer shares it *by identity*,
 * which is the only way that property can be checked at all.
 */
export const NO_FOUND: Found[] = [];

/**
 * The answer for a mode with no passage producer — one object, for the same
 * reason `NO_FOUND` is one array.
 */
const NOTHING: PassageSlot = { found: NO_FOUND, openKey: null };

/**
 * **The mode → slot mapping, total over `BandMode`.** Marginalia is not in it: since 2026-10-01 its column is a
 * switch beside the band (`?margin=1`) and marks nothing inside the prose — the
 * dashed underlines for ideas are deferred
 * (docs/plans/261001d-annotations-mode-marginalia-in-a-right-hand-column.md,
 * docs/plans/261001i-annotations-column-beside-a-band-mode.md).
 *
 * Every arm returns a whole `PassageSlot` rather than picking a field out of
 * one, so the marks and the ring can never come from different bands.
 */
export function selectPassages(mode: BandMode, slots: PassageSlots): PassageSlot {
  switch (mode) {
    case "ideas":
      return slots.ideas;
    case "quotes":
      return slots.quotes;
    case "timeline":
      return slots.timeline;
    case "referee":
      return slots.referee;
    /* **Named rather than fallen into**, which is the whole change: this arm
       used to be the end of a ternary chain, and every other mode reached it. */
    case "search":
      return slots.search;
    /* The stop the reader is standing on — one passage, so the paragraph bar
       and the rail point at exactly where the route has put them, and the ring
       says which phrase. docs/plans/260928a-trajectory-mode-skim-a-paper-at-increasing-depth.md
       § Prose. */
    case "skim":
      return slots.skim;
    /* The ones with nothing to mark. `plain` has no band at all; `chat`,
       `glossary`, `summary`, `diagram`, `learn`, `structure` and `sources`
       have one that publishes no passages — verified rather than
       assumed for chat and remember when they moved
       (docs/plans/260906c… § Stage 2), and `glossary`'s selection is a
       different currency (`termSelections`) that never reaches this state. */
    case "plain":
    case "chat":
    case "glossary":
    case "summary":
    case "diagram":
    case "learn":
    /* Structure marks nothing in the prose, in either face: it is navigation
       over the tree, so every row of it is already a door into a passage rather
       than a claim about one. A mode that lit its own rows' blocks in the prose
       would mark the whole article. */
    case "structure":
    /* Sources marks nothing, in any of its five sub-modes. Bibliography
       (Citations until 2026-10-09): a row's "first cited" is a jump to one
       block, not a selection, and selecting a work to mark every passage that
       cites it (`?cite=`, a `Found` producer) is deferred —
       docs/plans/260911g-citations-mode.md § What is deliberately not built.
       Not cited, Links, Reception and Claims: a row is a page on the web,
       and a claim's passage is a jump. */
    case "sources":
    /* FAQ marks nothing in v1 either: each passage under a question is a jump,
       and a `?faq=` selection that marks a question's passages in the prose is
       deferred — docs/plans/260916d-faq-mode.md § Deferred. */
    case "faq":
    /* Explanations marks nothing in this version: each quote is a jump. The
       prose underline Greg asked for is the plan's deferred stage 3, which
       needs its own overlap design — docs/plans/261028c-explanations-of-confusing-passages-and-sources-feeding-the-margin.md. */
    case "explanations":
      return NOTHING;
    default: {
      /* The compiler being made to say that every mode has been given an
         answer. A fifteenth mode goes red here, at the point it is added,
         rather than silently drawing whichever slot the last arm happened to
         name. visitor.ts § `visitorGap` is the same idiom. */
      const unhandled: never = mode;
      return unhandled;
    }
  }
}

/* Module constants, not literals in the switch: `Spine` is memoised and this is
   called on every `Reader` render, so a fresh object each time would redraw the
   rail on every scroll tick (Spine.tsx § memo). */
const IDEA_RAIL_MARKS: RailMarks = {
  label: "this idea",
  one: "passage of this idea",
  many: "passages of this idea",
};
const EVENT_RAIL_MARKS: RailMarks = {
  label: "this event",
  one: "passage of this event",
  many: "passages of this event",
};
const REFEREE_RAIL_MARKS: RailMarks = {
  label: "referee passages",
  one: "referee passage",
  many: "referee passages",
};

/**
 * **What the spine's lane marks are, in the open mode's words** — the label the
 * spine card's key puts beside their swatches (src/web/spine-key.tsx; plan
 * 261020e). Total over `BandMode` for `selectPassages`' reason: a mode that
 * starts publishing passages has to say here what its marks are, or the key
 * would call them something else's. **What that does not catch** (GPT Sol, plan
 * review F4): a mode already listed below that starts publishing passages
 * keeps its generic words until somebody comes here — so a mode added to
 * `selectPassages`' passage arms should be moved to a named arm here too.
 *
 * Only the modes whose slot can reach the lane need a real answer: Quotes' and
 * Skim's passages are quotes, which `railFound` sends to their own strip.
 */
export function railMarks(mode: BandMode): RailMarks {
  switch (mode) {
    case "search":
      return SEARCH_RAIL_MARKS;
    case "ideas":
      return IDEA_RAIL_MARKS;
    case "timeline":
      return EVENT_RAIL_MARKS;
    case "referee":
      return REFEREE_RAIL_MARKS;
    case "quotes":
    case "skim":
    case "plain":
    case "chat":
    case "glossary":
    case "summary":
    case "diagram":
    case "learn":
    case "structure":
    case "sources":
    case "faq":
    case "explanations":
      return GENERIC_RAIL_MARKS;
    default: {
      const unhandled: never = mode;
      return unhandled;
    }
  }
}

/**
 * **What the PROSE is marked with: the open mode's passages, plus the quotes,
 * which are marked in every mode.**
 *
 * Greg, 2026-09-08 (SPIDERYARN-READING2-2P): *"Always show them in the text
 * view, even if we're not in quotes mode."*
 *
 * A second, narrower question beside `selectPassages` rather than a loosening of
 * it. `selectPassages` stays a **pick**, and it keeps owning everything that can
 * only be about one band — the ring, and the three block-level projections
 * below.
 *
 * ## The three consumers this must NOT reach, and why
 *
 * `Reader` feeds its chosen slot to four things, and only the first may see the
 * quotes:
 *
 * | consumer | draws | gets the quotes? |
 * |---|---|---|
 * | `buildHitMarks` | the marks under the phrases | **yes** — this function |
 * | `blockStrength` | the paragraph's left bar | no |
 * | `blockHues` | that bar's colour segments | no |
 * | `blockMatches` | the spine rail's lanes | no |
 *
 * Neither exclusion is fastidiousness; each is a channel a quote would destroy.
 *
 * - **`blockStrength` reads `confidence === null ? 1`, and a quote's confidence
 *   *is* `null`.** So a quote lying in a paragraph a hedged search also matched
 *   would repaint that paragraph's bar at full strength — overwriting the one
 *   channel that says how sure the model was. That is exactly the wash bug
 *   docs/plans/260907c-…md removed from `baseMarks`, arriving by the other door.
 * - **`blockHues` de-duplicates by slot, and every quote has `slot: 0`** —
 *   which is the *first saved search's* colour, because `resolveQuotes` gives
 *   them all one slot so the rail packs one lane. A quote would paint a segment
 *   in a search's hue, and where that search was the first, the two would
 *   collapse into a single segment.
 *
 * In quotes mode none of this arises: the picked slot *is* the quotes, so they
 * keep their one rail lane and their bar exactly as they were designed to.
 *
 * ## Identity, which is a correctness-adjacent performance fact
 *
 * `hitMarks` caches its work on the `Found[]` **by identity** in a `WeakMap`
 * (search-hits.ts § `unpressed`), and `NO_FOUND` is shared by every non-producer
 * and asserted to be shared *by identity* in
 * tests/every-mode-says-which-passages-it-marks.test.ts. So this returns one
 * side unchanged whenever it can, and only a genuine two-sided merge allocates —
 * which `Reader` then memoises.
 *
 * **No de-duplication**, and that was in the first draft of the plan as a belt.
 * `Found.key` is unique only *within one result set* (search-hits.ts § `Found`)
 * and nothing in the type promises it across two independently generated ones,
 * so a collision would become a silently dropped passage or a ring on the wrong
 * kind of mark — in exchange for guarding a case the identity check already
 * covers. A belt that can drop a passage is not a belt. GPT Sol, 2026-09-08.
 */
export function proseFound(active: Found[], quotes: Found[]): Found[] {
  /* Quotes mode, where the picked slot is the quotes themselves. Checked first
     because it is the case the length tests below would answer wrongly — by
     concatenating the list with itself. */
  if (active === quotes) return active;
  if (quotes.length === 0) return active;
  if (active.length === 0) return quotes;
  /* **Skim's passage is a quote's own `Found`**, the same object
     `useQuoteMarks` built (`resolveSkimStop` in search-hits.ts hands it
     back rather than resolving a second copy), so concatenating would draw that
     phrase twice, one mark on top of the other. This is **identity**, not the
     key comparison the paragraph above refuses: an object that is in both lists
     is one passage by construction, whereas two keys that happen to match are
     only a coincidence. When every active passage is already a quote, the
     quotes come back unchanged, which also keeps `hitMarks`' identity cache. */
  const inQuotes = new Set(quotes);
  const extra = active.filter((f) => !inQuotes.has(f));
  if (extra.length === 0) return quotes;
  return [...extra, ...quotes];
}

/**
 * **What the rail's search lanes and a band's "N search matches" count are
 * about: the open mode's passages, less any quote.**
 *
 * Since 2026-10-02 the quotes have a strip of their own down the rail's left
 * edge, in every mode and in their outline colour (spine-marks.ts §
 * `quoteRailMarks`; Greg, spya-yd2c47). So a quote in a lane would be drawn
 * twice — and in `--cat-0`, the first saved search's colour, because every
 * quote's `slot` is `0` — and counted as a search match. Two modes hand the
 * rail quotes: Quotes, whose slot *is* the quotes, and Skim, whose stop is a
 * quote's own `Found` (`resolveSkimStop`). Filtering by `quoteStroke` rather
 * than by mode catches both and any later one. GPT Sol's plan review, P1-1.
 *
 * Returns `active` itself when there is nothing to take out, for the identity
 * reason `proseFound` gives.
 */
export function railFound(active: Found[]): Found[] {
  if (!active.some((f) => f.quoteStroke !== null)) return active;
  const kept = active.filter((f) => f.quoteStroke === null);
  return kept.length === 0 ? NO_FOUND : kept;
}
