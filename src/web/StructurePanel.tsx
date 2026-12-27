/**
 * **Structure mode's panel: the document's shape in two linked columns.**
 *
 * Column A is every part of the piece. Column B is the sections of the part the
 * reader is standing in, with the current one expanded. The second is always the
 * inside of the row marked in the first, which is the whole of what makes the
 * pair readable left to right — Miller columns, with the difference that neither
 * column ever scrolls.
 *
 * The projection is `src/web/structure.ts`; this file draws it and decides
 * nothing about what is current.
 *
 * ## Fixed rungs, with measured row windows
 *
 * Both columns use **fixed rungs**. Their row windows are measured from hidden
 * copies of the full lists and the available height. The broader measured
 * ladders and reserved-height wells were proposed in stage 2 of
 * docs/plans/260907c-structure-mode-as-a-third-mode-behind-the-experimental-switch.md.
 * The mode is registered at stage 1 with two real columns rather than one,
 * because its Dock card describes two — a card that is false of the panel it
 * opens is read before pressing, and `?mode=structure` is deliberately reachable
 * by anyone. GPT Sol's review of the plan, finding 4.
 *
 * ## What it is not
 *
 * **Not a second tree.** It reads `buildSummaryTree`, which is what Structure's
 * list face reads; the reading table goes through `buildGeometry`. Two projections, and **one
 * stored `article.tree`** underneath both — that is the contract AGENTS.md and
 * docs/project/granularity-zoom.md state, and a third view of one artefact is
 * not a divergence.
 *
 * **Only one of Structure's two faces.** Structure was added as a third mode on
 * 2026-09-06 so that Greg could flip between three views of one tree; on
 * 2026-09-10 it kept these columns where the band has room for them and took
 * Outline's nested list (`StructureListPanel`) where it does not, and Outline stopped
 * being a mode. So this panel is only mounted on a band wide enough for two
 * columns (StructureMode.tsx § `structureFace`), and always draws two tracks —
 * the stacked layout it used to fall back to is what Greg called "very
 * confusing".
 * src/web/modes/structure/StructureMode.tsx;
 * docs/plans/260910g-structure-mode-subsumes-outline.md.
 *
 * **No `.band-head`.** The documented default since 2026-09-05: the Dock at the
 * foot of the page is already saying which mode this is
 * (docs/project/mode.md § The band's chrome). Column B's header names the
 * *part*, which is a different fact and belongs to the column rather than to the
 * band.
 */
import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Figure } from "../figures.js";
import type { BlockId } from "../types.js";
import { FigureMark } from "./FigureMark.js";
import { jumpToRow } from "./fold.js";
import { onFontsChanged } from "./fonts.js";
import { STRUCT_BRACKET_PX } from "./layout.js";
import type { MatterRange } from "./matter-view.js";
import { MATTER_ROW_NOTE, MatterMark } from "./MatterMark.js";
import { ModeSurface } from "./ModeSurface.js";
import {
  type StructureCard,
  type StructureColumn,
  type StructureProjection,
  type StructureRow,
  structureProjection,
  windowed,
} from "./structure.js";
import { type Ribbon, ribbonFrom, ribbonPath, sameRibbon } from "./structure-ribbon.js";
import { Tooltip, TooltipGroup } from "./Tooltip.js";
import type { SummaryNode } from "./tree.js";
import { type GlanceAt, type GlanceHandlers, useHoverGlance } from "./useHoverGlance.js";
import { useTapReveal } from "./useTapReveal.js";
import { type Voice, voiceClass, withVoice } from "./voice.js";

/**
 * The rungs stage 1 draws at.
 *
 * Fixed rather than measured, and named here so that stage 2 replaces one
 * constant with a measurement rather than restructuring the panel. `2` on both
 * sides is the pair that is useful without any height information at all: every
 * part, every section of the one you are in, and a sentence on each of the two
 * rows you are actually standing in. Climbing higher without measuring would
 * spend height the band may not have and overflow a panel that must not scroll.
 */
const STAGE_ONE_RUNG_A = 2 as const;
const STAGE_ONE_RUNG_B = 2 as const;

/**
 * How many rows each column has room for, or `null` while nothing has been
 * measured yet.
 *
 * `null` means *draw everything*, and that is the right answer for the state it
 * names: on the first paint, in a test with no layout, or in any environment
 * where the band reports no height, showing the whole level is honest and
 * showing none of it is not. The panel clips rather than scrolls, so an
 * unmeasured first frame can overflow for one frame — which it already did for
 * every frame before this existed.
 */
interface Capacity {
  a: number | null;
  b: number | null;
  /**
   * Whether column B draws the current section opened, its sub-sections
   * under it (structure.ts § `StructureRow.subs`), or closed with a count.
   * Open until a measurement says the open unit cannot fit (§ `unitFits`).
   */
  open: boolean;
}

const UNMEASURED: Capacity = { a: null, b: null, open: true };

/**
 * Room for the two `Elided` counters a windowed column may draw.
 *
 * Reserved rather than measured because they are only drawn once the column is
 * *already* windowed: measuring them would need the answer they depend on. Two
 * rows of the column's own row height is the conservative reservation — the
 * counters are smaller than a row, so this errs toward showing one row fewer,
 * which clips nothing.
 */
const COUNTER_ROWS = 2;

/**
 * The measuring copies are never pressed, so they are handed a jump that does
 * nothing rather than the real one.
 *
 * A module constant, not a fresh arrow per render: the hidden rows are the
 * largest thing this panel builds, and a new function identity on every render
 * is a new prop on every one of them.
 */
