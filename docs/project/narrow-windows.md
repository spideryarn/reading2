# Narrow windows, and the screen behind them

Up: [design-css-overview.md](design-css-overview.md)

> **Split out of [design-css-overview.md](design-css-overview.md) on 2026-09-07**, verbatim apart
> from the heading levels and a couple of "see above" links that had to become cross-doc ones. That
> doc is still the map — the stylesheets in load order, which mechanism owns what, the colour
> tokens. This is one area of the territory.

**For the map of everything that differs on a phone or under a finger**, and Greg's words on each,
start at [phone-and-touch.md](phone-and-touch.md); this doc owns what a narrow window gives up.

## Narrow windows: wrap, do not shrink

There are no breakpoints on the shelf and it does not need any — `max-w-4xl` makes the page fluid
below 896px and `mx-auto` simply stops doing anything. What a narrow window actually breaks is the
**rows**, and the rule that keeps them honest is: *a row of things whose widths you do not control
must be allowed to wrap.*

Three of them were not, and were fixed on 2026-08-27 as a set:

- the page's masthead line, wordmark against the **You** / **Design** links
- a card's bottom meta line — word count, question count, and a note whose text is whatever the
  current sort makes it (`opened 3 weeks ago`, `added 26 Aug 2026`)
- the tooltip, capped at `min(22rem, calc(100vw - 1.75rem))`. Floating UI's `shift` already keeps a
  panel on screen, but shifting a 352px box inside a 390px viewport pins it to one edge with
  nowhere left to go; capping the width is what lets it stay near the thing it is about.

