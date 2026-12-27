# Keyboard: ↑ / ↓ take the step; ← / → step Skim, Quiz, Quotes, Search and Structure

Up: [reading-view-overview.md](reading-view-overview.md)

## In this doc

Code: [`keynav.ts`](../../src/web/keynav.ts) (`useArrowNav`, wired in [`Reader.tsx`](../../src/web/reader/Reader.tsx)), [`key-chord.ts`](../../src/web/key-chord.ts) (the ⌘ chords, and `isPlainKey`, the guard the one-key shortcuts share), [`TermJump.tsx`](../../src/web/TermJump.tsx) (G), [`DockQuickSearch.tsx`](../../src/web/DockQuickSearch.tsx) (`/`), [`ReturnChip.tsx`](../../src/web/ReturnChip.tsx) (Backspace); tests [`keynav.test.ts`](../../tests/keynav.test.ts), [`keynav-horizontal.test.ts`](../../tests/keynav-horizontal.test.ts).

**Which sections are live.** Live: ← / → in Skim, Quiz, Quotes, Search and Structure; the five rules; the chords (⌘-K, ⌘-Enter, ⌘⌥T); G; `/`; Backspace on the way-back chip; Tab. History (the gist columns went on 2026-09-29): the pointer's stride and aim, `L1 / L2`.