const NO_JUMP = () => {};
/** The card of a matter row that has nothing else to preview. */
const NO_CARD: StructureCard = { children: [], more: 0 };
const NO_MATTER: readonly MatterRange[] = [];

/**
 * How many of these rows fit in `available` pixels, expanding outward from the
 * one the reader is in.
 *
 * Outward from the current row rather than from the top, because that is where
 * `windowed` centres: counting from the top would answer a question about a
 * different list. With no current row it counts from the head, which is what
 * `windowed` keeps in that case too — the two have to agree or the count and the
 * window describe different windows.
 *
 * Returns `null` when everything fits, which is `windowed`'s no-limit sentinel
 * and keeps a column that fits free of any counter.
 */
function capacityFrom(
  heights: readonly number[],
  rows: readonly StructureRow[],
  available: number,
  /**
   * The list's own `row-gap`, in px, measured off the rendered `<ol>`.
   *
   * **A row costs its height *plus* the gap above it, and leaving the gap out
   * was a real bug.** `offsetHeight` on an `<li>` excludes the flex gap between
   * it and its neighbour, so summing heights alone under-counts by `(n − 1) ×
   * gap` — 2px a row here, which is nothing on one row and 16px on nine. In
   * Chrome that clipped a section row by 17px on a 616px band, and clipped the
   * trailing "N later" counter at six of sixteen scroll positions on a 900px
   * one. The second is the worse half: the counter is the *honesty device*, so a
   * panel that clips it silently claims the list ended where the screen did.
   * Measured 2026-09-07.
   */
  gap: number,
  /**
   * The height of one `.struct-elided` counter, measured rather than guessed —
   * a real one is rendered in the measuring copy for exactly this.
   */
  counterH: number,
): number | null {
  if (heights.length === 0 || heights.length !== rows.length) return null;
  const total = heights.reduce((a, b) => a + b, 0) + Math.max(0, heights.length - 1) * gap;
  if (total <= available) return null;

  const centre = Math.max(
    0,
    rows.findIndex((r) => r.here),
  );
  const centreH = heights[centre] ?? 0;

  /**
   * **The counters are reserved at their own measured height, and the
   * reservation is never abandoned.**
   *
   * Two drafts got this wrong in opposite directions and a browser caught both.
   * Reserving two of the *tallest* row — the gisted current one, several lines —
   * ate the whole budget on a short band and drew four grey counters and no rows
   * at all. Reserving two of the *smallest row* fixed that everywhere except the
   * one part of the corpus with 1,119 sections, where **every** row is tall: the
   * smallest row was still ~340px, the reservation could not be afforded, and
   * the code then fell back to spending the whole of `available` on rows —
   * leaving the counters exactly nothing and clipping them, and eventually a
   * content row, mid-sentence. Column B over-drew its own budget by 52–64px in
   * Chrome while column A obeyed it to the pixel; that asymmetry is what
   * identified the fallback, since only column B ever had rows tall enough to
   * trigger it. Measured 2026-09-07.
   *
   * So the stand-in is gone: `counterH` is a real `.struct-elided` rendered in
   * the measuring copy, about one short italic line, and it is charged whether
   * or not it is comfortable. What gives instead is the number of rows, down to
   * one — the reader's own — which is the row that must survive. Only a band too
   * short for one row plus two counters can fail now, and that band cannot draw
   * anything meaningful anyway.
   */
  const budget = Math.max(centreH, available - COUNTER_ROWS * (counterH + gap));
  if (centreH > budget) return 0;

  let used = centreH;
  let lo = centre;
  let hi = centre;
  let kept = 1;
  /**
   * Growing outward from the reader, alternating while both sides still fit.
   *
   * **It does not stop at the first row that will not fit**, which the first
   * draft did — one tall row on one side ended the whole walk, and the panel
   * left 183px to 409px of band empty with sixteen parts behind a counter. Rows
   * differ in height by several lines, so "this one does not fit" says nothing
   * about the other direction.
   */
  for (;;) {
    const down = hi < rows.length - 1 ? (heights[hi + 1] ?? 0) : null;
    const up = lo > 0 ? (heights[lo - 1] ?? 0) : null;
    const canDown = down !== null && used + down + gap <= budget;
    const canUp = up !== null && used + up + gap <= budget;
    if (!canDown && !canUp) break;
    const takeDown = canDown && (!canUp || kept % 2 === 1);
    used += ((takeDown ? down : up) ?? 0) + gap;
    kept++;
    if (takeDown) hi++;
    else lo--;
  }
  return kept;
}

/**
 * **Does the opened section, sub-sections and all, fit in column B beside the
 * two counters a window may draw?** (plan 261029a § Stage 1b.)
 *
 * Not `capacityFrom(...) === 0`, which was the plan's first answer and could
 * never be true: its budget is at least the centre row's own height, so the
 * reader's row always "fits" there and a too-tall unit would be drawn and
 * clipped (Sol's plan review, finding 1). This asks the strict question: the
 * whole column if it fits as it is, or else the unit plus both counters.
 */
export function unitFits(
  heights: readonly number[],
  rows: readonly StructureRow[],
  available: number,
  gap: number,
  counterH: number,
): boolean {
  /* Nothing measured (jsdom, the first frame): draw the unit, as an
     unmeasured column draws the whole level. */
  if (heights.length === 0 || heights.length !== rows.length) return true;
  const total = heights.reduce((a, b) => a + b, 0) + Math.max(0, heights.length - 1) * gap;
  if (total <= available) return true;
  const unit = rows.findIndex((r) => r.subs !== undefined);
  if (unit === -1) return true;
  return (heights[unit] ?? 0) + COUNTER_ROWS * (counterH + gap) <= available;
}