Two rows were already right and are worth knowing about, because they are the pattern to copy.
`ShelfControls` is `flex-wrap` around a `flex-wrap` fieldset, so the chips reflow inside their own
group and the Unread / view-toggle pair takes its own line, still right-aligned by `ml-auto`. And
the dense table is inside `overflow-x-auto`, which is the other half of the rule: content that
genuinely **cannot** reflow — a six-column table — scrolls in its own box rather than pushing the
page sideways. Same call as the code blocks in
[typography.md § Content that cannot reflow](typography.md#content-that-cannot-reflow).

The check is one line in the console, at whatever width you are worried about:

```js
document.documentElement.scrollWidth - document.documentElement.clientWidth  // must be 0
```

**On the reading view, check `.reader` too.** Since 2026-10-08 `.reader` clips its sideways
overflow (`overflow-x: clip`, shell.css § shell), so a row that overflows there is cut off rather
than widening the document, and the line above stays 0 over the top of it. `.reader`'s own
`scrollWidth` still reports it:

```js
(r => r.scrollWidth - r.clientWidth)(document.querySelector(".reader"))  // must be 0 at rest
```

**Run it beside a classic scrollbar, or it cannot fail on a desktop.** Overlay scrollbars take no
width, and a box sized with `100vw` or `innerWidth` overflows only where the scrollbar does take
width — a Mac with a mouse, or *Show scroll bars: Always*. Every article did that by 15px until
2026-10-02 and no check saw it. In Playwright, launch with `launchChrome()` or `signedInBrowser()`
([`scripts/browser-sign-in.ts`](../../scripts/browser-sign-in.ts)), which have classic scrollbars on
the box unless asked for `"overlay"`, and confirm `innerWidth - clientWidth` is 15 first.
**Check a page too short to scroll as well**: the scrollbar's room is kept but empty there, and
`clientWidth` counts it as page —
[postmortem 261224j](../postmortems/261224j-an-empty-scrollbar-gutter-counted-as-page.md).
The reading view lays out for the root's
smaller positive `clientWidth` or `offsetWidth` (`pageWidth` in `reader/measure.ts`),
so an empty gutter is excluded too, and its bars read it as `--page-w`; a
page-wide box sized from `100vw` is the bug —
[postmortem 261002a](../postmortems/261002a-the-reading-view-laid-out-for-the-width-under-the-scrollbar.md).

### A row that pushes a phone page sideways

The same check works on the reading view, at 390px with the mode open — a mode band covers the
article on a phone (§ below), so its header and sort rows are rows like the shelf's. Driving a
browser is [browser-control.md](browser-control.md). Three things learned the hard way on
2026-10-01, in [261001e](../plans/261001e-masthead-facts-line-overflows-a-phone.md):

- **Injection, rather than reading the CSS, found the culprit.** Listing the elements whose right
  edge was past the viewport, then injecting one rule at a time (`display: none` on a suspect, a
  candidate fix), brought `scrollWidth` back to 390. The first guess there — the figures — was wrong.
- **Inline items made `white-space: nowrap` one by one, with no whitespace between them, leave no
  wrap opportunity anywhere in the run**, so the whole tail of the line becomes one unbreakable
  piece. `display: inline-block` on the items keeps each whole and lets the line break between
  them.
- **The regression is pinned in real Chrome, with a control.** jsdom cannot see a line break.
  [`tests/masthead-facts-wrap-in-chrome.test.tsx`](../../tests/masthead-facts-wrap-in-chrome.test.tsx),
  after [`tests/mark-sign-in-chrome.test.ts`](../../tests/mark-sign-in-chrome.test.ts), is the
  pattern: the real component rendered to markup, the token and reader sheets inlined, a 390px
  viewport, skipped where there is no Chrome. Its control forces the old rule back and asserts the
  page *does* overflow, because the test has no webfont and a narrower fallback font could
  otherwise make the run fit and the test pass for nothing.

## The reading view's narrow window, which is a different problem

Everything above is the shelf, where a narrow window breaks *rows*. On the reading view it breaks
the **columns**, and the fix is not CSS at all — it is arithmetic in
[`src/web/layout.ts`](../../src/web/layout.ts), which stopped offering gist columns once one would not
fit beside the prose (Structure's two faces still use it; the gist columns went with Hierarchy mode on 2026-09-29, [260929d](../plans/260929d-remove-hierarchy-mode-and-heading-numbers.md)). [`styles/narrow-window.css`](../../src/web/styles/narrow-window.css)
§ **a narrow window** and § **a short viewport**, near the end of the import order, are only what is
left over after that: the wordmark and the two bars that were silently clipping
their own controls. **Two more used to be on that list and are not any more**, and both left for the
better reason. Since 2026-08-31 the prose gutter is icons at every width, so there is
nothing for a narrow window to ration ([prose-gutter-icons.md](../plans/prose-gutter-icons.md)) —
3.7rem of them since 2026-09-04, when the targets grew to WCAG's 24px
([260904b-gutter-help-button-and-detached-streaming-chat.md](../plans/260904b-gutter-help-button-and-detached-streaming-chat.md)),
and back to 2.2rem — one 24px column — the day after, when the gutter stopped
reserving room and started measuring it: it is a size container, and a
`@container` query draws as many controls as the row has space for, with a "…"
for whatever is left over
([260905c-gutter-shows-as-many-icons-as-the-row-has-room-for.md](../plans/260905c-gutter-shows-as-many-icons-as-the-row-has-room-for.md)).
**That is the one place in this stylesheet where a container query decides what
is drawn**, and it is worth knowing about before reaching for a media query for
something a box already knows; and
since 2026-09-03 the mode band going full-screen is a *class*, not a query — `Reader` writes
`band-covers` on `.reader` from `fit.modeW === 0`. That one could never have been a width: the
crossover is the window minus the rail, so it moves with `?spine=0`, and the `@media (max-width:
843px)` that guessed it disagreed with `fitMode` from 832 to 843 with the rail off, laying the band
over an article the table had just been squeezed to make room for
([`styles/narrow-window.css`](../../src/web/styles/narrow-window.css) § a band with no room).
A passage link pressed inside a covering band steps the band aside so the paragraph shows, with a
pill to bring it back — [touch.md § A passage link in a covering band shows the passage](touch.md#a-passage-link-in-a-covering-band-shows-the-passage).
That is the shape to aim for — a breakpoint disappears when the wide layout stops being
extravagant or when somebody who knows the answer writes it down, not when the narrow one gets
another rule.

**And it happened again on 2026-09-05, in the first of those two ways.** § a narrow window carried
four `display: none` rules taking the controls bar's labels, the `↑↓` readout, the `fit`/`auto` and
`reading`/`outline` chips and the tree version off a phone. The wide bar was then cut down to the
granularity pills and nothing else
([260905d](../plans/260905d-declutter-the-reading-view-top-bars.md)), so the two widths agree by
construction and the four rules had nothing left to hide.

Three things worth carrying to whatever is built next:

- **The breakpoint is derived, not chosen.** `731px` is `GIST_MIN + PROSE_MIN + the spine`, minus
  one — the width at which layout.ts gives up the last gist column and the prose column *becomes*
  the window. `tests/layout.test.ts` pins the crossover on the TypeScript side; since 2026-08-28
  `tests/spine-width.test.ts` reads the query out of the stylesheet and checks it against the same
  sum, which is the half a layout test cannot see. Both are needed: the number is written down five
  times and the compiler checks none of them. **It was six until 2026-09-03**, and the one that went
  is the interesting one — see the paragraph above: a derived breakpoint that is only correct in one
  spine state is not a copy to keep in step, it is a copy to delete.
- **Every mode's band is one of four shapes**, picked by `bandShapeFor` in
  [`layout.ts`](../../src/web/layout.ts): **standard** (`MODE_MIN`–`MODE_IDEAL`, 18–25rem), the
  **roomy** one Summary has since 2026-10-01 (the same, capped at `ROOMY_IDEAL_REM`, 28rem — it only
  grows once the prose has its minimum, so from about 957px and reaching 448px near 1004px;
  [summaries.md](summaries.md)), the thread's **wide** one (`WIDE_SHARE` of the room up to `wideIdeal`, the
  one band that takes room the prose was defending), and Structure's, below.
  **Since 2026-10-02 a standard or roomy band also grows past its ideal on a wide window**, but only
  into what the prose cell holds beyond the width the prose can use (`proseAloneMaxPx`), and only to
  34rem (`wideIdeal`) — from a 1109px window, reaching 544px at 1252; below that nothing moved. (It
  was 1221 and 1364 until the cap came down from 49rem to 42 on 2026-10-23,
  [261023a](../plans/261023a-reading-column-cap-a-middle-value.md).)
  Greg: *"if the window is really wide and there's space, the left-hand column should expand up to
  that sort of width"* (spya-xebdgz) — `spareBeyondTheMeasure` in layout.ts,
  [261002a](../plans/261002a-horizontal-scrollbar-wider-band-on-wide-windows-archive-button-on-the-masthead.md).
- **Structure's switch point is derived the same way, and its band is the one sized by its
  content rather than a cap.** Its two columns need 17rem of content each, column B's bracket
  inside its track, a 1rem gutter, the band's padding and border — **609px at a 16px root**, so a
  **1165px window** with the rail, 1153 without. Below that Structure's band is the ordinary one with
  the list face in it; at and above it the band jumps to 609 and grows to 705, while the prose keeps
  `PROSE_MIN`. One function says so, `structureColumnsBand` in
  [`layout.ts`](../../src/web/layout.ts): `fitMode` sizes the band from it and `structureFace` picks
  the face from it, and `tests/structure-band-width.test.ts` sweeps every width to hold the two
  together. **A band that covers the article is always the list**, whatever width it is painted at —
  otherwise a 620–699px window would get the columns and a 700px one the list. It was a 389px band, a
  945px window and — through the covering band — a 400px phone until 2026-09-28, which is why the
  columns were 181px at most on any screen
  ([260928a](../plans/260928a-structure-two-columns-readable.md)). On an iPad in Safari: portrait is
  the list at every size; landscape is the columns on an 11" or 13" (1180px and up) and the list on a
  mini (1133) or a 10.2" (1080).
- **A row that does not fit must scroll, never clip.** `.dock-modes` had `overflow: hidden` for a
  good reason (rounded corners on a segmented control) and it quietly turned into a machine for
  deleting buttons: 48px of clip over a 245px control, five of six modes unpressable, no scrollbar
  and no sign anything was missing. `flex: none` on anything whose overflow is hidden, and
  `overflow-x: auto` on the bar around it — **at every width, not inside a media query**, which is
  the second half of the same lesson: that fallback lived in the 731px query until 2026-09-02, so
  the one width band where the bar had started overflowing again had no floor under it.
- **But More is never past the edge.** A scrolling row hides whatever is beyond the fold, and the
  one button that must not be there is More, which holds five modes. On a phone the row is at its
  44px floor, so its buttons stand at the same x at 390, 375 and 360. More stands after Skim at
  x 310–354 (WebKit, 2026-10-09); Diagram follows it when offered, so turning Experimental on does
  not move it. Before Diagram moved there on 2026-10-26, it pushed More's home to x 354–398 and the
  guard put More at the front. The guard remains measured rather than keyed to a state: whenever
  that home is past the bar's edge, More moves to the front of the bands' frame, in the DOM as well
  as on screen.
  The test is where More's *home* ends, never where it is drawn, or moving it would send it straight
  back: `moreOffTheEdge` in [`src/web/dock-fit.ts`](../../src/web/dock-fit.ts), `bandsInOrder` in
  `Dock.tsx`, [261009c](../plans/261009c-phone-bottom-bar-more-leads-the-bands-frame-when-its-place-is-off-screen.md).
- **When what has to fit is the content, a media query is the wrong tool.** The bottom bar dropped
  its labels at `max-width: 1100px`, a number measured against six modes. At thirteen the spelled-out
  row wants 1416px, so two thirds of a laptop screen showed every label *and* ran the last buttons
  off the edge. It is measured now — [`src/web/dock-fit.ts`](../../src/web/dock-fit.ts),
  [`styles/dock-fit.css`](../../src/web/styles/dock-fit.css) § the bar's fit ladder, and
  [260902k](../plans/260902k-the-bottom-bar-measures-its-own-fit.md) for the shape of the argument.
  A breakpoint is right when the *window* is what changed; this bar keeps growing instead.
- **`.controls` is usually not there at all**, since 2026-09-08. What was left in it, until Hierarchy mode
  went on 2026-09-29, was its granularity pills; now it is a visitor's read-only chip, and since
  2026-10-02 the [headings breadcrumb](experimental-features.md#what-is-behind-it-today) for a reader
  with the switch on, so on every other reading view it was 44px of
  nothing — held on screen in a band mode by the guard below, which is how a reader came to report
  it. `Reader` draws it only when `showBar` ([`src/web/reader/Reader.tsx`](../../src/web/reader/Reader.tsx))
  says there is something to put in it, and `:root:not([data-bar-drawn])` in
  [`styles/shell.css`](../../src/web/styles/shell.css) then lets `--bar-bottom` fall to the status-bar
  inset (`Reader` sets the attribute from `showBar`; [`src/web/root-flags.ts`](../../src/web/root-flags.ts)). Two things follow that will catch you out: **`.controls` is not a safe thing to
  `querySelector`** — an author's prose may contain one and the sanitiser keeps it, so ask
  `controlsBar()` in [`src/web/scroll.ts`](../../src/web/scroll.ts) — and every rule keyed on the
  bar's *presence* now has a state where it is absent.
  [260908a](../plans/260908a-the-top-bar-stops-being-drawn-when-it-has-nothing-in-it.md).
  **And its height is not one number**, since 2026-10-03: 44px with only the chip, 68px on a narrow
  window while it holds the breadcrumb, which runs to three lines there
  ([`styles/crumbs.css`](../../src/web/styles/crumbs.css) § a narrow window raises `--bar-h`;
  [261003n](../plans/261003n-where-am-i-rail-on-two-or-three-lines-on-a-phone-in-portrait-and-a-phone-portrait-doc.md)).
- **`.controls` moves by `transform`; everything under it moves by `top`.** A bullet here used to
  say a transform on that bar computed to identity and could not be used. That was wrong, and it was
  wrong for the reason [browser-testing.md § a hidden tab](browser-testing.md) now describes: a CSS
  transition does not advance in a tab that is not frontmost, so every reading of the moved bar
  returned the value it started from and agreed with itself. Verified with transitions disabled,
  2026-08-27: switching `--bar-bottom` gives `matrix(1,0,0,1,0,-44)`. The split is a real one and
  worth keeping — a transform moves only the paint, where animating a sticky element's own `top`
  re-runs the stickiness constraint every frame — but it is a choice, not a limitation.
- **The bottom bar moves the same way**, since 2026-08-28, driven by `--dock-bottom`: the
  bottom-edge twin of `--bar-bottom`, `0px` while the bar is away and its resting room otherwise.
  Anything pinned *above* the bar (the mode band, the overflow fade) reads it directly; anything
  that must clear the bar permanently (`.reader`'s bottom padding, the dialogs) reads `--dock-space`
  instead. **Do not tie the document's height to the moving one** — a page that grows and shrinks
  under the finger scrolling it is worse than a bar in the way. One rule holds the bar home whatever
  the scroll says (`styles/narrow-window.css` § a small device, the guard on `<html>`'s flags): while
  its drawer is open, while focus is in it, while a dialog or a band that covers the article is up,
  and — since 2026-10-07 — while its own **More menu** is open, which is portalled out of the bar and
  takes focus with it, so *focus is in the bar* stops being true the moment the list appears.
  **A band fitted to its height must not grow with the bar either**: Structure's band adds the bar's
  travel (`--band-bar-travel`, mode-band.css) to its foot padding, so its box reaches the bar while
  its content box stays the resting height, and its list does not redraw because a bar slid
  ([structure.md § While the reader scrolls](structure.md#while-the-reader-scrolls)).

**The width layout.ts divides is the layout viewport's, not `innerWidth`.** On iPad Safari
`innerWidth` is the *visual* viewport and shrinks when the page is zoomed in, while every media query
and `100vw` above is the layout viewport. A zoom survives a rotation and a later zoom change fires no
window `resize`, so a reader who rotated zoomed-in was laid out for a window two-thirds of theirs
until something else resized it — Structure's one column on a landscape iPad, 2026-09-12. So the
reading view reads `layoutViewportWidth()` in [`src/web/reader/measure.ts`](../../src/web/reader/measure.ts)
(since 2026-10-02 `pageWidth()` prefers the root's `clientWidth` and keeps that as its fallback),
and `tests/layout-viewport-width.test.tsx` fails on a raw `innerWidth` anywhere else in `src/web`
unless the file is on its list with a reason.
[260912b](../plans/260912b-a-rotation-lays-the-reading-view-out-for-the-new-width.md); the class is
[the postmortem](../postmortems/260912b-a-layout-read-from-a-number-that-means-a-different-viewport-on-ios.md).

**And the old window's pixels must never widen the new window's page.** Every width the reading
view writes is pixels for the window React last saw. A rotation narrows the window first, and on
iOS WebKit picks the page scale from the page it lays out in between, before any script runs. A
page wider than the screen then lands zoomed out, with the article short of the right edge and the
bottom bar partway up (Greg, iPad, 2026-10-08). So `.reader`'s `min-width` is capped at `100%` and
`.reader` clips its sideways overflow, and
`tests/reader-after-a-rotation-in-a-browser.test.ts` lays the page out at one width and narrows it
without re-rendering, in Chrome and WebKit.
[261008b](../plans/261008b-ios-layout-and-zoom-after-a-rotation-or-the-keyboard.md); the class is
[the postmortem](../postmortems/261008a-a-width-from-the-last-render-meets-the-browser-before-the-next-one.md).

**Two columns beside the prose, and which one gives way.** Marginalia's notes (`?margin=1`) can
sit right of the prose while a band sits left of it, since 2026-10-01. All three need
`MODE_MIN + MODE_PROSE_FLOOR + MARG_MIN` beside the rail — **900px with it** — and below that
**whichever was pressed last wins** — Greg, 7P: *"whichever has been activated most recently
trumps/swaps out the other"*. Pressing a band while the notes are on gives the band the room and
keeps `?margin=1` in the address, so widening the window brings both back; from 700 to 899px one
line under the prose says the notes need a wider window or another press of Marginalia, and under
700 the band covers the window and no line is drawn over it. Pressing Marginalia where the two do
not fit together but the notes fit alone (612px with the rail) closes the band, in one history
entry. Below 612 the notes fit nowhere, so the press only sets the switch and the band stays. With
no press to go by — a link carrying both, a window narrowed under them — the band wins. `fitBoth`
in [`layout.ts`](../../src/web/layout.ts) is the arithmetic, `marginaliaPress` in
[`press.ts`](../../src/web/marginalia/press.ts) the rule, and
[261001i](../plans/261001i-annotations-column-beside-a-band-mode.md) and
[261001k](../plans/261001k-annotations-head-path-wraps-and-the-notes-swap-in-on-a-narrow-window.md)
the reasons.

**That line goes by itself after about five seconds, and has a × to send it away sooner**, since
2026-10-06 — Greg, spya-u264yb: *"there's no way to dismiss it, and it doesn't fade after a few
seconds."* Nothing is remembered: it shows again whenever it is drawn afresh (Marginalia off and
on, the room found and lost, or a covering band closed below the width where the notes fit alone),
because a mode that silently drew nothing would look broken. Once gone the element is still in the
document, invisible, for two reasons that are easy to undo by accident:
[261006i](../plans/261006i-marginalia-narrow-notice-fades-and-can-be-dismissed.md).

The full account, including what the measuring harness cannot see, is
[docs/plans/260827t-mobile-reading-view.md](../plans/260827t-mobile-reading-view.md).

## What a control owes a finger

`narrow-window.css` § **a coarse pointer** is where a control's size for a finger is decided, and
until 2026-09-08 it had reached the bottom bar and one footnote link and **nothing inside a mode
band** — because Greg was pointing at the bottom bar when he asked for it:

> Also, make our button-bar at the bottom a bit easier to press, e.g. bigger buttons, slightly more
> spaced out.
>
> — Greg, 2026-08-28

The only other control it ever reached is the footnote's *back to your place* link
(`footnotes.css` § a coarse pointer, 2026-09-06, 44px). Everything in a mode band was whatever
height its text happened to be. The order rows in the glossary and quotes bands were **23px**, and
64% of a row's own box was not on a button. That is
what SPIDERYARN-READING2-2J was reported against
([260908a](../plans/260908a-glossary-order-button-not-clickable-on-touch.md) — which is also honest
that the incident was never reproduced, and that a floor is not a diagnosis).

Two rules now live there beside the dock's, and both are floors rather than fixes:

- **40px minimum on the two order rows**, the dock's old floor and still these rows' own. The dock
  moved to 44px on 2026-10-01; these independent controls did not.
- **16px minimum on every text field**, in its own section (§ a field iOS zooms into) and under
  **`any-pointer: coarse`** rather than `pointer: coarse`. iOS Safari zooms the whole page in when a
  field under 16px takes focus and does not zoom back out, and every piece of this app's chrome is
  `position: fixed` against a viewport the reader can then no longer see all of. The usual counter is
  `maximum-scale=1` on the viewport meta, and it is not available here: it would take pinch-zoom off
  the article. So the field moves instead — and it moves for any device with a touchscreen, because
  one point of type is not the chrome the paragraph above is rationing, and an iPad with a Magic
  Keyboard reports `pointer: fine` while its reader still taps the glass.

  Two things about that rule are load-bearing rather than decorative. **It lists the types that
  raise a keyboard rather than excluding the ones that do not** — the negative version reached the
  feedback dialog's visible `type="file"` picker, a control with no keyboard and nothing to zoom.
  And **it carries a `:root` for specificity**, said out loud rather than hidden: the fields are
  styled by classes, `.learn .chat-input` is two of them, and a rule that loses is
  indistinguishable from one that wins anywhere but a rendered page. This rule shipped broken twice
  on exactly that, and a browser caught it both times while the suite stayed green.

  **The utilities layer is out of reach from it.** `@layer theme, base, app, utilities` puts every
  `tw:` class after the stylesheets, so the Tailwind-styled fields — sign-in's email and
  password, the shelf's search, Add URL, the library's in-place title editor, and since 2026-10-07
  the search box above the contents list on Metadata and `/profile` and Help's search box — carry
  an `any-pointer-coarse` font-size floor at their own call sites. Most carry
  `tw:any-pointer-coarse:text-base`, which is `1rem` and so drops under 16px for a reader whose
  root type is smaller; the two added on 2026-10-07 carry
  `tw:any-pointer-coarse:text-[max(1rem,16px)]`, the same floor as the app-layer rule, and moving
  the rest to it is queued. Grep for `any-pointer-coarse:text-` rather than trust this list. It also wins over a breakpoint variant on the same element (`tw:lg:text-xs`), because
  Tailwind emits the `any-pointer` block after the breakpoint ones.

  **`<select>` joined it on 2026-09-08**, working the second report of the same bug
  (SPIDERYARN-READING2-2H, the Feedback dialog zooming on an iPhone — which the `textarea` half had
  already fixed). The composer's stance picker was still 13.28px, measured in Chrome after the rule
  shipped, because `select` was named nowhere in it: the heading above says *the types that raise a
  keyboard*, and a `<select>` on iOS raises a wheel picker instead. **That framing is narrower than
  the behaviour** — iOS zooms on *focus*, whatever kind of thing the control opens.

  What establishes that is WebKit's source rather than the widely copied
  `input, select, textarea` recipe: `WKContentViewInteraction.mm` says a non-text control such as a
  `<select>` "can be zoomed immediately" on focus and then takes the same zoom path a text field
  takes, and `WKWebViewIOS.mm` computes the target scale as `16 / nodeFontSize` — **1.20× at
  13.28px**, which is the size the composer's stance picker actually was. **But that scaling is
  gated to WebKit's small-screen idiom**, so it is an iPhone claim, not an iPad one; the rule is
  load-bearing on a phone and harmless on a tablet. Still reasoned rather than measured — nobody
  here has run that Safari build, this box has no iOS device, and Chromium reproduces the zoom for
  no control at all.

  It carries `:not([hidden])` for the specificity as well as the semantics: a bare `:root select`
  **ties** with `.chat-live-mic select` at (0,1,1), and a tie here is settled only by import order,
  which is the dependence that broke this rule twice. `:disabled` is deliberately **not** excluded —
  a control changes disabled state, and excluding it would make its type jump size as it did.

[`tests/touch-controls.test.ts`](../../tests/touch-controls.test.ts) holds both, and says in its own
header what a text scanner can and cannot prove about whether a finger lands on a button.

**The band's other controls have not had this treatment**: the threshold slider is 16px tall, and
half a dozen buttons in the glossary band are between 19 and 28. The floor went to the control that
was reported, not to the band.

## The screen is bigger than the window: `env(safe-area-inset-*)`

`index.html` carries `viewport-fit=cover`, so on an iPhone the document is laid out across the whole
physical screen and the notch, the home indicator and — in the installed app — the status bar all
overlap it. [`styles/tokens.css`](../../src/web/styles/tokens.css) § **safe areas** turns each edge into a
token (`--safe-top`, `--safe-bottom`, `--safe-left`, `--safe-right`) and every piece of fixed or sticky chrome adds the one it faces. The
article itself does not: prose running a few pixels behind a rounded corner is what `cover` is for.

Three things to know before touching any of it:

- **Every one of them is `0px` on every machine we develop on**, so a rule with a mis-typed `env()`
  name falls back to the same `0px` and looks perfect. There is nothing to see until it is on a
  phone. To check one, set the token to `40px` at `:root` and watch the chrome move — a rule that
  cannot be made to move that way will not move on the device either. Run a nonsense control
  (`--zz-control`) alongside it, or you are testing your method rather than the rule.
- **`cover` is not standalone-only.** In an ordinary Safari or Chrome tab it also opens up the notch
  in landscape and the home indicator in portrait, and Safari's bottom inset *changes* as its
  toolbar minimises. Only the top inset is reliably zero in a tab — as far as anyone has measured.
  Greg's 2026-10-25 report `spya-tfsjvq` says the landing page's bar sat under the clock "in a web
  browser"; the fix (every signed-out bar adds `--safe-top`) is certain for the installed app and
  unproven for a tab until the phone says what the inset is there:
  [261026a](../plans/261026a-signed-out-nav-below-the-clock-on-an-iphone.md).
- **Two things cannot do this arithmetic in CSS** and read the numbers through
  [`src/web/safe-area.ts`](../../src/web/safe-area.ts): `fitView`, which divides the window's width
  in pixels and must not spend width the notch has taken, and `stickyOffset`, which predicts where
  the controls bar's bottom edge will be. Reading the custom property back is not an option —
  an unregistered one is never substituted for the CSSOM, and `@property` does not survive this
  build. So the module measures a probe instead.

The plan, the review that found three of these, and the install path they exist for:
[docs/plans/260828av-mobile-screen-real-estate.md](../plans/260828av-mobile-screen-real-estate.md).

## See also

- [design-css-overview.md](design-css-overview.md) — the map this was split out of:
  the stylesheets in load order, which mechanism owns which rule, and the colour tokens
- [controls.md](controls.md) — the one height and one radius the controls in these rows agree on
