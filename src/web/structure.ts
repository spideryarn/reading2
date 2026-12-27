/**
 * Structure mode's projection: the document's shape as two linked columns.
 *
 * Column A is every part of the piece. Column B is the sections of the part the
 * reader is standing in, with the current one expanded. The second is always the
 * inside of the row marked in the first — Miller columns, with the difference
 * that neither column ever scrolls: each spends its height down a ladder
 * instead.
 *
 * ## One selection model, and it is the constraint the whole file is shaped by
 *
 * `currentPart` and `currentSection` are computed **once**, from `focusRow`, and
 * both columns and every rung candidate are derived from that one answer. The
 * ladders decide *how much* is drawn; they never decide *what is current*.
 *
 * That is `structure-list.ts`'s rule and it is here for the same reason, made worse by
 * there being two columns: when two copies of "which row is the reader in"
 * disagree, nothing errors — column A marks one part while column B lists
 * another part's sections, and it looks entirely plausible. The repo has already
 * paid for this once, in Summary's outline renderer and its `currentEntryId`
 * walk (both removed with that outline on 2026-10-01, plan 261001p).
 *
 * Pure, and takes no DOM. Which rung actually fits is decided by the panel
 * measuring the candidates this builds.
 *
 * docs/plans/260907c-structure-mode-as-a-third-mode-behind-the-experimental-switch.md
 */
import type { BlockId, NodeId } from "../types.js";
import { navLabelVoice, nodeLabel, titleVoice, type SummaryNode } from "./tree.js";
import { type MatterRange, coveredByStretches } from "./matter-view.js";
import type { Voice } from "./voice.js";

/**
 * How far down each column's ladder we got. Every rung is all-or-nothing within
 * its level: a partly-drawn level is a lie about the structure.
 *
 * Column A:
 *  1  every part, one line each      — if this will not fit, nothing will
 *  2  + a gist on the current part
 *  3  + gists on its near neighbours
 *  4  + a gist on every part
 *
 * Column B:
 *  1  the current part's sections, one line each
 *  2  + a gist on the current section
 *  3  + the current section's paragraphs
 *  4  + gists on the near sections
 *  5  + a gist on every section
 *
 * **The paragraphs come before the neighbours' gists**, and the order is
 * The list face's argument transplanted: the expensive rung goes after the cheap
 * valuable ones, or it never gets drawn. Here it is third rather than last
 * because paragraphs are what column B is *for* — they are the level the reader
 * is actually in — where in the list they restate prose already on screen.
 */
export type RungA = 1 | 2 | 3 | 4;
export type RungB = 1 | 2 | 3 | 4 | 5;

export const RUNGS_A: readonly RungA[] = [1, 2, 3, 4];
export const RUNGS_B: readonly RungB[] = [1, 2, 3, 4, 5];

/**
 * The most paragraphs rung 3 will draw.
 *
 * The list face's number and its reasoning: Noema's "Brains Are Not Computers"
 * has 26 paragraph children where its neighbours have 3 to 5, so expanding it
 * inserts twenty-six rows on crossing one boundary. A section with more
 * paragraphs than this gets **none of them and an honest total instead** — never
 * a truncated list, which would say the section ends where the list does, and
 * never a centred window, which would say we know which paragraph the reader is
 * on. See `PARAGRAPH_IS_NEVER_CURRENT`.
 */
export const PARAGRAPH_CAP = 8;

/**
 * **There is no centre to window a paragraph list around, so it is never
 * windowed and never counted from.**
 *
 * `focusRow` is frontier-granular — the first row of the section or sub-section
 * under the focus line (position.ts § `structureFrontier`) — while `?at=` stays
 * at the section level. So nothing on this page knows which paragraph inside
 * that item the reader is on.
 *
 * `structure-list.ts` § `PARAGRAPHS_ARE_NEVER_CURRENT` draws the consequence for the
 * *mark*. This is the consequence for the *window*: a centred paragraph window
 * with "12 earlier" and "9 later" beside it is that same false claim with two
 * numbers attached, and it would centre on the section's first paragraph every
 * time, on every article, for ever.
 *
 * The sibling levels are different and the difference is exactly the available
 * signal: which **part** and which **section** the reader is in is what
 * `focusRow` means, so those two may be windowed and counted. GPT Sol's review
 * of the plan, finding 3, 2026-09-07.
 */