function subsTotalText(n: number): string {
  return `${n} sub-section${n === 1 ? "" : "s"}`;
}

/**
 * **What hovering a row says** — and the projection has already decided that,
 * which is the whole of why this component is four lines of JSX. `structure.ts`
 * § `StructureCard` holds the argument: the card is defined as what these two
 * columns are *not* already showing, so everything here is unconditional except
 * the fields the projection chose to leave out.
 *
 * The classes are the spine's (`tooltip.css` § tooltip), not new ones. Greg
 * asked for the existing rich-tooltip machinery and this is what that means in
 * practice: `BandCard` and this card are the same four shapes — a title, a
 * sentence, a list of what is inside, a count — and a second stylesheet for them
 * would be a second thing to keep in step with the palette.
 *
 * **No crumb, where `BandCard` opens with one.** The rail is proportional and
 * cannot say what contains what, so its card must. Structure's whole shape is
 * that statement — column A is the parts, column B is the inside of the marked
 * one, and column B's header names that part in words — so a crumb here would be
 * the third printing of a fact already on screen twice.
 */
function RowCard({
  card,
  number,
  text,
  voice,
  matter,
  tapHint,
}: { card: StructureCard; number: string; text: string; voice: Voice; matter: boolean; tapHint: boolean }) {
  return (
    <>
      <div className="tip-title">
        {number ? <span className="tip-num">{number}</span> : null}
        <span className={voiceClass(voice)}>{text}</span>
      </div>
      {card.gist ? <p className="tip-gist">{card.gist}</p> : null}
      {card.navLabel ? <p className="tip-gist tip-navlabel">{card.navLabel}</p> : null}
      {card.children.length > 0 && (
        <ul className="tip-kids">
          {card.children.map((c) => (
            <li key={c.id} className={voiceClass(c.voice)}>
              {c.text}
            </li>
          ))}
          {card.more > 0 && <li className="tip-more">+ {card.more} more</li>}
        </ul>
      )}
      {/* Why the row is faint (MatterMark.tsx). */}
      {matter ? <p className="tip-matter">{MATTER_ROW_NOTE}</p> : null}
      {/* Only when a finger opened it, in the spine's words (Spine.tsx §
          BandCard): the row was pressed and nothing moved, and without this
          that reads as a row that is broken. */}
      {tapHint && <div className="tip-tap">Tap again to go here</div>}
    </>
  );
}

function Row({
  row,
  figures,
  onJump,
  /**
   * **`false` on the measuring copies, and that is load-bearing.** They are the
   * full unwindowed lists, rendered out of flow behind `aria-hidden="true"` so
   * their heights can be read; a tooltip on each would be tens of extra Floating
   * UI instances nobody can open, every one of them pointing an
   * `aria-describedby` at a panel the accessibility tree has been told to
   * ignore. Nothing would report it, because the visible cards would work.
   */
  tip,
  glance,
  subs,
}: {
  row: StructureRow;
  /** The article's figures, for the mark after the title (FigureMark.tsx). */
  figures: readonly Figure[];
  onJump(id: BlockId): void;
  tip: boolean;
  /** Hover view only: a mouse resting on the row goes there (useHoverGlance.ts). */
  glance?: GlanceHandlers | undefined;
  /**
   * The row's sub-sections, already drawn (`subRows`), **inside this `<li>`**:
   * that is what makes the section and its sub-sections one row to every
   * measure and window (structure.ts § `StructureRow.subs`).
   */
  subs?: ReactNode;
}) {
  /* A matter row always has a card, if only to say why it is faint
     (MatterMark.tsx); a row with nothing else to say gets an empty one. */
  const card = tip ? (row.card ?? (row.matter ? NO_CARD : null)) : null;
  const classes = ["struct-row", `struct-${row.kind}`];
  /* On the reader's path but not the deepest row: one of its sub-sections is.
     structure-mode.css keeps the wash and the thumb off it. */
  if (row.subs?.some((s) => s.here)) classes.push("struct-ancestor");
  if (row.supplement) classes.push("struct-supp");
  if (row.matter) classes.push("struct-matter");
  if (row.before) classes.push("struct-read");

  /**
   * **The wrapper must not change this row's box.** The panel measures the
   * hidden copies and draws these, so markup that differs between them is a
   * silent clip — the failure this file's history is made of. `Tooltip` renders
   * `cloneElement(trigger)` plus a portal that only exists while the card is
   * open, so the `<li>` keeps exactly one child element either way; the extra
   * props it merges in are attributes and handlers, which have no layout. Checked
   * in Chrome as well as read, because a claim about a library is not a claim
   * a test here can settle (docs/plans/260916b-…).
   */
  const button = (press: RowPress) => (
    <button
      type="button"
      className={classes.join(" ")}
        /* `aria-current="true"` and not `"location"`: the mark says the reader is
           inside this row, which is a position in a document rather than a place
           in a set of navigation links. The same call `StructureListPanel` makes on its
           `now` row. Never set on a paragraph — structure.ts
           § `PARAGRAPH_IS_NEVER_CURRENT`. */
        {...(row.here ? { "aria-current": "true" as const } : {})}
        {...press}
      >
        <span className="struct-line">
          {/* **Always rendered, empty on the apparatus**, which is what makes the
              gutter a gutter. It was omitted when the number was empty until
              2026-09-07, and the CSS beside it claimed the opposite: a supplement
              wears no number by design (structure.ts § `makeRow`), so its title
              hung a step to the left of the parts it sits after instead of
              lining up with them. The list face renders its empty span for the same
              reason. GPT Sol's code review, finding 5. */}
          <span className="struct-num">{row.number}</span>
          {/* The author's heading kept, or the model's title or navLabel
              (tree.ts § `nodeLabel`); voice.ts puts the face on it. */}
          <span className={withVoice("struct-text", row.voice)}>
            {row.text}
            {/* Inside the title, so it trails its last word rather than taking
                a grid row of its own; and here in the one `Row`, so the
                measuring copies carry it too (FigureMark.tsx). */}
            <FigureMark figures={figures} startRow={row.startRow} endRow={row.endRow} />
            {/* In the one `Row` too, for the same reason: the measuring
                copies must wrap as the visible rows do (F9). */}
            {row.matter ? <MatterMark /> : null}
          </span>
          {/* Inside the title's grid, in its column, so a gist starts where its
              title does — the list face's `.strl-gist` does the same. */}
          {row.gist ? <span className="struct-gist">{row.gist}</span> : null}
        </span>
      </button>
  );

  return (
    <li>
      {card === null ? (
        /* No card, nothing to read first: a tap goes there, as it always has —
           and no `useTapReveal`, whose first finger tap would otherwise arm a
           card that does not exist and leave the row silently needing two.
           GPT Sol, plan review of 261003c. */
        button({ onClick: () => jumpToRow(row, onJump), ...glance })
      ) : (
        <CardRow row={row} card={card} button={button} onJump={onJump} />
      )}
      {subs}
    </li>
  );
}

