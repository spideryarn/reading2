# Structure mode

Up: [reading-view-overview.md](reading-view-overview.md)

The article's tree, in the band, with two faces chosen by the band's width. It shares the tree with
[granularity-zoom.md](granularity-zoom.md) rather than having a structure of its own. The tree comes
from pipeline stage 4, the `structure` step (called `hierarchy` until 2026-10-02), and how it is cut
is [structure-step.md](structure-step.md).

## What it is for

> I like the 2-column version of Structure mode.
>
> But the 1-column version of Structure mode shows the top-level sections in the top half, and then
> the lower-level underneath that, which is very confusing. For the 1-column version of Structure,
> we should just use Outline mode - that's a better 1-column experience.
>
> So, in other words, if the page is wide, show the current Structure 2-column mode. If it's
> narrower, show the current Outline mode. And get rid of Outline mode altogether (because it will
> have been subsumed by Structure mode).
>
> — Greg, 2026-09-08, feedback SPIDERYARN-READING2-2S, in [260910g](../plans/260910g-structure-mode-subsumes-outline.md)

> I like the way the Structure Mode works with choosing 1- and 2-column mode based on the width of
> the browser. The 1-column mode is fine. But the 2-column mode is a little hard to read because the
> text is small the columns are really narrow. Perhaps we only switch to 2-column mode when the
> window is a little wider, and provide more space for the 2 columns, etc. And also make the visuals
> a bit more consistent (e.g. colours, highlighting) etc across 1- and 2-column modes.
>
> — Greg, 2026-09-28, in [260928a](../plans/260928a-structure-two-columns-readable.md)

> Add a toggle to Structure mode to switch between the Fisheye submode (which should be the default,
> and which is what we're using now), and Expanded mode (which would show everything fully, all of
> the summaries and everything expanded and visible).
>
> — Greg, 2026-10-01, spya-gxyhcc, in [261001q](../plans/261001q-structure-fisheye-expanded-and-arrow-keys.md)

> at the very least I want all the headings for this subsection and its siblings to be visible. I
> mean, I think I'd also like to see the summary for this lowest level subsection, even if that does
> mean that it can't show the whole top-level structure visibly, that I'd have to scroll in structure
> mode to see the whole of the top-level structure.
>
> — Greg, 2026-10-03, spya-s46j8f, in [261003k](../plans/261003k-structure-fisheye-list-always-shows-the-current-sections-and-summary-and-scrolls.md)

Open this doc to find your way in; the plans below are still where the design and its reasoning
live.

## Fisheye and Expanded