const PARAGRAPH_IS_NEVER_CURRENT = false;

export type RowKind = "part" | "section" | "subsection" | "paragraph";

/**
 * **What a row's hover card says — and it is defined as what the panel is *not*
 * already showing.**
 *
 * Greg asked for the card on 2026-09-12: *"Add rich tooltips to Structure mode
 * (so I can see summary of that bit of the text)"*. The difficulty is not
 * drawing it but keeping it from being noise, because these two columns already
 * say a great deal: the ladder prints a gist on the current row from rung 2, and
 * **column B is the current part's list of sections**. A card repeating either
 * is the failure docs/project/tooltips.md names outright — *a hover that costs a
 * reader a second to discover they knew it already is worse than no card*.
 *
 * So every field here is conditional on the drawing, which is why the card is
 * computed in `attachCards` below, after both columns exist, rather than in
 * `makeRow` where the row's own facts are assembled.
 *
 * **A narrow value and not the `SummaryNode`.** That is GPT Sol's correction to
 * the spine's `BandCard` (2026-08-28) and it transfers unchanged: handing the
 * card the node hands it every sibling, every grandchild and the parent's own
 * gist in order to render three lines, most of which the card is not allowed to
 * show. It also makes *"is there anything left to say"* a pure question a test
 * can ask with no DOM, which is the only way to check a suppression — a browser
 * can show that a card appeared and cannot show that the right one was withheld.
 */
export interface StructureCard {
  /** The one sentence from the tree — only where the row is not printing it. */
  gist?: string;
  /**
   * Standing in for a gist there is none of.
   *
   * **Only where the row has a real title**, which is `BandCard`'s rule and the
   * half that is easy to drop: with no title `rowText` has already used the
   * navLabel as the row's own text, and repeating it underneath in italics reads
   * as a rendering fault rather than as a summary.
   */
  navLabel?: string;
  /**
   * What is inside, in the order the document has them, capped at
   * `CARD_CHILDREN` — and empty when those children are already on screen, or
   * when the page is in no position to name them (`cardFor`'s `showChildren`).
   *
   * This is the half the panel genuinely cannot give: column B shows the inside
   * of the **current** part and of no other, so for every other part in column A
   * the card is the only preview there is.
   */
  children: { id: NodeId; text: string; voice: Voice }[];
  /**
   * How many the cap left off. **Counted after the unnameable ones are
   * dropped**, never before — a child with neither title nor navLabel is not a
   * row anybody could be shown (`rowText`), so counting it makes "+ N more" a
   * promise the card cannot keep. The spine paid for this one.
   */
  more: number;
}

/** Beyond this many, the list stops being scannable at a glance. `BandCard`'s number. */
const CARD_CHILDREN = 5;

export interface StructureRow {
  id: NodeId;
  kind: RowKind;
  /** "3.2" — the reader's address, and blank on the apparatus. */
  number: string;
  /** The line itself. Never empty — a node with no text gets no row at all. */
  text: string;
  /**
   * Whose words `text` is: a title is the author's heading kept or the model's
   * (tree.ts § `titleVoice`); a navLabel is the model's, or the author's when
   * the node starts at a heading (§ `navLabelVoice`). StructurePanel puts the
   * face on it with `voiceClass`.
   */
  voice: Voice;
  /** Where clicking it goes — the row's first block. */
  blockId: BlockId;
  startRow: number;
  endRow: number;
  /** One sentence, present only on the rows the rung reached. */
  gist?: string;
  /**
   * What hovering this row would add to what is already drawn, or `null` when it
   * would add nothing — see `StructureCard`. `null` rather than an optional
   * field, so "there is no card" is one state the compiler can see rather than a
   * property that may or may not be there.
   */
  card: StructureCard | null;
  /** The reader is inside this row. Never true of a paragraph. */
  here: boolean;
  /** Already read: this row ends above the reader. */
  before: boolean;
  /** The apparatus — one row, never expanded, never given a gist. */
  supplement: boolean;
  /**
   * **Wholly front or back matter** — the abstract, the references — which
   * the prose folds to stubs (matter-view.ts): inside one stretch, or inside
   * stretches back to back. Drawn faint with the stub's ⓘ; its number and
   * label are kept, because it is still part of the piece, and pressing it
   * opens every stretch within it and jumps there (fold.ts §
   * `openStretchesWithin`). By index, never by comparing ids
   * (matter-view.ts § `coveredByStretches`; plan review of 261018a, F9).
   */
  matter: boolean;
  /**
   * **The current section's sub-sections, carried on its own row** (plan
   * 261029a § Stage 1b). Present only on the current section of column B, and
   * only when its children are sub-sections rather than paragraphs. On the row
   * and not spliced into the column, so the panel draws them inside the
   * section's own `<li>` and every measure and window sees the section and its
   * sub-sections as **one row**: a window can keep the unit or drop it, never
   * cut it in half (Sol's PR-4). When the reader is in one of them, it is the
   * one `here` sub-section and carries the gist the section would otherwise
   * print.
   */
  subs?: StructureRow[];
}