/**
 * A row's sub-sections as a nested list, each drawn by `draw` — the visible
 * column's `Row` with its card and dwell, or the measuring copy's plain one —
 * so the two cannot differ in markup, which would make the measurement a
 * measurement of something else.
 */
function subRows(row: StructureRow, draw: (sub: StructureRow) => ReactNode): ReactNode {
  if (row.subs === undefined) return undefined;
  return (
    <ol className="struct-subs" aria-label={`Sub-sections of ${row.text}`}>
      {row.subs.map(draw)}
    </ol>
  );
}

/** A row as the measuring copies draw it: no card, no jump, its sub-sections too. */
function measuredRow(row: StructureRow, figures: readonly Figure[]): ReactNode {
  return (
    <Row
      key={row.id}
      row={row}
      figures={figures}
      onJump={NO_JUMP}
      tip={false}
      subs={subRows(row, (sub) => measuredRow(sub, figures))}
    />
  );
}

/** The handlers a row's button is drawn with — `Row`'s, or `CardRow`'s. */
interface RowPress {
  onClick(e: ReactMouseEvent): void;
  onPointerDown?(e: ReactPointerEvent): void;
  onPointerCancel?(): void;
  onPointerMove?(e: ReactPointerEvent): void;
  onPointerLeave?(): void;
}

/**
 * **A row with a card: a finger's first tap opens it, the second goes there**
 * (docs/project/touch.md; Greg, spya-a868zs; plan 261003c). The press is read
 * at `pointerdown`, because on an iPad the click says `mouse` for a finger.
 *
 * **State of this row's own, never one shared across the grid** — the shape
 * that took the spine's cards away for a day: a delay group closes every other
 * member, and a shared state hears those closes as its own
 * (docs/postmortems/260828g-spine-hover-cards.md). Owned per row, a close can
 * only ever clear the row it came from, which is what the uncontrolled tooltip
 * here did before.
 *
 * A component of its own so that the hook exists only where a card does — not
 * on the current part, and not on the measuring copies, of which there can be
 * hundreds.
 */
function CardRow({
  row,
  card,
  button,
  onJump,
}: {
  row: StructureRow;
  card: StructureCard;
  button(press: RowPress): ReactElement<Record<string, unknown>>;
  onJump(id: BlockId): void;
}) {
  const reveal = useTapReveal(true);
  return (
        /* **`right`, and deliberately without `keepSide`** — as Structure's
            other face is too, since 2026-10-04 (StructureListPanel.tsx § `Row`). The band is the strip *between the spine and the
            prose* (layout.ts § the mode band), so a card thrown right lands on
            the article; thrown left it would land on a 12px rail and the window
            edge.

            `keepSide` was here in the first build and Chrome cut the card in
            half: at 420×844 it opened at x≈222 with 288px of content and ran
            straight off the right of the screen, mid-word, with no scrollbar and
            nothing to say so. The reason is not what `shift` looks like it
            promises — **`shift` slides along the *cross* axis**, which for a
            `right` placement is vertical, so it cannot answer horizontal
            overflow at all. `flip` is the only middleware that can, and
            `keepSide` restricts it to left↔right; in that window neither side
            had room, so flip kept the placement and the card stayed where it did
            not fit.

            Without it, `fallbackAxisSideDirection: "end"` lets the card drop
            below the row once both sides have failed, and there `shift` *is* on
            the horizontal axis and slides it fully on screen. The cost
            `keepSide` exists to avoid was measured on a **row** of triggers
            (Tooltip.tsx § `keepSide`); these are stacked vertically, so a
            bottom-placed card covers the rows below it — and only in the one
            case where there was nowhere else to go. */
        <Tooltip
          placement="right"
          className="tip-struct"
          open={reveal.open}
          onOpenChange={reveal.onOpenChange}
          content={
            <RowCard
              card={card}
              number={row.number}
              text={row.text}
              voice={row.voice}
              matter={row.matter}
              tapHint={reveal.tap !== undefined}
            />
          }
        >
          {button({
            onPointerDown: reveal.onPointerDown,
            onPointerCancel: reveal.onPointerCancel,
            onClick: (e) => {
              if (reveal.commit(e)) jumpToRow(row, onJump);
            },
          })}
        </Tooltip>
  );
}

