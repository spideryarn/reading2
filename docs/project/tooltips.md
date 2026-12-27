# Tooltips

Up: [reading-view-overview.md](reading-view-overview.md)

## In this doc

Code: [`Tooltip.tsx`](../../src/web/Tooltip.tsx) (`Tooltip`, `ControlTip`, `TooltipGroup`, `DELAY`), [`TipCard.tsx`](../../src/web/TipCard.tsx) (`data-tip`, every page), [`styles/tooltip.css`](../../src/web/styles/tooltip.css); the card copy for modes is [`mode-catalog.ts`](../../src/mode-catalog.ts).

- [§ When something needs one](#when-something-needs-one) — deciding whether a control gets a tooltip at all
- [§ Prefer the rich card to a native `title`](#prefer-the-rich-card-to-a-native-title) — Greg's rule, the test that holds it, and `data-tip`
- [§ Short paragraphs or bullets](#short-paragraphs-or-bullets-not-one-block) — how to write a card's text
- [§ What we chose](#what-we-chose) — Floating UI, and what was rejected
- [§ Where the code is](#where-the-code-is) — the table of every file that draws a card; open it to find the one to copy
- [§ `ControlTip`](#controltip-which-is-what-most-of-them-are-now) — the common shape: a control described
  - [A shortcut is named on its card](#a-shortcut-is-named-on-its-card) — the rule that a key, or a gesture nobody would guess, is on its control's card
  - [The bar, and the two shapes of the same modes](#the-bar-and-the-two-shapes-of-the-same-modes) — the Dock's mode buttons
- [§ What the card says, and why that](#what-the-card-says-and-why-that) — the content of the spine's card and Structure's
- [§ Five things that are load-bearing](#five-things-that-are-load-bearing) — the ways the obvious version fails silently
- [§ Grouping, and why the delays are what they are](#grouping-and-why-the-delays-are-what-they-are) — 240ms/90ms and `TooltipGroup`
- [§ A card the pointer can enter](#a-card-the-pointer-can-enter) — making a card interactive (links, buttons inside it)
- [§ Every card on a mode's mark has a way into its mode](#every-card-on-a-modes-mark-has-a-way-into-its-mode) — the survey of every mark on the prose, which have a card, and the one *Open in ‹Mode›* button
- [§ Checking it in a browser](#checking-it-in-a-browser) — why a screenshot lies about a fading card

> In the left-most column, add a nice hover-tooltip to show more detail somehow.
>
> — Greg, 2026-08-25

The left-most column is [the spine](granularity-zoom.md#the-spine-a-birds-eye-rail), and that is
what makes a tooltip more than decoration here. The rail is **proportional**: each part and section
gets vertical space in proportion to how much of the document it occupies, which is what makes it a
real position indicator, and which also means a short section is a two-pixel sliver with no room for
a word. The design accepted that cost knowingly. The tooltip is where the cost gets paid back.

So this is not "a label, but on hover". It is the one surface in the rail that can hold a sentence.

## When something needs one

> Firstly, anything like that that's hard for the user to guess/intuit should always have a tooltip
> (make a note in `design.md` or similar).
>
> — Greg, 2026-09-29 (`spya-f28vqj`), about the unlabelled count bars in the shelf's topic detail view

So the test is not whether a thing is a control. A bar, a label, a coloured mark or a word whose
meaning a reader has to work out deserves a card as much as a button does; the bar that prompted this
is decorative and `aria-hidden`, and has one anyway
([261001j](../plans/261001j-five-small-feedback-tooltips-and-labels.md) § 2).

Words on a card are from the viewer's side. A stranger reading a shared article is not its owner: on
any surface a visitor can see, the owner is whoever added this article, never *you*. And a card never
asks the reader to do something unless the control it sits on does it (Greg approved, 2026-10-02;
[261002e](../plans/261002e-sharing-mark-tooltip-separates-state-from-action.md)).

**A warning or note the reader does not need in order to act goes in a card, not a line.**

> And minimal update to relevant doc to prefer warnings and related non-critical notes in tooltips
> etc so they don't distract/take up space
>
> — Greg, 2026-10-17 (`spya-xtkv73`), about the Glossary's *"this replaces the list"* sentence

So put it on an (i) beside the control it explains. Where a phone reader still needs it, use a card
a tap opens as well as a hover, the `usePressToggle` shape in § Where the code is: the Glossary's
*Why a new list?* is one ([261018f](../plans/261018f-glossary-new-list-reason-behind-an-info-button-and-more-after-skim.md)).
What stays a line is the answer to a press the reader just made, such as *No more terms worth adding
turned up*, because without it the button looks like it did nothing.

## Prefer the rich card to a native `title`

> make a note somewhere that we always prefer to use our rich tooltip machinery because they're just
> more attractive.
>
> — Greg, 2026-10-01 (spya-mn3ruw), about the reading-time line's `title`

So when something needs explaining, the default is one of ours — `ControlTip` or `TipNote` on a
control, the delegated card for many triggers — and a `title` is the exception that has to give its
reason. The reason that has held so far is *cost per trigger*: a `Tooltip` is a Floating UI instance,
and the gutter has a control per block on an article of several hundred. That reason is weaker than
it looks, because a delegated card ([§ The second implementation](#the-second-implementation-and-why-there-is-one))
costs nothing per trigger; the reading-time line moved onto `BlockLinkCard` on 2026-10-01 for exactly
that, and the gutter's controls — the mark, permalink, chat, bookmark, help and overflow — followed
on 2026-10-02, when Greg asked that they *"all have tooltips"* (spya-jc0vm6;
[261002e](../plans/261002e-mode-corner-icons-and-gutter-icon-polish.md)).

> Look for anywhere we're using regular tooltips (e.g. when hovering over the search name), and
> replace with rich tooltips / see tooltips.md / And how can we ensure this going forwards?
>
> — Greg, 2026-10-17 (spya-q04h98)

**Since 2026-10-17 there is no native `title` left in `src/web`, and a test fails on a new one**:
[`tests/no-native-title-tooltips.test.ts`](../../tests/no-native-title-tooltips.test.ts) parses
every `.tsx` and refuses a `title` on a host element, one in a spread, an SVG `<title>`, and a
`title` handed to `Button`, `Link`, `IconButton` or `SourceLink` (whose types refuse it too). The
one exception is an `<iframe>`'s, which is its accessible name; and `cost-charts.tsx` keeps its SVG
`<title>` only for the static report, which has no card
([261017g](../plans/261017g-native-title-tooltips-become-rich-cards-everywhere-and-a-test-keeps-it-that-way.md)).

**The replacement for a `title` is `data-tip`**: say `data-tip="…"` and
[`TipCard.tsx`](../../src/web/TipCard.tsx), mounted once in `main.tsx` for every page, draws it as
ours on hover and keyboard focus — a blank line in the words starts a paragraph. Three things a
`title` did that `data-tip` does not, so the site has to: be the **accessible name** of an icon-only
control (add `aria-label`); reach a **screen reader on a span** that takes no focus (add `sr-only`
text where the words matter); and show on a **disabled shadcn `Button`**, which has
`pointer-events: none`. Where a card wants a head and paragraphs rather than a sentence, it is a
`ControlTip` in a `Tooltip`, as before.

**An article's own `title` is not ours, and since 2026-10-18 it is not grey either.** The test above
cannot see it, because it arrives as data. The sanitiser moves it onto `data-author-title`
(`src/sanitize-policy.ts` § `AUTHOR_TITLE_ATTR`, an `<iframe>`'s excepted), and the prose card shows
it as a *from the article* section in the author's face — on a link above the link half, and on a
titled `<abbr>` or `<span>` by itself. `src/web/author-title.ts` leaves out what says nothing new:
the element's own words, the address again (every Wikipedia link), COinS metadata. Greg's option C
on [q-z2c269](../user-feedback/questions/q-z2c269.md); plan
[261018n](../plans/261018n-an-article-s-own-title-attributes-shown-in-our-card-marked-as-the-author-s.md).

## Short paragraphs or bullets, not one block

> for the rich tooltip for the remember mode information, it's like one big paragraph. Prefer smaller
> paragraphs or bullet points because it's much clearer.
>
> — Greg, 2026-10-04 (`spya-usyhwy`)

A card that has several things to say says them as several short paragraphs or a list. And when a
card is describing a row of controls, each control gets its own card instead (the same report: *"each
submode button should have its own tooltip"*). Remember's (i) was the case: 110 words walking through
three sub-modes, now two sentences and a four-line list, with the detail on each chip
([261004f](../plans/261004f-remember-header-profile-icon-only-and-a-card-on-each-sub-mode-chip.md)).

## What we chose

**[Floating UI](https://floating-ui.com) — `@floating-ui/react`**, v0.27.20, added 2026-08-25.
One dependency, ~10kB gzipped, MIT.

Picked by the process in
[third-party-library-selection.md](../reusable/third-party-library-selection.md), whose first and
loudest criterion is *long-lasting community, lots of docs and discussion* — because that is also
what makes a library well-represented in the training data of the models writing against it.

| Candidate | Verdict |
|---|---|
| **`@floating-ui/react`** | **Chosen.** The positioning engine the others are built on — it is Popper.js's successor by the same author, so a decade of Popper questions and answers describe the same model. ~6M downloads/week. Headless: it positions and it handles interaction, and ships no CSS, which suits a bespoke dark palette. TypeScript-first, hooks-based, tree-shakeable. |
| `@radix-ui/react-tooltip` | A close second, and a fine answer. It wraps Floating UI and adds WAI-ARIA conformance out of the box. Passed over because it brings a `Provider` + `Portal` + `asChild` component convention this repo uses nowhere else — we lifted shadcn's *tokens* from the original app, not its components — and because its tooltip is deliberately restricted to non-interactive descriptive text. We would have been styling someone else's structure to look like ours. |
| `@tippyjs/react` | **In maintenance mode as of April 2026**; development moved to Floating UI, which Tippy already used internally. Ruled out on the first criterion, which is about longevity. |
| `react-tooltip` | Fine for a quick `data-tooltip` attribute; the API is string- and attribute-shaped rather than composition-shaped, and it fits rich, per-item content less well. |
| Hand-rolled | Rejected. The work is not "put a div next to the cursor" — it is collision handling, hover intent, and dismissal, which is exactly the list of things that are subtly wrong in every hand-rolled tooltip. |

### Revisited the same day, and narrowed

Later on 2026-08-25 the repo adopted Radix, via shadcn components
([web-client.md § Tailwind and shadcn](web-client.md#tailwind-and-shadcn-components)). That
re-opened the row above, and the answer is **unchanged but resting on less**. Worth writing down: a
decision re-affirmed for a narrower reason is a weaker decision than it was, and the next person
should know which leg it is standing on.

- **One of the two reasons expired.** *"It brings a `Provider` + `Portal` + `asChild` component
  convention this repo uses nowhere else"* is simply no longer true — `radix-ui` is installed and
  that convention is now in the controls bar and the masthead.
- **The other stands, and decides it alone: the grouping.** Once one band's tooltip is open,
  neighbours open instantly **and the fade drops to zero** while the pointer keeps moving
  ([§ Grouping](#grouping-and-why-the-delays-are-what-they-are)). That is `useDelayGroup`'s
  `isInstantPhase` feeding `useTransitionStyles`. Radix's `Tooltip.Provider` has `delayDuration` and
  `skipDelayDuration` — the *timing* half — but no equivalent of `isInstantPhase`: it animates from
  `data-state` attributes in CSS, which do not distinguish "opening cold" from "opening warm". Radix
  could probably reach parity with enough custom CSS, at the cost of re-proving a tuned interaction
  that already works, on the one surface where the tooltip *is* the feature.
- Two smaller costs, from the registry sources: shadcn's `tooltip.tsx` is a deliberately inverted
  one-liner (`bg-foreground text-background … text-xs`), and ours is a raised dark card carrying
  outline, gist, sub-section list and footer — migrating `BandCard` into it means overriding
  essentially every class it ships. And it is the only component in the shortlist that needs
  `tw-animate-css`, a dependency bought solely for this swap.

Radix is modestly better on two of the four traps below — it owns the two-element transform problem,
and its arrow is a plain rotated div rather than an SVG with `fill`/`stroke` props. If "one component
library, no exceptions" ever becomes the rule, that is a defensible reason to switch. Do it alone,
last, and accept the scrub feel degrading: the risk is not correctness, it is that the spine stops
feeling like one surface, which is invisible in a screenshot and obvious in use.

Sources, read 2026-08-25: [Floating UI docs](https://floating-ui.com/docs/react),
[`@floating-ui/react` on npm](https://www.npmjs.com/package/@floating-ui/react),
[floating-ui/floating-ui releases](https://github.com/floating-ui/floating-ui/releases),
[PkgPulse, "Floating UI vs Tippy.js vs Radix Tooltip 2026"](https://www.pkgpulse.com/blog/floating-ui-vs-tippyjs-vs-radix-tooltip-popover-2026).

## Where the code is

| File | What it does |
|---|---|
| [`src/web/TipCard.tsx`](../../src/web/TipCard.tsx) | **the card for `data-tip`, on every page** — what a native `title` became on 2026-10-17. One panel by delegation, so a trigger costs nothing; the machinery is [`useDelegatedCard.tsx`](../../src/web/useDelegatedCard.tsx), shared with `BlockLinkCard`. Leaves alone an element that is a `Tooltip`'s trigger or a block link |
| [`src/web/Tooltip.tsx`](../../src/web/Tooltip.tsx) | the wrapper: `<Tooltip content={…}>{trigger}</Tooltip>`, plus `TooltipGroup` and `TipNote` — the latter being the panel's text where the panel is only a sentence, which is most of them outside the reading view |
| [`src/web/Spine.tsx`](../../src/web/Spine.tsx) | `BandCard` — what a spine band actually says |
| [`src/web/ProseHoverCard.tsx`](../../src/web/ProseHoverCard.tsx) | the other one — see below |
| [`src/web/BlockLinkCard.tsx`](../../src/web/BlockLinkCard.tsx) | the card every block link shares — section, then the paragraph cut short — one panel for the whole reading view, mounted by Reader. See below |
| [`src/web/StructurePanel.tsx`](../../src/web/StructurePanel.tsx) | `RowCard` — what a row of Structure's two columns says on hover, and the only card here whose *contents* are decided by a projection rather than written beside the JSX. See [§ Structure's card](#structures-card-which-is-defined-by-subtraction) |
| [`src/web/Dock.tsx`](../../src/web/Dock.tsx) | the bottom bar — the mode buttons, twice over, and the experimental switch. See [§ The bar](#the-bar-and-the-two-shapes-of-the-same-modes) |
| [`src/mode-catalog.ts`](../../src/mode-catalog.ts) | the words in those cards (seventeen entries, one per `Mode`), both paragraphs of each — the bar holds none of its own copy |
| [`src/web/Library.tsx`](../../src/web/Library.tsx) | the homepage masthead's links — Profile, plus Admin for the administrator — and the one place a tooltip's trigger is not a host element |
| [`src/web/Masthead.tsx`](../../src/web/Masthead.tsx) | the two things said at the top of an article — where it came from, and who can read it. Both were `title` attributes or a bare sentence until 2026-09-06 and are `ControlTip`s now; the origin one is also the app's only tooltip on a line of *text* rather than on a glyph. Its trigger is the address's own anchor when there is an address, and a plain `<span>` with `cursor: help` and an `sr-only` pair of sentences when there is not — the second of those is the app's one tooltip a keyboard cannot open, which is why its content is duplicated rather than only shown |
| [`src/web/PublicLibraryPage.tsx`](../../src/web/PublicLibraryPage.tsx) | the line under `/read/public`'s lede — **the app's only `ControlTip` on a link to a *page* rather than on a control**, and the only one whose reader may want nothing from us at all ([public-readable-sharing.md](public-readable-sharing.md)). Greg asked for five claims in it; two of the five were false, so the card carries the idiom's two paragraphs and the page carries the claims |
| [`src/web/library-columns.tsx`](../../src/web/library-columns.tsx) | the shelf table's **row card**, on each title — the second card defined by subtraction, after Structure's, and the first whose subtraction responds to columns the reader has chosen to hide ([library.md § The table's row card](library.md#the-tables-row-card-whole-titles-and-columns-you-can-hide)) |
| [`src/web/PaperCard.tsx`](../../src/web/PaperCard.tsx) | **the paper card** — what a link to an article on your shelf says: title, authors and site, the gist (or a paper's abstract, cut short, before it is AI-processed), added, last opened, length or not-yet-processed status, any archive and sharing state, and up to six shelf topics it is in, followed by *+N more*. `titleIsTriggerName` keeps the title on screen but out of the description, for a link already named by it. Reusable by design (Greg, `spya-f28vqj`: *"a reusable component for paper-tooltips that we use anywhere there's a link to a paper"*): it takes a `LibraryEntry` and the topics to name, and the caller wraps its own link in a `Tooltip`. Unlike the row card it repeats the title, because it hangs off a bare link rather than a row that prints everything else. First used on the shelf topics' More-detail links ([shelf-terms.md](shelf-terms.md), plan [261002f](../plans/261002f-paper-card-on-topic-article-links.md)) |
| [`src/web/AdminUserCard.tsx`](../../src/web/AdminUserCard.tsx) | **the account card** — what a link to one account on `/admin/users?user=<id>` says: its current address, then one short fact a line (signed up, last sign-in, shelf, comments, chats and searches, opens, plan, this month's model calls), then where the link goes. Shaped like the paper card, read off the same `AdminUser` row `/admin/users` draws, and says when a failed refresh made that row stale. First used on `/admin/vouchers` ([261019k](../plans/261019k-admin-vouchers-links-each-account-to-admin-users-with-a-usage-card.md)) |
| [`src/web/ShelfEntry.tsx`](../../src/web/ShelfEntry.tsx) | the shelf card's five action buttons — the one row where a card also has to say *why this one does nothing* ([library.md § When a button cannot do its job](library.md#when-a-button-cannot-do-its-job)) |
| [`src/web/AccessSharing.tsx`](../../src/web/AccessSharing.tsx) | the sharing card's three controls, and its two dozen inventory chips — where a tooltip is the *only* place a row's sentence is written, which is why each chip is a `<button>` rather than a `title` attribute ([security-map.md § the inventory](security-map.md#the-owner-is-shown-the-inventory-before-they-publish)) |
| [`src/web/BandAbout.tsx`](../../src/web/BandAbout.tsx) | **every band's (i)**, in its top-right corner, put there by `ModeSurface`'s `mode` and `about` since 2026-10-01 (Greg: *"Move this into a tooltip for a (i) icon in the top-right"*, spya-ucu35y). Controlled, so a tap opens it on a phone; the state is [`usePressToggle`](../../src/web/usePressToggle.ts), shared with `HowToRead` below, which is what stops a quick double press being undone by a hover timer that was already pending. Its card opens with the mode's two `MODE_CATALOG` paragraphs — the same words as the Dock's card on that mode — then the mode's counts, caveats and `AboutMade` (who made it, when, how long). What belongs there is [mode.md](mode.md) § Every band has an (i) |
| [`src/web/ProfilePanel.tsx`](../../src/web/ProfilePanel.tsx) | **the profile icon's card**, since 2026-10-04 — the one card on a button that also opens a panel about the same subject. It is `enabled` only while the panel is closed, controlled so a finger's tap opens only the panel, and ignores the one focus event the panel returns on close; a later hover or keyboard visit opens it normally |
| [`src/web/modes/referee/RefereeMode.tsx`](../../src/web/modes/referee/RefereeMode.tsx) § `HowToRead` | **the same controlled shape on a panel rather than a band**: Referee's *How to read this* button, which holds the sentences that say a list of passages is not a verdict. A tap toggles it, because those sentences must reach a phone ([referee-mode.md](referee-mode.md) § How to read a panel) |
| [`src/web/GlossaryPanel.tsx`](../../src/web/GlossaryPanel.tsx) § `WhyANewList` | **the same shape again, icon only**: the (i) beside *Write a new list*, holding why that press replaces the list. It was a line under the button until 2026-10-18 (§ When something needs one) |
| [`src/web/BackLink.tsx`](../../src/web/BackLink.tsx) | the icon-only way back (an arrow) or home (a house) at the top of a page, since 2026-09-29 — the card says the destination and opens to the *right*, because a card below covered the heading. Name in `aria-label`, words in a `TipNote` |
| [`src/web/styles/tooltip.css`](../../src/web/styles/tooltip.css) § tooltip | every pixel of the appearance; the library ships none — [design-css-overview.md](design-css-overview.md) says where that file sits in the load order |

`Tooltip` is deliberately generic — nothing in it knows about the spine.

### The second implementation, and why there is one

`ProseHoverCard.tsx` (2026-08-26) does not use `Tooltip`, and the reason is not that it wanted something
different — it is that `Tooltip`'s whole interface is *wrap a React element*. Its triggers are the
`<mark>`s in the verbatim column, which are **injected HTML**: the prose goes in through
`dangerouslySetInnerHTML` because [`annotate.ts`](../../src/web/annotate.ts) cuts the text nodes and
labels the pieces, so there is no component to clone a ref onto. And there are hundreds of them on a
long article, so one instance per occurrence would be hundreds of Floating UI instances for the one
the reader is pointing at.

So it is **one** floating panel for the whole page, positioned with `setPositionReference` against
whichever mark the pointer is on, and the hover intent is a delegated `pointerover` listener plus two
timers rather than `useHover` and `getReferenceProps`. Floating UI still does the hard half — flip,
shift, and repositioning while the page scrolls.

Since 2026-08-27 it has a third set of triggers and still one instance: the **links a chat answer
writes into its prose**, plus the source list under it ([links.md § The links chat writes](links.md#the-links-chat-writes)).
That cost one selector, which is the argument for the hook made twice. It also forced the selector to
name its places — it had been a bare `a[href]` on the document, and so had been firing on the
masthead, on citation chips and on this card's own buttons.

It is also the only one a **finger** can open: a tap on a glossary mark reveals the card and a second
tap commits, which is `bandPress`'s rule reached by a different route
([touch.md](touch.md), [260827ak-touch-glossary-card.md](../plans/260827ak-touch-glossary-card.md)). The spine's
tooltips get there through `Tooltip.tsx`'s `mouseOnly`; this one owns its own listeners, so the whole
gesture lives in `useHoverCard.ts`.

**A quote's mark joined it on 2026-10-02** (`mark.hit[data-quote]`; an outline then, a fill since
2026-10-03), as a fourth half of the
same card — scores, reason, ‹ › and *Open in Quotes* ([quotes.md](quotes.md) § In the spine, on a
card, and one at a time). Pointer only, and not in `tapSelector`, because a tap on a bare quote
selects its paragraph. It brought the hook one option, **`openDelay`**: a per-hit rest before a cold
open, so a quote — a passage the reader rests in while reading — waits 600ms (900ms until
2026-10-07; [quotes.md](quotes.md) says why it changed) where a word waits
320ms. A warm swap and a tap are unchanged.

It was also the first tooltip here to **take pointer events**, because its card carries a link out
and a button in; a `Tooltip` does so only when it is `interactive`
([§ A card the pointer can enter](#a-card-the-pointer-can-enter)), and every other one is
`pointer-events: none` so that a panel can never land under the pointer and keep itself open. If a third customer ever has both properties — many triggers that are
not React elements — that is the point at which this becomes a shared hook rather than a second file.
[glossary.md § The hover card](glossary.md#the-hover-card) has the rest.

**The third customer arrived on 2026-09-28, and still did not get the hook.**
[`BlockLinkCard.tsx`](../../src/web/BlockLinkCard.tsx) is the card on every `BlockRef` — a
citation chip, a glossary occurrence, both ends of a gist's range — and it has the first property:
thousands of triggers (the glossary draws a link per occurrence, the table two per gist cell), so one
panel, a delegated `pointerover` / `focusin` on `[data-block-link]`, and `setPositionReference`. It
lacks the second: its triggers *are* React elements, and its card holds nothing to click, so it is
`pointer-events: none` like every `Tooltip` and a tap on a link simply follows it. Sharing
`useHoverCard` would mean taking its interactive card and its tap-to-reveal gesture and switching
both off, so it is a small file of its own, drawn with `Tooltip`'s classes and delays so it looks
like every other card
([260928b](../plans/260928b-one-block-link-component-with-a-rich-tooltip-and-a-flash-on-arrival.md)
§ Plan review, F4).

**It took a non-link on 2026-10-01**: the gutter's reading-time line, `.blk-gutter > span.blk-read`,
one per block. Same shape — many triggers, nothing to click in the card — so a branch of
`contentFor` and a `ControlTip` rather than a fourth file. Its one difference is where the card
points: the strip is a whole paragraph tall, so the reference is the strip at the pointer's height
([261001r](../plans/261001r-reading-time-line-gets-a-rich-card-and-grows-lighter-cross-references-quieter-than-the-glossary.md)).

**And the gutter's controls on 2026-10-02** (`GUTTER_CONTROL`): each carries its one sentence in
`data-tip` rather than `title`, and the card draws it with `TipNote`, re-reading it while open when
it changes (the permalink's *Copied*, the "…" turning into ✕). Mouse hover and keyboard focus open
it; a finger does not, because a tap presses the control. It adds no `aria-describedby` there: the
sentence is the control's own name, near enough, and would be read twice
([261002e](../plans/261002e-mode-corner-icons-and-gutter-icon-polish.md)). **On 2026-10-17 `data-tip` became the
app's**, and the gutter's controls moved to `TipCard`, each saying `data-tip-describes="off"` for
that reason; the shared hover intent moved into `useDelegatedCard.tsx`
([261017g](../plans/261017g-native-title-tooltips-become-rich-cards-everywhere-and-a-test-keeps-it-that-way.md)).

**And most of Marginalia's shut lines, the same day** (`MARG_NOTE`): each carries a key in
`data-marg-tip`, and the card draws a `ControlTip` from `src/web/marginalia/tips.ts` — what the note
is, which mode made it and who wrote it. It keeps `aria-describedby`, because the card says what the
line's own words do not. A note with nothing to press — a part's question — is not on this branch:
the delegated card opens for neither a finger nor a non-focusable element, so it has a `Tooltip` of
its own. Since 2026-10-20 a *Cites* line is the other exception: it reuses the prose's interactive
`CiteCard` ([marginalia.md § Every note says where it came from](marginalia.md#every-note-says-where-it-came-from)).

## `ControlTip`, which is what most of them are now

The spine's card is a *place* described. The other shape — and by count the commoner one — is a
**control** described: `ControlTip` in [`Tooltip.tsx`](../../src/web/Tooltip.tsx), a head and two
paragraphs, and optionally a `press` line, with one rule that is the whole reason it is worth a
hover. The two paragraphs are statements. If what pressing does is worth saying, it goes in `press`,
never as a sentence in either paragraph (Greg approved, 2026-10-02, after spya-d886ah: *"One sentence
is a statement of the current state. The other is a potential action. But there's no … UI
differentiation between these two kinds of sentence."*).

> The first sentence is what a reader could have guessed by pressing the control; the second is what
> they could not — where the answer comes from, what it costs, or what the control does *not*
> promise.

A second paragraph that restates the first is the failure mode, and it is easy to write by accident.
So is a first paragraph that restates the label, and so is a card that repeats a sentence already
printed, visibly, on the same screen — a hover that costs a reader a second to discover they knew it
already is worse than no card. Four cards in Referee mode did one of those three and were rewritten
or removed on 2026-09-02, after a cross-family review;
[`tests/referee-tooltips.test.tsx`](../../tests/referee-tooltips.test.tsx) now checks the two
paragraphs against each other and against the label rather than checking that the card is long.
**It catches copying and not paraphrase**, which is written down there rather than left to be
discovered.

**A card keyed by mode is read on at least four surfaces, and they behave differently**: the Dock's
segment on the reading view (a press there can start a run), the loose mode links on the metadata
page (they only navigate), either of those seen by a visitor (who gets `VisitorBand`, not a
generator), and either of them where the artefact already exists (nothing runs). So *"opening it
runs a model pass"* is false on three of the four; the catalogue describes the artefact rather than
the gesture.
On 2026-09-07 four of the fourteen mode cards opened that way in first draft, and only a
cross-family review caught them —
[mode.md § The card on the button](mode.md#the-card-on-the-button).

It arrived for the Diagram band on Greg's ask — *"add detailed tooltips to the various
diagram-buttons etc to explain how things work"* (2026-08-30) — and the same ask came again for
[Referee mode](referee-mode.md) on 2026-09-02, which is now the largest customer: about thirty
controls across six sub-modes, where the unguessable half is a model call being spent, a
placement being discarded, or a number that reads like a score and is not
([referee-mode.md § Every control says what it does](referee-mode.md#every-control-says-what-it-does)).
[`DiagramPanel.tsx`](../../src/web/DiagramPanel.tsx) is the idiom to copy: a row of chips wrapped in
one `TooltipGroup`, each card `className="tip-soon"` and `keepSide`.

The **Feedback button** joined on 2026-09-03, on the same ask, and it is the one card here that is
not part of a row — no `TooltipGroup`, its own 240ms delay
([`FeedbackButton.tsx`](../../src/web/FeedbackButton.tsx)). It still wants `keepSide`, for a reason
worth knowing before copying the idiom to any other corner control: the button is hard against the
right edge, so a 22rem card cannot centre on it, and without `keepSide` the default `flip` treats
that as *not fitting* and throws the card onto the cross axis — landing it left of the button, over
the article's own title. The exclusion the button's fixed corner already buys off
([feedback.md](feedback.md)) would have come straight back in through its tooltip.

**The shelf's action row joined on 2026-09-05**, and it brought the one shape none of the others
needed: a card on a control that *cannot be pressed*. That forces `aria-disabled` rather than the
native attribute — a disabled button is out of the tab order and suppresses activation, and engines
differ on whether it dispatches pointer events at all, so it is not a reliable tooltip trigger by any
route. If a second row ever wants this, copy [`IconButton.tsx`](../../src/web/IconButton.tsx)'s
handling rather than the idea, and read
[library.md § When a button cannot do its job](library.md#when-a-button-cannot-do-its-job) for the
jsdom trap that makes a test of it pass while doing nothing.

It also brought the largest single haul of **false sentences** any card set here has produced: four
of nine, all caught by a cross-family review rather than by a test, because
[`ControlTip`'s restatement check](#controltip-which-is-what-most-of-them-are-now) can only see a
card arguing with itself and not one arguing with the code. Worth knowing before writing the next
set — the second paragraph is where the unguessable fact goes, which is exactly where a plausible
invention goes too. The four are listed in
[260905h](../plans/260905h-rich-tooltips-on-the-shelf-action-buttons.md#four-of-these-were-wrong-in-the-first-draft).

### The `press` line: what pressing does, set apart

`ControlTip` has an optional fourth line, `press`, since 2026-10-02: **what pressing the control does,
or where it goes**, drawn last with a rule above it, full ink, medium weight and an arrow before it.
It came from Greg's report on the sharing mark's card, which read *"Only you can read this. Share it
with anyone."*:

> One sentence is a statement of the current state. The other is a potential action. But there's no
> explanation of what this means or how this functionality works, or any UI differentiation between
> these two kinds of sentence.
>
> — Greg, 2026-10-02 (`spya-d886ah`)

So the masthead's two marks (sharing and archive) now keep the state in `what`, the explanation in
`how`, and the press in `press`. It sits outside the two paragraphs above, which keep their rule;
it is a different kind of sentence, not a third paragraph. The line is text, not a button: the action is the control the card sits on, and `press` says
what it does. A card *can* now hold a button ([§ A card the pointer can enter](#a-card-the-pointer-can-enter)),
but these two do not use it — the sharing mark is itself a link to the same page an in-card
button would go to, and the plan says what would make one worth it. The outside evidence for
the split is
[261002b-tooltip-text-state-versus-action.md](../research/261002b-tooltip-text-state-versus-action.md);
the plan is
[261002e](../plans/261002e-sharing-mark-tooltip-separates-state-from-action.md).

### A shortcut is named on its card

**Any control that has a keyboard shortcut says so in its tooltip.** This file is the single home of
that rule; [keyboard.md](keyboard.md) and [icons.md](icons.md) point here.

> Add tooltips for the previous and next buttons in the trajectory mode, explaining what they are
> briefly and especially showing the keyboard shortcuts.
>
> And more generally, any time we have a keyboard shortcut, it should be mentioned in the relevant
> tooltip.
>
> — Greg, 2026-09-30 (SPIDERYARN-READING2-74)

**So does a gesture a reader would not find by themselves**, such as a double press:

> any time there's a keyboard shortcut or a hard-to-discover trick like double-clicking, it should be
> in the tooltip.
>
> — Greg, 2026-10-09 (`spya-xdvnrg`)

The microphone's card names its double press on Stop in its `press` line, on the boxes that take one
([dictation.md](dictation.md#a-double-press-on-stop-also-sends)).

The key is a fact a reader cannot guess by pressing the button, so keep it in the card's prose where
it reads naturally. Skim says *While reading, press ←.* on ‹ › and on its door's *Next stop ›*;
Chat says *Enter to send* and *Shift+Enter for a new line*; Metadata says *⌘Enter / Ctrl-Enter opens
it from the article*; Commands names *⌘K / Ctrl-K*; and Quiz says *Previous question (←)*. There is no `keys` prop yet: these cards
keep the keys in sentences, which read better here than a keycap row
([260930h](../plans/260930h-trajectory-info-button-on-the-controls-row-and-shortcut-keys-in-tooltips.md)).

Three things make it easy to get wrong:

- **The card must still open when the control cannot be pressed.** A natively `disabled` button is
  no reliable tooltip trigger ([§ the shelf's action row](#controltip-which-is-what-most-of-them-are-now)),
  so a control whose key matters most when it looks unavailable wants `aria-disabled`, as Chat's
  Send has. Skim's › at the end of a pass is still natively disabled, which is a known gap.
- **Say when the key does not work.** ← / → step Skim only through keynav's guards — no
  modifier, no auto-repeat, not while a text box has focus, and not while the Dock drawer is open
  ([keyboard.md](keyboard.md), § ← / → in Skim). The buttons remain mounted behind that
  drawer, so a bare *Or press ←* would be false there; the cards say *While reading, press ←.*
  Check the equivalent for any new card.
- **These are hover and focus cards.** On a touch device a tap on ‹ › steps at once, and the card
  is not readable there. That is on purpose: a phone has no ← to learn about, and reveal-then-commit
  on a mode's main control would cost every step a second tap.

Not every shortcut in the app has been checked against this yet; the rule arrived on 2026-09-30
with Skim's arrows.

### The bar, and the two shapes of the same modes

**The bottom bar joined on 2026-09-07**, on the same ask again — Greg: *"Make sure all the modes in
the bottom-bar have rich tooltips."* It is the largest customer by count after Referee and the one
whose cards had existed longest, because the buttons had a card already: a head and **one**
sentence, which was the mode's `description` and therefore what the label plus a second's thought
already said. A card can be present and still not be a card
([260907b](../plans/260907b-rich-tooltips-on-the-dock-modes.md)).

Three things about it are not true of any other set here.

- **The copy is not in the component.** Both paragraphs come from `MODE_CATALOG`
  ([`src/mode-catalog.ts`](../../src/mode-catalog.ts)), which is a pure module the server can read
  too, so a new mode is a compile error until somebody has written both halves. Everywhere
  else in this file the words sit beside the JSX. [mode.md § The card on the
  button](mode.md#the-card-on-the-button) is what a new mode's author is told to do, including
  the rule that **no card in this bar names a price** — the command bar says `generates` and no
  figure, and a tooltip on the button beside it must not be more disclosed than the bar is.
- **The same modes are drawn by two different components**, and only one of them had a
  card. On the reading view they are a `role="radiogroup"` segment; on the metadata page (and, until
  2026-09-29, the thread's page — now a mode, [plan](../plans/260929f-tweets-become-a-mode-with-a-wide-band-and-block-links.md))
  they are loose `DockLink`s, and those carried a `title` attribute while the segment had a panel.
  `DockLink`'s hover became a two-member union rather than a `title: string` so that the arm a link
  took was a choice the compiler could see, with the three buttons that are *not* modes sitting
  visibly in the `title` arm — the debt written into the type rather than into a comment. **That
  lasted one day**: the three took cards on 2026-09-07 too (below), the arm emptied, and the union
  went with them. A discriminant with nothing on one side of it is a shape the next author has to
  read before finding out it decides nothing.
- **The visitor's sentence goes above the description**, as `ControlTip`'s `state`. It was a third
  paragraph while the card had two; with the second paragraph added it would have been third of
  three, burying the one line saying why the button is drawn dimmed under two about a mode the
  visitor cannot *use* — they can open it, and what they get is a band explaining the gap, which is
  why the button is dimmed rather than `aria-disabled`. That widened `state`, which until then had
  meant *this switch is mid-flight or broken*; what the two share is that somebody who opened the
  card because the control looked wrong wants that answered before they are told what it is for.
- **And the three buttons in the bar that are not modes** — Comments, Tweets and Metadata (Tweets became a mode on 2026-09-29, leaving two, and Summary's Thread view on 2026-10-03; [plan](../plans/260929f-tweets-become-a-mode-with-a-wide-band-and-block-links.md)) — took the
  same two-paragraph card later the same day. Their copy is `NOT_A_MODE` in
  [`Dock.tsx`](../../src/web/Dock.tsx) rather than `MODE_CATALOG`, because a record keyed by `Mode`
  is the wrong home for three things that are not modes and never will be. Comments joined
  Marginalia inside the framed controls' `TooltipGroup` on 2026-10-08
  ([261008d](../plans/261008d-bottom-bar-groups-skim-and-more-join-structure-and-summary-comments-joins-marginalia.md));
  Metadata now stands alone, because a group of one has nothing to make instant. The experimental
  switch stays outside the group, being the adjacent account-level control — a setting rather than
  a view of this article.
- **And then the last two**, on 2026-09-08: the wordmark and the command button, which are not modes
  either and do not go through `DockLink`. `DockCommands` joined the group above it that morning and
  **left again the same day**, when Greg asked for it beside the logo — so the two are now neighbours
  at the *left-hand* end, each in no group and each waiting its own 300ms. That is the cost of the
  move and it was taken deliberately: one button, no longer about that group's subject. Its own
  docblock already argued three ways that it is not a fifteenth mode, which matters more now that it
  sits against the radiogroup. `DockHome` is likewise in no group — there is no scrub from one to the next
  to make instant. **No button in the bar row carries a `title` now** — the one left in
  `Dock.tsx` is the drawer's Close, and 260907b § Stage 3 says why it stays.

  `DockHome` took a `signedIn` prop to do it, and that is the point of it rather than a detail. A
  stranger reading a shared article sees the wordmark, and signed out `/` is the landing page — so
  *back to your library* is a sentence true for the owner and false for the reader most likely to
  need it, which is the shape of the Comments bug the day before. The corner logo
  ([`HomeLogo.tsx`](../../src/web/HomeLogo.tsx)) still carries the same `title` string this one
  dropped; it is a different component on different pages and wants the same question asked of it.

  Comments is the one that repaid the pass. It is **two** buttons — a `DockTab` opening the drawer on
  the reading view, a `DockLink` back to it everywhere else — and a visitor's copy on it had gone
  stale in a way only reading both could show: the drawer's *comments belong to whoever added this
  article* notice was retired on 2026-09-04, when a shared link started carrying them
  ([260904c](../plans/260904c-more-modes-on-a-shared-link.md)), and the button went on saying half of
  it. Both arms read one string now. `COMMENTS_GAP` and the `readers-own` variant behind it were
  retired on 2026-09-08, along with `readersOwnWork` in [`messages.ts`](../../src/messages.ts),
  which nothing reachable called. A message with no reachable caller is not inert: that one had been
  false for four days and was still being read out to visitors by a button that had copied half of
  it. 260904c had already decided the deletion and nobody had done it.

Five of the fourteen second paragraphs were drafted, checked against the source and thrown away for
being **plausible and false** — the same failure the shelf's row produced four of, and the reason
this page keeps saying so. All five are named in the plan, and four of them were caught by re-reading
the set as a group rather than by any check in the diff: each looked right on its own line.

Then three of the three non-mode buttons' six sentences went the same way, and their shared cause is
worth more than the count: **each was inherited from a project doc or a module header that had itself
gone stale.** *Nothing on the metadata page is generated* came from `Metadata.tsx`'s own docblock,
and the page opens with the tree's gist and summary on it. Copy written from a doc inherits the
doc's staleness with none of its dating, so a sentence a reader will act on gets checked against the
code even when a doc already says it.

**A `title` attribute is not a small version of this**, and that is the argument for every one of
them: it waits about a second, cannot be styled, truncates at the OS's idea of a line, and does not
exist at all on a touch device. `title` attributes are a regression here rather than a shortcut, and
they are invisible on a laptop because they still show *something* — so five test files assert
their absence as well as the cards' presence
([`tests/diagram-panel-hover.test.tsx`](../../tests/diagram-panel-hover.test.tsx),
[`tests/referee-tooltips.test.tsx`](../../tests/referee-tooltips.test.tsx),
[`tests/feedback-button-tooltip.test.tsx`](../../tests/feedback-button-tooltip.test.tsx),
[`tests/shelf-action-tooltips.test.tsx`](../../tests/shelf-action-tooltips.test.tsx),
[`tests/dock-mode-tooltips.test.tsx`](../../tests/dock-mode-tooltips.test.tsx), the last of which
checks both arms of the bar because the arm that had the attribute was not the one anybody looked
at).

**An SVG `<title>` is the same mistake spread over a whole picture**, and it is worse than the
attribute because there is nothing to aim at: the tooltip is the *whole* drawing, so the sentence
follows the pointer around and comes up on top of shapes the panel is already describing in a card
of its own. The Sketch picture had one until 2026-09-03 — Greg: *"The 'Down the page is time…'
tooltip for Diagram/Sketch mode is annoying — it shows whenever the mouse is hovering over the
Sketch diagram"*. It was not carrying the accessible name either: the same `<svg>` has an
`aria-label`, which takes the *name* and leaves a `<title>` beside it to land on the *description* —
so the tree was announcing the caption twice, and removing it removed the duplicate, not the name.
The caption now lives on the Sketch chip's own card
([diagram.md](diagram.md#the-sketch-chip-also-says-what-was-actually-drawn-2026-09-03)) and, where
the picture has only one scene, on a card on its name in the bar — that name held a `title`
attribute until the same day, and it survived only because the SVG `<title>` was showing the same
sentence anyway. Both are pinned by
[`tests/sketch-caption-is-not-a-native-tooltip.test.tsx`](../../tests/sketch-caption-is-not-a-native-tooltip.test.tsx).
A picture that has no `aria-label` still needs one of the two, so remove a `<title>` only once
something else names the element.

**Deleting a `title` can take an accessible name with it**, and that is the trap the Feedback button
found. Its label is `display: none` below the narrow breakpoint, so with the `title` gone the button
was an unlabelled icon on exactly the widths where no tooltip can be opened either. An `aria-label`
replaced it, pinned by the same test — and nothing on a wide screen, where the visible word names
the button perfectly well, would ever have shown that it was missing.

### Three things about testing a card in jsdom

All three were measured rather than reasoned about. The first two make a test that looks right assert
nothing; the third makes one fail loudly for a reason that is not in the code it is testing, which
costs an hour in a different way.

Advance a fake clock for these delays; the converted cases restore real timers after unmounting.
Use `DELAY.open` from [`Tooltip.tsx`](../../src/web/Tooltip.tsx) for an ungrouped card. A
`TooltipGroup` supplies its own delay, so a grouped card must advance past the delay on its surface.
Keep real timers for unrelated layout or fetch settling; the scoped switch in
[`tests/sketch-caption-is-not-a-native-tooltip.test.tsx`](../../tests/sketch-caption-is-not-a-native-tooltip.test.tsx)
is the example when those waits follow a card check.

- **Opening and closing do not take the same event.** A native `mouseenter` dispatched on the trigger
  opens it — `useHover` binds that listener to the reference node rather than going through React, so
  a bubbling `mouseover` never reaches it. Closing is React's synthetic `onMouseLeave`, which React
  synthesises from a *bubbling* `mouseout` whose `relatedTarget` is outside the trigger; a native
  `mouseleave` alone leaves the card up. Send both.
- **The close needs two `act` blocks, not one long one.** Closing is two timers in series with a
  render between them: the close delay sets `open` false, and only the render that follows schedules
  the transition's unmount. Inside a single `act` the queued update is not applied until the block
  exits, so the card is still in the DOM however far that block advances the clock.
- **Re-hovering the same control inside a `TooltipGroup` needs a *third* `act` block.** Two blocks
  close the card and unmount it; the third is not part of closing at all, and waits out the group
  instead. `FloatingDelayGroup` waits its `timeoutMs` after a close before clearing the current group
  member — 400ms in the bottom bar — and that timer starts at the close *render*, so two 300ms advances
  do not outlast it. Hover the same control again while it is pending and the card opens instantly
  (the group is in its instant phase) and the stale timer's close lands in the same `act`: it opens
  and shuts inside one block, and the assertion reads zero. One more advance in a separate `act`
  fixes it, and
  [`tests/dock-mode-tooltips.test.tsx`](../../tests/dock-mode-tooltips.test.tsx)'s `cardFor` is the
  copy to take.

  **This was diagnosed wrongly first**, and the wrong diagnosis is instructive: the symptom is *a
  control opens its card once per mount*, which is what three probes appeared to show — an identical
  re-render between the hovers, a prop-changing one, and no render at all, all failing the same way.
  That reading blamed the element and was remounted around. `useHover` keeps no one-shot state; it
  was the group's timer the whole time, and the same element reopens three times running once the
  timer is allowed to finish. A reproduction that fails three ways can still be failing for a fourth
  reason. GPT Sol found it, 2026-09-07.

A card left open is the failure that matters, because the panel is portalled to `<body>` rather than
into the test's host: the next control's assertion then reads the previous control's words. Assert
that **exactly one** card is open and that its head belongs to the control you hovered.

## What the card says, and why that

*The spine's card, which is the one this file was written for.*

Top to bottom: the **part** it belongs to, the section **title**, its **gist**, the **sub-sections**
inside it, and a footer of **words** and **how far into the piece** it sits. That is the answer to
four different questions a reader can have about a band they cannot read — what is this, what is it
about, what is inside it, how big is it and where am I.

`navLabel` may appear here in place of a gist, and only because the spine is one of the two places
the node shape explicitly sanctions navigation chrome
([granularity-zoom.md § Node shape](granularity-zoom.md#node-shape)). It is styled differently, and
it is never a fallback for a missing gist in the reading view.

Listing the sub-sections is why [`reader/Reader.tsx`](../../src/web/reader/Reader.tsx) builds the
outline three levels
deep rather than two. The rail itself still only ever draws L1 and L2.

### Structure's card, which is defined by subtraction

*Added 2026-09-16, on Greg's report: "Add rich tooltips to Structure mode (so I can see summary of
that bit of the text)."*

[Structure mode](granularity-zoom.md) has two faces, and only the narrow one had a card: the list
face is `StructureListPanel`, which has carried a number/title/gist card since it was a mode of its own,
while the two-column face had none. So the card below is the columns face's
([260916b](../plans/260916b-rich-tooltips-on-structure-mode-rows.md)).

It is the same four shapes as the spine's — a title, a sentence, a list of what is inside, a count —
drawn with the same `.tip-*` classes. **What is different is that its contents are computed rather
than written**, and that is the whole of the idea worth carrying elsewhere.

Every other card in this file says the same words every time it opens. Structure's cannot, because
the panel it hangs off is already showing a great deal: the ladder prints a gist on the current row
from rung 2 up, and **column B literally is the current part's list of sections**. A card repeating
either would be the restatement failure [above](#controltip-which-is-what-most-of-them-are-now) —
*a hover that costs a reader a second to discover they knew it already is worse than no card* —
arriving not through careless copy but through a card and a panel drawing the same fact.

So the card is **defined as the difference**: `src/web/structure.ts` § `attachCards` builds it after both
columns are settled, and

- the **gist** is carried only where the row is not printing one;
- the **children** are listed only where they are not already drawn — which means for every part
  *except* the one the reader is in, and for the current section only when its paragraphs did not
  fit. A section's child layer is also withheld when paragraph labels are not allowed. The same
  gate covers a shallow branch that ends directly under a part: its title remains ordinary
  structure, but its leaf `navLabel` must not leak through that part's card while the paragraph
  layer is withheld;
- **the apparatus never gets one at all.** The endnotes are in the structure and outside the
  argument, and three places already keep them there — unnumbered, never descended into, never asked
  for a gist. A card would be the fourth and the one that broke it, because the only thing it could
  carry is a `navLabel` standing in for the gist the apparatus is deliberately not given;
- there is **no card at all** when that leaves nothing, which is the ordinary case on a paragraph
  row. That is right rather than merely tidy: paragraph rows only exist when the prose is beside the
  band, so the paragraph itself is on screen a few centimetres away.

Two smaller departures from `BandCard`, both deliberate. **No crumb** — the rail is proportional and
cannot say what contains what, so its card must, whereas Structure's two columns *are* that
statement. **No footer** — the spine's words-and-position line answers "how big, and where am I" for
a two-pixel band; here the mark is a highlight the reader can see, and a word count alone never
earns a panel.

**Hover and focus only.** The rows are real `<button>`s, so a keyboard gets the card that a mouse
does; a finger does not, and that is the same call `StructureListPanel` made and for the same reason
(§ [the postmortem](../postmortems/260828g-spine-hover-cards.md)). Reveal-then-commit needs a
*controlled* tooltip, which is the shape that took the rail's cards away for a day, and it buys far
less here: a spine band is two pixels tall and tapping one blind is a coin flip, while a Structure
row is a legible line of text.

## Five things that are load-bearing

Each of these is a way the obvious version fails silently.

1. **The floating node is two elements.** `floatingStyles` positions with a `transform`, and the
   open/close transition also wants one. One element cannot carry both — the animation fights the
   placement. Outer div positions, inner div animates. Floating UI's own recommendation, and the
   reason `useTransitionStyles` returns styles separately instead of merging them.
2. **It portals to `<body>`.** The spine is `overflow: hidden` and has to be — its bands are
   absolutely positioned in percentages of the document height and would otherwise spill out of the
   rail. Anything rendered *inside* the rail is therefore clipped to 12px — the rail's whole
   width, since the expanded 13rem form was deleted on 2026-08-26 and the strip was halved on
   2026-08-28. `<FloatingPortal>` is what stops a 22rem panel becoming a 12px one, and it is now
   the only thing standing between the reader and an unreadable card.
3. **The arrow's `fill` and `stroke` are props, not CSS.** Given a `strokeWidth`, `FloatingArrow`
   draws a second clipped path for the border and paints over the seam where the arrow meets the
   panel using the `fill` value it was passed. A stylesheet rule wins the cascade over the
   `stroke="none"` it puts on the fill path, and you get a line straight across the arrow's mouth.
   `var(--surface-raised)` works as an attribute value because presentation attributes are parsed as
   CSS values.
4. **The tooltip is the trigger's *description*, not its name.** `useRole` wires the panel up as
   `aria-describedby`. The spine's bands used to get their accessible name from the `title`
   attribute the tooltip replaced, so the name has to be restated as `aria-label` — otherwise a
   screen reader meets fifty anonymous buttons. (The masthead links below need nothing: their
   accessible name is the word next to the icon.)
5. **The trigger has to hand over its ref.** `useHover` puts a native `mouseenter` listener on
   `elements.domReference` — the node the ref gave it — so a trigger that swallows the ref opens
   nothing at all, with no error and no visible difference from before the tooltip was added. Every
   trigger in the app is a host element except the homepage masthead's, which are `Link`
   ([`src/web/Link.tsx`](../../src/web/Link.tsx)), a function component. React 19 hands a function
   component its `ref` as an ordinary prop and `Link` spreads its rest props onto the `<a>`, so it
   works — and `Link`'s props now say `ref` out loud rather than leaving it to that spread, because
   `AnchorHTMLAttributes` does not include it and `Tooltip` clones its child as
   `Record<string, unknown>`, so nothing else would have complained.
   [`tests/tooltip-on-link.test.tsx`](../../tests/tooltip-on-link.test.tsx) hovers a real one, and
   its third case is the same test with the ref taken away.

And a sixth, found on 2026-10-03, under the old heading because other docs link to it:

6. **A controlled card a finger opened is not closed by hover.** `mouseOnly` stops a tap's
   compatibility `mouseenter` *opening* a controlled card, and nothing stopped its `mouseleave`
   *closing* one. In Chrome with touch on, a tap on a search result's score opened its card and a
   `mouseleave` synthesised about 100ms after the click shut it 20ms later; a card with
   `interactive` escaped only by accident, through `safePolygon`. So `Tooltip` remembers whether the
   last press on its trigger was a finger or a pen (`byTouch`) and, for a controlled card, drops a
   close whose reason is `hover` or `safe-polygon` when it was. **Both**: an `interactive` card's
   leave closes as `safe-polygon`, not `hover`, and naming only `hover` let a compatibility
   `mouseleave` and a move away take down a Skim term card a finger had pinned (spya-r246pf,
   [postmortem 261028a](../postmortems/261028a-a-touch-guard-named-one-of-hover-s-two-close-reasons.md)). Escape, a press elsewhere and the parent still close
   it. That exemption ends when the card closes or a real mouse reaches or leaves the trigger (or
   reaches an interactive card directly), so a hybrid device does not need a mouse press before
   leaving closes it normally again. Reproduced in Chrome only; whether Safari on an iPad sends
   that `mouseleave` is not known.
   [`tests/search-hit-card-on-the-score.test.tsx`](../../tests/search-hit-card-on-the-score.test.tsx),
   [261003p](../plans/261003p-search-results-get-the-room-on-a-landscape-ipad.md).

## Grouping, and why the delays are what they are

Open 240ms, close 90ms, wrapped in a `<TooltipGroup>`. The group is the interesting half: once one
tooltip is open, its neighbours open *instantly* while the pointer keeps moving, and the fade is
dropped to zero in that phase because a fade reads as lag when the panel is meant to be tracking the
pointer. The rail stops being fifty separate waits and becomes something you can scrub.

240ms is long enough that crossing the rail on the way to the article does not fire a dozen
tooltips. 90ms to close is short but not instant, so a wobble between two adjacent bands does not
blink the panel out and back.

## A card the pointer can enter

**By default it cannot.** Every panel is `pointer-events: none` (`.tooltip-anchor` in
[styles/tooltip.css](../../src/web/styles/tooltip.css)), so moving the pointer onto a card closes it:
`useHover` sees the pointer leave the trigger, and the card is not somewhere the pointer can go. That
is deliberate and it is right for the rail — a spine card that took hover would sit on top of the band
you are pointing at and hold itself open.

**WCAG 2.1 § 1.4.13 "Content on Hover or Focus" asks for the opposite.** Content that appears on
hover has to stay available while the pointer moves onto it. The native `title` attribute is
explicitly exempt; a card we drew ourselves is not. Found by ⟨Sol⟩ on 2026-08-28, when the masthead's
three links stopped being `title` attributes. It costs a reader using magnification or a large cursor
the most, because for them the gap between trigger and panel is easy to cross by accident.

**Decided per use**, 2026-10-02:

> Q-hover-cards-clickable (c) would be ideal if we can make it work, but test & check in browser
> carefully. If this ends up being really complicated, we'll reconsider.
>
> — Greg, 2026-10-02

(c) was the per-use option: a card that holds something to press — a link, a button — asks for it;
nothing else changes. The other two were leaving it (a known 1.4.13 failure) and making every card
hoverable (which breaks the rail). So **a card with nothing to press keeps the old behaviour**, and
with it the 1.4.13 gap: the masthead's cards, the Dock's, the spine's. That is accepted rather than
overlooked — their contents are a sentence to read, not somewhere to go.

`<Tooltip interactive={{ label }}>` turns on, together
([plan 261002e](../plans/261002e-interactive-tooltip-prop-and-help-link-in-band-about-cards.md)):

- **`.tooltip-anchor.interactive`**, so the card takes pointer events — the class the prose card
  already used.
- **a `safePolygon()` corridor** as `useHover`'s `handleClose`, so the pointer can cross the gap from
  trigger to card, diagonally included, without the card closing under it.
- **a non-modal `FloatingFocusManager`**, because the card is portalled to the end of `<body>` and
  Tab would otherwise never reach it. It never *moves* focus on opening — a card opened by hovering
  must not take the keyboard's place.
- **two focus rules the library does not make**: the pointer leaving does not close a card the
  keyboard is inside, and Escape from inside one puts focus back on the trigger. Both were GPT Sol's
  plan-review findings, and both were real in a jsdom probe before they were fixed.
- **role `dialog`, named by `label`**, instead of `tooltip`: ARIA's tooltip may not hold anything
  focusable. So an interactive card is no longer its trigger's `aria-describedby`; the trigger says
  it opens a dialog. `label` is required for the same reason a dialog without a name is announced as
  just "dialog".

The first customer is **every band's (i)**: its card ends in *More in Help →*, to the mode's section
of [Help](help-page.md) (`BandAbout.tsx`, given `help` by `ModeSurface`). The prose card
(`ProseHoverCard`) was interactive long before this, through its own machinery — § The second
implementation says why it is separate — and is not a customer.

The second, since 2026-10-06, is **Skim's term chips**: each opens the glossary's own entry card
(`TermCard`, the one the prose card draws) with its *Ask in chat · Hide · Open in Glossary* row (*Dig deeper* in the first place until plan 261009k)
(`TermChip` in `SkimPanel.tsx`; [skim.md](skim.md)). It is the first to combine `interactive` with
a controlled `open`, so that a finger's tap keeps it up. Its content scrolls inside a height tied to
the window. That cap is on a wrapper inside the panel, not on `.tooltip`, where `overflow` would
clip the arrow.

## Every card on a mode's mark has a way into its mode

> Citation tooltips should include a link to take you to the citations mode, just like I think
> quotes do, and hopefully the glossary as well. Anything else that's an annotation on the text
> should, you know, should have a tooltip, and there should be a way to take you to its mode.
>
> — Greg, 2026-10-09 (`spya-zux9w6`)

**Every card on a mark a mode drew ends in the same button, *Open in ‹Mode›*** — `OpenInMode` in
[`ProseHoverCard.tsx`](../../src/web/ProseHoverCard.tsx), the mode's Dock icon and its `MODE_LABEL`,
pushed right. A press opens the mode and brings the item's row into view, selecting it where the
mode has a selection. It is drawn in its own mode too, where the same press re-lands the row; a
button that came and went with the mode would be a second rule to learn. Bringing back a band that
had stepped aside on a phone is component state, so Back does not put it away again
(`showBand`'s rule). Plan [261010e](../plans/261010e-every-annotation-card-opens-its-mode.md).

This is the single home for which marks have a card. As of 2026-10-20:

| Mark on the prose | Drawn | Card | Way into its mode |
|---|---|---|---|
| Glossary term, `mark.term` | every mode | `TermCard` | *Open in Glossary*: `?term=`, the gate lowered if it hides the entry, the row landed (`termFocus`, owner and visitor) |
| Quote, `mark.hit[data-quote]` | every mode | `QuoteCard` | *Open in Quotes*: `?quote=`, the bar lowered if needed; Quotes scrolls a selected row in |
| Citation, `mark.cite` | every mode, owner only | `CiteCard` | *Open in Sources*: Bibliography, `openBibliographyWork`'s one-shot focus (no `?cite=`, no selection) |
| Not on the prose: Marginalia's *Cites* line (since 2026-10-20) | with the column, owner only | `CiteCard`, the same | the same ([marginalia.md](marginalia.md#every-note-says-where-it-came-from)) |
| Explained passage, `mark.explained` (since 2026-10-29) | every mode, owner only, experimental switch on | `ExplainedCard` | *Open in Explanations*: the margin note's `openExplanationInBand`, the bar lowered if it hides the row; a finger's second tap does the same ([explanations.md](explanations.md#the-underline-in-the-prose)) |
| Cross-reference, `mark.xref` | every mode | `BlockLinkCard` | none needed — it is a link to another passage, not a mode's |
| Highlight, comment, Referee placement, `mark.cmt` | every mode | **none** | a press opens the comment's dialog (`?note=`) |
| Chat anchor, `mark.chat` | every mode | **none** | a press opens the floating conversation (`?thread=`) |
| Hits, `mark.hit` — Search, Ideas, Timeline, Referee, Skim | only while their mode is open | **none** | none needed — the mode is open and its band lists the item |
| The author's links, footnote markers | every mode | `LinkCard`, `NoteCard` | none — the author's, not a mode's |
| The author's own hover text, `[data-author-title]` (since 2026-10-18) | every mode | `AuthorTitlePart` | none — the author's, not a mode's |

Nothing else draws in the prose: Sources' Reception and Claims, FAQ, Structure, Summary, Diagram,
Learn and Marginalia do not (`passages.ts` § `selectPassages`). A new mark that a mode draws gets a
card, and the card gets `OpenInMode`.

**Three rows still have no card**, which is the other half of Greg's sentence, and it is queued
rather than built: each is its own design (a `mark.cmt` is four kinds of thing and "its mode" is not
one place; a chat anchor's data has no question to show; neither mark is focusable, so a keyboard
route needs designing; one mark can carry several ids of each kind). Plan 261010e § Not built here
has GPT Sol's reasons, and the work is queue item `qi-yr7hx7t8`.

## Checking it in a browser

[browser-testing.md](browser-testing.md) is the general how, and its warnings all apply — in
particular **do not judge the panel from a screenshot**. A screenshot taken during the 120ms fade
shows a transparent tooltip with the prose behind it bleeding through, which looks exactly like a
missing `background`. `getComputedStyle(document.querySelector('.tooltip')).backgroundColor` settles
it in one call.

Two more, learned on 2026-08-25:

- **The spine does not render in a hidden tab.** It measures inside `requestAnimationFrame`, which
  Chrome pauses for a backgrounded tab, so an agent driving Chrome sees an empty
  `<aside class="spine">` and no hit targets at all. Nothing is broken — take a screenshot first, or
  otherwise make the tab visible, and it populates. Check `document.visibilityState` before
  believing an empty rail.
- **The collapsed rail is where it earns its keep, and it works.** Verified at ~1170px, back when
  the rail also had an expanded form and 1170px was where it collapsed: the tooltip is the *only*
  thing naming a section, and the portal means the 22rem panel is unaffected by the 12px rail it
  grows out of. Since 2026-08-26 that is every width rather than the narrow ones, so this is the
  ordinary case rather than the edge one. Getting there took two goes — `resize_window` reported
  success while `innerWidth` stayed put, the tooling limit already written up in browser-testing.md,
  and the width that finally applied did so on a later window.

### The masthead links, and how to reach them at all

The three links in the homepage masthead are behind the app's sign-in gate, so a browser agent
lands on "Sign in with Google" and can go no further — it must not try to sign in, and
[browser-testing.md](browser-testing.md) says why that costs a whole run. The way in is the one
[performance.md](performance.md) uses: mint a one-time token with
[`scripts/seed-local-session.ts`](../../scripts/seed-local-session.ts) against the **local**
Supabase, then hand it to the app's own SDK instance from the page:

```js
const m = await import('/src/web/lib/supabase.ts');
await m.supabase.auth.verifyOtp({ type: 'magiclink', token_hash: '<hashedToken>' });
```

Checked this way on 2026-08-28, at 1140px, 620px and — in a same-origin iframe, because Chrome on
macOS will not make a window narrower than ~605px — 320px, where the link row wraps onto its own
line:

- **The card opens, below the link, and never covers a neighbour.** Its top sat 11–12px under the
  row at every width, including wrapped, and its horizontal span crossing under the other links
  costs nothing because the vertical clearance is what matters. At 620px the rightmost card cleared
  the window edge by 15px, and at 320px it cleared the left edge by 14px, which is `shift`'s padding
  doing its job.
- **A `mousemove` on the trigger does not open it; a real `mouseenter` does.** Worth knowing before
  concluding a card is broken — and it is the same fact the unit test is built on
  ([§ Five things](#five-things-that-are-load-bearing), point 5).
- **The group's instant phase is real**: moving from Profile to Design opened the second card with
  no measurable delay. (Design left the masthead for `/admin` on 2026-09-05 — the measurement stands
  as a dated example of the group, not as a description of that row today.)
- **Colours, read rather than eyeballed**: panel `oklch(0.26 0 0)`, border `oklch(0.36 0 0)`, first
  line `oklab(0.97 0 0 / 0.85)`, the address under it `oklch(0.63 0 0)` — quieter, and still well
  clear of the ground.
- **Focus opens the card and blur closes it**, so the keyboard gets what the pointer gets.
- **The Admin card was not checked.** The local account is not the administrator, so that link is
  not drawn at all — the same courtesy described in [admin.md](admin.md). Whoever next has an
  administrator session locally can close that gap in one hover.