export interface StructureColumn {
  rows: StructureRow[];
  /**
   * Rows the window left off each end, as counts to draw — "12 earlier",
   * "9 later". Zero means there is nothing hidden, not that the count is
   * unknown; a column with no window has both at zero.
   *
   * **`rows.length + earlier + later` is the number of *drawable* siblings, not
   * the number of children in the tree**, and the two differ by however many
   * `rowText` dropped for having no title and no navLabel. A browser pass found
   * this as an off-by-one — 1,118 against a tree node with 1,119 children
   * (2026-09-07) — and it is the right answer rather than a defect: a node with
   * nothing to say cannot be counted as a row the reader could have seen, since
   * there is no wording that would put it on screen. Counting it would make the
   * counter a promise the panel can never keep.
   */
  earlier: number;
  later: number;
}

export interface StructureProjection {
  columnA: StructureColumn;
  columnB: StructureColumn;
  /** Column B's quiet header: the part its rows are the inside of. */
  ofPart: { id: NodeId; number: string; text: string; voice: Voice } | null;
  /**
   * How many paragraphs the current section has, when none of them are drawn
   * and the reader would otherwise not know the section is unusually large.
   *
   * `null` when they *are* drawn, or when the rung never reached them, or when
   * the section is small enough that the number says nothing. A number here is
   * the honest half of what a centred window would have claimed —
   * `PARAGRAPH_IS_NEVER_CURRENT`.
   */
  paragraphTotal: number | null;
  rungA: RungA;
  rungB: RungB;
  /**
   * How many sub-sections the current section has when they were **not**
   * opened (`openSubs: false`, which the panel asks for when the open unit
   * will not fit), so the column can say so; `null` when there are none, or
   * when they are drawn.
   */
  subsTotal: number | null;
}

/**
 * What a row says, and the one place the navLabel fallback is allowed.
 *
 * The same rule and the same reason as `structure-list.ts` § `rowText`: a `navLabel` is
 * a pointer to prose and must never stand *in place of* prose that could be
 * shown, and here it never does, because this is navigation chrome. The case is
 * real and came out of the corpus rather than the docs — `revistes-ub-30977` has
 * two depth-2 nodes with no children, one with an empty title and a navLabel and
 * one with neither. Returning `null` for the second is what stops a blank row in
 * a list whose whole promise is "this is the shape of the document".
 *
 * The title is `SummaryNode.title`, the article's own number taken off, because
 * ours is drawn beside it (tree.ts; SPIDERYARN-READING2-4Q). The text and whose
 * words it is come from one call, tree.ts § `nodeLabel`, so they cannot disagree.
 */
function rowText(node: SummaryNode): { text: string; voice: Voice } | null {
  return nodeLabel(node, node.title);
}

/** Inclusive at both ends: `startRow`/`endRow` are row indices into `blocks`,
    and the first row of a node is the row a jump into it lands on, so an
    exclusive comparison would leave the reader unmarked exactly there. */
const contains = (n: SummaryNode, row: number) => row >= n.startRow && row <= n.endRow;

/** A node with children — a section rather than a paragraph by shape. The projected list:
    StructureBand builds its tree at full depth, so nothing is cut. */
const hasChildren = (n: SummaryNode) => n.children.length > 0;