/**
 * The rows a window left off, as a count.
 *
 * A `<li>` in the same list rather than a caption outside it, so that the shape
 * of the level stays whole: "12 earlier" is one of the level's rows, standing for
 * twelve of them, and lifting it out of the list would make the list claim to be
 * the level.
 *
 * Not a button. Pressing it would have to mean *scroll the column*, and this
 * panel does not scroll — the answer to a column that will not fit is a lower
 * rung, never a scrollbar.
 *
 * **Read aloud, not `aria-hidden`.** It was hidden in first draft, on the
 * grounds that it is a fact about the drawing rather than about the document.
 * That was true while nothing was ever windowed and false the moment something
 * was: a reader hearing four parts and no counter is being told this article has
 * four parts. The counter is the only thing that says the level is bigger than
 * what is on screen, so it is exactly the row a screen reader must not lose.
 */
function Elided({ n, where }: { n: number; where: "earlier" | "later" }) {
  if (n === 0) return null;
  return (
    <li className="struct-elided">
      {n} {where}
    </li>
  );
}

/**
 * One counter, rendered in the measuring copy so its height can be **measured
 * rather than stood in for**.
 *
 * It is the last child of each measuring list, which is why `heights()` drops
 * the last child. A real element and not a guess, because both guesses that came
 * before it were wrong in the browser and neither was visible to a test:
 * the tallest row over-reserved and drew nothing, the smallest row
 * under-reserved on a part whose rows are all tall. `capacityFrom` has both
 * stories.
 *
 * The digits are arbitrary — what varies with the number is not the height.
 */
function MeasuredCounter() {
  return <li className="struct-elided">0 later</li>;
}

function Column({
  column,
  label,
  figures,
  onJump,
  onGlance,
  glanceAt,
}: {
  column: StructureColumn;
  label: string;
  figures: readonly Figure[];
  onJump(id: BlockId): void;
  /** Hover view: see `StructurePanel`'s `onGlance`. */
  onGlance: ((id: BlockId) => void) | undefined;
  /** The panel's one dwell controller, shared by both columns (useHoverGlance.ts). */
  glanceAt: GlanceAt;
}) {
  /* Recursive, so a sub-section row gets its own card and its own dwell,
     aimed at itself rather than at its section (Sol's plan review of 261029a
     § Stage 1b, finding 5). */
  const draw = (row: StructureRow): ReactNode => (
    <Row
      key={row.id}
      row={row}
      figures={figures}
      onJump={onJump}
      /* No card in Hover: resting on a row already shows what it holds,
         in column B and in the prose, so a card would only cover them.
         Greg: "in hover mode, we don't need the tooltip". */
      tip={onGlance === undefined}
      glance={
        onGlance === undefined ? undefined : glanceAt(row.id, row.here, () => jumpToRow(row, onGlance))
      }
      subs={subRows(row, draw)}
    />
  );
  return (
    <ol className="struct-col" aria-label={label}>
      <Elided n={column.earlier} where="earlier" />
      {column.rows.map(draw)}
      <Elided n={column.later} where="later" />
    </ol>
  );
}

