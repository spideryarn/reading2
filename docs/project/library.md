# The library

Up: [reading-view-overview.md](reading-view-overview.md)

The homepage: every article you have run through the pipeline, on one shelf, each one a click away
from the reading view.

> what I'd like to do is to have a homepage that enables us to browse past documents, and then if I
> click on one of the documents, it takes us to this interface that we've been building using a slug
> of the URL … So it might be `/read/[slug]/`.
>
> And for now, I guess, let's stick with JSON for storage, although I imagine we'll switch to a
> database soon, probably Postgres, I guess. So maybe design with that in mind.
>
> — Greg, 2026-08-25

Two things follow from that, and they are the whole design. **The slug moves from a query parameter
into the path**, so an article has an address rather than a setting. And **the storage stays JSON on
disk but is shaped like rows**, so the day it becomes Postgres is a change to one file. (It became
Postgres on 2026-09-01, and the only store on 2026-09-05 — [§ When this becomes Postgres](#when-this-becomes-postgres).)

**Where to look**, since this page is long:

- **Every file and what it does** — [§ Where the code is](#where-the-code-is).
- **Dates and times** — "added 3 days ago", then a real date past a month, and the exact time where
  a tooltip carries it (not every date has one: § The tooltip says which) — are formatted in one place, [`src/web/relative-time.ts`](../../src/web/relative-time.ts)
  (`timeAgo`, `relativeAgo`, `exactly`), against one clock, [`useNow`](../../src/web/useNow.ts).
  What the shelf shows is in [§ Sorting the shelf](#sorting-the-shelf) and
  [§ The tooltip](#the-tooltip).
- **What a card says, and the numbers on it** — [§ What a card says](#what-a-card-says-and-why).
- **Searching the shelf** — [§ Finding an article](#finding-an-article-and-finding-a-passage-in-one).

## In this doc

- [§ The routes](#the-routes) — which path is which page, the `/api/library` verbs, and what permanent delete takes with it
- [§ What you can do to a card](#what-you-can-do-to-a-card) — the buttons, archive and Undo, rename, shelf tags, the tooltip, and why a button is disabled rather than hidden
- [§ Finding an article](#finding-an-article-and-finding-a-passage-in-one) — the search box, passages, topics, and archived hits
- [§ Sorting the shelf](#sorting-the-shelf) — sort order, cards versus table, hidden columns, "a first few then ask", TanStack Table
- [§ What a card says, and why](#what-a-card-says-and-why) — Shared badge, how much you have read, unread papers, where the numbers come from, the title fallback
- [§ Adding an article](#adding-an-article-the-box-submits-now) — the add box (the queue itself is ingest-queue.md)
- [§ The free-allowance box](#the-free-allowance-box) — what a free reader sees under the add box
- [§ `meta.json`](#metajson-and-the-articles-identity) — the article's title, byline and source, and where they live now
- [§ Two readers, one article](#two-readers-one-article) — each has their own copy; what they share, and the two test files that keep it true
- [§ When this becomes Postgres](#when-this-becomes-postgres) — (history) why the shelf's row shape was chosen
- [§ Where the code is](#where-the-code-is) — every file and test behind the shelf
- [§ A repeat visit draws the shelf](#a-repeat-visit-draws-the-shelf-before-the-server-answers) — the saved copy that paints first, and who wins
- [§ The five opened most recently](#the-five-opened-most-recently-are-fetched-while-the-shelf-is-on-screen) — the preload of recent articles
- [§ Offline](#offline-the-shelf-lists-only-what-it-can-open) — what the shelf shows with no network
- [§ The fixture](#the-fixture-was-always-on-the-shelf) — (history) the `example/` article, and how it is seeded now
- [§ See also](#see-also)

## The routes

| Path | Page |
|---|---|
| `/` | the library — [`src/web/Library.tsx`](../../src/web/Library.tsx) |
| `/read/<slug>` | the reading view — [web-client.md](web-client.md) |
| `/read/<slug>/metadata` | everything we know about the article — [260825e-metadata-page.md](../plans/260825e-metadata-page.md) |
| `/read/<slug>/tweets` | redirects to `?mode=summary&summary=thread`: the thread was a mode from 2026-09-29 ([260929f](../plans/260929f-tweets-become-a-mode-with-a-wide-band-and-block-links.md)) and is Summary's Thread view since 2026-10-03 ([261003l](../plans/261003l-fewer-top-level-modes-tweets-become-summary-s-thread.md)); the page it was, [260825g](../plans/260825g-tweet-thread-page.md) |
| `/add/<a whole URL>` | queue that article and watch it — [ingest-queue.md § The add page](ingest-queue.md#the-add-page) |
| `/design` | every token, face and component variant on one page — [design-css-overview.md](design-css-overview.md) |

The shelf's own API surface grew on 2026-08-26: `GET /api/library` (now taking `?archived=1`),
`GET /api/library/search?q=`, `PATCH /api/library/:slug` and `POST /api/library/:slug/open`.
`/api/library/search` is matched **before** the `:slug` pattern, because `search` is a valid slug
shape and the specific pattern has to win — otherwise the search box would read as a request to
rename an article called "search".

`DELETE /api/library/:slug` joined them on 2026-09-06; **the control that calls it is `DeletePermanently`
on the article's metadata page** ([`src/web/Metadata.tsx`](../../src/web/Metadata.tsx), Stage D of
[260906h-delete-an-article-permanently.md](../plans/260906h-delete-an-article-permanently.md)). It destroys the article and everything cascading
off it, answers 404 for a slug that is not yours and 409 while an import is running on it, and
there is no undo: *Archive* below is the reversible ending, and this is the other one.

**It takes the article's finished jobs too**, and that is worth knowing because `jobs` is keyed by
slug text, has no foreign key to `articles`, and so is invisible to the cascade. A `done`, `error`
or `cancelled` row keeps the attempt's own URL and its own slug, and Retry copies both — so leaving
one behind left a button that queued a job for the destroyed slug and rebuilt the article, weeks
later and at the reader's leisure. A *running* job is refused instead (the 409 above), because it
may still hold an unsettled quota reservation that deleting the row would strand; a terminal one
should not, since every transition into a terminal status settles the slot in the same transaction
— and since 2026-09-08 the delete **checks that rather than assuming it**, because the schema
permits the state the code cannot reach, and refuses with a 500 if it finds one. The argument in
full is at `deleteTerminalJobs` and `strandedReservationsQuery` in
[`src/store/pg-shelf.ts`](../../src/store/pg-shelf.ts).

**And two requests that were already in flight can no longer bring the article back.** Deleting the
terminal jobs closes the unhurried route; it does nothing for a Retry, or a second paste of an
address, that read what it needed *before* the delete and inserts afterwards. Neither insists on the
article — a retry of an attempt that never opened a draft, and a paste adopting a name from a job
still minting, are both requests to *have* an article — so each now names the **job row** its
allocation depended on, and the enqueue locks and re-checks that row inside the transaction that
inserts: the attempt it repeats must still exist, and the queue holder it adopted from must still be
active. `EnqueueTicket` in [`src/store/jobs.ts`](../../src/store/jobs.ts) has both, and
`tests/article-delete-pg.test.ts` § *what a delete can take out from under a request already in
flight* holds the article row open so each race happens on purpose rather than by luck.

The last two arrived together, and they are one
route with two views rather than two routes (three until 2026-09-29, when the thread's page became a mode, and since 2026-10-03 Summary's Thread view): same article, same fetch, same bottom bar, so
`Route` carries a `view` and `ArticlePage` branches on it
([`article/ArticlePage.tsx`](../../src/web/article/ArticlePage.tsx)). The article payload is fetched
above that branch, so stepping
out to the metadata page and back costs nothing.

Everything *else* stays in the query string. The division is worth stating as a rule, because it is
the thing that decides where any future piece of state goes:

**The path says which article, and which of its pages. The query string says how you are looking at
it.**

So `/read/noema-mythology-of-conscious-ai?cols=1,2&at=spya-tgnssb` is one link that carries both, and
[url-state.md](url-state.md) still owns the second half of it. Old `/?slug=x` links are rewritten to
`/read/x` before React mounts, keeping every parameter they arrived with — see
[`main.tsx`](../../src/web/main.tsx), which also sends the two superseded spellings of the article's
details, `?about=1` and `?panel=about`, to `/read/<slug>/metadata`.

The query string travels between the views, so leaving the article to look at its metadata and
coming back returns you to the paragraph you left. `?panel=` is the exception — it names a drawer,
and a drawer left open across a navigation is not a place you were. That rule is `carriedSearch` in
[`router.ts`](../../src/web/router.ts), and it is one function so that nothing else has to remember
it. The one place `?panel=` is put *back* is the bottom bar's Questions button off the reading view,
where the navigation is for the drawer.

### An address nobody minted

An address that is not one the app mints — not `/`, not `/read/<slug>` and its two views, and not
one of the standalone pages `parseRoute` names (`/login`, `/profile`, `/design`, `/privacy`,
`/features`, `/pricing`, `/admin`, `/add/`, `/auth/callback`) — is the **404 page**. An unrecognised
third segment as much as an unrecognised first one, so `/read/x/nonsense` and `/asdf` get the same
answer. [`router.ts`](../../src/web/router.ts) is the list, and it is the only one;
[`NotFoundPage.tsx`](../../src/web/NotFoundPage.tsx) is a heading, a sentence and a link home.

What it was before 2026-09-03 is in
[261007g-library-history.md § An address nobody minted](../plans/261007g-library-history.md#an-address-nobody-minted).
The shelf is useful and it is *silent*: a link that has rotted and a link
that was never right both look exactly like a link that worked.
[260903j-not-found-page.md](../plans/260903j-not-found-page.md) has the reversal, the addresses that
still fall through to the shelf (the root in its three spellings, and `/add` with nothing after it),
and why `/admin` for a non-administrator deliberately did not follow. `/add/<something that is not a
URL>` is neither: it stays an add route, and the add page says what is wrong with the address the
reader typed, which is a better answer than either of ours.

**The status code is still 200** for everything but `/read/:slug`, which the edge already answers
400 or 404 through the serverless function ([`src/public/page.ts`](../../src/public/page.ts)).
`vercel.json` rewrites the rest to a static file, and a static file cannot choose a status; the plan
says why we did not chase it.

**A real path needs a server that knows it.** In development Vite's SPA fallback serves `index.html`
for `/read/anything`, so nothing had to be configured. `npm run build` produces a single
`dist/index.html`, and whatever eventually serves it must do the same — otherwise reloading an
article, or opening a pasted link, is a 404 from the static host rather than anything this code can
answer. That is the one cost of moving the slug out of the query string, and it is worth stating
before somebody meets it as a deployment mystery.

### Fifty lines of router, not React Router

[`src/web/router.ts`](../../src/web/router.ts) is `parseRoute`, `readHref`, `carriedSearch`,
`navigate` and a `useSyncExternalStore` hook. Two routes and one parameter did not seem worth a
provider, a route table and a second history abstraction — and the second one is the real argument,
not the size.
**nuqs can be told to watch `history.pushState`**, so calling `pushState` ourselves means nuqs sees
our navigations exactly as it sees its own. Two libraries both owning navigation is an arrangement
that works until the day it doesn't.

**That is opt-in, and for a while nobody had opted in.** This paragraph used to state the patching
as a property of nuqs. It is not: in nuqs 2.10 it takes a call to `enableHistorySync()`, and until
[`main.tsx`](../../src/web/main.tsx) made one, every `useQueryState` went on serving the previous
page's query string after one of our navigations, and nothing cancelled the debounced `?at=` queue
when the reading view unmounted. How it was caught is in
[261007g-library-history.md § Fifty lines of router](../plans/261007g-library-history.md#fifty-lines-of-router-not-react-router).
The argument for hand-rolling the router depends on that one call; if it goes, this section goes
with it.

That sentence used to end *"revisit when a third route arrives with nested layouts"*, and one
arrived on 2026-08-25 — the metadata page shares the article fetch and the bottom bar with the
reading view, which is a nested layout by any reading. It was weighed rather than waved through: the
shell is one branch in `ArticlePage` and one alternation in the regex, still far less than a router
would cost. **The next person to add a route should re-read that argument rather than assume the
question stays settled** — the thing to watch for is a view needing sub-routes of its own, or a
fourth segment. Until then it is still the boring choice, per [AGENTS.md](../../AGENTS.md).

[`Link.tsx`](../../src/web/Link.tsx) keeps ⌘-click, middle-click and "copy link address" working by
rendering a real `href` and only intercepting the plain left-click.

## What you can do to a card

The shelf was read-only until 2026-08-26. Every card was one big link, and the only thing you could
do to an article was open it. Then Greg asked for the verbs:

> On the home page where it shows the docs: add a "Delete" button. Add any other useful buttons you
> think we should add (e.g. "Edit title"). Add a hover-tooltip that displays extra metadata … Add a
> search bar at the top.
>
> — Greg, 2026-08-26

Five buttons, revealed on hover and on focus: **Edit title**, **Re-fetch and rebuild**, **Open the
original**, **Copy link**, **Archive**. Re-run is not new machinery — it is
`POST /api/jobs { slug, force: ["fetch"] }`, the route the add box already uses; without the `force`
the queue skips every step whose artefact is on disk, which is every step. Where there is no web
address to fetch it is **Rebuild** instead — the same job with `force: ["extract"]`, so `fetch`
skips over the copy we already hold and everything after it runs again (the job
[`enqueueReset`](../../src/jobs.ts) queues, without the reset plan):

> It *could* rebuild them though, and so I feel like that button should still be active - it should
> just skip the refetching (and perhaps indicate that in the tooltip).
>
> — Greg, 2026-09-30 ([260930d](../plans/260930d-shelf-rebuild-for-articles-with-no-fetchable-address.md))

**The same re-fetch is inside the article since 2026-12-28**: *Fetch from the web again*, in
Metadata › AI processing, and *Fetch this article again* (*reload*, *refresh article*) in the command bar,
because Greg looked for it there and did not find this one (`spya-reusv7`). Same request, but it asks
first ([261228d](../plans/261228d-fetch-a-changed-page-again-from-metadata-and-the-command-bar.md)).

The plan, the decisions and what was deliberately left out are in
[260826k-library-shelf-actions-and-search.md](../plans/260826k-library-shelf-actions-and-search.md).

Since 2026-09-05 each of the five carries a [`ControlTip`](tooltips.md#controltip-which-is-what-most-of-them-are-now)
card rather than a `title`, the whole row in one `TooltipGroup`.

**Where there is a finger, the five are a menu of words behind one "⋯"**, since 2026-09-15. Greg
could not find them on an iPad — five 28px glyphs with no words, drawn on every card at once, read
as decoration ([260915b](../plans/260915b-shelf-actions-reachable-on-touch.md)). So wherever
`any-pointer: coarse` matches, the row is not drawn and a 40px "⋯" opens a Radix `DropdownMenu`
listing the same five by name; an unavailable one is disabled with its reason in the words, and
"Open the original" is a real link only for a web address. Both presentations call one
`useShelfActions` hook in [`ShelfEntry.tsx`](../../src/web/ShelfEntry.tsx), so they cannot disagree
about what an action does, and the table's last column gets the same "⋯".

**Where the row is still drawn, a pen's first tap reads a control and the second presses it** — a
mouse has no need, and a finger now gets the menu — because otherwise the tap that opens the card is
also the tap that archives the article. [touch.md](touch.md) lists this alongside the three other
places that reveal before they act.

### When a button cannot do its job

Two of the five used to need a source URL, and until 2026-09-05 they were simply **not drawn** without one —
each absence a real fix (a re-fetch with nothing to fetch, an anchor pointed at a `javascript:` URL),
each made by deleting the control. The cost only shows across cards:

> On the Homepage shelf, there are a few icons that show up on hover … (sometimes I see them,
> sometimes I don't). And if some actions are not available, perhaps show them but disabled with a
> tooltip explaining why.
>
> — Greg, 2026-09-05

So all five are always drawn, and the precondition decides whether the button *works* rather than
whether it exists. Since 2026-09-30 the re-fetch without an address becomes a rebuild from the
stored copy (above), and says so — one card for both absences, since they do the same thing. It is
unavailable only when the pipeline has **no reusable stored copy**
(`LibraryEntry.sourceReusable === false`): `stepIsDone(fetch)` needs both a raw-source reference and
a completed `fetch` run on the current published revision, and a new draft carries both. Without
either, `fetch` runs for want of its complete artefact and fails. **Open the original**'s card and
accessible name say **which** absence it is: no address recorded at all, versus an address we will
not follow. No card says *why* there is no address — "you uploaded this" is a claim assembled from
a gap in our own files, and a revision can be published with no `requested_url` and no `final_url`,
which is the same refusal
[`Metadata.tsx`](../../src/web/Metadata.tsx) § `uploaded` makes.

**One test decides both buttons, not two.** Re-fetch was gated on "has a URL" and the link on "has a
*web* URL", on the reasoning that a non-web address is still an address — but it is not an address
stage 1 will follow ([`src/fetch.ts`](../../src/fetch.ts) refuses anything but http(s)), so a
`javascript:` article got a live button over a job that always failed at its first step. GPT Sol,
2026-09-05. The same test now decides whether the button forces `fetch` or `extract`.

**`aria-disabled`, never the `disabled` attribute**, and that is the whole feature rather than a
detail: a natively disabled button is out of the tab order and suppresses activation, and engines
differ on whether it dispatches pointer events at all — so it is not a reliable tooltip trigger by
any route, and the card that must open is exactly the one explaining why the button is unavailable.
[`IconButton.tsx`](../../src/web/IconButton.tsx) makes that the meaning of its `disabled` prop, and
**stops** the click rather than merely declining it: an absent handler still lets the event bubble,
and the card's stretched title link is what it would bubble towards.

The cost is two dead tab stops per address-less article. That is the trade — the stop is what makes
the explanation findable without a mouse.

**jsdom does not reproduce the suppression**, so a test that opened the card on a natively disabled
button and called that proof is green over exactly this bug —
[`tests/shelf-action-tooltips.test.tsx`](../../tests/shelf-action-tooltips.test.tsx) asserts the
attribute instead, and says so.

The one thing still deleted rather than disabled is the **anchor**: where the recorded address is not
`http(s)` the control is a `<button>`, so there is no `href` in the DOM holding a value we would not
follow. [security.md](security.md), [`src/urls.ts`](../../src/urls.ts) § `isWebUrl`.

[260905h-rich-tooltips-on-the-shelf-action-buttons.md](../plans/260905h-rich-tooltips-on-the-shelf-action-buttons.md).

### The card is no longer one big link

A button inside an anchor is invalid HTML and behaves differently in every browser, so the card is
now an `<article>`, the **title** is the link, and the link's `::after` is stretched over the whole
card to keep the card clickable. The action buttons get `position: relative` so they sit above that
pseudo-element. The property being protected is the one [`Link.tsx`](../../src/web/Link.tsx) exists
for: ⌘-click, middle-click and "copy link address" still work, because the title really is an
`<a href>`.

The action row is hidden with `opacity`, **never `display: none`**. A hidden element is not
focusable, so hiding the row until hover would delete it outright for anyone navigating by keyboard —
and every check anybody ran with a mouse would look fine.

### Archive, and Undo is the confirmation

> Archive, with an Undo — the card disappears from the shelf straight away … Underneath, the row is
> flagged hidden rather than removed, so nothing is destroyed.
>
> — Greg's choice, 2026-08-26

So there is **no confirmation dialog**: the Undo strip is the confirmation, and it costs the common
case nothing. `GET /api/library?archived=1` is the other half of the shelf.

**Off the shelf, the same act has three more buttons, all off one hook** (`src/web/useArchive.ts`):
two on the article's metadata page, and since 2026-10-02 one on the reading view's masthead beside
the sharing mark (Greg, spya-br27ef: *"Add a button at the top of the reading view to archive the
article, next to the button to share it publicly"*). None of them navigates or needs an Undo strip:
an archived article stays readable by its link, so each shows the state it is now in and Put back.
The masthead learns that state from `Article.archivedAt`, which only the owner's payload carries —
[261002a](../plans/261002a-horizontal-scrollbar-wider-band-on-wide-windows-archive-button-on-the-masthead.md).

The **Include archived** chip beside Unread (it read just *Archived* until 2026-09-30, below) is the other way back, and it is not optional decoration:
without it Archive is permanent from the interface the moment the nine-second Undo strip goes, which
would make "nothing is destroyed" true of the database and false of the product. It is off by
default and does not fetch until turned on (`?archived=1`, a direct link included).

**On, the archived articles join the shelf's one list** — since 2026-09-29, when Greg asked for it
*"at the top (like for "Unread"), so that it's easy to show some/all (so we can use the
faceted-search-topic-pills and/or sort to look through the Archived articles easily too)"*
(SPIDERYARN-READING2-4V, plan
[260929a](../plans/260929a-shelf-topics-round-three-concreteness-zero-pills-archived-toggle.md)).
What it was until then is in
[261007g-library-history.md § Archive](../plans/261007g-library-history.md#archive-and-undo-is-the-confirmation).
Now the two arrays are combined in
`Library.tsx` *before* TanStack sorts, so the sort, the fixture sink, the row cap, search, Unread,
topics and "n of m" apply to both as one list, in both views. Each archived row says **Archived**
on its card and its table row (`ArchivedMark`, keyed on the entry's own `archivedAt`), and offers
**Put back** where Archive would be — the name the metadata page already gives the same act.
Put back, rename and archive all reconcile both arrays in `useShelf`, so a card put back stays where it is and loses its mark, and a card archived while the
chip is on stays too, gaining it — Archive's tooltip says so rather than promising the card leaves.
While the archive is loading or has failed, the active rows stay painted and one line says which.

The chip is drawn **whenever the shelf has answered**, even over an empty active shelf — alone,
without the sort chips — because a reader whose every article is archived must still be able to
reach them (GPT Sol R2); the empty-shelf message comes from the combined list.

**The chip reaches both halves of the search box**, and until 2026-09-30 it reached one. The cards
were searched across the archive; the passages (`GET /api/library/search`) never were. Greg had
archived an article by accident, with no byline or site name on its card, and searched for its
author to put it back: *"I couldn't find a way to find that Wolfram bigger brains article with the
search box when it was archived, and it felt like a bug"* (SPIDERYARN-READING2-72, plan
[260930d](../plans/260930d-shelf-search-finds-archived-articles-and-the-archived-chip-says-include.md)).
Now the hook sends `&archived=1` with the chip, the response echoes it so an answer for the other
chip state is dropped, and a passage from an archived article wears the same **Archived** mark as the
card. With the chip off, a passage search that finds nothing says that archived articles were not
searched. The chip's words changed at the same time, from **Archived** to **Include archived**:
beside Unread, which narrows, a bare *Archived* read as "only archived" — *"I couldn't tell if that
button meant, when clicked, include both active and archived, or only include archived."*

**An archived article is still readable by direct link.** Only the shelf filters. That is a decision
rather than an oversight — the shelf is a shelf, not an access control list, and a link that stops
working is a worse surprise than a card that is out of sight.

**And its owner opening it puts it back on the shelf**, since 2026-10-30:

> I open an archived article. It should unarchive it.
>
> — Greg, 2026-10-30 (spya-h8cda9)

The open's own UPDATE clears `archived_at` (`recordOpen`, src/store/pg-shelf.ts), so it is the
owner's page alone — from the shelf, from Include archived, from a link to their own article, or its
metadata page — and never a visitor, *view as*, chat or MCP, none of which record an open. The
masthead's Archive leaves you on the page, so a reload after it puts the article back: the rule as
stated, accepted. Nothing public moves with it — see below. On the page, the open goes through `useArchive`, so an Archive pressed
while it is still out waits for it rather than racing it —
[261030f](../plans/261030f-opening-an-archived-article-puts-it-back-on-the-shelf.md). The library *search* is the exception:
an archived article is out of the index unless the reader turns on Include archived, because an
unmarked hit that opens an article you archived reads as a ghost. Chat's `search_library` never
turns it on.

**And archiving leaves a shared article on the public list**, since 2026-10-31:

> If I archive an article, to me that just signals it's not something I'm actively reading right
> now. It doesn't mean I'm deleting it.
>
> And so archiving it shouldn't take it off the public list. You know, if the article's public, it
> stays public the whole time.
>
> — Greg, 2026-10-31 (spya-zyh56c, his reply to
> [q-d4586t](../user-feedback/questions/q-d4586t.md))

So archiving is a property of one person's shelf and nothing else: sharing alone decides whether
strangers can find an article. [`publicLibraryQuery`](../../src/store/public-library.ts) asks for
`visibility = 'public'` and a readable revision, and never reads `archived_at`; Bibliography's
"in Spideryarn" candidates and the import-time public-copy offer
([bibliography.md](bibliography.md)) admit a stranger's archived public article too, without saying
it is archived. Archive, Put back and an open therefore never touch the public topic pills. The only
ways off `/read/public` are Stop sharing and Delete.

From 2026-09-04 until then it was the other way round: the listing had an `archived_at is null`
clause, on the argument that an owner who archives a shared piece loses sight of it on their own
shelf while strangers go on finding it. Greg has accepted exactly that consequence — an archived
article is still yours, behind Include archived — [261031c](../plans/261031c-archiving-leaves-a-public-article-on-the-public-list.md).

### Include public, and an empty shelf that says where to go

> Perhaps let's also have a button for include public. And if the user has no articles in their
> shelf, … a link that points them to the top. … be able to include public for everybody they want,
> including in searching, etc.
>
> — Greg, 2026-10-01 (spya-yy5x66)

An **Include public** chip sits beside Include archived (`?public=1`, off by default, nothing fetched
until it is on). On, what other readers have shared is drawn **in a section of its own under the
list** — [`ShelfPublicSection.tsx`](../../src/web/ShelfPublicSection.tsx) — and not in the one list
the archive joined. That is the difference that matters: an archived article is still yours, with
opens and a rename and Put back; a public one has none of those, so a row for it would be a
`ShelfCard` with every owner verb switched off, the design [public-shelf.md](public-shelf.md)
§ The parts rejected. It draws the public page's own `PublicCard` off the same anonymous read
`/read/public` makes, so it adds nothing to the public import graph. Your own shared articles are
left out of it, being already above — **archived ones too, so the section loads your archive before
it reads the public list**, and says so if the archive cannot be loaded rather than calling one of
yours somebody else's (plan [261031c](../plans/261031c-archiving-leaves-a-public-article-on-the-public-list.md)).

**The search box narrows it, by the cards' words only.** The same `filterEntries` rule as the shelf
(title, byline, site, gist), in the browser. The *text* of public articles is not searched — the
section says so whenever a query is typed — because that would be a new listing-shaped read in the
unauthenticated namespace, and the listing is capped, so the section says too that only the most
recently shared are shown and searched when it is. Unread and Topics do not apply to it (both are
about your reading), and it says that when either is on.

**An empty shelf now links to the add box** — the link puts the cursor in it — and offers to turn
Include public on. Plan
[261002b](../plans/261002b-include-public-chip-on-the-shelf-empty-shelf-help-and-a-phone-banner-on-the-shelf.md).

**Under the search's answer, the two chips again, with how much each would add** — since
2026-10-02. Greg, spya-s9fhmw: *"add an extra button right there next to that empty-results-message
for including archived (and another one for including public) … include a sense of how many
archived and public results would have matched"*. Whenever a query is typed and either chip is off,
one line ([`ShelfSearchAlso.tsx`](../../src/web/ShelfSearchAlso.tsx)) carries a button for each one
that is off — always, whatever the count — and a number where an honest one exists. The archived
number is the server's: `/api/library/search` with the archive left out also returns
`archivedArticles`, a count of archived articles with a matching passage (`countArchivedMatches` in
[`pg-shelf.ts`](../../src/store/pg-shelf.ts), the same predicates as the passages, uncapped). So it is
about the text, and says "mention". The public number is the cards that match by the card rule, off
the one public read `Library` shares with the Include public section. Plan 261002b § Part D.

**On a phone, the shelf opens with one line** saying Spideryarn is best on a bigger screen, until
dismissed — the article banner's sibling, [touch.md § One banner, once](touch.md#one-banner-once-when-both-will-not-fit).

#### This section was called "Delete means archive", and that was the bug

Greg's choice above was made on 2026-08-26 and built the same day. **Every control that carried it
out was labelled "Delete", with a bin in it, until 2026-09-04** — the card, the table row, the
metadata page, the shelf's own "Show deleted" disclosure — and nothing a reader could see said the
act was reversible.

On 2026-09-04 Greg filed [SPIDERYARN-READING2-19](../plans/260904d-archive-articles-centre-the-text-and-a-done-key.md)
asking for exactly this feature: *"I want to be able to 'archive' an article, from Homepage shelf and
article Metadata. This should be easy to reverse, and by default the Homepage shelf shouldn't show
archived articles."* All of it already worked, and had for nine days. **He could not tell, because
the button was called Delete.**

The unchanged storage vocabulary and the earlier deferral of permanent deletion are in
[260904d § History moved from library.md](../plans/260904d-archive-articles-centre-the-text-and-a-done-key.md#history-moved-from-librarymd-2026-10-07).

So the fix was the word, and that is the lesson worth keeping: *a reader cannot tell a reversible
act from a destructive one by watching the row disappear — only the label says which it was.* The
label, the icon and the destructive red were three ways of saying the same wrong thing, so all three
moved: **Archive** on a box glyph, at the shelf's ordinary weight rather than in the colour this app
reserves for what cannot be undone. `tests/shelf-archive-label.test.tsx` pins the label to
`shelf.archive` in both renderers, and `tests/metadata-page-order.test.tsx` pins the section
heading, so it cannot drift back quietly.

#### The same act on the article's own page, where the undo never expires

Since 2026-08-27 the [metadata page](../plans/260825e-metadata-page.md) has the third Archive — same
`PATCH /api/library/<slug>` with `{ archived }`, so there is one archive and not two that could
drift, and the button had been a dimmed placeholder there for exactly two days.

What is different is the confirmation, and the difference falls out of the paragraph above. A card
vanishing off the shelf needs a strip to catch it, because the reader is looking at a list the
article has just left. Archive on `/read/<slug>/metadata` leaves the reader looking at the article's
*own* page, which keeps working — so instead of a strip with a clock on it, the section simply says
`Archived 3 minutes ago` with **Put back** beside it, for as long as it is true. That is the stronger
promise of the two, and it is affordable only because this page is about one article. The state
comes from `ArticleMetadata.archivedAt`, off the same shelf read that already answers `purpose`, so
it costs no extra request. [`tests/store-shelf-pg.test.ts`](../../tests/store-shelf-pg.test.ts)
checks it does — when there were two stores, one answering and the other not was the divergence a
parity test could not see, because both answers typecheck.

There is no confirmation dialog there either, and the reason is sharper than on the shelf: a modal
asking you to confirm something that is undone by a button in the same place, for ever, teaches
people to click through modals.

**And a second button for it, under the title, since 2026-09-30.** Greg: *"a button to archive near
the top because that's going to be quite a common action … it doesn't need to kick you out of the
article itself"* (SPIDERYARN-READING2-6Z). It is the same state as the section at the foot, not a
copy (`useArchive` in [`Metadata.tsx`](../../src/web/Metadata.tsx)), so the two cannot disagree. It
says *you can carry on reading* and moves nowhere. **Share…** beside it only takes the reader to
*Access & sharing*, whose confirmation stays the one way to publish —
[260930h](../plans/260930h-metadata-collapses-more-sections-and-archive-and-share-near-the-top.md).

### A renamed title is an override, not an edit

Stage 2 rewrites `meta.json` on every run (see [below](#metajson-and-the-articles-identity)). A
renamed title stored there would work perfectly and be silently undone by the next
a re-run of stage 2 — a bug that reports success, waits weeks, and then looks like the rename never
happened. So the reader's title lives in shelf state and `describeArticle` prefers it, which is why
a renamed article is called the same thing on the card, in the masthead and in the search results.
`tests/shelf.test.ts` re-runs the rewrite and asserts the override survives.

### The pencil is on three pages now, and it is one control

Greg, 2026-08-27:

> I think we have a button to edit the title of an article in the Home page. Can we add a similar
> button to the article page itself, and/or its Metadata.

So there are three places to rename an article: the shelf (card and table row), the reading view's
masthead, and the metadata page's own heading. **One implementation**, in
[`src/web/TitleEditor.tsx`](../../src/web/TitleEditor.tsx) — the editor, the request, and the
heading-with-a-pencil that wraps both.

That file exists because a rename has three outcomes and only one of them is the one you try:
`undefined` is *cancelled*, `null` is *clear it and go back to the extractor's title*, and a string
is that title. Copies of an `<input>` and a `PATCH` would look identical while getting one of the
other two wrong, and nobody would notice, because the happy path is the same in all three.

Two things are worth knowing about the two new sites:

- **The new title comes back from the server, not from the input.** Clearing the field sends
  `title: null`, and what the reader should then see is whatever the extractor last found — a string
  neither page has. So `useArticleRename` reports `entry.title` from the response, which is
  `titleFor`'s answer to "what is this article called now"
  ([`src/library-scalars.ts`](../../src/library-scalars.ts) — it lived in `src/api.ts` until that
  file went with the filesystem store on 2026-09-05).
- **The reading view cannot say whether the title on screen is the reader's own.** `GET
  /api/article/:slug` deliberately does not carry the superseded title — the same refusal
  `LibraryEntry` makes — so the editor's hint has a third state there: `undefined` for *we do not
  know*, which reads "empty to restore the extracted title" rather than naming a title that might be
  the reader's own.

The new title is layered over the fetched payload in `ArticlePage`
([`src/web/article/ArticlePage.tsx`](../../src/web/article/ArticlePage.tsx)) rather than written
into it, which is the shape the
server already uses — `titleFor` picks at the moment of answering rather than editing `meta.json`.
It also keeps `setLoaded` under the rule that everything reaching it has been sanitised
([`tests/sanitize-client.test.ts`](../../tests/sanitize-client.test.ts)); a rename introduces no HTML
and would have had to be spelled as an exemption, and an exemption is how a guard stops meaning
anything.

The metadata page withholds the pencil on the fixture, for the same reason its Archive button is
withheld there: an address with no article of its own has no shelf row, so the PATCH would 404, and
pressing the button is how you would find out. It withholds it **until the metadata request lands**,
too — `provenance` is null both before the answer arrives and after it fails, so "not the fixture"
and "not yet told" were the same value, and the pencil appeared for a moment on every address.

### What a cross-family review found, and it was the slug

Three of the six findings were real and one of them was the only bug here that could damage
something. Worth writing down because none of them is visible from a browser:

- **The masthead renamed `meta.slug`, not the address.** They are usually the same. They come apart
  on exactly the addresses that matter: an unknown slug is answered with the committed fixture,
  *meta.json and all*, so `/read/anything` gets a `meta.slug` of `noema-mythology-of-conscious-ai`.
  Renaming through it PATCHed the real Noema article's shelf row while appearing to rename the thing
  on screen, and reverted on reload. The route slug is also the one `loadShelf` used to pick the
  title being drawn, so it was never the right one to send.
- **A rename can resolve after the reader has gone.** The pages that start one unmount with the
  article; `ArticlePage` does not. So the answer now carries the slug it is about, and the layered
  title is stored as a `{ slug, title }` pair — the same shape, and the same reason, as `loaded`.
- **Two writes in flight would land in arrival order.** Submit, reopen, submit again: the older
  answer applied last turns the newer title back into the older one, with both writes having
  succeeded. A sequence counter in the hook; only the latest may report.

Two more were about the keyboard rather than about data. Focus falls to `<body>` whenever an editor
replaces its own trigger, so the pencil is focused again when the editor closes — *unless focus has
already gone somewhere real*, because this editor commits on blur and a reader who clicked a link
must not be yanked back. And the hint under the input is the only place that says an empty field
restores the extracted title, so it is wired to the input with `aria-describedby`.

One finding is real and deliberately not fixed: **navigating away mid-edit loses what you typed**,
because saving hangs off the input's blur and an unmount does not fire one. That is the shelf
editor's behaviour too and always has been; committing on unmount would double-submit on the Escape
path, which is a worse trade for the same keystroke.

### Shelf state: a fourth kind of reader state

Archived, renamed, and how often you have opened something are all *reader state about an article* —
the same category as comments, chat and saved searches, and not the same category as the article's
text.

| Store | Where |
|---|---|
| `postgres` | four columns on `spideryarn.articles`: `archived_at`, `title_override`, `opens`, `last_opened_at` — [`src/store/pg-shelf.ts`](../../src/store/pg-shelf.ts) |

Columns on `articles` and **not** on `article_revisions`, which is the load-bearing part: a revision
is one extraction, and re-extracting must not un-archive an article, forget its title or reset the
count. Reader state outlives revisions — the same rule `block_identities` exists to enforce for block
ids ([block-ids.md](block-ids.md)).

Opens are a counter and a timestamp, deliberately **not** an event log. The tooltip can say "opened
6 times, last on Tuesday" and can never say "three times this week". If that second question ever
matters, the answer is a table of events, not another column.

A rename, a purpose edit, an archive and a Put back each stamp `articles.updated_at` — stored, not
shown, and the only trace of a Put back, which nulls `archived_at`. An open does not move it, unless
the open put an archived article back ([§ Archive](#archive-and-undo-is-the-confirmation)).

`POST /api/library/:slug/open` is called by the **client**, from the reading view's mount — not by
the server from inside `GET /api/article/:slug`. A GET that writes is a GET that a prefetch, a retry
or a health check inflates without anybody deciding to.

### Your own tags

> In non-logged-in homepage shelf, add a way for me to easily add/edit my own tags to an article
> (with a nice combo-dropdown that enables me to type and/or select). These tags should be part of
> the topics-pill faceted-filtering interface for the Library shelf so I can filter by one or more
> etc. Also add this near the top of the article's Metadata page, reusing machinery.
>
> — Greg, 2026-10-01 (report `spya-qmev0s`)

A tag is a short label a reader puts on one of their own articles. **Private**: only the owner's
shelf listing and Metadata answer carry them; no public route does. Plan, decisions and what was
deferred: [261003d](../plans/261003d-your-own-tags-on-articles-on-the-shelf-and-the-metadata-page.md).

- **Stored lowercase, so a tag is its own identity.** `AI` and `ai` are one tag. Keeping the reader's
  case would need a vocabulary table to stay one spelling per reader when two first adds race; the
  topic pills are lowercase anyway. The spelling rule (trimmed, inner whitespace collapsed, NFC, 1–40
  characters, no comma, no control character) is [`src/tags.ts`](../../src/tags.ts) § `normaliseTag`,
  and the CHECK on `article_tags.tag` holds the spelling rules with a much higher length ceiling.
- **One table, `article_tags`**, keyed `(article_id, tag)`, cascading with the article, no
  `owner_id` — ownership comes through the article, as for every table under `articles`. Reader
  state, so on `articles` and not on a revision, for § Shelf state's reason.
- **One write, additive**: `PATCH /api/library/:slug/tags { add?, remove? }` answers the tags after.
  Two tabs cannot clobber each other the way a replace-the-set PUT would, and a single add or
  remove from anywhere is one small request through the same client function
  ([`src/web/article-tags.ts`](../../src/web/article-tags.ts)). The edit locks the article row, so
  the 30-per-article cap holds under a race —
  [`tests/store-tags-pg.test.ts`](../../tests/store-tags-pg.test.ts) has the test that goes red
  without the lock, and why the first two versions of it did not.
- **One editor**, [`TagEditor.tsx`](../../src/web/TagEditor.tsx): a type-or-select combobox over the
  tags the reader already uses (`GET /api/library/tags`, fetched on first focus). On a card or table
  row it opens from a small Tag button beside the chips
  ([`ShelfTags.tsx`](../../src/web/ShelfTags.tsx)) — not in the action row, whose touch machinery a
  sixth button would have to join; on Metadata it sits under the title. No optimistic update: the
  chips are the server's last answer.
- **A Tags row above Topics** ([`ShelfTagFilter.tsx`](../../src/web/ShelfTagFilter.tsx)), built on the
  client from the entries' own tags and narrowing by the Topics row's rules — AND across every chip in
  both rows, one count — [shelf-terms.md § Your own tags, in the row above](shelf-terms.md#your-own-tags-in-the-row-above).
- **A command, and a button chat can offer**, since 2026-10-03: *tag as X*, *add a tag of X*,
  *untag X* in the command bar give *Add the tag “x”* / *Remove the tag “x”*, showing the tag as
  `normaliseTag` will store it; a tag it refuses is still a row, whose Enter says why
  ([reading-view-overview.md § The command bar](reading-view-overview.md#the-command-bar)). The
  bar edits through a **tags controller on its shelf row** (`ShelfRow.tags`,
  [`CommandBar.tsx`](../../src/web/CommandBar.tsx)), not through `editArticleTags` directly: on
  Metadata that controller is the `TagEditor`'s own save, so the editor on screen follows, and the
  two admit one write at a time ([`Metadata.tsx`](../../src/web/Metadata.tsx) § `saveTags`). Chat's
  button is the same proposal —
  [chat-tools.md § Command buttons](chat-tools.md#command-buttons-chat-proposes-the-reader-presses).

### The tooltip

*The cards view's.* The table has a card of its own, on each title, built differently —
[§ The table's row card](#the-tables-row-card-whole-titles-and-columns-you-can-hide).

Hovering the date line gives everything the card has no room for: when it was added, where from, how
often you have opened it, how many questions you have asked, which optional stages have produced
something, and the size in words, blocks, parts and sections.

**What it deliberately does not say.** Chat threads and saved searches are per-article reader state,
and now live in Postgres like everything else — `chat_threads` via
[`src/store/pg-chat.ts`](../../src/store/pg-chat.ts), `search_runs` via
[`src/store/pg-searches.ts`](../../src/store/pg-searches.ts). The tooltip still doesn't show a count
for either; nobody has wired that read into it.

## Finding an article, and finding a passage in one

One box **directly above the list**, with **two matchers behind it** — which is the same shape the
in-article search already has ([search.md](search.md)), deliberately rather than coincidentally.

Greg: *"Move the search bar so it's
just above the list of articles."* The order the page renders in is now **add box and its jobs →
errors and Undo → search → `ShelfControls` → the "n of m" count → the list**
([`Library.tsx`](../../src/web/Library.tsx)).

**The add box has the focus when the shelf arrives, not the search box:**

> By default, put the focus in the add box, not the search box.
>
> — Greg, 2026-10-26, `spya-nmx5ga`

Decided once, on mount, and not when the primary pointer is a finger (the on-screen keyboard would
cover the shelf), when the page arrived with a non-empty `?q=` (then nothing is focused), when
something else already has the focus, or when the box is not on screen (Back can mount the shelf
scrolled). `takesFocusOnArrival` in `AddArticle.tsx` has the reasons;
[261027a](../plans/261027a-the-shelf-focuses-the-add-box-on-arrival.md) has the history and cost.

**It must not look like the add box above it**, since 2026-10-11:

> In the logged in homepage, we have two text input boxes near the top, one for adding a URL and one
> for searching the shelf. Users keep confusing them
>
> — Greg, 2026-10-11, SPIDERYARN-READING2-HD (`spya-zh5f23`)

So the two are different shapes: the add box is the wider card on the left (`max-w-2xl`), with a
heading in the foreground colour and a link icon at the start of its field; the search box is
narrower and on the right, with its magnifier, and keeps a step on the left even on a phone. A link
pasted into the search box is offered to the add box —
*That's a link. Add it to your shelf?* — through the same `/add/<url>` as Add, on a press only.
`linkToAdd` in `Library.tsx` is the rule: what `slugFromUrl` accepts, one token, with a scheme or a
path, so `nature.com` stays a search.
[261011l](../plans/261011l-shelf-add-box-and-search-box-look-like-different-things.md).

**One cross clears it, and so does Escape.**

> Little cross button to clear the search on the logged in homepage shelf.
>
> — Greg, 2026-10-04, SPIDERYARN-READING2-C7 (`spya-wzmvva`)

It is now the house cross (`styles/close.css` § `.close-x`) with the
browser's hidden (`.own-clear`), and pressing it puts the cursor back in the box unless a finger or
pen pressed it. Plan
[261004f](../plans/261004f-shelf-search-clear-cross-that-can-be-seen.md).

1. **The cards, filtered in the browser.** Case- and accent-folded substring match over `title`,
   `byline`, `siteName` and `gist` — exactly the four fields a card renders, because matching
   something invisible looks like a bug from the outside. Free, instant, no request.
2. **The passages, from the server.** `GET /api/library/search?q=…`, debounced, returning
   `LibraryHit[]`. A result deep-links to `/read/<slug>?at=<blockId>&find=<query>&match=words`, so
   the in-article search lights the same words up when you land — reusing the existing vocabulary
   rather than inventing a third one is what makes that handoff work. `match=words` is said out loud
   rather than left to the default, because on 2026-08-26 that default became `meaning`
   ([search.md § the URL](search.md#match-defaults-to-meaning-and-used-to-default-to-words)); this is
   the one link in the app that produces a bare `?find=`, so it is the one that had to say so.

**The passages obey Unread, the topics and the tags, and not the box a second time.** The allowed
articles are `narrowShelf` with an empty query (`passagesIn` in `Library.tsx`), not the cards on
screen: the cards have the box's match on title, author and blurb applied, and taking them would
hide the passage of an article whose body matches and whose card does not. The
narrowing is in the browser, after the server's cap, so the lines under the list count what was left
out (*"3 more passages are in articles that do not match everything chosen above"*) and never say
that nothing matches. While the archived listing is loading or unavailable, those lines say only
that passages found are not shown: missing shelf details establish neither reading history nor
filter membership. `tests/shelf-passages-obey-the-filters.test.tsx`; plan
[261007a K3](../plans/261007a-ui-sweep-k3-shelf-filter-and-false-copy.md).

| Store | How |
|---|---|
| `postgres` | a generated `tsvector` column on `revision_blocks`, GIN index, `websearch_to_tsquery` to parse, `ts_rank_cd` to sort — [`src/store/pg-shelf.ts`](../../src/store/pg-shelf.ts) |

Until 2026-09-05 there was a second implementation, a filesystem scan of every `blocks.json` in
`src/library-search.ts`'s `searchLibrary`, deleted along with the rest of the filesystem store. It is
worth keeping why the two were never a matched pair, because the first version of this paragraph got
it wrong: it said they agreed on the *set* of block ids for a single-word query. They did not —
Postgres matches English lexemes, so `writes` found "writing" and "write-nots" while `the` found
nothing at all (a stop word); the filesystem scan matched substrings, so it found `the` inside
"theory" and missed every inflection. Single words were exactly the case the old claim called safe. A
cross-family review caught it, 2026-08-26. Postgres is now the only implementation, so there is
nothing left to diverge from.

**`excludeSlug` is not a matching rule.** It is a promise that a named article is absent from the
results, kept inside the query, before the cap. Nothing on this page uses it — the shelf's box
searches everything — but chat's `search_library` does, to leave out the article the reader has open,
and it had to become a store argument rather than a filter over the results for a reason worth
knowing about before you write the next one of these. Filtering afterwards means the cap is spent
first, so one loud article can empty the list and the caller reports finding nothing. The whole story
is in
[chat-tools.md § The reader's own article ate its own search results](chat-tools.md#the-readers-own-article-ate-its-own-search-results);
the contract is `LibrarySearchOptions` in [`src/store/contracts.ts`](../../src/store/contracts.ts).

The hit carries **the whole paragraph**, not a snippet, and the client cuts it. Trimming on the
server would mean reconciling two flavours of highlighting — Postgres knows which *stems* matched,
not which characters, so it would either return the whole thing anyway or call `ts_headline` and hand
back a second flavour to reconcile with the client's own. One highlighter.

What was considered and deferred, with the research behind it in
[260826e-postgres-search.md](../research/260826e-postgres-search.md): **BM25** (`pg_search`/ParadeDB is not available
on Supabase at all, hosted or local — what you actually get is `ts_rank`), **`pg_trgm`** for
typo-tolerant titles (available, useful, but matcher one already handles titles in the browser), and
**pgvector + embeddings** for meaning-based search — `vector 0.8.2` is available locally but not
enabled, Anthropic has no embeddings API so it means a second vendor, and Greg deferred it
explicitly.

### Topics, and the archive in the same search

Since 2026-09-28 a **Topics** row sits between `ShelfControls` and the "n of m" line: chips picked by
a program from the articles' own words, which narrow the shelf in both views. With the **Include archived**
chip on (`?archived=1`), the archived articles are in the same list and narrowed by the same search,
Unread and topics. A topic with nothing left to show is not drawn unless chosen. All of it is in
[shelf-terms.md](shelf-terms.md).

## Sorting the shelf

> Make the set of docs on the homepage nicely sortable (e.g. by when added, when last opened, how
> many words, how many actions/interactions performed) … Maybe it's misleading to call this tabular,
> because I kind of like the rich cards that we have right now, so look for a best of all worlds.
>
> — Greg, 2026-08-26

The answer to the last sentence is one line, and it is the whole design:

**One sort state, two renderers.**

Seven chips above the shelf — **Last opened**, **Added**, **Published**, **Title**, **Length**,
**Times opened**, **Questions** — plus an **Unread** filter and a **cards / table** toggle. The chips drive both views
identically, so switching between them keeps your place in the order: there is only one order.
Clicking the key you are already on reverses it; clicking a key you are not on starts at *that key's*
natural end, so going from "newest first" to Title gives you A-to-Z rather than Z-to-A;
**shift-clicking adds a second key**, so you can ask for the longest article of each author. All of
it is in the URL — [url-state.md § The library's own five](url-state.md#the-librarys-own-five).

Dates are **relative** — "opened yesterday", "added 3 days ago" — up to about a month, after which
they hand back to a real date, because nobody counts in days at that range. The exact timestamp is
always one hover away in [the details tooltip](#the-tooltip). The clock is re-read once a minute so
a shelf left open does not quietly go stale — [`relative-time.ts`](../../src/web/relative-time.ts)
and [`useNow.ts`](../../src/web/useNow.ts).

**Published is the exception: it is a day, not an instant, and it is printed as the date.**

> In the logged in homepage, enable sorting the Shelf by publication date where available. And I
> guess if it's not available, use your judgment about what's best to do. Keep things simple.
>
> — Greg, 2026-10-03 (report `spya-t3es7k`)

It is the publisher's own string (`Meta.publishedAt`), where only the calendar day in the
publisher's frame means anything, so the order and the printed date both come from its first ten
characters — [`calendarDay`](../../src/web/relative-time.ts) says what goes wrong otherwise. And
"published 3 days ago" would be a fact about the reader's week rather than about the piece.

**An article with no publication date sorts last, both ways**, like any missing value
([§ Three rules a browser cannot check](#three-rules-a-browser-cannot-check)). That group is large:
a PDF, or a paper added with only its metadata, has a date only if it was imported on or after
2026-10-04 and a registry confirmed its DOI and states a whole day or a year
([content-extraction.md](content-extraction.md#the-journal-and-the-publication-day-from-a-registry)).
A web page has one only if its publisher states it
and it was extracted on or after 2026-08-31; that includes a DOI URL that resolves to a web page.
Falling back to the Added date was passed
over, because a 1990 paper fetched yesterday would then lead "newest first"
([261003m](../plans/261003m-shelf-sorts-by-publication-date.md)).

**A paper dated only to a year sorts among the dated ones**, since 2026-10-04. Where the registry
states a year and no whole day, the article has `publishedYear` instead of `publishedAt`, and the
chip, the column, the row card and the card's note all read the pair through one function,
[`publishedOf`](../../src/web/relative-time.ts). It prints the year alone, `2011`, and sorts at the
start of that year: beside the pieces dated in 2011, and level with one dated 1 January 2011. That
start-of-year number is a sort key only, never stored and never printed as a day. Leaving such
papers with the undated ones was passed over, because most older print papers would then sit
outside the sort built for them
([261004h](../plans/261004h-year-only-publication-dates-journal-and-date-for-visitors-and-the-registry-backfill.md)).

The two views are not a real one and a decoration. **The card is a decision aid** — what the piece
says, how long it will take — and keeps the blurb. **The table is a comparison** — how this article
stands against the rest of the shelf — and gives the blurb up for six columns you can run your eye
down. Neither is a fallback for the other.

**The toggle is a radio group**, not two toggle buttons, and each half carries a card rather than a
`title` — both since 2026-09-06
([260906g](../plans/260906g-the-shelf-table-is-ugly-because-the-reading-view-s-css-leaks-into-it.md)).
Exactly one view is always chosen, which is what the APG's radio pattern is for and what
`aria-pressed` cannot say; tabs would be wrong too, because these two paint *one* list rather than
switching between panels of content. Radix's `RadioGroup` brings the roving tabindex and the arrow
keys — note that it moves focus in a `setTimeout` and the focus is what selects, so a synchronous
test of the arrow keys sees nothing and reads exactly like a control that has none.

### The table's row card, whole titles, and columns you can hide

> Oh, and while we're at it, can we improve the Table view on the home page (perhaps delegate to a
> separate agent):
> - Include a rich tooltip for each row that shows a bunch of extra stuff about the article. see
>   @docs/project/tooltips.md
> - Perhaps always show the full article title on each row? Or at least leave a bit more space - the
>   titles are too truncated
> - Maybe I can right-click a column to hide it? but then I'd need a way to reveal it again. Or maybe
>   they always all re-show on re-opening the table?
>
> — Greg, 2026-09-28

The choices and the alternatives passed over are recorded in
[260928a](../plans/260928a-shelf-table-view-row-card-full-titles-hide-columns.md).

**Titles wrap, whole, and so does the byline line under them.** Wrapping rather than a wider
column, because a wider column only moves the cut; a clamp still cuts the titles this change is for.

**Pointing at a title — or tabbing to it — opens a card, and the card is defined by subtraction**,
the rule [Structure's card](tooltips.md#structures-card-which-is-defined-by-subtraction) set: it
carries only what the current row is not showing. [`rowCardFacts`](../../src/web/library-columns.tsx)
is the source of truth for those facts, including values whose columns are hidden. The Added cell's
old `Details` card stays on the cards view; in the table it repeated the row. The title remains the
one-tap route into the article on touch rather than becoming a reveal-then-commit control.

**Published is a chip always and a column only if asked for.** It starts hidden, and the Columns
count reads 1 on a table nobody has touched, which is how a reader learns it is there. The table was
already as wide as the page at 1440px; a sixth data column made it 78px wider and pushed Actions
out of sight. While it is hidden the row card carries the date, and a table sorted by Published
keeps its order and its chip. A reader who shows it is remembered under a second key, because a
list of hidden ids cannot say "shown" and a list saved before the column existed must not read as
"show it" — [`shelf-hidden-columns.ts`](../../src/web/shelf-hidden-columns.ts).

**The six data columns can be hidden; Article and Actions cannot.** The title is the row's identity
and route into the article, while Actions are controls rather than a value a card can preserve.
[`libraryColumns`](../../src/web/library-columns.tsx) owns that distinction. The **Columns** menu is
the discoverable keyboard-and-touch route; a header's right-click or long-press menu is the shortcut.
The shortcut opens a one-item menu rather than hiding instantly, and returns focus to a surviving
header after the chosen one disappears.

A hidden column's value remains available in the row card, and hiding the active sort column leaves
the sort and its chip alone. The choice is **remembered in this browser**, rather than re-shown on
every visit or put in the URL: it is a preference about this screen, not a view worth sending to
someone. The count on Columns keeps that preference discoverable. The guarded persistence and its
handling of malformed or obsolete values live in
[`shelf-hidden-columns.ts`](../../src/web/shelf-hidden-columns.ts).

Hiding is **opt-in** in [`DataTable`](../../src/web/lib/DataTable.tsx): a page that passes no
visibility state — `/admin`'s — gets no menus at all.

### Both views show a first few, and then ask

> the table should by default only show the top 50? or so Articles, with a button at the bottom to
> show all. Eventually we might consider paging, but probably that's overkill for now
>
> — Greg, 2026-09-06

So: fifty rows and a **"Show all 213 articles"** button, the count in the label rather than in a
caption — the page already prints one count when the search or the Unread chip is narrowing, and two
counts meaning different things is worse than either. The cap lives in
[`Library.tsx`](../../src/web/Library.tsx), sliced after both `sinkLast` passes, **not** in
`DataTable` — the cap is caller policy, and `DataTable`'s other consumer is `/admin`'s list of
accounts, which cannot use a label about articles. `expanded` is component state on the page rather
than in the table, so switching to cards and back does not quietly reset it.

**The cards view is capped too, at twenty rather than fifty.** The cap is a page-height budget, not
a row count: a card carries a title, a byline, a blurb and five buttons, so fifty of them is a page
five times longer than the fifty rows the cap exists to prevent. `SHELF_ROW_CAP` is therefore keyed
by view rather than being one number. Nothing on screen says either number — the button prints the
*total* — so switching views never changes a count; all a reader sees is that a shelf of thirty
articles offers the button in cards and not in the table. One `expanded` flag covers both views,
because they are the same list painted twice ([url-state.md](url-state.md)) and a per-view flag
would quietly make the view switch a filter as well. The fifty is Greg's; the twenty is Fable's,
2026-09-06, and is the one to move first.

Not pagination and not infinite scroll: NN/g's framing is that infinite scroll suits homogeneous
feeds with no particular goal, and hurts anything you need to *find or return to*. A shelf is the
second kind.

### The shelf's resting state

**Last opened, most recent first** — since 2026-08-27, on Greg's instruction. It was **Added**,
which is what a list of things that *arrived* wants; a shelf is not an inbox. What you are most
likely to want off it is the piece you were half-way through an hour ago, and under Added that sat
wherever it happened to have been fetched — for anything imported in a batch, nowhere near the top.

The chip row leads with whatever the default is, so Last opened is now leftmost. Both live in `DEFAULT_BY` and `CHIP_ORDER` in
[`library-columns.tsx`](../../src/web/library-columns.tsx), and the default writes **no parameters
at all** into the URL, so a bare `/` and `?by=opened` are the same shelf.

**An article you have never opened goes to the bottom**, in either direction. That is `sinkLast` in
[`Library.tsx`](../../src/web/Library.tsx) rather than a property of the comparator — a missing date
is not a small one, and ascending by Last opened must not fill the top of the shelf with everything
you have never read, which is a real thing to want and is what the Unread filter is for. It sounds
like it buries every new arrival and does not: adding an article takes you straight into it
([`AddPage.tsx`](../../src/web/AddPage.tsx) navigates to the reading view when the job finishes), so
by the time you next look at the shelf it has been opened.

It is a **single** key, not `opened` then `added`. The compound version orders the never-opened
block at the foot better and lights *two* chips on a shelf nobody has clicked, which reads as a sort
somebody else left behind.

Two of the keys are Greg's "actions/interactions performed", and they are the only two we can
honestly count: opens and questions are the only reader interactions stored as numbers. Chat threads
and saved searches are deliberately not counted, for the same reason [the tooltip](#the-tooltip)
won't say them.

### The card says what it is sorted by

This is the "best of all worlds" half, and it is the bit a table library would not have given us. A
card sorted by something it does not show is a list in an order the reader cannot check — *why is
this one at the top?* has to be answerable from the card. So the date on the right of the meta line
becomes the sort key's own value: **Last opened** makes it "opened 25 Aug", **Questions** makes it
"3 questions". **Added** and **Length** change nothing, because the card already carries both.

That is `CARD_NOTES` in [`library-columns.tsx`](../../src/web/library-columns.tsx), and it is the
clearest reason a headless table was the right kind of library: TanStack owns the ordering and has
no opinion at all about how a row is drawn, so this feature survived the switch untouched. A
batteries-included grid would have made it a fight.

### The card says when the piece was published

On the line under the title, after the author and the site: `Rich Sutton · incompleteideas.net ·
13 Mar 2019 · ~6 min · 21 blocks`. Greg, 2026-10-04 (report `spya-cqjhbn`):

> Show the publication date in the logged-in homepage Shelf

It is printed by
[`publishedOf`](../../src/web/relative-time.ts), the same reader the sort and the Metadata page use,
so a paper dated only to a year says `2017` and a piece with no date says nothing. **Bare, with no
"published" in front**: beside the author and the site a date reads as the piece's own, and the
times that belong to the reader (added, opened) are on the bottom row. While the shelf is sorted by
Published the note on the bottom row says the date as well; that repeat is known and left
([261005e](../plans/261005e-an-end-of-article-mark-and-the-publication-date-on-the-shelf-card.md)).
The Table view is unchanged: its Published column still starts hidden.

**Each `·` belongs to the fact before it.** On a phone the line wraps, and it wraps between facts.
The dot is drawn after each fact but the last, so the upper line ends with a dot and the lower one
starts with a fact. The cards on `/read/public` do the same.

### Three rules a browser cannot check

The sort moved from the server into the client, and three things came with it that look right on
screen and are wrong. All three are now **configuration** rather than code, which is exactly why
[`tests/library-sorting.test.ts`](../../tests/library-sorting.test.ts) builds a real table and
asserts the order that comes out of it: a test that re-implemented the comparator would go on
passing while the config that actually runs was wrong.

- **The fixture stays at the foot of every sort, both directions.** The server has always kept it
  there. Sort by Length in the browser without carrying that rule over and a committed demo excerpt
  sits above the reader's own library. Done with `sinkLast` rather than TanStack's row pinning,
  because pinning is a *feature* — something a reader turns on for a row they care about — and
  spending its state on a rule about our data would leave it occupied the day anybody wants the
  real thing.
- **A missing value sorts last in *both* directions** — that one comparison is deliberately *not*
  multiplied by the direction. Ascending by "last opened" would otherwise fill the top of the shelf
  with everything you have never opened. That is a useful thing to want, and it is what the Unread
  chip is for; smuggling it into the low end of a sort makes it unavailable in the other direction
  and unexplained in both.
- **Every comparison ends in a total order.** TanStack's last-resort tiebreak is `rowA.index` —
  literally the order the data arrived in — so the array is sorted by slug before the table sees it.
  Done at the door rather than inside a `sortingFn`, because a tiebreak inside one gets multiplied
  by the descending inversion and would reverse with the arrow, which is not what a tiebreak is.

Two smaller ones, same file, and both are now properties of the *accessors*: an **unparseable** date
must come back as `undefined` rather than `NaN` (`sortUndefined` triggers on `=== undefined` and
nothing else, and `NaN` compares false in both directions — a sort that does nothing at all), and
**`0` is a value, not absent**, so `opens: 0` sorts at the low end rather than being banished to the
bottom with the unknowns.

### TanStack Table, headless — and where it stops

Researched per [third-party-library-selection.md](../reusable/third-party-library-selection.md),
hand-rolled first, then switched on 2026-08-26 at Greg's call: *"because I think we'll also want this
kind of thing in other places"*. So the seam is built for reuse —
[`src/web/lib/DataTable.tsx`](../../src/web/lib/DataTable.tsx) and
[`table-sort.ts`](../../src/web/lib/table-sort.ts) know nothing about the library, and a page that
wants sortable rows defines columns and gets the chips and the table.

**v8, not v9.** v9 went stable in early August 2026 with a breaking API, shadcn has not migrated its
own examples, and there is essentially no training data for it — so models write v8 and it silently
does not work.

**Headless means it owns the rules and none of the markup**, which is the split that made it worth
adopting: every `<th>`, `<td>` and chip is still ours, so the card that says what it is sorted by
survived the move unchanged. Three of its options are decisions rather than defaults, and are set
in `useSortedTable`: `sortUndefined: "last"` (its own default flips with the arrow),
`enableSortingRemoval: false` ("unsorted" has no meaning here), and `enableMultiSort`.

**Two things it does not do, and both were found by a test.** Its last-resort tiebreak is *the order
the data arrived in*, so the data is sorted by slug before it is handed over. And its built-in
`"text"` sort compares code points — it puts "Étude" after "zebra" and "Part 10" before "Part 2" —
so the title column keeps an `Intl.Collator`. Both looked like straight swaps.

The full comparison, the honest cost, and what is still deliberately hand-written are in
[260826y-library-sorting.md](../plans/260826y-library-sorting.md).

## What a card says, and why

A card is a **decision aid**, not a summary. You are choosing what to read next, and what decides it
is what the piece says and how long it will take you.

```
┌──────────────────────────────────────────────┐
│ The Mythology Of Conscious AI                │
│ Anil Seth · Noema · 54 min · 139 blocks      │
│                                              │
│ Claims that AI is becoming conscious rest    │
│ on a mythology about intelligence, not on    │
│ evidence about experience.                   │
│ 📄 12,431 words        3 ⌾        25 Aug 2026│
└──────────────────────────────────────────────┘
```

The date at bottom-right is the one thing on the card that moves: it says whatever the shelf is
currently sorted by — see [§ The card says what it is sorted by](#the-card-says-what-it-is-sorted-by).

The blurb is **the tree root's `gist`** — one sentence about the whole article, from the same pass
that writes every other gist ([granularity-zoom.md](granularity-zoom.md)); the L0 column it used to
fill is gone, the sentence is not. That is this product's own idea turned on its own library, and it
costs nothing, because the sentence already exists.

Note what is deliberately *not* a fallback for it: **the first arc entry**. An arc sentence says
where the argument stands at the end of part one ([granularity-zoom.md § The arc](granularity-zoom.md#the-arc)),
so using it here would put a sentence about the opening where the reader expects a sentence about the
article — and it would look completely right. The fallbacks are `summary` and then Readability's
`excerpt`, both of which at least mean the whole thing; failing those, no blurb at all.

**Under the meta line, the topics the article is in**: up to four pills, or three and `+N`. They
are labels, and part of the card's link —
[shelf-terms.md § On each card and table row](shelf-terms.md#on-each-card-and-table-row). The table
has the same line under each title. While the shelf is expected to have topics, every card holds
that line's height, blank until its pills arrive and blank for an article in no topic, so the pills
landing does not move the shelf.

The reading time comes from [`src/reading-time.ts`](../../src/reading-time.ts), which exists so that
the card and the masthead cannot drift. They run on opposite sides of the wire, so nothing would ever
have told us the card said 47 minutes and the masthead 54 — see
[silent-success.md](../reusable/silent-success.md).

**It is body words at 238 a minute, adjusted for how hard the piece is when a model has rated
it.** 238 is the average for an adult reading English non-fiction silently (Brysbaert 2019); it was
a folk 230 until 2026-10-05. Greg asked whether the number takes difficulty into account
(`spya-jew7ds`), and chose a model's rating over a word-length formula, because the formula sees
long words and not hard ideas in plain ones, which was his example:

> yes, either difficult language and/or difficult ideas both slow down reading time.
>
> — Greg, 2026-10-05

- **The rating** is language 1 to 5, ideas 1 to 5, and one sentence saying why, from one cheap call
  at the end of the `blocks` step over a sample of about 3,000 words
  ([`src/reading-difficulty.ts`](../../src/reading-difficulty.ts), job `reading-difficulty`). It
  never fails an import: a piece it could not rate is left unrated.
- **The multiplier** is one small table per scale, multiplied, between 0.84 and 1.40, applied
  before rounding. The tables and the bounds live in `src/reading-time.ts` and nowhere else. They
  are provisional: argued from published studies of other readers, not measured on ours.
- **Stored** as five columns on the revision, with the model and the time, carried forward by any
  revision that does not split the blocks again. A visitor's page gets the two numbers and the
  sentence, so its minutes match the owner's.
- **An article imported before 2026-10-05 has no rating** and reads at the flat rate until a
  backfill is run, which is a write to production and not yet written.
- **The card behind the number says all of this** —
  [`ReadTimeCard.tsx`](../../src/web/ReadTimeCard.tsx), on the masthead's minutes and on
  Metadata's *Read time* tile: the words, 238 as the starting rate, the model's two ratings and its
  sentence, the range most adults fall in with the same adjustment, that it does not know who is
  reading, and the notes it left out. Unrated, it says so.

The numbers and the paid check of the call are in
[261005b](../investigations/261005b-reading-time-difficulty-multiplier-coefficients-and-where-the-rating-comes-from.md);
the plan is
[261005j](../plans/261005j-reading-time-knows-difficulty-a-model-rates-language-and-ideas-at-import.md),
the earlier research
[261005a](../research/261005a-reading-time-estimates-and-text-difficulty.md), and the card's first
version [261005c](../plans/261005c-reading-time-estimate-says-its-rate-its-range-and-what-it-does-not-know.md).
The spine's reading-time chart keeps its own 230 on purpose ([reading-time.md](reading-time.md)): it
is the unit of a brightness scale and also supplies the gutter card's estimate for a single block.

**A paper not yet read through is a card too** (plan 261001m, Greg: *"Each paper should be shown on
the shelf as normal, but indicate in the UI that it hasn't been AI-processed yet"*). It has no blocks
and no tree, so `listArticles` keeps it by its `processing` rather than dropping it as it drops any
other row with no tree: `LibraryEntry.processing` is `"minimal"`, its words, blocks, parts and
sections are 0, and it carries `abstract` and `doi` where a full card has a blurb. Every other row
says `"full"`; the field is optional only for rows a browser cached before it existed, all of them
full. How the server makes one is
[ingest-queue.md § A minimal upload, and Read this](ingest-queue.md#a-minimal-upload-and-read-this).

### The Shared badge

An article anyone can read without signing in wears a small globe and the word **Shared**, on the
meta line of the card and in the title cell of the table — one component,
[`SharedBadge`](../../src/web/ShelfEntry.tsx), because a marker added to one of the shelf's two
renderers looks finished from wherever you were standing. Hovering it gives the owner's own sentence
from the sharing card, `SHARING_ON` in [`src/messages.ts`](../../src/messages.ts).

**A private article gets nothing at all.** The shelf is almost entirely private, so a chip on every
card would be decoration, and it would cost the shared one the only thing it has. `LibraryEntry`
carries `visibility` only when it is `"public"` for the same reason — and because the filesystem
store, gone since 2026-09-05, had no visibility column to answer with at all ([database.md](database.md)).

**And a third marker, at the top of the article itself** —
[`SharingMark`](../../src/web/Masthead.tsx), since 2026-09-04. A globe or a **lock** beside the
title, with a tooltip, linking to that article's metadata page where the switch is. It breaks the
no-private-twin rule above on purpose: one mark on one article is not a chip on every card, and the
question an owner asks there — *would the link I am about to paste work?* — is asked exactly as
often about a private article. Answering it by absence would be indistinguishable from a mark that
had not loaded. It reads `Article.visibility`, which the Postgres store fills (the filesystem
store could not), and it draws **nothing** when nobody could say.
[260904b-sharing-mark-on-the-article-masthead.md](../plans/260904b-sharing-mark-on-the-article-masthead.md).

**A badge, not a filter.** There is deliberately no way to sort or narrow *this* shelf by it until
there is enough shared material for it to be worth anything — Greg's decision on
[260902j-public-read-only-access-audit-and-improvements.md](../plans/260902j-public-read-only-access-audit-and-improvements.md).
The visitor's side of the same fact is `ViewOnlyChip` in
[`src/web/PublicChrome.tsx`](../../src/web/PublicChrome.tsx), and it says something else: *you may
not change this*, where this says *anyone can read this without signing in*.

**And that decision still stands next to a page that does exactly what it says there is no way to
do**, which reads as a contradiction and is not — **they are two different shelves**, and this is
the paragraph that says so rather than leaving the next reader to work it out.
[public-shelf.md](public-shelf.md) is `/read/public`, and it lists *what anybody has shared*, to
anybody, signed in or not — Greg, 2026-09-04: *"create a `/read/public/` page that lists
Public-readable pages … to showcase what Spideryarn is capable of."* This shelf is *your articles*,
nearly all of them private, and narrowing it to the shared few would be a control that answers a
question its owner already knows the answer to. Nothing about the owner's shelf changed when that
page arrived: no filter, no sort, no chip on a private card. The two lists share no query, no DTO
and no card component, and none of the public ones is a widened `LibraryEntry` — there is no
`opens`, `lastOpenedAt`, `comments`, `titleOverridden`, `archivedAt` or `purpose` on the wire,
because every one of those is a fact about a *person's* relationship with a document rather than
about the document.

**What did change is the promise, and it is a promise this page makes.** Sharing used to mean
*reachable by anyone with the link*; since the listing shipped it also means *listed publicly*, so
the badge above, its hover sentence and the masthead's mark all say the wider thing —
`SHARING_ON` in [`src/messages.ts`](../../src/messages.ts) is the one string the three are built
from. The decision to widen it retroactively rather than grandfather anything is
[260904b-pricing-page-and-public-showcase.md](../plans/260904b-pricing-page-and-public-showcase.md)
§ 1, and it rests on there being one account holder.

The name `public` is reserved as an article slug, because `/read/public` would otherwise be an
address two things claim: `isReservedSlug` in [`src/ingest.ts`](../../src/ingest.ts), refused at
`lockOrCreateArticle`, which is the one line that brings an article address into existence.

**Nobody is signed in, so the shelf has three ceilings rather than one.** 200 rows, a `left()` cap on
every text column it returns (`PUBLIC_CARD_CHARS`) because nothing bounds a title or an `<h1>` and a
fetched document may be 50 MB, and a partial index on `(public_at desc nulls last, slug) where
visibility = 'public'` so the row cap bounds the database's work and not only the reply. All three
came out of GPT Sol's review of the built code, 2026-09-04; the argument for each is in
[`src/store/public-library.ts`](../../src/store/public-library.ts) and
[security-map.md](security-map.md#and-since-2026-09-04-there-is-a-second-ownerless-query-which-enumerates).

### How much of it you have read

Greg, asked whether each card should show the masthead's how-much-read pie
([q-y78eth](../user-feedback/questions/q-y78eth.md)), 2026-10-25:

> 1A

So **every card shows the same pie as the top of the article**, right after "~N min", and the table
shows it in the title cell after the minutes: a quarter for started, half, three quarters for most,
a full disc for finished, nothing under 5%. It is `ReadSoFarMark`, with the masthead's words and
card, and the bands are `readBand` in [`read-filter.ts`](../../src/web/read-filter.ts); nothing about
it is restated for the shelf. The masthead's side, and why finished starts at 80%, is
[reading-time.md](reading-time.md) and plan
[261025j](../plans/261025j-how-much-of-the-article-you-have-read-at-the-top.md); the shelf's is plan
[261025l](../plans/261025l-shelf-cards-show-the-how-much-read-pie.md).

**Worked out on the server, in one statement for the page.** `LibraryEntry.readBand`, sent only by
the owner's browser shelf (the public shelf is another query and another DTO), absent for no pie.
The public health check, MCP's smaller library response and an administrator viewing as the reader
all skip the progress statement as well as the field (`ListOptions.readBands`).
The share's denominator, which blocks count once folded front and back matter is left out, needs
every block's text to work out, so it is **cached per article** in `read_so_far_words` and the
shelf reads the cache beside the seconds
([`src/store/read-so-far-basis.ts`](../../src/store/read-so-far-basis.ts)).

**Three rules keep the shelf's pie the masthead's:**

- **The cache has a basis**, a hash of every input the fold reads (revision, matter, title, byline,
  authors, rename, slug) and of the rules (`READ_SO_FAR_RECIPE`, the sanitiser, the matter
  versions a read accepts). A row whose basis is not the current one is ignored, so **a stale cache
  is a missing pie, never a wrong one**. Changing the fold rules means bumping the recipe;
  `tests/read-so-far-basis.test.ts` fails until you look.
- **Only the reading-time flush writes it**, through the owner's own `loadArticle`, and only when
  the basis moved (`refreshShelfWords` in
  [`src/store/pg-reading-time.ts`](../../src/store/pg-reading-time.ts)). Never the shelf's GET,
  which the unauthenticated health check also calls. Articles read before 2026-10-25 get theirs from
  `scripts/read-so-far-backfill.ts`, or from the next minute of reading.
- **A kept shelf never draws one.** The copy painted before the server answers, and the only copy
  offline, has the band stripped when it is saved (`withoutReadBands` in
  [`cached-shelf.ts`](../../src/web/lib/cached-shelf.ts)); the read boundary strips one from legacy
  copies saved before that rule existed. A pie from yesterday's answer would lie.

The shelf's pie therefore lags the masthead's by up to a minute of reading, the flush's interval,
plus a shelf load.

### A paper not read through yet

> Each paper should be shown on the shelf as normal, but indicate in the UI that it hasn't been
> AI-processed yet.
>
> — Greg, 2026-10-01

A file added in a batch has only its title, authors, abstract and DOI read
([ingest-queue.md § Many at once](ingest-queue.md#many-at-once)), and its `LibraryEntry` says
`processing: "minimal"`, with `abstract` and `doi` beside it and every count at 0. It is an ordinary
card, with four differences, all in [`ShelfCard`](../../src/web/ShelfEntry.tsx):

- **The marker.** *Not AI-processed yet*, in `ArchivedMark`'s shape (`NotProcessedBadge`), on the
  meta line of the card and in the title cell of the table.
- **No numbers it does not have.** The meta line keeps the byline and drops length and blocks; the
  word count goes; the table's Words cell is a dash and sorts last.
- **The abstract, behind a closed `<details>`**, because forty open abstracts would be a wall.
- ***Read this*, with its cost beside it** — *Uses 0.99 of an article from your allowance*
  ([billing.md § A minimal paper costs a hundredth](billing.md#a-minimal-paper-costs-a-hundredth)).
  It is `ReadThisButton` ([`ReadThis.tsx`](../../src/web/ReadThis.tsx)), handed to the card by
  `Library` as a slot, because `ShelfEntry.tsx` is shared with the lazy `/admin` and `/design`
  routes and the button brings the job engine behind it (`tests/eager-client-graph.test.ts`). It
  reads the job engine, so a press here and one on the paper's own page are the same job, and the
  card shows it running. The table has no button: a row opens the paper's page, which has one.

**Rebuild is not drawn** on a minimal card, in the row or in the "⋯" menu. That breaks *five
buttons, always five* (§ When a button cannot do its job) on purpose: there is nothing built to
rebuild, the server refuses it, and *Read this* is the action. Edit, Open, Copy and Archive stay.

**Opening it is free.** The card's link goes to the reading address as usual, where the owned route
answers `409 not-processed` and the page draws the paper — title, authors, abstract, DOI as a
`doi.org` link when it has the DOI shape, *Open the PDF* for a PDF, and *Read this*
([`UnreadPaperPage.tsx`](../../src/web/article/UnreadPaperPage.tsx)). Nothing starts by itself: the
plan's answer 6, so a reader skimming twenty titles spends nothing. When a *Read this* job on that
paper ends `done`, the page loads the article in place. `tests/minimal-paper-ui.test.tsx` holds the
card and the page.

### Where the numbers on it come from, and why nobody derives them twice

Every number on the card — words, minutes, blocks, parts, sections — and the blurb are produced by
one function, [`deriveLibraryScalars`](../../src/library-scalars.ts), which runs at **publish**,
inside the transaction that writes the blocks and the tree, writing the five columns the shelf then
reads.

`describeArticle` in [`src/library-scalars.ts`](../../src/library-scalars.ts) *receives* those five
and assembles the card. It used to derive them itself, which made it a second implementation — and
the two had **already diverged once**, over the `excerpt` rung of the blurb's fallback, found in
review rather than by a test.

What deriving per request cost is in
[260828c § History moved from library.md](../plans/260828c-library-read-latency.md#history-moved-from-librarymd-2026-10-07).

`has.glossary` was `row.revision.glossary != null` on a JSONB
document the query had dragged across the wire; it is now `is not null`, evaluated in Postgres, and
the document stays on the server. So does the tree, which is 37 KB on one article and was read to
count two kinds of node.

The safety of reading columns instead of artefacts rests on one invariant, and it is **not** that a
published revision is immutable — a revision can be updated in place when the text has not changed.
It is that every writer sets the five columns in the same transaction as the blocks and tree they
describe. If a third writer ever touches `tree` or `revision_blocks` without recomputing them, the
shelf starts printing last week's numbers with nothing to say so. The importer used to be the second
writer and `tests/store-import-convergence.test.ts` pinned its half; both went on 2026-09-01
([260831b-finish-the-database-move.md](../plans/260831b-finish-the-database-move.md) § Stage 3), so
the pipeline is now the only writer and `deriveLibraryScalars`
([`src/store/pg-revisions.ts`](../../src/store/pg-revisions.ts)) is the one place that sets them. The
whole thing is written up in
[260828c-library-read-latency.md](../plans/260828c-library-read-latency.md).

### The title fallback exists in four places, and that is on purpose

When no column holds a title, the card and the masthead show the article's own first `<h1>`, and the
slug is the last resort. [`headingTitleOf`](../../src/library-scalars.ts) is the rule, and three
callers share it. The fourth is a correlated subquery inside `listArticlesQuery`
([`src/store/pg.ts`](../../src/store/pg.ts)), because the shelf asks Postgres for **one row** rather
than reading every block to find it. The SQL and the TypeScript are pinned against each other in
[`tests/store-shelf-reads.test.ts`](../../tests/store-shelf-reads.test.ts), over the real corpus and
over a fixture with two headings deliberately stored out of order — without which, dropping
`order by ordinal` changes nothing and the test stays green.

## Adding an article: the box submits now

Paste a URL, press Add, and the five stages tick over while you watch. The article appears on the
shelf the moment the last one finishes — no reload, and no "it'll show up eventually".

**Since 2026-08-26 the watching happens somewhere else.** Add navigates to `/add/<the URL>`, which
queues the job and shows the same progress card this page does, then takes you to the article. Greg
asked for that address so an article could be handed to us from a bookmarklet or a shortcut, and
pointing the button at it means there is one thing that starts an ingest rather than two —
[ingest-queue.md § The add page](ingest-queue.md#the-add-page). The progress list below the box
stays, and its job is now the one it always covered: showing you the runs *this* page did not start,
from another tab, from an article page, or from the CLI.

The stub this box replaced on 2026-08-25 is in
[261007g-library-history.md § Adding an article](../plans/261007g-library-history.md#adding-an-article-the-box-submits-now).

The queue, the choice of p-queue over the Redis- and Postgres-backed alternatives, what
"idempotent" does and does not mean yet, and why it polls rather than streaming, are all in
**[ingest-queue.md](ingest-queue.md)**.

Two things stayed the same and are worth repeating here. The slug is derived with **the same
function the extractor uses** — [`src/ingest.ts`](../../src/ingest.ts) — so the name on screen is
the name you get, rather than approximately the name you get. (That function grew a normalising
step on 2026-08-26, so the box now accepts `example.com/an-essay` and adding an article you already
have lands you back on it instead of shelving a second copy —
[ingest-queue.md § Two URLs, one article](ingest-queue.md#two-urls-one-article).) And the box is still honest about
failure: a stage that goes wrong stops the job, says which stage and why, and offers a Retry that
skips whatever already worked.

The stages are documented in
[setup-dev.md § The pipeline stages](setup-dev.md#the-pipeline-stages), which is where they belong,
and they still run by hand.

## The free-allowance box

> indicate somewhere on the logged-in Homepage for free users how many free articles used &
> remaining, plus default-collapsed section … If they don't have a voucher, don't mention vouchers
> at all
>
> — Greg, 2026-10-01

Under the add box, for a reader whose plan is `free` or `lapsed` and nobody else:
[`FreeAllowance.tsx`](../../src/web/FreeAllowance.tsx), the shelf's one `useBilling()`. One line —
`describePlan`'s headline, the same words `/profile` prints, and the server's `remaining` — then a
`<details>`, closed by default, saying the allowance is lifetime rather than monthly, that a public
article counts half, that reading is never limited, and where to subscribe (`/pricing`) and manage
(`/profile`). The rules behind the numbers are [billing.md § What a reader sees](billing.md#what-a-reader-sees);
the one this box must not break is that it never prints `limit − used`.

**Gifts appear only when the plan carries them**, and the server omits `gifts` when there are none:
then a gift icon sits by the count, the collapsed half lists each one (*20 articles, a gift, added 1
October 2026*), and for seven days after a claim a line says *A gift of 20 articles has been added to
your free allowance*. Dismissing it is remembered per gift in `localStorage`
(`spya.giftNotice.dismissed.<noticeKey>`), every access inside a `try`. Nothing is drawn until the
plan arrives, and nothing if the read fails — `/profile` is where a failed read is explained.
`tests/free-allowance-box.test.tsx` holds the four rules.

## `meta.json`, and the article's identity

The shelf needs a title, a byline, a source and a date, and until now nothing wrote them down —
`data/<slug>/` held blocks, a tree and an arc, and the reading view derived a title from the first
`<h1>`. So stage 2 produces this metadata on every run, which is where it was always meant to be
([architecture.md § Stage ownership](architecture.md#stage-ownership)). It was a file,
`data/<slug>/meta.json`, until 2026-09-05; it is columns on `article_revisions` now, and this is the
shape:

```json
{ "slug": "…", "title": "…", "byline": "…", "siteName": "…",
  "lang": "en", "url": "https://…", "fetchedAt": "2026-08-25T…", "excerpt": "…" }
```

Two details worth knowing, both in [`src/extract.ts`](../../src/extract.ts):

- **The slug is passed in, and used to be read off the output filename.** There is no filename to read one
  off any more: `runExtract` takes the slug, and the command line that could pass one went on
  2026-09-05.
- **It is rewritten every run**, because re-extracting is how you refresh a page and the fetch date
  should follow.

An article with no stored title still lists: the title falls back to the first `<h1>`
([`src/library-scalars.ts`](../../src/library-scalars.ts)), and the date is `fetched_at` with the article's `created_at`
as its fallback (`ADDED_AT` and `listArticles` in `src/store/pg.ts`). A missing byline or source just is not shown.
`npm run extract -- <slug> --force` re-runs the stage.

## Two readers, one article

Greg, 2026-10-06, on what should happen when two people import the same piece:

> They should both have their own copy with their own AI processing. … One of them has a public
> article and one of them has their own copy with their own processing. What about if they both get
> made public? Well, maybe then we have two versions of the same article public. I mean, it seems
> sort of wasteful and weird, but I couldn't see a better way of dealing with things because the two
> public articles might have slightly different AI processing, especially if, you know, one or both
> of these has had a profile.

That is what happens, and this section is the one place that says so.

- **Two rows, two addresses.** Each import is its own `articles` row with its own owner, and a slug
  is unique across everybody, so the two copies are `/read/why-trees-spya-k3m9qt` and
  `/read/why-trees-spya-x7p2ha`
  ([ingest-queue.md § Every slug carries a short id](ingest-queue.md#every-slug-carries-a-short-id-so-nothing-has-to-step-aside)).
- **"You already have this" looks only at your own shelf.** A second paste by the same reader
  comes back to their own article; it never finds somebody else's.
- **Everything a model wrote, and everything the reader did, belongs to one copy**: mode output,
  checkpoints, chat, comments, tags, reading time. So a profile shapes only its owner's copy.
- **What the two copies share has no owner and nothing of a reader in it**: the fetched file and
  the pictures, stored once under their hash, and public facts about outside pages (link previews,
  the bibliographic registry). Nothing deletes the stored bytes, so one reader deleting their
  article cannot break the other's pictures.
- **Sharing is a setting on your own copy.** One public and one private, or both public, are all
  fine. Both public means two cards on the public shelf with the same title and nothing to tell
  them apart; whether that should change is a question waiting for Greg
  ([261007f § Questions for Greg](../plans/261007f-two-readers-import-the-same-article-checked-end-to-end-and-the-edge-cases.md#questions-for-greg)).
- **Charging is per reader.** Each import is its own slot; sharing halves only the sharer's
  ([billing.md](billing.md)).
- **Pasting somebody's Spideryarn link into Add is refused**, with a sentence saying to open it or
  to paste the original address (`isOwnReadingPage`,
  [`src/own-reading-page.ts`](../../src/own-reading-page.ts)). Our reading page is an app, not the
  piece, so there was never anything there to import.
- **In Bibliography, a link to a work already here can go to a stranger's public copy rather than your
  own**, when theirs was matched by DOI or arXiv id and yours only by title
  ([bibliography.md](bibliography.md)). Between equally sure matches, yours wins.

The two-reader import, sharing, deletion, upload, billing, private-link and per-reader-state cases
run with two accounts against Postgres:
[`tests/two-readers-one-article-pg.test.ts`](../../tests/two-readers-one-article-pg.test.ts)
(import, sharing, deleting, uploads, a name from before short ids) and
[`tests/two-readers-one-article-billing-pg.test.ts`](../../tests/two-readers-one-article-billing-pg.test.ts)
(charging, the cheap bulk import and *Read this*, private links). Their owner-scoping guards for
article lookup, deletion, public resolution, usage, cheap-import duplicates, share links and AI
cost attribution were each watched going red when removed
([261007f § Progress](../plans/261007f-two-readers-import-the-same-article-checked-end-to-end-and-the-edge-cases.md#progress)).
The pasted-link refusal is pinned in `tests/own-reading-page.test.ts`; Bibliography ordering is pinned
in `tests/cited-in-spideryarn.test.ts`.

## When this becomes Postgres

What the filesystem store did, row by row against what replaced it, is in
[260825f § History moved from library.md](../plans/260825f-postgres-migration.md#history-moved-from-librarymd-2026-10-07).
See [database.md](database.md) for the store as a whole, and
[260825f-postgres-migration.md](../plans/260825f-postgres-migration.md) for the schema and the risks.

`src/store/pg.ts`, reached through `src/store/index.ts`, is the seam now; it is the only place that
knows articles are Postgres rows. Above it the client sees two types, both shaped as rows:

- `Article` — one article in full, `GET /api/article/:slug`
- `LibraryEntry` — one shelf record, `GET /api/library` ([`src/types.ts`](../../src/types.ts))

Every field of `LibraryEntry` is a scalar a column could hold. Nothing in it is a path, a directory
name that means something, or a nested artefact.

The one thing that must survive the move unchanged is **block ids** — they are the join key for
everything a reader has ever pointed at, and they are minted once and preserved. Read
[block-ids.md](block-ids.md) before designing any schema that stores them.

Two things that are *not* ready for a database and should not be dragged in with it: `blocks.json`
is a source artefact rather than a cache ([architecture.md § Storage](architecture.md#storage)), and
the derived tree is regenerated wholesale, so its node ids must never become foreign keys.

## Where the code is

| File | What it does |
|---|---|
| [`src/web/Library.tsx`](../../src/web/Library.tsx) | the homepage: the fetch, the URL state, and the four narrowings that turn a list of articles into the list on screen |
| [`src/web/library-columns.tsx`](../../src/web/library-columns.tsx) | **what the shelf can be sorted by**, and how each column is drawn — the whole of what this page tells the table |
| [`src/web/lib/DataTable.tsx`](../../src/web/lib/DataTable.tsx) | **reusable**: the chips, the dense table, and the three TanStack options that are decisions |
| [`src/web/lib/table-sort.ts`](../../src/web/lib/table-sort.ts) | **reusable**: sorting state ⇄ URL, the collator, and `sinkLast` |
| [`src/web/ShelfControls.tsx`](../../src/web/ShelfControls.tsx) | the controls that are the shelf's own: Unread, cards-or-table, and where Columns sits |
| [`src/web/shelf-hidden-columns.ts`](../../src/web/shelf-hidden-columns.ts) | which table columns this browser has hidden, and the guarded storage behind it |
| [`src/web/ShelfTerms.tsx`](../../src/web/ShelfTerms.tsx), [`src/web/ShelfRowTopics.tsx`](../../src/web/ShelfRowTopics.tsx), [`src/web/ShelfPhoneHint.tsx`](../../src/web/ShelfPhoneHint.tsx), [`src/web/shelf-narrow.ts`](../../src/web/shelf-narrow.ts), [`src/web/library-home-title.ts`](../../src/web/library-home-title.ts) | the topics row ([shelf-terms.md](shelf-terms.md)), the topics on a card, the phone hint, the narrow-window switch, and the homepage's tab title ([page-titles.md](page-titles.md)) |
| [`src/web/ShelfEntry.tsx`](../../src/web/ShelfEntry.tsx) | the card, the five buttons, rename-in-place, the details tooltip — shared by both views |
| [`src/web/TitleEditor.tsx`](../../src/web/TitleEditor.tsx) | **renaming, wherever the reader is** — the editor, the `PATCH`, and the heading-with-a-pencil the masthead and the metadata page both use |
| [`src/web/IconButton.tsx`](../../src/web/IconButton.tsx) | the 28px icon-only button every row of them agrees on |
| [`src/web/relative-time.ts`](../../src/web/relative-time.ts), [`src/web/useNow.ts`](../../src/web/useNow.ts) | "3 days ago", and the clock that keeps it true |
| [`src/web/AddArticle.tsx`](../../src/web/AddArticle.tsx), [`src/web/useJobs.ts`](../../src/web/useJobs.ts) | the add box and the progress list — [ingest-queue.md](ingest-queue.md) |
| [`src/web/FreeAllowance.tsx`](../../src/web/FreeAllowance.tsx) | the free-allowance box under the add box — [§ The free-allowance box](#the-free-allowance-box) |
| [`src/web/AddPage.tsx`](../../src/web/AddPage.tsx) | where Add takes you: `/add/<a whole URL>` — [ingest-queue.md § The add page](ingest-queue.md#the-add-page) |
| [`src/web/router.ts`](../../src/web/router.ts) | `/` vs `/read/<slug>`, and `navigate` |
| [`src/web/Link.tsx`](../../src/web/Link.tsx) | an `<a>` that routes in-page and still behaves like an `<a>` |
| [`src/ingest.ts`](../../src/ingest.ts) | `slugFromUrl`, `isSlug` — shared by the extractor, the add box and the server |
| [`src/store/pg.ts`](../../src/store/pg.ts) | `listArticlesQuery()`, bound to `listArticles()` in [`src/store/index.ts`](../../src/store/index.ts) — **the Postgres seam** |
| [`src/library-scalars.ts`](../../src/library-scalars.ts) | `describeArticle()`, and **the two derivations every reader shares**: the card's five numbers and blurb, and the `<h1>` a missing title falls back to |
| [`src/shelf.ts`](../../src/shelf.ts) | `MAX_TITLE_CHARS`, and `loadShelf` for fixtures — the writes moved to Postgres |
| [`src/store/pg-shelf.ts`](../../src/store/pg-shelf.ts) | archived, renamed, opened, and searching every article at once — all of it, in SQL |
| [`src/web/useShelf.ts`](../../src/web/useShelf.ts) | the shelf and its verbs, client side, including Undo — and **which of the saved copy and the live answer wins** |
| [`src/web/lib/cached-shelf.ts`](../../src/web/lib/cached-shelf.ts) | reading the saved shelf back, and refusing to draw a body an older deployment wrote |
| [`src/web/useLibrarySearch.ts`](../../src/web/useLibrarySearch.ts) | the debounced half of the box, and dropping late responses |
| [`src/web/library-hits.ts`](../../src/web/library-hits.ts) | **the four parameters a hit's link must carry**, the browser's fold, and the query-term rule |
| [`src/reading-time.ts`](../../src/reading-time.ts) | `~54 min`, said once for both the card and the masthead |
| [`src/routes.ts`](../../src/routes.ts) | `GET /api/library`, `PATCH`/`DELETE /api/library/:slug`, and the job routes |
| [`src/extract.ts`](../../src/extract.ts) | stage 2, which produces the article's metadata (the shape in § `meta.json`) |
| [`src/web/Metadata.tsx`](../../src/web/Metadata.tsx) | the metadata page, and `DeletePermanently`, the only caller of `DELETE /api/library/:slug` |
| [`tests/article-delete-pg.test.ts`](../../tests/article-delete-pg.test.ts) | what a permanent delete takes out, and the races it must survive |
| [`tests/library.test.ts`](../../tests/library.test.ts), [`tests/router.test.ts`](../../tests/router.test.ts), [`tests/ingest.test.ts`](../../tests/ingest.test.ts) | the shelf, the routes, the slugs |
| [`tests/shelf.test.ts`](../../tests/shelf.test.ts), [`tests/library-search.test.ts`](../../tests/library-search.test.ts) | archive, rename, opens — and the search that must survive a re-extraction |
| [`tests/article-rename.test.tsx`](../../tests/article-rename.test.tsx) | the pencil on the article and on its metadata page, mounted — cancelled, cleared, unchanged, and a write that fails |
| [`tests/library-hits.test.ts`](../../tests/library-hits.test.ts), [`tests/store-shelf-pg.test.ts`](../../tests/store-shelf-pg.test.ts) | the link's parameters; and the Postgres half, which had never had a query run against it |
| [`tests/library-sorting.test.ts`](../../tests/library-sorting.test.ts) | the sorting rules, asserted against a **real TanStack table** rather than a stand-in |
| [`tests/shelf-cached-paint.test.tsx`](../../tests/shelf-cached-paint.test.tsx) | the race between the saved copy and the live answer, **both directions** — and one test that says out loud what it cannot prove |
| [`tests/store-shelf-reads.test.ts`](../../tests/store-shelf-reads.test.ts) | **how many questions the shelf asks, and about what** — two, whatever it holds, and neither about a block |
| [`tests/table-sort.test.ts`](../../tests/table-sort.test.ts), [`tests/relative-time.test.ts`](../../tests/relative-time.test.ts) | the URL round-trip and `sinkLast`; and where "days ago" stops helping |

Styling is Tailwind utilities, not a block under [`src/web/styles/`](../../src/web/styles/). That is the
rule rather than a preference: this page is chrome, and chrome is what shadcn and Tailwind were
adopted for ([web-client.md § Tailwind and shadcn](web-client.md#tailwind-and-shadcn-components)).
The reading view stays hand-written, because its geometry is not something utilities can say. Every
class needs the `tw:` prefix — unprefixed names silently do nothing.

## A repeat visit draws the shelf before the server answers

Since 2026-09-03 the homepage paints the copy of the shelf it already has while it fetches the live
one. Greg named the thing this is for:

> it was the delay "Reading the shelf" for a logged-in user with fewer than a dozen articles that I
> noticed most.
>
> — Greg, 2026-09-03

That message is `useSlow(articles === null)` at 600ms, and the wait behind it is a serverless cold
start rather than anything the shelf does
([260903g](../plans/260903g-faster-shelf-load-and-tidier-homepage-controls.md) § Stage 5 for the
contract, and § *It is the serverless cold start* for the measurement).

**No new machinery**: the copy is the one `apiFetch` has been saving since the offline work, read
back by [`src/web/lib/cached-shelf.ts`](../../src/web/lib/cached-shelf.ts) and validated there,
because a body written by an older deployment can be missing a field the card now draws. Which of
the two answers wins is [`useShelf`](../../src/web/useShelf.ts)'s `issued`/`settled` pair, and the
rules are in its docstring: the copy paints only while the network has not spoken since the read
began; an older live answer that lands after a newer one is dropped; a transport failure or a 5xx
keeps what is on screen and adds the error; a final 401 or a change of reader clears it; a request
that went out for the previous reader is dropped when it lands, or it would undo that clear a frame
later; nothing commits after unmount.

**Who the reader is now has to be decided twice, and both times up front.** The hook is told, by a
`readerId` prop from `SignedIn`, rather than asking `lastKnownUser()`. And a response's partition
belongs to **whoever's token the server is about to check**: `accessToken` in
[`lib/api.ts`](../../src/web/lib/api.ts) hands back a `Credential` — the token and the reader id out
of the same session object — so a second lookup cannot have moved on in between. Both halves matter
because a direct A→B sign-in calls `rememberUser(B)` and never `forgetUser(A)`: before this, a reply
that started as A's and arrived after the switch was filed under B, and reading the cache on every
repeat visit is what turned that from an offline oddity into A's titles on B's homepage. `App.tsx`
also keys `<Library>` by `user.id`, so an account switch builds a new hook rather than clearing an
old one a frame late.

Two things it does **not** do, both deliberate. It does not filter through `onlyWhatWeHave`: that is
right offline and wrong here, where the live answer is already in flight and an article whose prose
was evicted is still perfectly openable. And it does not promise the message never appears —
IndexedDB is asynchronous, and a blocked read can outlast 600ms.

The price is a moment of staleness: a rename or an archive patches the React list and not the saved
body, so the first paint can show an old title or a card the reader deleted, and counts and order can
jump when the live answer lands. Accepted rather than overlooked — renames are cosmetic and Archive
is a flag.

## The five opened most recently are fetched while the shelf is on screen

Since 2026-10-03, the shelf fetches the payloads of the five articles opened most recently
(`lastOpenedAt`, not archived), so opening one of them does not wait on the server. That wait is
the serverless function behind `GET /api/article/<slug>`, again. Greg's report, spya-j78fff:

> if I've been reading an article and then I click to go back to the home page, and then I click on
> the article again, it still takes a few seconds to load

The preload is held in memory only, and it can never put an old article on screen. Each one is
**used once**, lives **60 seconds**, and is thrown away by **any write** other than the two that
leaving an article always sends. It is handed only to **the reader whose session fetched it**, and
only if it was a real 200. The reading view draws it as its one first draw, so there is never a
stale-then-fresh repaint. The rules are at the top of
[`src/web/lib/prefetch-article.ts`](../../src/web/lib/prefetch-article.ts), and which writes are
exempt and why is in [`src/web/lib/writes.ts`](../../src/web/lib/writes.ts). The plan, and the
three designs passed over (a repaint from the offline copy, HTTP caching, a service worker), is
[261003d](../plans/261003d-preload-recent-shelf-articles.md).

## Offline, the shelf lists only what it can open

A reader who has lost the network still gets a shelf: `apiFetch` saves every GET body to IndexedDB
and reads it back when the transport itself fails
([260827r-offline-reading.md](../plans/260827r-offline-reading.md)). But **a card that opens to an
error is worse than a card that is missing**, so the saved shelf is filtered through the prose we
actually still hold — `onlyWhatWeHave` in [`src/web/lib/api.ts`](../../src/web/lib/api.ts), asking
the cache rather than trusting a remembered flag, because eviction runs on its own schedule.

The filter keeps the route's `{ articles: [...] }` envelope, and that is the whole trap: it spent a
fortnight testing `Array.isArray(body)` against a payload that has never been an array, so it
returned the shelf untouched every single time and the test covering it had invented a third shape
— [260903e-offline-shelf-filter-never-ran.md](../postmortems/260903e-offline-shelf-filter-never-ran.md).

**Three deliberate limits, so nobody builds them by accident.** There is **no service worker and no
sync queue** — the fallback is for a failed *transport*, not a general offline mode, and nothing a
reader does offline is replayed when they return. The cache key is user-plus-URL, so one browser's
two readers never see each other's shelf; eviction is whole-article rather than per-response, so a
half-evicted article cannot half-open. And a remembered identity **never authorises a request**: what
is cached is what this reader already fetched, not permission to fetch more.
[260827r-offline-reading.md](../plans/260827r-offline-reading.md) has the reasoning.

**Which of two answers is fresher is decided before either was asked.** A cacheable GET reserves a
ticket — its owner's epoch, and the next number in their sequence — before it is sent, and the write
is accepted only if that ticket still beats what has committed for the URL. Ordering by *when the
write landed* was the original design and let the slower of two replies win, and let a GET issued
before a delete put the deleted thing back:
[a slow response overwrites a fast one](../postmortems/260905e-a-slow-response-overwrites-a-fast-one.md)
and [the fix](../plans/260905g-cache-freshness-follows-issue-order-not-completion-order.md). Two
consequences worth knowing: a mutation or a sign-out retires **every** request that owner had in
flight, so an article still loading when the reader posts a comment may end up partly cached; and a
retirement that cannot be shown to have happened **deletes the whole cache**, because a copy we
failed to clear is a copy we would go on serving.

## The fixture was always on the shelf

How it was listed before 2026-09-05 is in
[261007g-library-history.md § The fixture](../plans/261007g-library-history.md#the-fixture-was-always-on-the-shelf).

**Under Postgres it is not automatic.** `npm run setup` seeds the fixture into the local database on
one development account ([`scripts/db-seed-dev.ts`](../../scripts/db-seed-dev.ts)) and it is then
listed the ordinary way, on that account's shelf, still flagged and still sorted last — see
[example/README.md](../../example/README.md).

## See also

- [shelf-terms.md](shelf-terms.md) — the topics row above the shelf
- [public-shelf.md](public-shelf.md) — `/read/public`, the other shelf; [public-readable-sharing.md](public-readable-sharing.md) — what we say about republishing
- [page-titles.md](page-titles.md) — what the tab says on the homepage and every other page
- [privacy.md](privacy.md) — what permanent delete does and does not remove
- [url-state.md](url-state.md) — the query string half of a link, and why position replaces history
- [feedback.md](feedback.md) — the **Feedback** button, which since 2026-09-08 is a control in this
  page's own masthead row rather than a fixed corner beside it
- [260826y-library-sorting.md](../plans/260826y-library-sorting.md) — the plan behind the sort, the chips and the table
- [web-client.md](web-client.md) — the page the cards lead to
- [architecture.md](architecture.md) — the pipeline that fills the shelf, and the storage layout
- [ingest-queue.md](ingest-queue.md) — what happens after you press Add
- [setup-dev.md](setup-dev.md) — the same stages, run by hand
- [content-extraction.md](content-extraction.md) — stage 2, which writes `meta.json`