function makeRow(
  entry: SummaryNode,
  kind: RowKind,
  /**
   * **Handed in, never recomputed.** This argument is the whole of the "one
   * selection model" claim in the docblock above, and until 2026-09-07 it was
   * not: `makeRow` ran its own `contains(entry, focusRow)` here, which is a
   * *second* answer to the question the walk below already asked.
   *
   * On a well-formed tree the two agree, which is exactly why the test named
   * "from one selection" passed over the old code — GPT Sol's code review,
   * finding 4. On a tree with overlapping sibling ranges they do not: the walk
   * picks the first containing part while this marked every containing part, so
   * the panel could light two rows and `windowed()` would then centre on the
   * wrong one. A comment claiming an invariant the code does not have is worse
   * than no comment.
   */
  here: boolean,
  focusRow: number,
  gist: string | undefined,
  matter: readonly MatterRange[],
): StructureRow | null {
  const label = rowText(entry);
  if (label === null) return null;
  const supplement = entry.supplement === true;
  return {
    id: entry.node.id,
    kind,
    /**
     * **A supplement wears no number.** `buildSummaryTree` numbers every child
     * positionally, so the apparatus would come out as "8" beside seven parts of
     * argument — telling the reader there is an eighth thing to read when there
     * are seven and then the endnotes. The same rule `structure-list.ts` and
     * `buildArcColumn` keep: the apparatus is in the structure and outside the
     * numbering.
     *
     * A row dropped for having no text keeps its siblings' numbers as they are.
     * Renumbering to close the gap would tell the reader the third part is the
     * second one, while the spine and Structure's list face still call it the
     * third.
     */
    number: supplement ? "" : entry.number,
    text: label.text,
    voice: label.voice,
    blockId: entry.node.range[0],
    startRow: entry.startRow,
    endRow: entry.endRow,
    ...(gist !== undefined && { gist }),
    /* Filled in by `attachCards` once both columns exist — what a card may say
       depends on what the *other* column turned out to draw, which is not known
       here. `null` rather than left out, so a row that never reaches that pass
       is a card-less row rather than a type error waiting to happen. */
    card: null,
    here,
    before: entry.endRow < focusRow,
    supplement,
    matter: coveredByStretches(entry.startRow, entry.endRow, matter),
  };
}

const NO_MATTER: readonly MatterRange[] = [];

/**
 * What hovering `row` would add, given what the panel turned out to draw.
 *
 * **`showChildren` is the caller's to answer.** A part's children are already on
 * screen when it is current, and a section's are already there when the
 * paragraph rung spliced them in; `allowParagraphs` also withholds a section's
 * whole child layer when the page may not show it. `allowNavLabels` is separate
 * because a shallow branch can end directly under a part: a titled section is
 * still safe to preview there, but its leaf `navLabel` is paragraph chrome and
 * must obey the same gate. A card is a smaller surface than a column and not a
 * quieter rule.
 */
function cardFor(
  entry: SummaryNode,
  row: StructureRow,
  showChildren: boolean,
  allowNavLabels: boolean,
): StructureCard | null {
  /**
   * **A paragraph row never gets one, and the reason is stronger than
   * tidiness.** Paragraph rows exist only when `allowParagraphs` is true, which
   * the band only sets when the prose is *beside* it rather than covering it
   * (StructureMode.tsx § `proseBeside`). So the paragraph itself is on screen a
   * few centimetres to the right, and a card summarising two sentences the
   * reader can already read is worse than no card.
   */
  if (row.kind === "paragraph") return null;

  /**
   * **Nor the apparatus.** `makeRow` never asks for a gist on a supplement and
   * `buildSummaryTree` never descends into one, so the endnotes are in the
   * structure and outside the argument — deliberately, in three places already.
   * A card would be the fourth place and the one that broke it: the only thing
   * it could carry is a `navLabel` standing in for the gist the apparatus is not
   * given, which is the withholding undone by a different door. The row already
   * says "Notes", and that is the whole of what there is to say.
   */
  if (row.supplement) return null;

  /* The row is printing it; see `StructureCard`. */
  const gist = row.gist === undefined ? entry.gist : undefined;

  const hasTitle = (entry.title ?? "").trim() !== "";
  const nav = entry.node.navLabel?.trim();
  const navLabel =
    allowNavLabels && entry.gist === undefined && hasTitle && nav ? nav : undefined;

  /* Named before counted, never counted before named — `StructureCard.more`.

     Title-first, like `rowText`, and not the spine's `navLabel || title`: this
     card's list and the column beside it must say the same words about the same
     node whenever both are permitted. The spine inverts it because its children
     are depth-3 leaves which have no titles at all, so the question never arises
     there. */
  const named = showChildren
    ? entry.children.flatMap((c) => {
        /* A shallow branch may end directly under a part: section by depth,
           paragraph by shape. Its title is still safe navigation structure, but
           its navLabel is paragraph chrome and obeys `allowParagraphs` by this
           separate gate. Using `rowText` here would leak that label through a
           non-current part's card even while the paragraph layer is withheld. */
        const title = c.title?.trim();
        const nav = allowNavLabels ? c.node.navLabel?.trim() : undefined;
        const text = title || nav || null;
        const voice: Voice = title ? titleVoice(c.node) : navLabelVoice(c);
        /* Keyed by the node's own id rather than by its words: two children of
           one node really can read alike — "Introduction" twice, or a repeated
           paragraph navLabel — and in React a duplicate key is a warning plus a
           list that reconciles to the wrong rows. `BandCard` keys by id for the
           same reason. */
        return text === null ? [] : [{ id: c.node.id, text, voice }];
      })
    : [];
  const children = named.slice(0, CARD_CHILDREN);

  /**
   * **The card needs something to say, and a word count is not something to
   * say.** An earlier draft carried the row's length and a "you are here"; both
   * are already on screen — the mark is `aria-current` plus a highlight — so a
   * card holding only those is a panel that opens to tell the reader what they
   * are looking at. One of gist, navLabel or children, or no card.
   */
  if (gist === undefined && navLabel === undefined && children.length === 0) return null;

  return {
    ...(gist !== undefined && { gist }),
    ...(navLabel !== undefined && { navLabel }),
    children,
    more: named.length - children.length,
  };
}