export function StructurePanel({
  root,
  figures,
  focusRow,
  allowParagraphs,
  onJump,
  surfaceRef,
  head,
  matter = NO_MATTER,
  onGlance,
}: {
  root: SummaryNode | null;
  /**
   * `figuresOf(article.blocks)`, worked out once by `StructureBand` — the
   * marks after each row's title (FigureMark.tsx).
   */
  figures: readonly Figure[];
  /**
   * Which row the reader is at — `LiveContext.focusRow`, the same sampler
   * Structure's list face reads (and the gist columns' context panels read,
   * until 2026-09-29), so the views can never
   * disagree about which section is under the focus line. That agreement is not
   * a nicety: this mode exists to be flipped between the other two, and a second
   * answer to "where am I" would make the flip land somewhere else.
   *
   * **Section-granular**, always. See structure.ts
   * § `PARAGRAPH_IS_NEVER_CURRENT` for what that forbids.
   */
  focusRow: number;
  allowParagraphs: boolean;
  onJump(id: BlockId): void;
  /**
   * Handed the band's `<aside>`, so `StructureBand` can measure the band's width
   * and choose the face. A stable function (a state setter).
   */
  surfaceRef?: (el: HTMLElement | null) => void;
  /**
   * The Fisheye / Expanded toggle, in the band's head row. The columns'
   * capacities are measured from the grid, which takes the height left below
   * it, so a head row costs the fit nothing to account for.
   */
  head?: ReactNode;
  /** The stretches the prose folds, for the faint rows (structure.ts § `StructureRow.matter`). */
  matter?: readonly MatterRange[];
  /**
   * **Structure's Hover view**, when present: a mouse resting on a row in
   * either column goes there with this — a quiet scroll, where a click is
   * `onJump`'s history-pushing jump — and no row has a card. Absent in
   * Fisheye. useHoverGlance.ts; docs/plans/261024k-structure-hover-submode.md.
   */
  onGlance?: ((id: BlockId) => void) | undefined;
}) {
  /**
   * **Projected once, unwindowed.** The measuring copies below and the visible
   * columns are then built from these *same row objects*, so the list that was
   * measured and the list that is drawn cannot be different lists — which is
   * what re-running the projection with a limit would risk.
   */
  const projOpen: StructureProjection = structureProjection({
    root,
    focusRow,
    rungA: STAGE_ONE_RUNG_A,
    rungB: STAGE_ONE_RUNG_B,
    allowParagraphs,
    matter,
  });
  /**
   * **The same column B with the current section closed**, built only when
   * there is a section to open (plan 261029a § Stage 1b). Both are measured,
   * hidden, on every pass, so which one is drawn never changes what was
   * measured: the discipline below, applied to a choice instead of a count.
   */
  const hasUnit = projOpen.columnB.rows.some((r) => r.subs !== undefined);
  const projClosed: StructureProjection = hasUnit
    ? structureProjection({
        root,
        focusRow,
        rungA: STAGE_ONE_RUNG_A,
        rungB: STAGE_ONE_RUNG_B,
        allowParagraphs,
        matter,
        openSubs: false,
      })
    : projOpen;

  const [cap, setCap] = useState<Capacity>(UNMEASURED);
  const proj = cap.open ? projOpen : projClosed;
  /* Hover view's dwell, one for both columns. Called in Fisheye too (a hook
     cannot be conditional); with no `onGlance` no row is handed its handlers. */
  const glanceAt = useHoverGlance(onGlance !== undefined, focusRow);
  const gridRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const ofRef = useRef<HTMLParagraphElement>(null);

  /**
   * **Measure the full lists, hidden, and count how many rows fit.**
   *
   * The discipline is `StructureListPanel`'s and the reason is the same: the thing
   * being measured must not depend on the answer, or the measurement moves every
   * time the answer does and the panel oscillates. Here the hidden copies are
   * always the **whole** of each column, so a change of capacity cannot change
   * what was measured. `capacityFrom` then walks outward from the current row —
   * the row the window is centred on — adding real measured heights until the
   * budget runs out.
   *
   * Heights, never a row-count estimate. A row is one line or two depending on
   * its title and the column's width, and the gisted current row is several; a
   * constant "rows per band" would be wrong on the row that matters most.
   *
   * `clientHeight` on the grid, which excludes the band's padding but includes
   * nothing of its border — the trap `StructureListPanel` documents, where measuring
   * the padded box grants a candidate room it does not have.
   */
  /* Re-runs on a new set of rows, which is exactly when the measured heights
     stop describing what is on screen. (This was a hook-deps `biome-ignore`
     calling the two row lists a trigger the effect never reads; it does read
     them now, in `capacityFrom` below, so the dependency list is simply true
     and the suppression suppressed nothing. Removed 2026-10-06.) */
  useLayoutEffect(() => {
    const measure = () => {
      const grid = gridRef.current;
      const box = measureRef.current;
      if (!grid || !box) return;
      const available = grid.clientHeight;
      /* Nothing laid out yet, or a jsdom-shaped environment where every height
         is 0. Leaving the capacity unmeasured draws the whole level, which is
         the honest answer to "we do not know how much fits". */
      if (available <= 0) return;

      const lists = box.querySelectorAll<HTMLElement>("[data-struct-measure]");
      const listFor = (which: string) =>
        [...lists].find((el) => el.dataset["structMeasure"] === which) ?? null;
      /* The measuring list's last child is a real counter, not a row — see the
         markup below and `capacityFrom`'s `counterH`. */
      const heights = (which: string): number[] => {
        const list = listFor(which);
        return list
          ? [...list.children].slice(0, -1).map((el) => (el as HTMLElement).offsetHeight)
          : [];
      };
      const counterHeight = (which: string): number => {
        const last = listFor(which)?.lastElementChild;
        return last ? (last as HTMLElement).offsetHeight : 0;
      };
      /* Read off the rendered list rather than restated from the stylesheet: the
         gap is a CSS value that a `@container` rule is free to change, and a
         constant here would be a second copy of it that nothing keeps in step. */
      const gapFor = (which: string): number => {
        const list = listFor(which);
        return list ? Number.parseFloat(getComputedStyle(list).rowGap) || 0 : 0;
      };

      /* Column B gives up the height its header takes; column A has none. */
      const headH = ofRef.current?.offsetHeight ?? 0;
      const hA = heights("a");
      const hB = heights("b");
      const hBClosed = heights("b-closed");

      /**
       * **Always side by side, so each column gets the whole height.** Until
       * 2026-09-10 a narrow band stacked the two columns and this measured a
       * shared height for them; a narrow band now gets the list face instead
       * (StructureMode.tsx § `structureFace`), so this panel is only
       * mounted where there is room for two tracks, and the stacked branch —
       * with its own story of a 208–379px overflow, in this file's history —
       * went with the layout.
       *
       * **Ask each list where it actually starts.**
       *
       * `available − headH` was arithmetic, and arithmetic left things out: the
       * header's own bottom margin, and any sub-pixel rounding on a 181.5px
       * track. On the one part of the corpus with 1,119 sections — where the
       * header wraps to three lines and every row carries a full gist — that
       * over-committed by up to 56px and clipped the trailing "N later" counter,
       * which is the row that must never be the one to go: without it the panel
       * silently claims the sections stop where the screen does. Measured in
       * Chrome, 2026-09-07.
       *
       * A list's top is not circular even though its contents are windowed:
       * column A starts at the top of its column, and column B starts under a
       * header whose height depends on the part's title, not on how many rows
       * were kept.
       *
       * `:scope > .struct-side` deliberately excludes the measuring copies,
       * which are a direct child of the grid but are not a `.struct-side`.
       */
      const bottom = grid.getBoundingClientRect().bottom;
      const visible = grid.querySelectorAll<HTMLElement>(":scope > .struct-side .struct-col");
      const roomBelow = (el: HTMLElement | undefined): number | null =>
        el ? Math.max(0, Math.floor(bottom - el.getBoundingClientRect().top)) : null;

      const availA = roomBelow(visible[0]) ?? available;
      const availB = roomBelow(visible[1]) ?? Math.max(0, available - headH);

      /* Open when the open unit fits beside its counters; otherwise closed,
         with the "N sub-sections" line under it charged to the column too, at
         its measured height (Sol's plan review, findings 1 and 4). */
      const open =
        !hasUnit || unitFits(hB, projOpen.columnB.rows, availB, gapFor("b"), counterHeight("b"));
      const totalEl = box.querySelector<HTMLElement>("[data-struct-measure-total]");
      const totalH = totalEl ? totalEl.offsetHeight + Number.parseFloat(getComputedStyle(totalEl).marginTop || "0") : 0;
      const next: Capacity = {
        a: capacityFrom(hA, projOpen.columnA.rows, availA, gapFor("a"), counterHeight("a")),
        b: open
          ? capacityFrom(hB, projOpen.columnB.rows, availB, gapFor("b"), counterHeight("b"))
          : capacityFrom(
              hBClosed,
              projClosed.columnB.rows,
              Math.max(0, availB - totalH),
              gapFor("b-closed"),
              counterHeight("b-closed"),
            ),
        open,
      };
      setCap((prev) => (prev.a === next.a && prev.b === next.b && prev.open === next.open ? prev : next));
    };

    measure();
    const ro = new ResizeObserver(measure);
    if (gridRef.current) ro.observe(gridRef.current);
    /* Each measured list, not the `.struct-side` grid items around them: those
       wrappers stretch to the fixed measuring grid, so their border boxes can
       stay unchanged while a font swap makes the rows inside them taller. */
    for (const list of measureRef.current?.querySelectorAll<HTMLElement>("[data-struct-measure]") ?? []) {
      ro.observe(list);
    }
    /* A font swap can leave a list's total border-box height unchanged while
       changing the individual row heights which `capacityFrom` consumes. */
    const offFonts = onFontsChanged(measure);
    return () => {
      ro.disconnect();
      offFonts();
    };
  }, [projOpen.columnA.rows, projOpen.columnB.rows, projClosed.columnB.rows, hasUnit]);

  const columnA = windowed(projOpen.columnA.rows, cap.a);
  const columnB = windowed(proj.columnB.rows, cap.b);

  /**
   * **The ribbon from the marked part to column B** (structure-ribbon.ts;
   * Greg, spya-vqpeyr). Read off the drawn columns after they are laid out, so
   * it is wherever the rows actually are, never where arithmetic says they
   * should be — the lesson of every clipped row in `capacityFrom`'s history.
   *
   * It cannot feed back into the capacity effect above: the SVG is out of flow
   * and `data-ribbon` changes only a border's colour, so nothing it sets moves a
   * row. Re-read on a new set of rows or a new window (a part crossed, a
   * resize that changed the capacity), and by its own observer when a column
   * changes size without either — a web font arriving, or column B's header
   * wrapping differently.
   *
   * `:scope >` for the reason `columns()` in the panel's tests gives: the
   * measuring copies come first in the grid and carry a marked row of their
   * own, somewhere else.
   */
  const [ribbon, setRibbon] = useState<Ribbon | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the drawn rows are the trigger and not an input — a new window or a part crossed is exactly when the ends move, and the effect reads the DOM those rows produced rather than the rows themselves.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    const sideA = grid?.querySelector<HTMLElement>(":scope > .struct-side:not(.struct-inner)") ?? null;
    const sideB = grid?.querySelector<HTMLElement>(":scope > .struct-inner") ?? null;
    const listA = sideA?.querySelector<HTMLElement>(":scope > .struct-col") ?? null;
    const row = listA?.querySelector<HTMLElement>(".struct-row[aria-current]") ?? null;
    const head = sideB?.querySelector<HTMLElement>(":scope > .struct-of") ?? null;
    const list = sideB?.querySelector<HTMLElement>(":scope > .struct-col") ?? null;
    const draw = () => {
      const next = grid
        ? ribbonFrom(
            grid.getBoundingClientRect(),
            row?.getBoundingClientRect() ?? null,
            head?.getBoundingClientRect() ?? null,
            list?.getBoundingClientRect() ?? null,
          )
        : null;
      /* The guard is what stops this re-rendering for ever: the rows are
         fresh arrays on every render, so the effect runs on every render, and
         an unconditional set would be a new render each time. */
      setRibbon((prev) => (sameRibbon(prev, next) ? prev : next));
    };
    draw();
    /* Every box whose size can move an end: the marked row, the list above
       it (a row wrapping higher up moves it down), column B's header and list,
       and the grid. The sides are not enough on their own — they stretch to the
       grid row, so a wrap inside one can leave its size alone. */
    const ro = new ResizeObserver(draw);
    for (const el of [grid, listA, row, head, list]) if (el) ro.observe(el);
    const offFonts = onFontsChanged(draw);
    return () => {
      ro.disconnect();
      offFonts();
    };
  }, [columnA.rows, columnB.rows, proj.ofPart]);

  const nothing = proj.columnA.rows.length === 0;

  return (
    <ModeSurface
      label="Structure"
      feature="struct"
      mode="structure"
      head={head}
      {...(surfaceRef ? { ref: surfaceRef } : {})}
    >
      {nothing ? (
        /* **A sentence, not an error.** A piece with no parts is a real article
           — a short one the structure stage put under a single root — so this
           says what is true of it rather than reporting a failure. */
        <p className="struct-empty">This piece has no parts to lay out — it is one run of prose.</p>
      ) : (
        <div className="struct-grid" ref={gridRef} {...(ribbon ? { "data-ribbon": "" } : {})}>
          {/* **The ribbon: the marked part, becoming the whole of column B**,
              Sankey-style (structure-ribbon.ts). First in the grid so the rows,
              which are positioned, paint over it. Its 2px edge is column B's
              bracket, drawn only as tall as column B's content and just left
              of its rows (structure-ribbon.ts § `RIBBON_EDGE_INSET_PX`); the
              border it replaces is still there in the box model, transparent,
              so the band's width arithmetic (layout.ts §
              `structureColumnsBand`) does not move. Decoration: the header
              already names the part in words, and the lists keep their labels. */}
          {ribbon ? (
            <svg className="struct-ribbon" aria-hidden="true" focusable="false">
              <path className="struct-ribbon-band" d={ribbonPath(ribbon)} />
              <rect
                className="struct-ribbon-edge"
                x={ribbon.xEdge}
                y={ribbon.bTop}
                width={STRUCT_BRACKET_PX}
                height={ribbon.bBottom - ribbon.bTop}
              />
            </svg>
          ) : null}
          {/* **The measuring copies: the whole of each column, laid out and never
              seen.** `aria-hidden` and out of flow, so they cost the reader
              nothing and the accessibility tree nothing — but they are laid out
              at the real column width, because a measurement of different markup
              is a measurement of something else. Kept inside `.struct-side`
              wrappers for exactly that reason. */}
          <div className="struct-measure" ref={measureRef} aria-hidden="true">
            <div className="struct-side">
              <ol className="struct-col" data-struct-measure="a">
                {projOpen.columnA.rows.map((row) => measuredRow(row, figures))}
                <MeasuredCounter />
              </ol>
            </div>
            <div className="struct-side struct-inner">
              <ol className="struct-col" data-struct-measure="b">
                {projOpen.columnB.rows.map((row) => measuredRow(row, figures))}
                <MeasuredCounter />
              </ol>
              {/* The closed candidate, and the line it would draw under itself,
                  only while there is a section to open. Out of flow like the
                  rest of this copy, so stacking it under the open one changes
                  no width and no visible row. */}
              {hasUnit ? (
                <>
                  <ol className="struct-col" data-struct-measure="b-closed">
                    {projClosed.columnB.rows.map((row) => measuredRow(row, figures))}
                    <MeasuredCounter />
                  </ol>
                  <p className="struct-total" data-struct-measure-total="">
                    {subsTotalText(projClosed.subsTotal ?? 0)}
                  </p>
                </>
              ) : null}
            </div>
          </div>
          {/* **One group for the whole grid, not one per column.** Once a card
              is open its neighbours open instantly and the fade drops to zero,
              which is what turns a run of rows into one surface you can read
              down — the rail's argument (docs/project/tooltips.md § Grouping),
              and the reason crossing from a part into its sections should not
              re-wait either. The spine's delay pair, reused rather than
              retuned: 240ms is long enough that crossing the band on the way to
              pressing something does not fire a dozen cards. */}
          <TooltipGroup delay={{ open: 240, close: 90 }} timeoutMs={400}>
            <div className="struct-side">
              <Column
                column={columnA}
                label="Parts"
                figures={figures}
                onJump={onJump}
                onGlance={onGlance}
                glanceAt={glanceAt}
              />
            </div>
            <div className="struct-side struct-inner">
              {/* **The header names the row on the left that these rows are
                  the inside of**, in words; the ribbon above says it in shape.
                  Until 2026-10-20 this header and a bracket were the whole of
                  the connector, and the taper was deferred as geometry that
                  would need redrawing on every resize and boundary crossing —
                  which is what the ribbon's effect now does
                  (docs/plans/261020l-structure-columns-sankey-ribbon.md). */}
              {proj.ofPart ? (
                <p className="struct-of" ref={ofRef}>
                  <span className="struct-num">{proj.ofPart.number}</span>
                  <span className={withVoice("struct-text", proj.ofPart.voice)}>
                    {proj.ofPart.text}
                  </span>
                </p>
              ) : null}
              {columnB.rows.length > 0 || columnB.later > 0 ? (
                <Column
                  column={columnB}
                  label="Sections of this part"
                  figures={figures}
                  onJump={onJump}
                  onGlance={onGlance}
                  glanceAt={glanceAt}
                />
              ) : (
                /* **Two different nothings, and they must not read alike.** No
                   current part at all — the reader is above the first or past the
                   last — is a place they are, not a fault. A current part with no
                   sections is an article whose parts were not subdivided. Both are
                   ordinary; neither is an empty box. */
                <p className="struct-empty">
                  {proj.ofPart
                    ? "This part is not divided into sections."
                    : "You are between parts."}
                </p>
              )}
              {/* The honest half of what a centred paragraph window would have
                  claimed — structure.ts § `PARAGRAPH_IS_NEVER_CURRENT`. */}
              {proj.paragraphTotal !== null ? (
                <p className="struct-total">{proj.paragraphTotal} paragraphs</p>
              ) : null}
              {/* The open unit did not fit: the section is drawn closed, and
                  this says what it holds (plan 261029a § Stage 1b). */}
              {proj.subsTotal !== null ? <p className="struct-total">{subsTotalText(proj.subsTotal)}</p> : null}
            </div>
          </TooltipGroup>
        </div>
      )}
    </ModeSurface>
  );
}