Two views of the tree, a list of the article's figures ([§ Figures](#figures-a-list-of-them)), and
one more behind the experimental switch ([§ Hover](#hover-an-experiment)), chosen by chips in the band's head row and kept in `?structure=`
([url-state.md](url-state.md)). **Fisheye**, the default, is everything below: the two faces, each
opened up around where you are reading. **Expanded** is one list in every band width — every part
and every section under it, at any depth, each with its gist, and each part's arc — and its list
always scrolls. It is the list face's own component with an `expanded` prop
(`OutlinePanel`), built by the same `outlineProjection`, so the rows, the marks and the keyboard are
the list's. It follows the reader only when they cross into another section, so a reader who
scrolls the column by hand keeps their place until then. No paragraph rows: the summaries Greg
asked to see are the gists. The plan, and GPT Sol's review of it, is
[261001q](../plans/261001q-structure-fisheye-expanded-and-arrow-keys.md); the keys that went with
it are [keyboard.md § ← / → in Structure](keyboard.md).

## Sub-sections, where the article has them

> I'm in the section of other theories of consciousness, and I'd quite like to see, at the very
> least, each of them have their own section. Maybe even more detail than that.
>
> — Greg, 2026-10-29, `spya-pn7gvw`, in [261029a](../plans/261029a-structure-one-level-deeper.md)

The tree may go one level deeper inside a section the article divides, and not elsewhere
([granularity-zoom.md § The tree](granularity-zoom.md#the-tree)). Since 2026-11-01 the structure
step makes one wherever the author's own sub-headings divide a section, in a second pass after the
whole-document call ([structure-step.md § Stage 2](structure-step.md#subsections), plan
[261101d](../plans/261101d-structure-fourth-level-staged-second-call.md)); a long section with no
sub-headings is not divided. The reading view draws it:

- **The list's fisheye** draws, at its floor, the sub-sections of the section the reader is in;
  the gist goes on the sub-section they are in, and the paragraphs, when drawn, hang off it.
- **Expanded** draws every sub-section one indent further in, with its gist, as a section rather
  than a paragraph (`OutlineRow.paragraph` is a flag, not a depth).
- **"You are here" and ← / →** use Structure's own list, the frontier, so they can stand in a
  sub-section; everything outside Structure stays at the section level.
- **The two columns: column B opens the section the reader is in**, listing its sub-sections under
  it, indented, with a hairline down the run; the sub-section they are in is the one orange row
  and carries the sentence, and the section keeps only the weight, its sentence moving to its hover
  card. No third column: the band hardly widens with the window, so three columns would be ~230px
  each. Greg asked for the layout to be tried out and judged, and all three judges picked this one
  ([q-vrnbyj](../user-feedback/questions/q-vrnbyj.md), mockup `m-fq095c`). The section and its
  sub-sections are drawn inside one `<li>`, so the panel measures and windows them as one row and
  can never cut the run in half. When the run is taller than the column, the section is drawn
  closed, as before, with "N sub-sections" under the column (`unitFits` in `StructurePanel.tsx`).
  Column B's paragraph rung lists only leaves.

## While the reader scrolls

> I think it's nice that the structure mode updates as we scroll. It probably only needs to update
> every second or two. […] We don't want to use too much CPU. We don't want to distract the reader
> too much.
>
> — Greg, 2026-10-25, spya-m5gxk9, on an iPad, in
> [261025e](../plans/261025e-structure-on-an-ipad-updates-calmly-and-uses-its-width.md)

Every change of "where you are" rebuilds and re-measures the fitted tree in a fixed band, and on an
iPad a band redrawn several times a second under a moving finger flickered. So, in both faces:

- **The band follows a scroll at most once a second.** The first change after a quiet second is
  drawn at once; later ones wait, and the band always ends on the section the reader stopped in. A
  jump (a row pressed, a link, a Hover glance) is never held. Keyboard ← / → is a plain scroll and
  is held like one. `holdMs` in [`useColumnContext.ts`](../../src/web/useColumnContext.ts), which
  also stops reading the page during the hold; `STRUCTURE_HOLD_MS` is the number.
- **The band's content does not change size when a bar slides.** The bottom bar's travel is added
  to the band's foot padding (`--band-bar-travel`, mode-band.css), and a present top bar is held
  home while Structure is open (shell.css § the guard), so rows change when the reader moves, not
  when a bar does.

`scripts/structure-scroll-trace.ts` counts the redraws in one scroll at an iPad's size, in WebKit.

## Figures, a list of them

> Add a submode to the structure mode for media that just provides a list of all of the figures and
> tables.
>
> — Greg, 2026-11-24, spya-tkxu4g, in [261224f](../plans/261224f-structure-figures-submode.md)

A chip, **Figures**, with its count (`?structure=figures`): every figure, table and media item in
reading order, under the section it is in, in one scrolling list at every band width. A press jumps
there. It is an index, where Skim's *Figures* ([skim.md](skim.md)) is a walk with a current stop, so
← / → go on stepping sections here. It is called what Skim calls it because it is the same items,
from the same [`src/figures.ts`](../../src/figures.ts), with no model call; "media" finds it in the
command bar.

The section being read is marked when it holds figures, and the list follows it. Figures the tree
names no section for (a headings tree can hold blocks straight under its root) are listed with no
heading. **An article with none is not offered the chip**; a link or the command bar can still open
the view there, and it says so.

## Hover, an experiment

> when the user hovers their mouse over a section, it automatically opens up that section in the
> second column. […] It's an experiment I'd like to try, but we might want to revert it.
>
> — Greg, 2026-10-23, spya-kaxamm, in [261024k](../plans/261024k-structure-hover-submode.md)

A third chip, **Hover** (`?structure=hover`), behind the experimental-features switch. It draws
exactly what Fisheye draws. In the two columns, a mouse resting on a row (150ms,
[`useHoverGlance.ts`](../../src/web/useHoverGlance.ts)) goes there, in either column, and no row
has a card. The list face behaves as Fisheye, because it scrolls itself to follow the reader and
would move under the mouse.

A hover is a **quiet scroll** (`scrollToBlock`, instant and centred), not the click's jump: it
pushes no Back entry, arms no return chip and flashes nothing, so sweeping a column does not fill
the history. A click still jumps. The guards against a glance setting off another — one physical
mouse move, at most one glance — and against a glance overriding a click are in the hook's header.

**To revert**, take `hover` out of `STRUCTURE_VIEWS` and follow the compiler, then delete the hook
and the help page's paragraph.

## The ribbon between the columns

> Somehow make it clearer visually in the UI of the Structure mode that the 2nd column is a subset
> of the 1st, kinda like a Sankey diagram. Use screenshots.
>
> — Greg, 2026-10-19, spya-vqpeyr, in [261020l](../plans/261020l-structure-columns-sankey-ribbon.md)

In the two columns, the marked part in column A wears a grey ground, and a band of the same grey
curves across the gutter from that row's height to the height of everything column B draws (its
header through its last row), ending in column B's bracket: one row becoming all of that. Drawn
only when column B has sections; between parts, or on an undivided part, the columns look as they
did before. The orange stays on the one deepest row.

It is an SVG measured off the laid-out columns
([`src/web/structure-ribbon.ts`](../../src/web/structure-ribbon.ts) is the geometry,
`StructurePanel.tsx` § the ribbon reads the rects), so it is wherever the rows actually are. It
cannot move a row, which is what keeps it out of the capacity measurement. It curves across the
gutter and column B's bracket inset, so the switch to two columns did not move; a wider gutter
would have taken the columns off an 11-inch iPad held landscape. The list face and Expanded have no
ribbon; their indentation already says "inside".

## A mark for the figures a row holds

> perhaps we can have an icon for each diagram or table contained in a section within structure so
> that you could easily see which parts of the piece do have diagrams or tables and then use
> structure to jump to them.
>
> — Greg, 2026-10-11, spya-sb0c7e, in [261011b](../plans/261011b-skim-figures-walk-and-structure-figure-marks.md)

After each row's title, in both faces and in Expanded, a small muted icon for each kind of thing the
row's range holds — `Image` for a figure, `Table2` for a table, `Film` for media — with a count
beside it only when there is more than one. A screen reader hears it as one phrase, *"2 figures,
1 table"*. A part is marked for everything its sections hold, because the mark is about the range,
and that is how a reader finds the part to open. The mark is part of the row, not a button of its
own: the row is already the jump, and the figure itself is one step further in Skim's Figures walk.

**In an unread title's ink, at 14px**, since 2026-10-15. It was 12px in the faintest ink, and Greg,
on a paper whose two parts both carried one, asked us to *"indicate where there are
figures/tables/etc in Structure mode somehow"* (`spya-zzvm6e`): there, and not seen —
[plan 261015b](../plans/261015b-figures-follow-ups-tables-as-pictures-louder-structure-marks.md).

What counts as a figure is [`src/figures.ts`](../../src/figures.ts), read off the stored blocks with
no model call. The rows are counted **by row index** (`startRow`/`endRow`), never by comparing ids —
[block-ids.md](block-ids.md). The mark is drawn by one component,
[`src/web/FigureMark.tsx`](../../src/web/FigureMark.tsx), inside each face's one shared row body
(`Row` in StructurePanel, `RowBody` in OutlinePanel), so the hidden copies the faces measure carry
it too; if the drawn and measured rows differed, rows would be clipped and nothing would say so.
`tests/structure-figure-marks.test.tsx` holds both faces to that.

## The two faces, and how it got here

Where the band is
wide enough (609px border-box, a 1165px window — [narrow-windows.md](narrow-windows.md)) it is two linked columns: every part on the left, the sections of
the one you are in on the right. Where it is not, it is a nested list, deep where you are reading
and shallow everywhere else.

**The list has a floor, and scrolls rather than go below it** (since 2026-10-03,
[261003k](../plans/261003k-structure-fisheye-list-always-shows-the-current-sections-and-summary-and-scrolls.md)).
It always draws every part, the sections directly under the part you are in, and the available
summary of the current one. Deeper subsections still need Expanded; that extension is
[deferred in the plan](../plans/261003k-structure-fisheye-list-always-shows-the-current-sections-and-summary-and-scrolls.md#not-in-this-change).
With room to spare it adds the part's arc and then the section's paragraphs. Without
room for the floor it draws the floor anyway and the list scrolls, following the reader as
Expanded does and keeping the whole of the current part's block in view when that fits. Before
that the list never scrolled and dropped the sections and the summary instead, and from 2026-09-10
it cut titles to one line as a last resort; both went. The two columns still never scroll. [260910g](../plans/260910g-structure-mode-subsumes-outline.md) is the two faces;
[260907c](../plans/260907c-structure-mode-as-a-third-mode-behind-the-experimental-switch.md) is the
two columns, built behind the switch on 2026-09-06 so the three structural modes could be compared;
and [260828aw](../plans/260828aw-outline-mode.md) is the nested list, which was **Outline mode**
until 2026-09-10. That comparison ended with Outline retired, its list kept as Structure's narrow
face, Structure out from behind the switch in Outline's place in the bar, and Hierarchy unchanged
— until Hierarchy was removed on 2026-09-29 in Structure's favour. `?mode=outline` and
`?mode=hierarchy` both still open Structure. Where Structure draws its own numbers, section titles
drop the article's own leading number ("3.2 Methods" becomes "Methods"), so the two never
disagree; the Spine and the prose keep it ([260929d](../plans/260929d-remove-hierarchy-mode-and-heading-numbers.md)).

Also: [260928a](../plans/260928a-structure-two-columns-readable.md) moved the switch to two columns
later and made the faces look alike, and
[260916b](../plans/260916b-rich-tooltips-on-structure-mode-rows.md) gave the rows rich tooltips.

## When it is only the headings

A long document's structure can fall back to a tree built from the author's own headings, with no
summary on any section and some sections named by their opening words
([structure-step.md § The fallback](structure-step.md#the-fallback-a-tree-from-the-documents-own-headings)). Nothing on screen said so
until 2026-10-05.

> B yes add an indication. Although I'm not delighted by falling back to the original headings. I
> feel like it should be possible to do this robustly, progressively and fairly low-latency, e.g.
> just the top-level headings first, then the lower-level headings within each of those? then do
> the summaries later in parallel? or something like that. Run evals etc.
>
> — Greg, 2026-10-05, answering [Q-plain-tree-notice]

This section is the indication. The rest of what he asks for, a structure that does not need the
fallback, is separate work.

**The line.** *"These section names are the document's own headings and opening words. The fuller
version, with a line on what each section says, could not be made."* ("And opening words", because
a stretch with no heading of its own is named by its first words.) It is in the band's head row, under the Fisheye and Expanded
chips, so it is in the columns, the list and Expanded alike. It shows exactly when the tree is
marked `provisional: "headings"`, never because gists happen to be missing, and every reader sees
it, a visitor included.

**Try again**, for the owner only, beside the line (which then adds *"Trying again may make it."*).
One press runs the `structure` step again, forced by name. What it buys:

- **The structure call**, but only the slices that failed: the ones that answered are checkpointed
  ([structure-step.md § When one answer will not fit](structure-step.md#when-one-answer-will-not-fit)).
- **The paragraph labels again**, as the free job every new tree queues. Here the old labels were
  written for sections the new tree replaces, so nothing good is lost.
- **The arc again, if the tree changed.** The tab that pressed asks for it, once and unforced, when the run finishes,
  because arc sentences are matched to parts by block range and a re-cut tree would otherwise drop
  them without a word. Every other path gets the same from the article load since 2026-10-29: an
  arc that no longer fits the tree's parts is left out of the payload, and the owner's `useArc`
  makes it again ([`src/arc.ts`](../../src/arc.ts) § `fitsTree`).

It costs no import slot. The same forced run is on the Metadata page for every article, not only a
stand-in, as *Structure* under *AI processing*, and in the command bar as *Structure › Run again*
([261029l](../plans/261029l-re-run-structure-from-metadata-and-start-again-from-the-command-bar.md)). The other things made from the old tree (Glossary, Quotes, Ideas and the
rest) are kept and read as out of date in their own modes, as after any change to the article;
nothing remakes them.

The run can fall back again, which is why the line says *may*. Nothing refetches the article, so a
finished run says *"Finished. Reload the page to see what it made."* with a Reload button, and
after the reload the line is either gone or still there.

One arm per kind of stand-in tree: the words are chosen by a `switch` on `Tree.provisional` in
[`src/web/StructureNotice.tsx`](../../src/web/StructureNotice.tsx), so a second kind is a compile
error there until it has words.

## While the structure is still being built

A first import from the browser opens on a temporary outline, and the real structure arrives a few
seconds later from a second job
([ingest-queue.md § A first import opens before its structure](ingest-queue.md#a-first-import-opens-before-its-structure)).
The tree is marked `provisional: "awaiting-structure"`, which is not the case above: that one is
final, this one is on its way.

**The page takes the real tree in without a reload** (`useLateStructure`,
[`src/web/article/useLateStructure.ts`](../../src/web/article/useLateStructure.ts)). It replaces
only the tree and the labels status in the article it already holds. The prose, its images, the
reader's place, a chat mid-answer and a half-typed comment are not touched.

- **It decides on a level, not an event**: *the tree I hold is awaiting, and a jobs list read after
  it arrived shows no structure job for this article*. A job that ended while the article was still
  loading is covered by that, where a completion event would have been missed.
- **It checks the tree was cut from the blocks on screen** (id, kind, tag, level, text and the
  policy fields, in order). If not, it changes nothing and the band says to reload.
- **The late tree is held beside the article**, so the images' second draw arriving afterwards
  cannot put the outline back.
- **Node ids are positional**, so what held one across the swap lets go: Diagram's hover and
  roving, Outline's focused row, the arrow keys' depth.
- **`useArc` does not ask for an arc, and Marginalia does not ask for its relation words**, until
  the real tree is in. Both steps come after `structure`, so the server would refuse them.

**The line** (`StructureArriving`, in the head row where the notice above goes; the band draws one
or the other): *"This is a temporary outline. The full structure is not available yet."* It claims
no more than the page knows, since a visitor's page cannot see whether a job is running. If no job
is building it: *"The full structure is not available."* with **Build it**, for the owner only; a
visitor gets the first line and no button. If the page could not read the article to check, it
says so and offers to check again, which is a read and not another paid build.

- **A read is thrown away if a structure job starts while it is in flight**, and the hook listens
  for a job's completion as well as watching the list, because a job first seen already finished
  never appears in the list as running. Both were found at code review
  ([postmortem 261005o](../postmortems/261005o-a-one-shot-read-guard-must-follow-every-work-episode-boundary.md)).

## Where the code is

Each file's header comment says what it owns.

- [`src/web/StructureNotice.tsx`](../../src/web/StructureNotice.tsx) — the line a headings tree
  draws, and the owner's *Try again*.

- [`src/web/modes/structure/`](../../src/web/modes/structure/StructureMode.tsx) — the mode
  controller, which picks the face; its header has the rule for which.
- [`src/web/StructurePanel.tsx`](../../src/web/StructurePanel.tsx) — the two columns, drawn from the
  projection in [`src/web/structure.ts`](../../src/web/structure.ts).
- [`src/web/OutlinePanel.tsx`](../../src/web/OutlinePanel.tsx) and
  [`src/web/outline.ts`](../../src/web/outline.ts) — the nested list, the narrow face, under its old
  name.
- [`src/web/StructureFigures.tsx`](../../src/web/StructureFigures.tsx) — the Figures list.
- [`src/web/useColumnContext.ts`](../../src/web/useColumnContext.ts) — which section the reader is
  in, Structure's "you are here" in both faces; the name is left over from the gist columns, and
  [column-context.md](column-context.md) is that history.

---

Up: [reading-view-overview.md](reading-view-overview.md)