type RowPair = { row: StructureRow; entry: SummaryNode };

/** Attach cards once both columns and the paragraph rung are settled. */
function attachCards({
  aPairs,
  bPairs,
  currentPart,
  currentSection,
  allowParagraphs,
  paragraphsShown,
  subPairs,
}: {
  aPairs: RowPair[];
  bPairs: RowPair[];
  currentPart: SummaryNode | null;
  currentSection: SummaryNode | null;
  allowParagraphs: boolean;
  paragraphsShown: boolean;
  /** The opened sub-sections, if any. Their parent's card then lists none of them. */
  subPairs: RowPair[];
}) {
  for (const { row, entry } of aPairs) {
    row.card = cardFor(entry, row, entry !== currentPart, allowParagraphs);
  }
  for (const { row, entry } of bPairs) {
    row.card = cardFor(
      entry,
      row,
      allowParagraphs && !(entry === currentSection && (paragraphsShown || row.subs !== undefined)),
      allowParagraphs,
    );
  }
  /* A sub-section's card is a section's card: its paragraphs are never drawn
     in this face, so it may name them when the page allows paragraphs. */
  for (const { row, entry } of subPairs) {
    row.card = cardFor(entry, row, allowParagraphs, allowParagraphs);
  }
}

/**
 * Keep at most `limit` rows, centred on the current one, and say how many were
 * left off each end.
 *
 * **Centred on `here`, never on the middle of the list.** A window that kept the
 * middle would drift away from the reader as they moved through a long part, and
 * the counts would describe a list nobody is in.
 *
 * `limit` is `null` when the column has room for everything. With no current row
 * — the reader is past the last part — it keeps the head of the list rather than
 * an arbitrary middle.
 *
 * **The window is not a nicety, and a browser said so.** The plan claimed the
 * corpus fits at ordinary heights and that a level which will not fit is handled
 * by the ladder not climbing to it. Both were wrong: the sibling levels are
 * mandatory, so there is no lower rung to fall to (GPT Sol's plan review,
 * finding 5), and on a 22-part article the band clipped **62,737px** of column B
 * with no scrollbar and nothing to say so — measured in Chrome, 2026-09-07.
 * `StructurePanel` measures the real rows and hands the capacity in.
 *
 * Exported so the panel can apply it to rows it has already measured, rather
 * than re-running the projection with a limit and drawing a *different* list
 * from the one the measurement was taken on.
 */
