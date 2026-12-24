# A *Figures* view in Structure: one list of the article's figures and tables

Report `spya-tkxu4g` (#752), Greg, from Structure on *working-with-ai-spya-bfakjj*. Up:
[structure.md](../project/structure.md).

> Add a submode to the structure mode for media that just provides a list of all of the figures and
> tables.
>
> — Greg, 2026-11-24 (`spya-tkxu4g`)

## Prior work

- [261011b](261011b-skim-figures-walk-and-structure-figure-marks.md) built Skim's *Figures* walk
  (`?depth=figures`) and the marks on Structure's rows, and [`src/figures.ts`](../../src/figures.ts),
  which finds the figures, tables and media in the stored blocks. No model call, nothing stored.
- [261015b](261015b-figures-follow-ups-tables-as-pictures-louder-structure-marks.md) made the marks
  visible and a table drawn as a picture a table.

So the finding is done. What is missing is the list inside Structure. Skim's is a *walk*: it has a
current stop, a stepper and a door in the prose. This is an index: look down it, press one, go there.

## What it does

A chip, **Figures**, after Fisheye and Expanded and before the experimental Hover;
`?structure=figures`. In every band width it is one scrolling list, in reading order, under the
section each figure is in:

```
┌ Structure ─────────────────────────────┐
│ Fisheye · Expanded · Figures 4 · Hover │
│                                        │
│ Methods › Participants                 │
│   ⊞ Table 1. Who took part             │
│ Results                      (here)    │
│   ▣ Figure 1. Accuracy by group        │
│   ▣ Figure 2                           │
│ Discussion                             │
│   ▶ Media 1                            │
└────────────────────────────────────────┘
```

- **A row** is the kind's icon and the author's caption (two lines at most), or our *"Figure 2"* when
  there is none: the same words, icon and voice as Skim's rows. A press jumps there through the same
  `jumpToRow` as every Structure row, so Back returns, a folded stretch opens, and on a phone the
  band steps aside. Each row is a real button and so its own Tab stop.
- **Where you are**: the heading of the section you are reading is marked, when it holds figures, and
  the list scrolls to it when you move into it (`useFollow`). Headings are not pressable; that is
  Fisheye's and Expanded's job.
- **← / →** go on stepping sections, as everywhere in Structure. Stepping figure by figure is Skim's.
- Visitors get it, as they get all of Structure.

## Choices

- **Called *Figures*, not *Media*.** Skim already has a chip with that name, over the same items; two
  names for one thing would read as two things. `media`, `tables`, `images`
  find it in the command bar. One word to change if Greg prefers *Media*.
- **An article with none does not offer the chip**, as Skim does not. If the view is open anyway (a
  shared link, the last view, the command bar, which does not read the article) the chip shows and the
  list says *"No figures or tables in this article."* The other chips are the way out.
- **Video and audio are in it**, because the report says *media* and `figuresOf` finds them.
- **Not built**: thumbnails; filters by kind; the list as a third column beside the two.

## Simpler option passed over

Pointing Structure at Skim's Figures walk with a link. It would leave Structure, and arrive in a mode
that plans a route (a paid call) on opening.

## How it is built

1. `params.ts` § `STRUCTURE_VIEWS`, `sub-modes.ts` § `STRUCTURE_SUB_MODES`: the view and its words. The
   compiler names the rest (`VIEW_HOW`).
2. **Two shared pieces move out of Skim**, so the new list does not copy them: `PlaceStep`/`placeText`/
   `PlacePath` to `src/web/PlacePath.tsx`; `figureLabel` and the icon-and-caption line, written twice
   today (`SkimPanel` § `FigureLabel`, inline in `FiguresWalk`), to `src/web/FigureLabel.tsx`. The
   `.skim-fig-*` classes become `.fig-label*`, beside `.fig-mark`'s rules.
3. `src/web/StructureFigures.tsx`: the panel. It groups `figuresOf(blocks)` by the path
   `sectionNodesOf` gives, consecutive figures with the same deepest node sharing a heading (by node
   id, since two sections may have one title). The current group is the one whose node is the node of
   the block at `live.focusRow`.
4. `StructureMode.tsx`: the chip with its count, hidden at zero unless open; the arm that draws it,
   through `ModeSurface` with the same head and `surfaceRef`, so the band goes on being measured.
5. Tests, red first: list and order, grouping, jump, current heading, none, chip offered or not.
6. Docs: structure.md, url-state.md, last-view's comment, the help page and its corpus, the command
   catalogue. Browser check on a phone and a wide window.

## GPT Sol's plan review, and what changed

[The review](261224f-structure-figures-submode-plan-review-sol.md) found no serious problem and two gaps, both taken.

1. *`useFollow` re-runs only when its target or its reflow list changes*, so a phone band coming back
   from `display: none`, or a replaced tree that reuses a node id, would leave the list at an old place.
   → the panel watches for its scroller coming back, and hands that, the tree and the figures to it.
2. *Not every figure has a named section*: a headings-fallback tree can hold blocks straight under the
   root, with blank titles. → blank titles are dropped from the path, and figures with nothing left
   are listed with no heading.

## Browser check

*Antikythera mechanism* (21 items) and an article with none, at 1440×900 in both themes and at 390×844
with touch (Chrome). Every row pressed landed on its figure and Back returned; the marked heading and
the list followed the article; on the phone a tap stepped the band aside and it came back at the right
place; no console errors. With Hover also on, the four chips are 11px too wide for a phone and the
chip row scrolls sideways, which it is built to do. Rows were then indented under their headings.

## GPT Sol's code review

[The review](261224f-structure-figures-submode-code-review-sol.md): two defects, fixed by the reviewer, and stale counts of the
views corrected.

1. The headings-tree notice crushed the chips in this view, whose band the wrapping rule did not name.
2. A resize could rewrap captions and leave the current group off screen. Kept for a change of width
   only: Sol's version also followed on a change of height, which a sliding bar causes, and would
   have taken the list off a reader who had scrolled it by hand.