- [§ Why the pointer, and not a mode](#why-the-pointer-and-not-a-mode) — the stride-by-pointer design (history)
- [§ What each zone means](#what-each-zone-means) — pointer zones (history)
- [§ Choosing the level without a mouse](#choosing-the-level-without-a-mouse) — ← / → as a stride (history)
- [§ ← / → in Skim](#-in-skim) — the stop-stepping seam, and how a mode hands `useArrowNav` a handler
- [§ ← / → in Quiz](#-in-quiz) — Previous/Next, and the refusals that keep a draft
- [§ ← / → in Quotes](#-in-quotes) — `stepQuote` and the band's order
- [§ ← / → in Search](#-in-search) — the results list, and what a step shares with a press on a row
- [§ ← / → in Structure](#-in-structure) — `acrossStarts`, and why ↑ / ↓ left the list
- [§ The aim is visible before you press anything](#the-aim-is-visible-before-you-press-anything) — column tinting (history)
- [§ Five rules, each with a reason](#five-rules-each-with-a-reason) — auto-repeat, a widget that handled the key, rapid presses, a keypress's URL
- [§ The one chord that is not an arrow](#the-one-chord-that-is-not-an-arrow) — ⌘-K, ⌘-Enter (Metadata), ⌘⌥T (fold all), Enter in a text box
- [§ G, the one letter](#g-the-one-letter) — jump to a term in the paragraph
- [§ Quick search: the slash key](#quick-search-the-slash-key) — `/`
- [§ Backspace: the way back](#backspace-the-way-back) — presses the *back to ⟨section⟩* chip while it shows
- [§ What we gave up](#what-we-gave-up) — what the arrows cost the browser
- [§ This constrains which components we may use](#this-constrains-which-components-we-may-use) — keys a widget must not swallow
- [§ Tab, and the surfaces it walks through](#tab-and-the-surfaces-it-walks-through) — "not trapped", three ways
- [§ Where this leaves an older sketch](#where-this-leaves-an-older-sketch) — (history)
- [§ The same step, with a finger](#the-same-step-with-a-finger) — pointer to touch.md (history)

> **Status, 2026-10-01.** **↑ / ↓ step one block everywhere except over the spine**, which still
> steps by part; until that day anywhere off the prose and the spine (a mode's band, the masthead)
> stepped a section, and a focused row in Structure's list stepped the list. **← / → step
> Skim's stops, Quiz's questions, Quotes' quotes (since 2026-10-02), Search's results (since
> 2026-10-15) and Structure's lowest-level sections** (all five further down), and are the browser's everywhere else. The stride belonged to the gist columns of Hierarchy
> mode, removed on 2026-09-29
> ([260929d](../plans/260929d-remove-hierarchy-mode-and-heading-numbers.md)); everything here about
> columns, the pointer's level, the aim and the `L1 / L2` buttons is history.

> Ok, let's add keyboard shortcuts. As an experiment, I want to use left and right arrows, and what
> they do should depend on where my mouse is. If it's in the L2 column, say, left/right should jump
> to the prev/next L2 item, and so on.
>
> — Greg, 2026-08-25

**↑ and ↓ move you through the article one item at a time, and the pointer decides how big an item
is.** The keys carry the direction; the mouse carries the stride.

**← and → move the stride itself**, one column at a time across the levels on screen, so the mouse
is not the only way to say how far. Greg, 2026-08-26:

> Let's use left/right to move the ToC-column-selection, so that I can choose the level of
> granularity with keyboard when jumping up/down.

The two ways of aiming are not two modes — see [§ choosing the level without a mouse](#choosing-the-level-without-a-mouse).

### Why ↑ / ↓ and not ← / →

They were ← / → first, exactly as asked, and it was the wrong axis. Greg, the same day:

> let's switch to using up/down instead of left/right

This view spends **left-right on granularity and up-down on chronology** — that is the whole framing
the table is built on ([granularity-zoom.md](granularity-zoom.md#the-tabular-view)). Moving through
the article is a downward motion at every level, so a key that moves you through it should point
down. Pointing sideways to say *how far* and pressing downwards to say *go* now agree with what is on
the screen instead of cutting across it.

It also freed ← / →, which is what the *stride* now uses. That is the same axis reasoning read the
other way round: left-right means granularity on this screen, so a key that changes granularity
should point sideways. (It cost the browser its horizontal pan, mostly — see
[§ what we gave up](#what-we-gave-up).)

The code is [`src/web/keynav.ts`](../../src/web/keynav.ts) — the step arithmetic is pure and tested
([`tests/keynav.test.ts`](../../tests/keynav.test.ts)), the rest is three event listeners.

## Why the pointer, and not a mode

The view already shows every level of granularity at once, side by side
([granularity-zoom.md § The tabular view](granularity-zoom.md#the-tabular-view)). So the reader is
*always* pointing at a level — hovering a column is what lights up its ancestor chain, and it is how
you read the thing at all. Reusing that as the aim means one pair of keys addresses every level,
with no mode to enter, no mode to leave, and no mode to get stuck in. Slide the mouse two inches
right and ↓ stops meaning "next section" and starts meaning "next paragraph".

The alternative — a "current level" you set with a key and then have to remember — costs a key, a
piece of state, and a way to be wrong about where you are. Hover costs nothing, because it is already
what your hand is doing.

**We have since bought a small piece of exactly that**, and it is worth being clear about the price.
← / → set a level and it stays set, which is a state you can be wrong about. Three things keep it
cheap: any mouse movement clears it, so it cannot outlive the moment you stop thinking about it; the
tinted column says what it is, the indicator the pointer already had; and it can only ever hold
a level that is on screen. (The controls bar said it in words and the header row lit the `<th>`, both
until 2026-09-05 —
[§ The aim is visible before you press anything](#the-aim-is-visible-before-you-press-anything).) It is a mode you leave by accident rather
than one you have to remember to leave, which is the only kind this view can afford.

## What each zone means

This is what the *pointer* means where it lands. ← / → then move that aim off the pointer and onto
whichever column you walk it to.

| Where the pointer is | ↑ / ↓ step by |
|---|---|
| A gist column at depth *d* | that level's items — L1 parts, L2 sections, … |
| The `Text` column (the prose) | one paragraph — the leaf level, which is 1:1 with blocks |
| The leaf column beside the prose | the same: one paragraph |
| The spine, anywhere on it | **parts (L1)** |
| The masthead, the controls bar, a mode's band, anywhere else | **one block**, as over the prose — since 2026-10-01; it was sections, the unit `?at=` stores, until Greg asked for ↑ / ↓ to "always do the same thing" (spya-b2wzjf). The section stride is now ← / → in Structure, below. |

The spine is one zone rather than two. It draws parts as bands and marks the one you are in, so L1
is what it is *about*; its click targets are L2 only because a 1px tick is unhittable, which is a
pointing concession rather than a statement about the rail
([`Spine.tsx`](../../src/web/Spine.tsx)).

## Choosing the level without a mouse

← and → walk the aim across the columns: coarser to the left, finer to the right, exactly the order
they sit in on screen. **The rungs are the columns actually on screen**, not every level in the tree
— a stride whose column auto-fit has dropped would light no header and change nothing you can see,
which is indistinguishable from a broken key. `navPlan` in
[`keynav.ts`](../../src/web/keynav.ts) builds that list, and it is tested.

**Both ends are reachable, and one of the ends moved.** Greg, 2026-08-26:

> I need to be able to hit left all the way to be able to select L0 (the Argument), and to be able
> to hit right all the way to select the Text.

Then, 2026-09-05:

> For Hierarchy mode, let's get rid of the "Arg" button and functionality altogether.

**The later one wins**, and it is the reason the first row of the table above is gone. There is no
L0 column to select, so ← stops at Parts. The argument column had been a rung of its own — it
*stepped* by part, borrowing the parts' cells ([the arc](granularity-zoom.md#the-arc)), which was
the only thing that made "left all the way" anything but a dead end — and both the column and the
borrowing went with it
([260905d](../plans/260905d-declutter-the-reading-view-top-bars.md) § Decisions 5). **The arc
itself is still generated and still on screen**, as a rung of Structure's nested-list face (Outline
mode's rung 4 until 2026-09-10, when that list became Structure's narrow face).

The right-hand end is untouched: the prose shares its rung with the leaf column beside it, since both
mean one paragraph, and making them two rungs would cost a press to cross a distinction that does not
exist.

Depth 0 is still in the tree, and it is still what it always was off the arc — the root repeated down
the page, one item, both arrows dead ends. It falls off the ladder on the ordinary rule ("a rung you
cannot step on is a key that does nothing") rather than by a special case.

**Pressing ← or → holds the level until you move the mouse.** This is the one piece of modal state
the pointer design was built to avoid, so it is deliberately the weakest kind available: no
threshold, no timeout, no key to release it — the very next `mousemove` hands the aim straight back
to whatever is under the pointer. You can hold a level without holding your hand still, and you take
it back by doing the thing you were going to do anyway. Nothing to get stuck in, because the way out
is the way you already navigate.

**No control on this page takes the arrow keys, and that took two goes.** Greg, on 2026-08-26,
when the mode button was still called Contents:

> I noticed that if I'd just clicked the bottom-bar "Contents" button, say, then left/right changed
> within that radio group, rather than the Contents columns (which should be the priority for those
> keys).

The first answer was narrow: three controls — the bottom bar's mode switch, the diagram's three
chips and the search panel's two matchers — were each a `role="radiogroup"`, and that role is a
*promise about the arrow keys*, so each took them whenever focus was inside it. Clicking one
therefore blurred it afterwards (`e.detail > 0` tells a pointer click from Enter or Space, which
report 0), so the keys went back to the article, while a reader who had *tabbed* in kept the
behaviour the role advertised.

That left the exception standing, and on 2026-08-31 Greg asked for it gone:

> I don't really like the way the keyboard changes modes or sub-modes, so if it helps, we can remove
> that functionality. I'd rather up/down *always* moves the text, and we can use left/right for
> mode-specific behaviours?

So all three lost their arrow keys and their roving tabindex, and each button became its own tab
stop: Tab reaches every one, Enter, Space or a click selects. **The rule at the top of this page now
holds everywhere, with no exception to remember.** It is a deliberate departure from the ARIA
authoring practice for a radiogroup, and there is a second reason for it that is worth knowing —
selecting a mode now *starts a model call* when that mode has never been built, so an arrow key that
selected as it traversed was several paid jobs from one keypress. The full reasoning and what the
extra tab stops cost is in [`Dock.tsx`](../../src/web/Dock.tsx) § the mode switch; the assertion is
`tests/arrows-belong-to-the-article.test.tsx`.

**One thing in the bar does take arrows since 2026-10-07, and it is a menu rather than a
radiogroup**: the bar's More button
([261007c](../plans/261007c-bottom-bar-rises-in-on-first-load-and-a-more-button-gathers-the-lesser-modes.md)).
With focus on it, ↓ opens its menu instead of stepping the article, and while the menu is open ↑ and
↓ move through its items, Enter picks one and Escape closes it and returns focus to the button. That
is Radix's menu-button behaviour, left as it is: opening a list selects nothing and starts no model
call, which was the objection to arrows on the radios. The same test file holds it.

The blur on click survives all of that, and still earns its place: nothing eats the arrows now, but a
focused button still takes Enter and Space, and leaving focus on it after a mouse click is not what
the reader asked for.

The aimed column is tinted — exactly one column, because the reader has to be able to see which one
another → would leave. That matters more for the keys than it did for the pointer: with the pointer,
where you are aiming is where your hand is.

At the ends of the ladder the key is handed back to the browser rather than swallowed, the same
concession ↑ / ↓ make at the ends of the article. So → at the finest column still pans an
overflowing table rightwards, which is the half of the panning that survives.

A zone declares itself with a `data-nav-depth` attribute and nothing else — `keynav.ts` resolves it
with `closest()` from whatever is under the pointer. That is why the spine can join in from outside
the table by adding one attribute, and why a new panel would too.

## ← / → in Skim

**While Skim is the mode, ← / → step its stops instead of moving the stride** — the stops
of the pass drawn, which since 2026-09-29 are only that pass's own, so More never steps you back
through Gist ([260929e](../plans/260929e-trajectory-each-pass-walks-only-its-new-stops.md)) — or,
on the *Figures* chip since 2026-10-11, the article's figures, tables and media, one at a time, by
the same rules ([skim.md](skim.md) § What shipped, plan 261011b). Everywhere else
they are the browser's (the stride is gone, see the status above), and ↑ / ↓ are the article's in every mode, Skim
included. This is the direction Greg's 2026-08-31 answer pointed — *"we can use left/right for
mode-specific behaviours"* — and the one he asked for in the brief:

> It would maybe I can also use left and right to trigger the forward and backward buttons to jump
> to the next sections.
>
> — Greg, 2026-09-28 ([skim.md](skim.md))

The seam is one optional argument to `useArrowNav` in [`keynav.ts`](../../src/web/keynav.ts): a
horizontal handler that `Reader` passes only while Skim is open, and that is the band's own
`step` — so the keys, the band's ‹ › and the door in the prose are one rule
([`skim-route.ts`](../../src/web/skim-route.ts)), and each of them flashes the stop it
lands on (since 2026-09-28, [skim.md](skim.md) § What shipped). None of them steps a covering band
aside on a narrow window: they did until 2026-10-03, and now only a row press does (report
spya-kudr63). It runs **after every guard** on this
page: no modifiers, not while typing, not when a widget already handled the key, no auto-repeat. The
route does not wrap, so at the end of a pass → answers that it took nothing and the key goes back
to the browser, the same concession ↑ / ↓ make at the ends of the article. **← on the first stop
goes to the first stop again** (since 2026-09-29, Greg: *"press Left (even if I'm already on Step
1) should jump to the Step 1 block"* — SPIDERYARN-READING2-4K): the page may be anywhere, and "you
are already on stop 1" is no answer to a reader asking to be taken there. The band's ‹ does the
same and says *Back to stop 1* there. A step replaces
`?stop=` rather than pushing, for [§ A keypress writes no URL of its own](#a-keypress-writes-no-url-of-its-own)'s
reason. `tests/keynav-horizontal.test.ts` pins both halves — the handler takes the key, and without
one the stride still moves. The plan is
[260928a](../plans/260928a-trajectory-mode-skim-a-paper-at-increasing-depth.md) § Keys (Sol F5).

The band's ‹ › and the door's *Next stop ›* name their key on their cards (*While reading, press ←.*), since
2026-09-30 — every shortcut belongs on its control's card:
[tooltips.md § A shortcut is named on its card](tooltips.md#a-shortcut-is-named-on-its-card).

## ← / → in Quiz

> And maybe add keyboard shortcuts, left and right, to move through the quiz questions.
>
> — Greg, 2026-09-30, SPIDERYARN-READING2-71

**While Learn's Quiz half is showing, ← is Previous and → is Next** ([quiz.md](quiz.md)). The
same seam as Skim's: `QuizPanel` hands `Reader` one stable handler while it is mounted and
`null` when it is not, and `Reader` passes it to `useArrowNav` only while the mode is Learn — so
it runs after every guard above, and Recall, or any other mode, leaves ← / → with the browser.

The handler is the buttons' own rule, so the keys can do no more than the buttons: no wrap at
either end, and → waits while a mark is still arriving, as Next does. **It adds two rules the buttons
do not have. A key will not throw away words in the answer box that have not been marked** — a
draft, a failed mark, or an edit made after the mark — **nor move while the microphone is recording
or its transcript is on its way**, box empty or not, since the transcript would land under the next
question. The box already keeps its own key presses
(`stopPropagation`), so this is the reader who typed, clicked somewhere else on the page, and
pressed →; a click on a labelled button is a deliberate act and still moves. In each refused case
the handler answers "took nothing", so the key goes back to the browser.

**Neither Skim nor Quiz hears a ← / → pressed inside a dialog** — `dialog` or
`[role="dialog"]`, found from the key's own target. A comment's dialog focuses its Close button and
has ‹ › of its own, so without this a press there stepped the band behind it. Scoped to the target
rather than to "a dialog is open", because the comment dialog is modeless and a reader who clicks
back into the page means the page (`tests/keynav-horizontal.test.ts`).
`tests/quiz-panel.test.tsx` § "← and → step the path" pins all of it. The plan is
[260930h](../plans/260930h-quiz-and-remember-controls-as-icons-arrow-keys-step-the-quiz.md).

## ← / → in Quotes

> And in Quotes mode, add fairly big Previous/Next icon-buttons to jump around, and use left/right
> to navigate between quotes.
>
> — Greg, 2026-09-11 (spya-mtyquy)

**While Quotes is the mode, ← / → step its quotes, in the band's own order** — whatever the
reader chose: as the article says them by default, by importance under *most important*. Skim's and
Quiz's seam: `Reader` hands `useArrowNav` a handler only in that mode, so every guard above applies
and the key goes back to the browser when the handler takes nothing. The rule is `stepQuote`
(QuotesPanel.tsx), the band's ‹ › rule too: nothing selected goes to the first quote, ← on the
first goes to the first again (Skim's rule), → on the last takes nothing, no wrap. It steps only
over quotes the prose actually marks (`useQuoteMarks`' `steppable`), so a row whose block a
re-extraction took away is skipped rather than selected with nowhere to go (GPT Sol's plan review).
A step selects the quote (`?quote=`, the ring), jumps to it, scrolls its row into view in the band,
and on a narrow window steps the band aside. The ‹ › name their key on their cards.

The card on a quote in the prose has ‹ › too, but **in document order** — down the page — and it is
pointer-only: a quote mark is not a tab stop, and making forty of them into tab stops would be
worse than the gap. Quotes mode is the keyboard's way through.
`tests/the-marks-in-the-prose-belong-to-the-mode-showing.test.tsx` (the Quotes arm) pins the wiring;
the plan is [261002h](../plans/261002h-quotes-in-the-spine-a-card-on-each-quote-and-previous-next.md).

## ← / → in Search

> left/right keys should move between search results in Search mode
>
> — Greg, 2026-10-15, spya-b4vfq5

**While Search is the mode, ← / → step its results, in the band's own order** — *document*,
*confidence* or *prioritised*, and only the rows the prioritised bar lets through, because that is
the list on screen: `found` in `Reader`, the one `Found[]` the band draws and the prose is marked
from. Both matchers, and a visitor's list as well as an owner's. Quotes' seam and Quotes' rules —
`stepByKey` in [`list-step.ts`](../../src/web/list-step.ts), `stepQuote` is the same function: nothing
open goes to the first, ← on the first goes to the first again, → on the last takes nothing, no
wrap. A list that is still streaming is stepped as it stands at the press.

**A step is a press on the row**: it opens the row (`openHit` — the row lit, the phrase ringed) and
jumps the way the band's links jump (`bandJump`), so on a narrow window a covering band steps aside.
That jump pushes `?at=` as the press's does and as Quotes' keys do, which
[url-state.md](url-state.md#position-replaces-history-deliberate-acts-push) allows a deliberate act.
GPT Sol's plan review asked for a quieter path that writes no history; a second jump that differs
from the press only in that was passed over, so the four list-stepping modes stay alike.

**The keys go nowhere from the search box**, the confidence slider or a row's tick — `isTyping`,
above every handler. With the colour popover or a score's card open by the pointer, focus is still
on the row's control, outside the popover, so ← / → step behind it: as in Quotes, deliberately.

**The open row follows into view in the band** (`useFollowRow`, Quotes' too), and again when a band
that stepped aside comes back, since a hidden list measures nothing. The score's card says *While
reading, press ← or →* ([tooltips.md](tooltips.md#a-shortcut-is-named-on-its-card)).

`tests/the-marks-in-the-prose-belong-to-the-mode-showing.test.tsx` (the Search arm) pins the wiring
and the search box; `tests/list-step.test.ts` the order and the follow. The plan is
[261015d](../plans/261015d-search-arrow-keys-step-the-results.md).

## ← / → in Structure

> It looks like it's behaving differently when I press up and down when the focus is on structure
> mode. Instead, what I'd suggest is up and down should always do the same thing, i.e. jump to the
> next block in the text, as they do if the focus is on the text.
>
> Perhaps there's something to be said for using left and right in structure mode. … I'm going to
> suggest that left and right should basically jump between the smallest sections. So left and right
> would jump to the previous or next low-level-heading/section.
>
> — Greg, 2026-10-01, spya-b2wzjf

**While Structure is the mode, ← / → step the lowest-level sections** — Structure's frontier
(`structureFrontier`: the sections, or a section's sub-sections where the article has them, plan
[261029a](../plans/261029a-structure-one-level-deeper.md)), which ↓ stepped over the band until that
day. Not a handler like Skim's and Quiz's but a second stride inside `useArrowNav`
(`acrossStarts`), so it is ↑ / ↓'s own step: the same `stepTarget`, the same chain for rapid
presses, every guard above, and the key back to the browser at either end. A handler, when a mode hands one in, wins; no mode does both.

**← in the middle of a section goes to that section's start**, as ↑ does and as ← on Skim's
first stop does: the heading you are under is the previous heading in reading order. A second press
goes to the one before. That was a choice, GPT Sol argued the other way in the plan review, and a
strict "previous section" is one line in `useArrowNav`.

**And ↑ / ↓ are no longer the list's.** Structure's narrow face is a `role="tree"` whose ↑ / ↓ used
to step its rows and jump to each — a part or a section a press, so "focus on Structure" stepped
differently from "focus on the text". It now leaves all four arrows to `useArrowNav` and only lets go
of a row held by Home or End, so the mark follows the reader again; Home, End, Enter and Space are
still the tree's (`StructureListPanel.tsx` § `onKeyDown`). **The spine keeps its part stride**: an aim the
reader takes on purpose, which this report did not mention.

`tests/keynav-horizontal.test.ts` § "with an across depth (Structure)" and
`tests/structure-list-panel.test.tsx` § "leaves ↑ / ↓ to the article" pin it. The plan is
[261001q](../plans/261001q-structure-fisheye-expanded-and-arrow-keys.md).

## The aim is visible before you press anything

> **History.** This went with the stride on 2026-09-29: no `data-aim` remains in `src/web`, and
> `tests/aimed-column.test.ts` no longer exists. Kept for the reasoning about tinting a column.

An experiment whose behaviour you cannot predict before you commit to it isn't testable by the person
running it. So the aim is drawn:

- **The aimed column is tinted**, faintly, as the pointer crosses into it. Quieter than an `.on`
  button in the controls bar, deliberately: it follows the mouse, and something that changes on every
  sideways twitch must not shout.

**It said this in two other places until 2026-09-05, and both went that day.** The controls bar
carried an `↑↓ Sections` readout and the table's header row lit the aimed `<th>`; the bar was emptied
and the header row gave up its height, both in
[260905d](../plans/260905d-declutter-the-reading-view-top-bars.md). Greg confirmed he still uses
← / →, so the aim moved onto the one surface left — the column itself.

**The mechanism, and every part of it is a thing that was got wrong first**
([styles/table.css § the aimed column](../../src/web/styles/table.css), `tests/aimed-column.test.ts`):

- **One `data-aim` attribute on `.reader`**, never a class on the cells: a deep article renders
  thousands of `<td>`s and `memo(TableView)` is what keeps a pointer move cheap. It went on `.reader`
  rather than on the `<table>` because the fisheye panels are `position: fixed` *siblings* of the
  table — see the next point — and the move let `TableView` drop `navDepth` as a prop entirely, so a
  pointer move now re-renders nothing at all.
- **The gist columns are tinted through their panel, not their cells.** In Hierarchy every gist
  column is covered by an opaque `.ctx-panel` and the cell underneath draws nothing, so a rule that
  named only the cells did nothing in exactly the case ← reaches. Found by looking at the rendered
  page; every unit check had passed.
- A `background-image: linear-gradient`, never a `box-shadow` — `.pin-left` owns `box-shadow` for the
  overflow-layer cue and a second declaration replaces it — and never a `background-color`, because
  `td.text`, `td.gist.active` and `.ctx-panel` set opaque backgrounds of their own.
- Matched on `[data-nav-depth]`, not `.depth-N`: the **prose** cell carries no `depth-N` class, and it
  is the rung you reach by pressing → all the way.
- **Nothing is tinted when the prose is the only column** (`table.only-prose`, which is Plain and
  every mode band). One rung is not a choice between columns, and the pointer sits on it permanently,
  so the tint would be a standing cast over the article.

**The spine is deliberately not tinted.** An aim is a *depth*, and the spine is depth 1 drawn a second
way — when depth 1 is aimed the Parts column already says so. The one case that shows nothing is a
pointer resting on the spine with the Parts column fitted away, which lit nothing before this change
either.

## Five rules, each with a reason

### ↑ is not the mirror of ↓

↓ is always the next item. ↑ is the **track-skip** rule from every music player: part-way into an
item it goes to *the top of the item you are in*, and only steps back to the previous one once you
are already there.

The mirror version would skip the start of the thing you are currently reading, which is the one
place you are most likely to want to get back to. And the asymmetry is what makes the pair
reversible: ↓ always lands you on an item's first row, so ↑ from there is unambiguous, and ↓ then ↑
returns you exactly where you were. That round-trip is pinned in the tests.

### Auto-repeat is ignored

Holding the key would fire ~30 smooth scrolls a second — a blur you cannot read, ending somewhere
you never saw. `event.repeat` is dropped. Press it again if you want to go again.

This matters more for ↑ / ↓ than it did for ← / →, because holding an arrow down to scroll is a
thing people actually do. Here it does nothing after the first step.

### A widget that already handled the key keeps it

The listener is on `window`, in the bubble phase, so it sees **every** arrow press in the app —
including the ones a focused widget has already dealt with. The Diagram mode's picture is a
`role="tree"` whose ↑ / ↓ step one node and take the article with them
([diagram.md](diagram.md#the-step-bar-and-the-key-that-was-firing-twice)); before 2026-08-27 the
same press then also ran the step below, so one key moved the reader one node *and* one section at
once. Two distances, neither wrong on its own, and what you see is a highlight and an article that
disagree about how far you just went.

`keynav` now returns early on `e.defaultPrevented`. That is the general form rather than a list of
elements to skip: **calling `preventDefault()` is already how a handler says "this key was mine"**,
and a list is the version that silently goes stale the next time some component grows arrow keys and
nobody remembers to come back here.

**The dock had already hit this and solved it locally.** `DockModes` in [`Dock.tsx`](../../src/web/Dock.tsx)
called `stopPropagation()` alongside its `preventDefault()`, with a comment saying in as many words
that it was there to stop `keynav.ts` also stepping the article. That was the same bug, found
earlier, fixed one component at a time — and it is the argument for putting the rule in `keynav`
instead: every future widget with arrow keys would otherwise have to know that this listener exists
and remember to shout past it.

The audit behind the change found only two places in the app that `preventDefault()` an ArrowUp or
ArrowDown: the dock's mode switcher and the diagram's picture. **The dock is no longer one of them**
— it stopped handling arrows altogether on 2026-08-31 (see above) — so the rule now has exactly one
beneficiary, the diagram's `role="tree"`. It stays anyway, and the reason is the one it was written
for: a list of elements to skip goes stale, and `defaultPrevented` is how a handler says *this key
was mine* whoever writes the next one.

### Rapid presses chain from the last target, not from the page

Scrolling is animated ([`scroll.ts`](../../src/web/scroll.ts)), so a second press landing mid-flight
would measure a position halfway between two items and step from *that* — two presses, one item of
movement. Instead `keynav.ts` remembers the row its own last jump was headed for and steps from
there.

**That aim stands while our own jump is unfinished, and after it ends for as long as the page is
still at the pixel it ended on with the target row's layout unchanged.** `scrollToBlock` reports how
each jump ends; `keynav.ts` § `Chain` records the offset and target layout then. A later press checks
one target rectangle and the reading line before trusting a settled aim, because reflow can move
rows without moving `scrollY` (a change of a pixel or more counts; a browser re-rounding an edge by
a fraction does not). A changed block mapping also drops the numeric aim. The next press
measures when those facts no longer hold. A wheel or a pointer still drops
it outright, as before. So:

- a second press mid-glide steps from the aim (its own scroll cancels the first, which ends the
  *first* press's record, not the second's);
- a row the page cannot bring to the reading line, at the clamped end of an article, keeps its aim
  however long the reader pauses, so ↓ asks for the row after it and ↑ steps back one, not two;
- **a ↓ that settles without moving the page leaves the aim where it was.** Several rows can begin
  inside the last screenful, and these keys show no cursor, so the page moving is the only sign of a
  press. If each ↓ at the bottom advanced the aim, ↑ had to walk it back through rows that cannot
  move: nine dead presses on a 93-block article, in a browser, 2026-10-05. The aim stays on the
  last row that moved the page and the first ↑ moves it. ↑ is not treated the same way: it adopts
  its aim even when nothing moved, or an aim already deep in the last screen (several quick ↓)
  would have ↑ ask for the same row for ever. The Diagram's Previous / Next do not do this; they
  show their rung;
- a scrollbar drag, the browser restoring a position, another feature's jump: the pixel is no
  longer ours, and the next press measures.

It was a timer until 2026-10-05 (`CHAIN_MS`, the glide plus 400 ms), and a timer cannot know whether
the glide has run: under a long render the aim was dropped with the glide still pending and ↓
repeated its target. The class is
[a clock standing in for a fact](../postmortems/261005d-whose-scroll-was-that-decided-by-a-clock.md);
the plan is
[261005h](../plans/261005h-three-robustness-bugs-unknown-wire-values-rootless-children-list-chain-timer.md)
§ Stage C. The rule is `keynav.ts` § `Chain`, shared with the Diagram's Previous / Next
([diagram.md](diagram.md)), and `tests/step-chain.test.tsx` pins it over the real scroll.

This is the one piece of state in the file. It exists because the scroll is animated and because
the end of an article clamps.

### A note on the jump itself

Repeated keypresses are what forced the scroll speed. Greg, 2026-08-25: *"can you make it scroll a
bit faster so I don't have to wait so long?"* — `behavior: "smooth"` gives Chrome a duration that
grows with distance, so a part-sized jump took noticeably longer than a paragraph-sized one, which is
backwards: the long jumps are the ones you most want over with. `scroll.ts` now runs the animation
itself at a flat 200ms. That change is shared by every jump in the app — gist clicks and spine clicks
too, which is the point of them all going through one function.

### A keypress writes no URL of its own

It scrolls, and the reading-position listener in
[`reader/useReadingPosition.ts`](../../src/web/reader/useReadingPosition.ts) notices and
updates `?at=` exactly as it would for a wheel. So there is no second answer to "does this push a
history entry?" — a stride you take twenty times must not cost twenty presses of Back, which is
[the rule position already follows](url-state.md#position-replaces-history-deliberate-acts-push).

Note the consequence, which is the existing cost of storing position as a section and not new here:
stepping paragraph-by-paragraph inside one section doesn't change the URL, so a reload puts you at
the top of that section ([url-state.md](url-state.md#the-unit-is-a-section-not-a-position)).

## The one chord that is not an arrow

**⌘-K on a Mac, Ctrl-K everywhere else, opens the command bar** — type the name of a mode, a page or
a thing to do, or one of its nicknames, press Enter, and you are there. What that bar is, and what it
deliberately cannot do, is
[reading-view-overview.md § The command bar](reading-view-overview.md#the-command-bar); this section
is only the key.

**The button moved and the chord did not**, which is worth a line because it looks like the kind of
pair that would move together. Greg asked on 2026-09-07 for the ⌘ button to sit at the left-hand end
of the Dock, just after the wordmark ([260908e](../plans/260908e-more-commands-in-the-command-bar-and-the-button-beside-the-logo.md));
the chord is bound to the **window** in `useCommandBarChord`, not to that button, so it opens the
same dialog from wherever the button happens to be — and everything below is unchanged by the move.

**It works on the Metadata page too, since 2026-09-30**, for the article's owner:

> The Cmd-k Command shortcut doesn't work in Metadata mode.
>
> — Greg, 2026-09-30, SPIDERYARN-READING2-66

It used to stand down wherever the Dock had no mode band to switch. There, a mode row goes where
that mode's link in the same Dock goes — back to the article in that mode — and, like the link,
starts nothing on the way; the page and action rows work as anywhere else
([260930a](../plans/260930a-cmd-k-on-metadata-page-and-full-wordmark-animations-on-the-shelf.md)).

It obeys three of the rules above, and it is worth saying which, because they are the rules and not
a coincidence:

- **Auto-repeat is ignored** ([§ auto-repeat](#auto-repeat-is-ignored)). Holding the chord would
  otherwise reopen the bar every few milliseconds under whatever you had already typed.
- **It fires while focus is in a text field, since 2026-10-04**, the one chord here that does.
  Greg, spya-szdjek:

  > I want to be able to hit Command-K at more or less any time from within the reading view.

  Until then it stood down wherever the arrows do (`isTyping` in
  [`key-chord.ts`](../../src/web/key-chord.ts), still shared by the arrows, G, ⌘-Enter and Escape on
  Metadata), on the grounds that ⌘-K is a text-editing chord in several editors. None of our fields
  binds it. The bar is a modal `<dialog>`, so the field keeps its text and gets its focus back when
  the bar closes. **The listener is on `window` in the capture phase and a claimed press goes no
  further** (`stopPropagation`), so the field it was typed in never sees it, and a container that
  stops its own keydowns from bubbling, as the live conversation's do, cannot hide the press. The
  test is `isModChord`: ⌘ or Ctrl, with Shift, Alt, auto-repeat and IME composition refused.
  **Two presses in a text field are still the field's** (`keepsItsOwnModK`): Ctrl-K without ⌘ on a
  Mac, where it deletes to the end of the line, and any press in a field marked
  `data-command-bar="off"`, which today is the title editor, because it saves on blur and a modal
  opening is a blur
  ([261004h](../plans/261004h-escape-leaves-metadata-cmd-k-from-inside-text-fields-and-a-metadata-icon-of-its-own.md)).
- **`preventDefault()` only when the press is claimed.** Firefox focuses the address bar on ⌘-K; a
  listener that suppressed that without opening anything would be a chord that quietly breaks a
  browser feature.

Two more rules are its own, and both are about what else is on screen:

- **The Dock drawer is closed first.** That drawer has a **capture-phase** `window` Escape handler
  which calls `stopImmediatePropagation` ([`Dock.tsx`](../../src/web/Dock.tsx) § Escape closes the
  drawer), so with both open one Escape would shut the drawer nobody can see and the bar in front of
  you would never hear the key.
- **It does not open over another native modal.** The Feedback dialog, the Lightbox and the comment
  dialogs are all `<dialog>`s opened with `showModal()`, and two of those stack in the top layer
  with focus trapped in the newer one.

**Inside the bar the arrows are the bar's**, which is the one place in the app they are not the
article's — ↑ / ↓ move the selection and clamp at both ends. That is not an exception to this file's
rule so much as the rule's own escape hatch, [§ a widget that already handled the key keeps
it](#a-widget-that-already-handled-the-key-keeps-it): the bar is a modal dialog, the article is
inert behind it, and there is nothing to step through.

The chord was verified free before it was taken — a grep of `src/web/` and `tests/` for
`metaKey`/`ctrlKey` with `"k"` returned nothing, 2026-09-06. On a phone there is no chord at all,
which is why the bar also has a button in the Dock.

### ⌘-Enter opens the Metadata page

> In the Reading view, if I hit Command Enter, that should open up the Metadata mode.
>
> — Greg, 2026-09-29

**⌘-Enter on a Mac, Ctrl-Enter everywhere else, toggles Metadata** — it opens
`/read/<slug>/metadata` from the article and returns to the article from Metadata. It follows the
Metadata button's own href, `?at=` and all, so the two cannot disagree (`useMetadataChord` in
[`Dock.tsx`](../../src/web/Dock.tsx)). Ctrl rather than the Alt-Enter Greg guessed at: it is the
pairing ⌘-K already uses, and Alt-Enter on a link is a download
([260929a](../research/260929a-keyboard-shortcut-libraries.md), which also says why no library).

It keeps ⌘-K's rules — no repeat, no Shift or Alt, no IME composition, nothing over an open
`<dialog>`, nothing once another handler has `preventDefault`ed, and `preventDefault()` only when
claimed — and adds two where it does not fire:

- **While typing.** ⌘/Ctrl-Enter already means *send* in five text boxes — Feedback, Comment,
  Annotate, Quiz and Profile — each scoped to its own field; skipping text fields keeps them working.
- **On a focused link**, or inside one. There it is a modified click, a new tab, on every link in
  the prose. A focused *button* is app policy rather than a browser fact: no button here binds a
  modified Enter, so the chord wins there.

The Metadata button's card says the chord opens it and a second press returns to the article.
Tests: `tests/metadata-chord.test.tsx`.

**Escape on the Metadata page goes back to the article too, since 2026-10-04**, by the same href as
the button and the chord (`useMetadataEscape` in [`Dock.tsx`](../../src/web/Dock.tsx)):

> If I hit escape while in metadata mode, sort of hide the metadata mode, as if I'd clicked on the
> metadata mode button to take me back to wherever I was before.
>
> — Greg, 2026-10-04, spya-ynx97n

The page is the last surface to hear the key: a bubble-phase `window` listener, T3 in
[the escape inventory](../plans/260906f-the-active-mode-gets-one-surface-and-one-way-to-fit-the-screen-escape-inventory.md).
A card or popover in front stops the press before it arrives, an open `<dialog>` owns it, and **a
text field keeps its Escape**, so a reader in the tag editor or the page search is not thrown off a
page they were editing. Same test file.

### ⌘⌥T folds or unfolds every section

> And ideally `Cmd+Opt+t` (and appropriate Windows equivalent) as keyboard shortcut to
> expand/collapse all.
>
> — Greg, 2026-10-02 (spya-skqwg8)

**⌘⌥T on a Mac, Ctrl+Alt+T everywhere else, folds every heading's section, or opens them all if
any is folded** — the same toggle as ⌥-clicking (Alt-clicking) any heading's chevron and as the
masthead's *Fold all* (`useFoldArticle` in [`fold.ts`](../../src/web/fold.ts);
[261002e](../plans/261002e-collapsible-headings-and-fold-all.md)). The one chord with Alt in it, so
it has its own test, `isModAltChord` in [`key-chord.ts`](../../src/web/key-chord.ts), rather than a
loosening of `isModChord`'s refusal. It matches the physical key (`code`), because ⌥ turns `t`
into `†`. Otherwise it keeps ⌘-K's rules: no repeat, no Shift, no IME composition, not while typing,
nothing over an open `<dialog>`, nothing once another handler has `preventDefault`ed, and
`preventDefault()` only on an article with a heading to fold.

Two places it never arrives: **Linux desktops** open a terminal on Ctrl+Alt+T before the page sees
it, and **Ctrl+Alt is AltGr** on many Windows layouts. The chevron's ⌥-click and *Fold all* cover
both. The chevron's card names all three ways.

**↑ / ↓ step over a folded section rather than into it.** Every jump goes through `scrollToBlock`,
which unfolds whatever it is sent to — a search hit, a Structure row, the spine, `?at=` — because a
jump to a block is a request to see it. So the arrows filter folded rows out before they step
(keynav.ts § `step`), or ↓ would open every section it met. Tests: `tests/fold-keynav.test.ts`.

### Enter in a text box

**Chat-style boxes send on Enter; Shift+Enter is a newline** — the chat composer, the box that
edits a question already asked, and Referee's Candidates box, all through `isSendEnter` in
[`key-chord.ts`](../../src/web/key-chord.ts), and ⌘/Ctrl-Enter sends there too. **Paragraph boxes
keep ⌘/Ctrl-Enter** — Feedback, Comment, Annotate, Quiz, Profile — because Enter is their newline.
**An Enter that ends an IME composition never sends**: a reader typing Japanese or Chinese presses it
to accept a word. Chat's Send button carries the two keys on its card, and stays `aria-disabled`
rather than `disabled` so the card still opens on an empty box
([260929g § Part C](../plans/260929g-shelf-search-focus-and-metadata-chord.md)). Tests:
`tests/the-enter-key-really-sends.test.tsx`.

### A key an input method is using is not ours

A reader typing Japanese or Chinese presses Enter to accept a candidate word and Escape to dismiss
the candidate list. Neither is a press on anything of ours, so while a composition is open **no
text box saves, sends, clears, cancels or navigates on them, and no surface closes**. The one test
is `isImeComposing` in [`key-chord.ts`](../../src/web/key-chord.ts), which reads the native flag,
React's, and the older `keyCode` 229. Four things a new handler has to get right:

- **The two shared Escape listeners ask it too**: `useEscapeToClose` (Chat, Comment, Annotate) and
  the Dock drawer's capture listener. A guard in the box alone leaves the panel closing around it.
- **Where a handler stops propagation on purpose, the test comes after the stop**, so a composing
  key is contained like any other.
- **A box in a form cancels a composing Enter** (`preventDefault`), so the form's implicit submit
  cannot send a half-chosen word. Everywhere else a composing key is left untouched.
- **A `type="search"` box cancels a composing Escape**, because the browser itself empties such a
  box on Escape. Measured in Chrome on 2026-10-07; jsdom has no such default, so only a browser
  shows it.

Which handlers were fixed, and which were left and why:
[261007a K2](../plans/261007a-ui-sweep-k2-composition-keys.md). Tests:
`tests/one-escape-closes-one-surface.test.tsx` (the surfaces) and `tests/chat-composing-keys.test.tsx`.

## G, the one letter

**G opens the glossary on a term in the paragraph you are on**, focused on that term's row with its
definition open, and the article does not move. G again moves on to the paragraph's next term and
wraps; Escape puts the focus back where it was. Built 2026-09-11 for cluster M of
[260908f](../plans/260908f-prioritised-spideryarn-codebase-improvements.md) § M.

It exists because a term in the prose is a `<mark>`, and a mark takes no focus: an article underlines
hundreds of them, and hundreds of tab stops would be worse than the gap
([ProseHoverCard.tsx](../../src/web/ProseHoverCard.tsx) § `focusable`). So a keyboard reader could
see an underlined word and had no way to its entry short of tabbing through every paragraph's gutter.
The plan offered two answers — a list of the paragraph's terms in a card of its own, or a jump to
the glossary row that already exists — and Greg chose the second on 2026-09-11 because it needs no
new surface: the band already draws the row, expands it and gives it a keyboard. So the whole feature
is a key and a way back, in [`TermJump.tsx`](../../src/web/TermJump.tsx); the assertions are
`tests/term-jump-from-a-paragraph.test.tsx`, and the same cases were run with real key presses in
Chrome at 1280px and 420px.

**Which paragraph is decided by an eligible focus, and only then by the page.** A gutter permalink or
a link in the prose names its row. Other controls keep G even when they sit inside that row — a figure
button, disclosure or composite widget may give the letter its own meaning. With nothing focused at
all and the prose visible, the row at the reading line: `measureRow`, the same measurement ↑ / ↓ step
from, so ↓ to a paragraph and then G agree about which one it is. It does not infer a row through a
full-width band covering the prose, or behind an open modeless dialog whose focus has fallen back to
the page. Focus on any other control — the Dock, a button in a panel — and the key is not ours.

**Which terms are the ones underlined on screen**, read off the rendered marks rather than off the
entry's stored `blocks`, so a list written for an older extraction cannot send the reader to a term
the paragraph does not show. Each once, in reading order, except that a term inside the focused
element comes first: tab to a link whose words are a term and G opens that term, not the paragraph's
first. A live region says where you are — *"qualia, 2 of 3 in this paragraph"* — and says so when a
paragraph has none.

**Escape goes back, and stops there.** While the glossary itself owns the press, after a G, it returns
the focus to what held it — the same link found again, because opening a term re-renders the prose's
HTML and replaces the `<a>` the reader was on (found in Chrome, not in jsdom) — or, when nothing was
focused, to that paragraph's permalink. It sits in the escape inventory's T2, at `document`, and
stops propagation, so a modeless dialog behind the band does not close on the same press. A tooltip
or gutter disclosure opened in front gets the first Escape instead; if focus remains in the list, a
later Escape returns to the passage. The band stays open; only the focus moves. **Except where the
band covers the article** (`.reader.band-covers`,
[narrow-windows.md](narrow-windows.md)): there the paragraph is underneath it, so Escape leaves the
focus where the reader can see it and does nothing, and the way back is the Dock or Back — which
restores the paragraph exactly where it was, measured at 420px.

It obeys the rules the arrows and ⌘-K obey: no modifiers (Shift-G is not G), no auto-repeat, nothing
while typing in an input, a textarea, a select or anything contenteditable, nothing during IME
composition, nothing once another handler has called `preventDefault`, and nothing over an open
native modal.

**What it does not do.** It does not fix the prose hover card's Tab defect described in
[§ Tab](#tab-and-the-surfaces-it-walks-through) — the card's own controls are still skipped by Tab;
G reaches the term half of what the card holds by another road. Nothing on screen advertises the
key, and there is no way to switch it off or remap it.

## Quick search: the slash key

**`/` jumps to quick search** — it focuses the quick-search box in the bottom bar, or, where the
box is not shown (a coarse pointer, fit rung 4 or a window under 732px, where since 2026-10-05
nothing is drawn; or Search mode open with the bar box unfocused, where the ⚡ is), opens Search mode on *meaning* (which was the *quick* matcher until plan 261012e folded the two) with the panel's box focused.
Built 2026-10-02 with the box itself
([search.md § Search as you type](search.md#search-as-you-type-and-the-box-in-the-bottom-bar),
[261002h](../plans/261002h-quick-search-bar-in-the-dock.md)); the code is `isQuickSearchKey` in
[`DockQuickSearch.tsx`](../../src/web/DockQuickSearch.tsx).

Why `/`: it is the web's usual key for "jump to search" (GitHub, YouTube, Gmail), and nothing here
used it. ⌘K stays the command bar; **⌘F stays the browser's find**, because taking it would take a
feature every reader already relies on.

**It does override one browser feature, and knowingly:** Firefox's Quick Find, which `/` opens. It
is a second way into what ⌘F/Ctrl-F already does, and GitHub makes the same trade. Raised by GPT Sol
in the plan review.

The guards are G's (above), less one: no auto-repeat, no IME composition, not while typing, nothing
over an open `<dialog>`, nothing once another handler has `preventDefault`ed, no Ctrl, ⌘ or Alt —
but **Shift is allowed**, because some keyboard layouts need it to type `/` at all. It
`preventDefault`s, so the `/` is not typed into the box it focuses. It exists only on an owner's
reading view, where the box does. *`tests/dock-quick-search.test.tsx`.*

## Backspace: the way back

**Backspace presses the *↩ back to ⟨section⟩* chip, while the chip is on screen** — the same press
as a click: the position goes back, the modes stay. A reader asked for it (spya-yjnpjg) and Greg
chose it on 2026-10-20:

> A. And use your judgement
>
> — Greg, 2026-10-20 (spya-dzfvs2, answering q-f8yb5s)

The code is `isWayBackKey` in [`ReturnChip.tsx`](../../src/web/ReturnChip.tsx), listening only in
the chip's visible half, so with no chip there is no listener and the key is the browser's. The
chip shows a faint ⌫ (not on a coarse pointer) and carries `aria-keyshortcuts="Backspace"`. The
plan, the browser survey and Sol's reviews are
[261020u](../plans/261020u-backspace-takes-the-way-back.md); *`tests/return-chip.test.tsx` §
Backspace presses the chip.*

**The guards are G's** (`isPlainKey`): no modifier, Shift included; no auto-repeat; no IME
composition; nothing while typing; nothing once another handler has `preventDefault`ed; nothing over
an open `<dialog>`. **Then two of its own, one looser than G's and one stricter:**

- **A focused plain control does not stop it.** G refuses focus on anything but its own controls,
  because a control may give a letter a meaning. Backspace means nothing to a button, a link or a
  tree, and Enter on a section in Structure leaves focus on Structure's `role="tree"` — where the
  reporter was (a click leaves it on the page, measured in Chrome). Focus on the chip's × still
  presses the return, never the ×. It does yield to a focused listbox, combobox, menu, menubar,
  grid, slider, spinbutton, textbox or searchbox, which may use the key itself.
- **Dialog markup inside the article does not count.** A sanitised article can carry
  `<dialog open>` or `role="dialog"`, so both checks ask only about the app's own surfaces
  (`isAppSurfaceOpen` in key-chord.ts) — and G and `/` ask the same way since this change.
- **Nothing while any `role="dialog"` is on the page** — Chat, a comment, Annotate, the Dock's
  drawer, a popover, a prose hover card — whether focus is in it or has fallen back behind it.

**Only the section chip.** On a phone, after the first press the *back to ⟨mode⟩* pill
(`BandBackChip`) takes the chip's place, and Backspace does not press that: a hardware keyboard on
a phone is rare, and one key keeps one meaning.

**What it costs.** A reader who thinks they are typing, after focus has quietly left the box, moves
the article instead of deleting a letter; the browser's Back undoes it. Chrome (since 52) and
Firefox (since 87) give Backspace no default outside a text box. **Safari on a Mac is unmeasured**:
Safari 12 turned Backspace-as-Back off by default, though WebKit's engine default is still on.
While the chip shows it does not matter, because the handler `preventDefault`s; once it has gone,
the key is whatever Safari makes it. JAWS takes Backspace as "back a page" before the page hears it,
which is harmless here.

## What we gave up

- **Line-by-line scrolling with the arrow keys.** This is the real cost of ↑ / ↓, and it is bigger
  than the one ← / → carried: pressing ↓ normally nudges the page ~40px, and now it jumps a whole
  item. Everything else still scrolls — wheel, trackpad, scrollbar, Page Up / Page Down, space and
  shift-space, Home and End. Partial mitigation: at the ends of the article, where there is nowhere
  to step, we don't call `preventDefault`, so ↓ on the last paragraph still scrolls the final
  screenful into view rather than dying silently.
- **Modified arrows are left alone** — Cmd+↓ is "end of document", Alt+↓ and Shift+↓ have their own
  meanings — and so are arrows pressed while focus is in an input, a textarea, a select, or anything
  contenteditable.
- **Arrow-key panning of a too-wide table.** With a deep tree the table outruns the window
  ([§ fitting](granularity-zoom.md#too-many-levels-fit-the-columns-dont-just-scroll-them)), and ← / →
  used to scroll it sideways. Now they mostly change the stride instead. Traded knowingly: the
  reader can still pan with a trackpad swipe, Shift+wheel, the scrollbar, or by choosing fewer
  columns — and the pan is *partly* still there, because at either end of the ladder we don't call
  `preventDefault` and the key goes back to the browser. What is really gone is panning from the
  middle of the ladder.
- **Auto-repeat on ← / → too.** Holding → would cross a three-rung ladder before you saw it move,
  and land you on a level you never chose. One press, one column.

## This constrains which components we may use

↑/↓ are spoken for everywhere (they take the step), and ←/→ are spoken for while Skim, Quiz, Quotes or
Structure is the mode (the stride they once chose went with the gist columns). (So is a bare G outside text fields — [§ G](#g-the-one-letter).) So a component that captures arrow keys takes something real away — more than it did when
←/→ were only the browser's — and several of the obvious ones do.

**Radix's roving focus binds ArrowLeft, ArrowRight, ArrowUp *and* ArrowDown.** That is why the
granularity pills are individual shadcn `Toggle`s and not a `ToggleGroup`, which is what the
migration plan called for and what you would normally reach for
([web-client.md § Individual Toggles](web-client.md#individual-toggles-not-a-togglegroup),
2026-08-25). A group would have swallowed all four whenever focus sat inside the controls bar —
which is precisely where focus lands after you click a pill. Separate toggles give the same
`aria-pressed` and `data-state` and leave the keys alone.

The same applies to `RadioGroup`, `Tabs`, `Menubar` and `NavigationMenu`. **Check the keyboard
behaviour before adopting any of them**, and prefer the ungrouped primitive where the grouping only
buys focus management we do not need.

## Tab, and the surfaces it walks through

**Almost nothing in this app traps Tab, and that is the design rather than an omission.** Of the
seventeen overlay surfaces a reader can open, twelve have no focus trap — every one that is not a
native `<dialog>`. `aria-modal` appears nowhere in the app as an attribute, and `inert` is used
nowhere in the UI. Both absences are deliberate and argued at the surfaces themselves.

The first split is modal against modeless:

| | **Modal** | **Modeless** |
| --- | --- | --- |
| what it is | a native `<dialog>` opened with `showModal()` | an `<aside role="dialog">`, a popover, an in-flow disclosure |
| Tab | trapped inside it, **by the platform** | not trapped |
| the article behind | inert, by the platform | fully live |
| who closes it | the platform, on Escape | our own handler, in a fixed tier order |
| when it closes | the platform restores focus | **we** put focus back, or the reader loses their place |
| examples | the Lightbox, Feedback, the Command bar, the two full-screen pictures | the Comment, Chat and Annotate panels, the Dock drawer, the gutter disclosure, the hover cards |

**Modeless is the default here, and the reason is the reading.** The Comment panel dodges out of the
way while you drag out a new selection, because asking about several passages at once is the point;
a trap would fight that. Trapping a surface is a product decision, not a tidy-up.

### "Not trapped" is not one contract, it is three

**Not trapping does not mean Tab may skip your controls.** A modeless surface's controls belong in
the sequential order, near the thing that opened them — that is what
[the W3C's focus-order guidance](https://www.w3.org/WAI/WCAG21/Understanding/focus-order.html) asks,
and it is the difference between a surface that is *untrapped* and one that is *unreachable*. So
which of these a surface is decides what it owes:

- **Passive.** No focusable content at all — a tooltip is the case. It owes nothing: nothing to
  reach, nothing to give back.
- **Interactive but focus-taking-on-open: no.** It has controls a reader might use, and it appears
  without moving focus. It owes **reachability**: Tab from the thing that opened it must arrive at
  its controls rather than sail past them into the article. A surface portalled to the end of
  `<body>` does not get this for free — its controls land after everything else in document order.
- **Focus-taking.** It moves focus into itself when it opens. It owes reachability *and* **giving
  focus back**, because it will unmount the element the reader is standing on.

**Where each surface actually stands, 2026-09-07:** twelve are untrapped; ten of those have correct
traversal for their class; and **two do not** — the prose and what were then Debate hover cards are `role="dialog"`
holding a link and a button, portalled to the end of `<body>`, opened by keyboard focus and then
skipped by Tab. That is a known defect awaiting a product decision, **not** an example of the rule
above. Anything new should look like the ten, not the two.

### The first Tab stop: Skip to modes

**The reading view's first Tab stop is a "Skip to modes" link**, hidden until it has focus, which
puts focus on the checked mode radio in the dock (the first radio when the open mode lives under
More) — so a keyboard reader does not tab past the spine's slivers and every paragraph's buttons to
reach the switcher. Since 2026-10-07; [`SkipToModes.tsx`](../../src/web/reader/SkipToModes.tsx),
`tests/skip-to-modes.test.tsx`, plan 261007h § F5b.

### What giving focus back means in practice

- **Only rescue focus that went nowhere.** A reader who has already clicked something real must be
  left there. Two shapes, and which you need depends on when you ask: a surface that closes by
  *unmounting itself* asks whether focus is still inside it, because React runs cleanup **before**
  detaching and `activeElement` has not fallen to `<body>` yet (`ChatDialog`); one that reacts to a
  flag going false can ask the simpler `activeElement === null || activeElement === document.body`
  afterwards (`TitleEditor`).
- **Name a destination for when the opener has gone**, because often it has: the gutter's Help button
  closes its own disclosure before opening a chat, so the control that opened the panel is never
  there when the panel closes.
- **A cleanup is not proof of an unmount.** `main.tsx` runs the app in `<StrictMode>`, which fires
  every effect setup → cleanup → setup on mount; restoring in that cleanup takes focus away from a
  panel that is still open. `ChatDialog` defers by a microtask and checks `isConnected`, which is the
  only way to tell the two apart.

The inventory of all seventeen is
[the focus inventory](../plans/260906f-the-active-mode-gets-one-surface-and-one-way-to-fit-the-screen-focus-inventory.md).
**Escape is a separate question with a separate answer** — five tiers in a fixed dispatch order, a
surface's tier being the whole of its authority, because nothing anywhere reads a z-index or another
surface's state:
[the escape inventory](../plans/260906f-the-active-mode-gets-one-surface-and-one-way-to-fit-the-screen-escape-inventory.md).

**One caveat for anyone testing this: jsdom has no Tab.** It implements no sequential focus
navigation, no `showModal`, and no `inert` — all three of the mechanisms a trap is built from — and
`input.select()` does not move focus there as it does in a browser. A jsdom test claiming to prove a
trap is asserting the behaviour of a fake. `tests/tab-traversal-in-chrome.test.ts` drives a real
Chrome; `tests/the-dock-drawer-is-not-a-modal.test.tsx` tests the two mechanisms a trap would *need*,
which is what jsdom can honestly do.

## Where this leaves an older sketch

[granularity-zoom.md § Interaction](granularity-zoom.md#interaction) originally gave ← / → to *zoom
out* and *zoom in* — one level at a time, in a view that showed a single level at a time. The table
view superseded that by showing every level at once, which left "zoom" without an axis to move
along; choosing levels is the `L1 / L2` buttons and `?cols=`
([url-state.md](url-state.md#the-parameters)). So ← / → were free.

They have now come back round to something close to that original intent — ← / → *do* choose the
level again — but on a view that shows every level at once, so the key moves your **aim** across the
columns rather than replacing what is drawn in them. The zoom is still the `L1 / L2` buttons
and `?cols=`. What the old sketch had right was the axis; what it could not have known was that the
levels would stop being a thing you switch between and start being a thing you point at.

## The same step, with a finger

[touch.md](touch.md) is this file's twin for the iPad: a vertical swipe over a gist column takes the
step, and the column decides the stride, exactly as the pointer does here. It runs on the same
`stepTarget` and the same `scrollToBlock`, so the two inputs cannot disagree about where the next
section starts.

The one place they part company is the prose. A key pressed over the prose column steps one
paragraph; a finger dragged over it scrolls normally, because
[altering how scrolling behaves while someone reads](touch.md#why-the-prose-is-untouched) is the one
thing the usability research is unambiguous about.

## See also

- [tooltips.md § A shortcut is named on its card](tooltips.md#a-shortcut-is-named-on-its-card) —
  the rule that a control with a key says so in its tooltip, and its one home
- [touch.md](touch.md) — the swipe version of this, and why it stops at the prose column
- [web-client.md](web-client.md) — the reading view and where every piece of its code lives
- [granularity-zoom.md](granularity-zoom.md#interaction) — the feature the keys navigate
- [url-state.md](url-state.md) — why a keypress replaces rather than pushes
- [browser-testing.md](browser-testing.md) — driving the view by hand, and the ways it lies to you
- [testing.md](testing.md) — what's pinned deterministically