export function windowed(rows: StructureRow[], limit: number | null): StructureColumn {
  if (limit === null || limit >= rows.length) return { rows, earlier: 0, later: 0 };
  /* **Zero capacity draws zero rows, and it used to draw all of them.** `limit
     <= 0` fell into the no-limit branch above, so a column measured as having
     room for nothing produced the *maximum* overflow — the failure mode exactly
     inverted, and silent, because the panel clips. `null` is the no-limit
     sentinel and a number is a number. GPT Sol's code review, finding 3. */
  if (limit <= 0) {
    /* Split at the reader rather than calling the whole level "later", so the
       two counters still say which side of them the reader is on — the only
       thing left to say once no row fits. */
    const centre = rows.findIndex((r) => r.here);
    const at = centre === -1 ? 0 : centre;
    return { rows: [], earlier: at, later: rows.length - at };
  }
  const centre = rows.findIndex((r) => r.here);
  const start =
    centre === -1
      ? 0
      : Math.max(0, Math.min(rows.length - limit, centre - Math.floor((limit - 1) / 2)));
  return {
    rows: rows.slice(start, start + limit),
    earlier: start,
    later: rows.length - (start + limit),
  };
}

export interface StructureInput {
  /** The tree, nested and numbered — `buildSummaryTree` at full depth. */
  root: SummaryNode | null;
  /**
   * Which row the reader is at — `LiveContext.focusRow`.
   *
   * **Frontier-granular, and every consumer here has to know that**; see
   * `PARAGRAPH_IS_NEVER_CURRENT`.
   */
  focusRow: number;
  rungA: RungA;
  rungB: RungB;
  /**
   * Whether paragraph rows are permissible at all.
   *
   * Two things fold into this one boolean, and both are the caller's to answer:
   * whether the prose is beside the band rather than under it — the navLabel
   * fallback above is only defensible while the article is visible — and whether
   * stage 5's labels are ready (`paragraphLabelsReady` in nav-labels.ts).
   * The list face withholds the whole layer for the second, rather than drawing blanks
   * that read as missing article structure, and so does this.
   */
  allowParagraphs: boolean;
  /** How many rows each column has room for, or `null` for all of them. */
  limitA?: number | null;
  limitB?: number | null;
  /** The stretches the prose folds (matter-view.ts § `matterStretches`), for `StructureRow.matter`. */
  matter?: readonly MatterRange[];
  /**
   * Open the current section's sub-sections under it (`StructureRow.subs`).
   * On by default; the panel builds the closed version too, for when the open
   * unit is taller than column B.
   */
  openSubs?: boolean;
}

export function structureProjection({
  root,
  focusRow,
  rungA,
  rungB,
  allowParagraphs,
  limitA = null,
  limitB = null,
  matter = NO_MATTER,
  openSubs = true,
}: StructureInput): StructureProjection {
  const empty: StructureColumn = { rows: [], earlier: 0, later: 0 };
  if (!root) {
    return { columnA: empty, columnB: empty, ofPart: null, paragraphTotal: null, subsTotal: null, rungA, rungB };
  }

  /* ---- the one selection model. Everything below reads these three. ---- */
  const parts = root.children;
  const selectedPart = parts.find((p) => contains(p, focusRow)) ?? null;
  /**
   * **A part with no text of any kind is not a part the reader can be in.**
   *
   * `rowText` drops such a node from column A — a blank row in a list whose
   * whole promise is "this is the shape of the document" is a hole nothing
   * reports. But the *selection* used to keep it, so column B would list its
   * sections under a header that was not drawn, beside a column A with nothing
   * marked: the right-hand column as the inside of a row that is not there.
   * GPT Sol's code review, finding 4. One `currentPart` for both columns, and
   * it is `null` when the part cannot be shown.
   */
  const currentPart = selectedPart !== null && rowText(selectedPart) !== null ? selectedPart : null;
  /* A deepened branch supplies an internal frontier start; a shallow branch
     supplies the same section-level start it did before this change, including
     a leaf directly under a part. */
  const currentSection = currentPart?.children.find((s) => contains(s, focusRow)) ?? null;

  /* ---- column A: every part ---- */
  /**
   * Rows and the nodes they came from, kept side by side for `attachCards`.
   *
   * The card cannot be built in `makeRow`: whether a part's sections are already
   * on screen is a fact about **column B**, which does not exist yet. So the
   * rows are built first and the cards hung on them at the end, in one place
   * that can see the whole drawing.
   */
  const aPairs: RowPair[] = [];
  const aRows: StructureRow[] = [];
  for (const part of parts) {
    const isCurrent = part === currentPart;
    /* The apparatus has no gist by design (src/supplement.ts), so it is never
       asked for one — an `undefined` here and a missing gist are the same
       thing to the panel, and this keeps them the same thing here. */
    const supplement = part.supplement === true;
    const wantsGist =
      !supplement &&
      (rungA >= 4 || (rungA >= 2 && isCurrent) || (rungA >= 3 && isNear(parts, part, currentPart)));
    const row = makeRow(part, "part", isCurrent, focusRow, wantsGist ? part.gist : undefined, matter);
    if (row) {
      aRows.push(row);
      aPairs.push({ row, entry: part });
    }
  }

  /* ---- column B: the current part's sections, then its detail ----

     **The sibling sections are built and windowed on their own, and the current
     section's paragraphs are spliced in afterwards.** That ordering is the whole
     of GPT Sol's code review finding 3, and the version before it was wrong in
     two ways at once: paragraphs went into the same list as the sections and the
     combined list was windowed, so with a capacity a *higher* rung could draw
     *fewer* sections than a lower one — the mandatory level losing rows to an
     optional one — and the paragraph run itself could be cut in half, which is
     precisely the truncation `PARAGRAPH_CAP`'s comment promises never happens.
     `earlier`/`later` also stopped being counts of sections and became counts of
     a mixture, which is a number about nothing.

     So: sections are the level, and the window is over the level. Paragraphs are
     detail hung off one of its rows, and they go in whole or not at all. */
  let paragraphTotal: number | null = null;
  /**
   * Did the paragraph rung actually splice the current section's children in?
   *
   * **A precondition on ever turning rung 3 on**, and the reason is a seam
   * between this pass and the panel's. The splice below is atomic — the whole
   * paragraph run goes in or none of it does — but `StructurePanel` then windows
   * the *mixed* section-and-paragraph list, and that later pass can keep only
   * some of the paragraphs while `attachCards` has already treated them as
   * shown and withheld the current section's card. The reader would then see a
   * cut-off run and have nothing to hover for the rest. Rungs 4 and 5 inherit
   * rung 3, so all three want detail-aware windowing before they are enabled.
   * Shipped rung 2 never reaches this. GPT Sol's code review of 260916b,
   * finding 3.
   */
  let paragraphsShown = false;
  /* **No current part means no column B, and that is a state rather than a
     failure**: the reader is above the first part or below the last, or the tree
     covers less than the article. Drawing the first part's sections there would
     be a guess presented as an answer. */
  const sections = currentPart && currentPart.supplement !== true ? currentPart.children : [];
  const sectionRows: StructureRow[] = [];
  const bPairs: RowPair[] = [];
  for (const section of sections) {
    const isCurrent = section === currentSection;
    const wantsGist =
      rungB >= 5 || (rungB >= 2 && isCurrent) || (rungB >= 4 && isNear(sections, section, currentSection));
    const row = makeRow(
      section,
      "section",
      isCurrent,
      focusRow,
      wantsGist ? section.gist : undefined,
      matter,
    );
    if (row) {
      sectionRows.push(row);
      bPairs.push({ row, entry: section });
    }
  }

  /* ---- the current section's sub-sections (plan 261029a § Stage 1b) ----

     Only its children that have children: a section that opens with a
     paragraph before its first sub-section keeps that paragraph out of the
     list, as column B keeps every paragraph out at the shipped rung. The
     current one gets the gist at the rung the current section would have. */
  let subsTotal: number | null = null;
  const subPairs: RowPair[] = [];
  const sectionPair = bPairs.find((p) => p.entry === currentSection);
  if (currentSection !== null && sectionPair) {
    const subs = currentSection.children.filter(hasChildren);
    const currentSub = subs.find((s) => contains(s, focusRow)) ?? null;
    const subRows: StructureRow[] = [];
    for (const sub of subs) {
      const isCurrent = sub === currentSub;
      const gist = rungB >= 2 && isCurrent ? sub.gist : undefined;
      const row = makeRow(sub, "subsection", isCurrent, focusRow, gist, matter);
      if (row) {
        subRows.push(row);
        subPairs.push({ row, entry: sub });
      }
    }
    if (subRows.length > 0 && !openSubs) {
      subsTotal = subRows.length;
      subPairs.length = 0;
    } else if (subRows.length > 0) {
      sectionPair.row.subs = subRows;
      /* The deepest marked row prints the sentence, and only it: the section's
         moves to its card (`cardFor` gives a card the gist whenever the row is
         not printing it). */
      if (currentSub !== null) delete sectionPair.row.gist;
    }
  }

  const columnB = windowed(sectionRows, limitB);

  /* The paragraph rung, spliced under the current section if it is still on
     screen after the window and if the whole run fits in what is left. */
  if (rungB >= 3 && currentSection !== null) {
    const at = columnB.rows.findIndex((r) => r.here);
    /* **Only ever leaves.** A section divided into sub-sections (a ragged tree,
       plan 261029a) has children that are not paragraphs, and splicing them in
       here would draw each as a paragraph row, never current and with no gist.
       Opening sub-sections under column B's current section waits on Greg's
       layout answer (q-vrnbyj) and needs the section and its sub-sections
       windowed as one unit (Sol's PR-4), so until then such a section gets no
       detail rung at all. Not reached at the shipped rung. */
    const kids = currentSection.children.every((k) => !hasChildren(k)) ? currentSection.children : [];
    if (at !== -1 && kids.length > 0) {
      const paraRows = kids
        .map((p) => makeRow(p, "paragraph", PARAGRAPH_IS_NEVER_CURRENT, focusRow, undefined, matter))
        .filter((p): p is StructureRow => p !== null);
      const room = limitB === null ? Number.POSITIVE_INFINITY : limitB - columnB.rows.length;
      const fits = allowParagraphs && kids.length <= PARAGRAPH_CAP && paraRows.length <= room;
      if (fits) {
        paragraphsShown = true;
        columnB.rows = [
          ...columnB.rows.slice(0, at + 1),
          ...paraRows,
          ...columnB.rows.slice(at + 1),
        ];
      } else if (allowParagraphs) {
        /* **The honest half of what a window would have claimed**, and it now
           covers both size reasons: more paragraphs than the cap, and more than
           the column has room for. Both are "this section is bigger than what
           you can see", which is the question the number answers.

           Withheld when `allowParagraphs` is false, because that absence is
           about the *page* — the band covers the prose, or stage 5's labels are
           not written — and a count there would explain the wrong thing: the
           reader would read "26 paragraphs" as the reason they cannot see them.
           And withheld below the cap on a roomy column, where the number is not
           news: a section with three paragraphs needs no figure. */
        if (kids.length > PARAGRAPH_CAP || paraRows.length > room) paragraphTotal = kids.length;
      }
    }
  }

  /* ---- the cards, now that both columns are settled ----

     **Written onto the rows rather than returned beside them.** The rows were
     built a few lines above, have not left this function, and are what every
     consumer already holds; threading a parallel map through `windowed` and the
     paragraph splice would be a second structure for the panel to keep in step
     with the first, which is the shape this file's own history warns about.

     **The answers are about the *level*, never about how much of it survived a
     window**, and that distinction is GPT Sol's (plan review, finding 1). The
     panel windows column B again after this runs, so a card built from
     `columnB.rows.length` would be reasoning about a list that is about to
     change. It does not need to: column B is *about* the current part whether it
     has room for two of its sections or twelve, and the counters say how many it
     left off. A card offering a five-item preview beside a windowed column would
     be contradicting it rather than completing it. */
  attachCards({
    aPairs,
    bPairs,
    currentPart,
    currentSection,
    allowParagraphs,
    paragraphsShown,
    subPairs,
  });

  return {
    columnA: windowed(aRows, limitA),
    columnB,
    ofPart:
      currentPart === null
        ? null
        : ((): StructureProjection["ofPart"] => {
            const label = rowText(currentPart);
            if (label === null) return null;
            return {
              id: currentPart.node.id,
              number: currentPart.supplement === true ? "" : currentPart.number,
              text: label.text,
              voice: label.voice,
            };
          })(),
    paragraphTotal,
    subsTotal,
    rungA,
    rungB,
  };
}

/**
 * Is this node one of the current one's immediate neighbours?
 *
 * Two rather than a tier ladder, and deliberately so: the "near" rung exists to
 * spend leftover height on the rows either side of the reader, which is a
 * *quantity* of extra detail, not a gradient of importance. The list face's tiers are
 * a gradient because its rows are one sequence and distance along it is the
 * thing being drawn; here the columns already say what belongs to what, so a
 * third visual dimension would be saying it twice.
 */
function isNear(
  siblings: readonly SummaryNode[],
  node: SummaryNode,
  current: SummaryNode | null,
): boolean {
  if (current === null) return false;
  const i = siblings.indexOf(current);
  const j = siblings.indexOf(node);
  return i !== -1 && j !== -1 && Math.abs(i - j) === 1;
}
