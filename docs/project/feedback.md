# Feedback

The **Feedback** button, the dialog behind it, and the two places a bug report ends up. Part of
[dev-and-deployment-overview.md](dev-and-deployment-overview.md).

Up: [dev-and-deployment-overview.md](dev-and-deployment-overview.md)

## In this doc

- [§ One box](#one-box-since-2026-09-02) — why the dialog is one box, not three (history); under it,
  [§ Send always does something](#send-always-does-something-since-2026-10-10) (Send while the
  microphone is on, the one-minute deadline) and
  [§ The draft survives a reload](#the-draft-survives-a-reload-since-2026-10-10)
- [§ Your earlier reports](#your-earlier-reports-since-2026-09-16) — the Earlier tab, [§ Shipped or not](#shipped-or-not-since-2026-09-30) (how a note's header becomes a "shipped" mark), [§ What became of each report](#what-became-of-each-report-for-an-admin-since-2026-10-07) (an admin's four statuses, the `#number`, and the note's comment), and [§ Questions for an admin](#questions-for-an-admin-and-replies-to-them-since-2026-10-07) (an agent's questions at the top of *Needs a decision*, the reply box and its microphone, where a reply is stored), and [§ Adding to an earlier report](#adding-to-an-earlier-report-since-2026-10-10) (an admin's addendum to their own report)
- [§ How old the release is](#how-old-the-release-is-for-an-admin-since-2026-10-30) — an admin's note in the tab row: the release's age and a link to `/changelog`
- [§ The thank-you](#the-thank-you-and-getting-out-of-it) — the message after sending, and the toast
- [§ The keyboard](#the-keyboard-and-the-button-under-it) — the phone keyboard's Done/Send, and shortcuts
- [§ Where it came from](#where-it-came-from) — Greg's original request, verbatim
- [§ The shape of it](#the-shape-of-it) — the row, the Sentry copy, the email: what is authoritative
- [§ The rate cap](#the-rate-cap-and-who-has-none) — thirty an hour per owner: why a send is refused, and who is exempt
- [§ Where the code is](#where-the-code-is) — the file for each piece
- [§ The one rule](#the-one-rule) — why this is the one place reader prose may leave, and the allowlist
- [§ The tick-box](#the-tick-box-and-what-is-behind-it) — what extra diagnostics and the reader's own article add
- [§ The screenshot](#the-screenshot) — capture, shrinking, re-encoding
- [§ Trying it locally](#trying-it-locally) — running it on your laptop
- [§ Reading the reports](#reading-the-reports) — `/admin/feedback`, the mirror columns, and [Ignoring a report](#ignoring-a-report-since-2026-10-03); what to do with them afterwards is [feedback-reports.md](feedback-reports.md)

**One dialog, four shapes of button.** The dialog is mounted once, at the
signed-in `App` level, and hands `open()` down through a context — otherwise a bar that unmounts
takes a half-written report with it. The button is at the right-hand end of the bottom bar on the
two pages that mount a `Dock` — the article and its metadata page (the thread's page was a third until 2026-09-29, when it became a mode), each in an
owner's and a visitor's shape
([260905g](../plans/260905g-move-the-wordmark-and-feedback-button-into-the-dock.md)); in the shelf's
own masthead row on the homepage (§ below); in `SiteNav` on its four signed-in pages since
2026-10-01; and fixed in the window's top-right corner everywhere else. On a phone the bar's copy
costs it being always-visible: that row already scrolls, and this
button is at the end you have to drag to. Taken deliberately — if reports from phones fall off, that
is the first place to look.

**The rule behind those four is "the page's own chrome cluster, and the corner only if there
isn't one."** The corner is the fallback, not the convention: it was every page's until the reading
view grew a bar, and it stopped being the shelf's when the shelf's masthead turned out to be where
readers actually look. The same rule moved it into `SiteNav` where a corner trigger overlapped the
nav's last link. `FEEDBACK_SHAPE` in [`FeedbackButton.tsx`](../../src/web/FeedbackButton.tsx)
is the whole table, and `App.tsx` carries the three exclusions in one predicate.

### The shelf's button is in its masthead, since 2026-09-08

> Show the Feedback button in the top right of the logged in Homepage
>
> — Greg, 2026-09-07 (SPIDERYARN-READING2-2C)

**It was in the top right of the logged-in homepage when he wrote that**, at every width, with
nothing painted over it — and a test had asserted so since 2026-08-31. What it was not was
*findable*: a bare `--ink-faint` speech-bubble glyph fixed to the **window**, its label given up
entirely below the 731px query, while the shelf's own `Profile` and `Admin` links sat in a cluster
of identically-coloured icon-and-label controls about 130px to its left. Two top-rights, and the one
a reader looks at is the page's.

So the trigger takes a third shape, wearing its neighbours' classes verbatim rather than getting a
`fb-` rule of its own — the point of that row is that this control should not be distinguishable
from `Profile` beside it, and a stylesheet rule would be a second place for the two to drift apart.
It is last in the row and so right-most, nearest the corner it came from. **Nothing about a report
changed**: `FeedbackHost` has always sent `slug: null` from every page that is not an article, and
the `url` tag is what makes such a report actionable.

**A report is what made the shelf's `<main>` honour `--safe-top`, too**, and that is a precondition
rather than a tidy-up. Every other signed-in page adds the inset; the shelf's bare `pt-10` did not,
so on an installed iPhone its own `<h1>` sat at y=40 inside a 59px notch. `.fb-button` was
`top: var(--safe-top)` and cleared the notch under its own power — a control in the masthead row
inherits whatever `<main>` says, so the move without that line would have put the button under the
status bar on the very device the report came from.
[260908e](../plans/260908e-feedback-button-in-the-shelf-masthead.md).

**How the "never two buttons" rule survives a new shape.** It is counted, in
`tests/dock-corner-controls.test.tsx`, and it used to be counted with a hand-written list of the
classes that existed when it was written — so a third shape would not have *broken* that test, it
would have made it cover one page fewer, silently. Each shape now carries a `hook` class,
`FEEDBACK_TRIGGER_SELECTOR` is derived from that column, and a second test renders every variant to
check its hook is genuinely on the element — the half a type cannot state, since `hook` and `button`
are two independent strings. [silent-success.md](../reusable/silent-success.md).

## One box, since 2026-09-02

It asked three questions in three boxes for two days. Greg:

> It has three input boxes. I worry that will be intimidating/off-putting to users, so let's combine
> them into one, with combined instructions (and perhaps a tooltip with extra guidance/reassurance).
> And add some kind of indication of our appreciation for them making the effort to provide feedback
> at the top of the dialog box.
>
> Maybe also add toggle for "Bug/problem" vs "Suggestion".
>
> — Greg, 2026-09-02

Three boxes is a form, and a form is what you fill in once you have *decided* to file a bug. The
reader this whole feature exists for is the one who was merely annoyed. So: one `body`, a `kind`
that is **a problem, a suggestion, or nothing at all** (Greg: *"don't default to Problem. Default to
null/unknown"*), a line of thanks above it, guidance under the label, and a microphone —
[dictation.md](dictation.md), the same three lines as every other box.

The three questions themselves survived the boxes and sit above the one box, always visible:

> The Feedback / Problem dialog box wording should explicitly ask users for: Steps to reproduce;
> What you expected to see; and What you saw instead.
>
> — Greg, 2026-09-03

They had spent a day inside a "Not sure what to write?" disclosure, and a hint nobody opens is a
hint nobody reads.

**Since 2026-09-04 that guidance follows the toggle, and the disclosure is gone.** Greg, having
filed the report from inside the dialog:

> I think if the user clicks on a problem, then we want to show that guidance for bug tracking about
> steps to reproduce and what happened and what do they expect to happen — we want to show that text
> explicitly and quite prominently … And then we can get rid of not sure what to write because no
> one will click that.
>
> — Greg, 2026-09-04

So: **Problem** breaks the three asks out as three lines with the disclosure's old look; **Suggestion**
asks what you'd like and what it would let you do; **nothing picked** keeps the 2026-09-03 sentence
unchanged, which is what makes the instruction above still true for a reader who never touches the
toggle. One reassurance was folded out of the disclosure and rides under the three asks; the rest of
it went. `KindHint` in [`FeedbackDialog.tsx`](../../src/web/FeedbackDialog.tsx) is the whole of it,
pinned by `tests/feedback-dialog.test.tsx`.

**Since 2026-10-28 an admin has a third kind, *A discussion*** (`spya-zytb0g`). Greg wanted
somewhere for

> a question or a discussion where I'm going to ramble for a bit, raise some ideas, and I'm going to
> expect the model to come back with its own responses or proposals that we'll discuss some further,
> and then eventually go and build them.
>
> — Greg, 2026-10-28

Its hint says to think out loud, and that the reply comes back under *Needs a decision* as thoughts
and proposals, with nothing built until he says so. **It is an admin's alone**, in the dialog and in
the route, which refuses it from anybody else with the same 400 as any unknown kind: only an admin
can read a reply, so a kind that promises a conversation is offered only where one can happen.
Whether readers should get it later is an open question for Greg, not built. A saved draft under it
comes back unset for anyone without the button.
[261028b](../plans/261028b-feedback-discussions-monospace-mockups-and-admin-mockups-page.md).

The three old columns were backfilled into `body` under their old headings and **dropped**, so there
is one shape in the table rather than two. The route still accepts the old three from a tab loaded
before the deploy and folds them into `body` the same way; sending both shapes at once is refused.
[260902m-one-feedback-box-with-a-kind-toggle-and-dictation.md](../plans/260902m-one-feedback-box-with-a-kind-toggle-and-dictation.md)
has the reasoning, the GPT Sol review that changed five things about it, and the deploy window Greg
accepted knowingly.

### The dialog names no address, since 2026-09-05

It named two, and both were the same person. The intro said *"It is sent as `<whoever is signed
in>`, so we can reply"*, and the failed-send fallback offered a `mailto:` to `ADMIN_EMAIL`. Greg,
filing it from inside the dialog:

> In the feedback box, it has the following: "It is sent as greg@gregdetre.com, so we can reply.".
> Remove that sentence, and remove any other mentions in the UI of my personal email address,
> greg@gregdetre.com. The only email address we should include on the site is hello@spideryarn.com.
>
> — Greg, 2026-09-05

So the sentence went, the fallback is `CONTACT_EMAIL` ([website-text.md](website-text.md#the-contact-address)),
and the `readerEmail` prop went with the sentence — `App.tsx` → `FeedbackButton` → `FeedbackDialog`
existed only to print it. **Nothing about the report changed**: the address still travels with it and
still comes from the auth gate rather than from the browser's body.

**A reader is still told**, and it is worth knowing where, because the removed sentence was the only
place that said it *in the dialog*: the hover card on the button
([tooltips.md](tooltips.md)) — *"It carries this page's address and your email address, so we can
write back"* — and [privacy.md § What a bug report carries](privacy.md). Neither names anybody, which
is the difference.

**`ADMIN_EMAIL` is untouched and stays.** It is the label on an identity, for logs and for the seed,
and the gate compares ids ([admin.md](admin.md)). What is now pinned is that no browser file imports
it: *the one address a reader is shown* in `tests/site-footer.test.tsx`.

### Send spins, and it already did

> When I click the send button in the feedback dialog, show a loading spinner while it's sending.
>
> — Greg, 2026-09-05

It has done since 2026-09-01: the button's label is a four-way switch, and three of the four are
`.cmt-spinner` plus a word — *Sending*, *Adding the picture*, *Writing that down*
([icons.md](icons.md#the-loading-spinner)). It is disabled for the first two; while it is writing
down a transcript it stays live so another press can queue the send. A `sending` ref latch is what
stops two clicks inside one frame filing two reports.

**Nothing was pinning the spinner**, though, so a refactor of that switch could have dropped it with
every test in the file still green. *Spins on Send while the report is in flight* in
`tests/feedback-dialog.test.tsx` now holds it, driven by a `Promise` deliberately left unsettled so
the test can stand inside the `sending` stage and look. If the report says otherwise on a real
screen, the thing to suspect is not the markup: the POST body is built **synchronously** before the
first `await`, so a large pasted screenshot is stringified before React gets to paint the spinner.

**And it is drawn at full strength, since 2026-10-19.** Greg again, on an iPad, from a dictated
report with no screenshot:

> When I click send in this feedback dialog, it seems to take a few seconds to take effect, where
> there is no UI feedback at all, no spinner
>
> — Greg, 2026-10-18 (`spya-an90k0`)

The server's handler answered in 81ms, and the label changed within 110ms in a desktop
browser test. But the code drew *Sending* as a disabled button at `opacity: 0.45`, which is both
faint and, on an iPad, our leading suspect for a button that paints nothing
([260912c](../plans/260912c-send-button-icon-and-primary-style.md)). So a working button now
carries `data-working`; the two disabled states are put back at full opacity, and *Writing that
down* is already enabled. Send reply and Send addendum get the same full-opacity sending state. Not
proved on a real iPad.
[261019c](../plans/261019c-feedback-send-shows-it-is-working-at-once.md) has the evidence, and the
next step if it comes back: time press → render → session → fetch in the browser.

### Send always does something, since 2026-10-10

> I could see the send button, but when I tried to press it, nothing happened.
>
> — Greg, 2026-10-09, on an iPad, after a couple of voice messages (`spya-t9qu3v`)

Not reproduced, so three states that could do it are closed rather than one cause claimed
([261010f](../plans/261010f-feedback-dialog-send-after-dictation-and-a-saved-draft.md)):

- **Send is live while the microphone is involved.** It used to be disabled then, greyed only by
  opacity and still reading *Send*. A press (or ⌘/Ctrl+Enter) now stops the microphone and sends
  once the words land — the double press on Stop, reached from Send
  ([dictation.md § A double press on Stop also sends](dictation.md#a-double-press-on-stop-also-sends)).
- **A send gives up after a minute** (`SEND_TIMEOUT_MS`) with the usual failure panel, so a request
  suspended with the app no longer holds the latch for good. The retry carries the same id.
- **An edited retry is a new report.** The server answers a reused id with the row it already has,
  so an edit after a lost answer would have been thanked and dropped; a retry whose report differs
  from the last attempt gets a fresh id.

### The draft survives a reload, since 2026-10-10

> I wonder if it's worth auto-saving the feedback dialog every few seconds after a debounce, so
> that if … the page does get lost or blocked, it can reload. I don't know, that might then make it
> complicated if you try and open a feedback dialog in multiple tabs.
>
> — Greg, 2026-10-09 (`spya-exhqqr`)

The words and kind are copied to `localStorage` a second after they last change, per reader, and
read back once when the dialog mounts ([`feedback-draft.ts`](../../src/web/feedback-draft.ts)).
Several tabs: last write wins, and a tab removes only an exact snapshot it read or wrote that is
still unchanged; a newer body or kind under the same id belongs to the tab that changed it. A
restored draft is a new report, with a fresh id. Not the screenshot or the tick-box. Gone when sent,
on **Sign out**, or after a week; `/privacy` says so
([privacy.md § On the reader's own device](privacy.md#on-the-readers-own-device-until-the-words-arrive)).

## Your earlier reports, since 2026-09-16

> In the feedback dialog box, it would be nice to have a tab showing previous feedback that this
> user has provided, just as a kind of list. I mean, it would be amazing if we could indicate which
> ones have been acted on, but I suspect that will involve access to the database that you
> currently don't have. So do the simplest thing first.
>
> — Greg, 2026-09-12 (SPIDERYARN-READING2-3R)

The dialog has two tabs, **Write** and **Earlier**. Earlier is the signed-in reader's own reports,
newest first — the date, problem or suggestion, the page it was filed from (and the paragraph, for
its link), and what they wrote —
read by `GET /api/feedback`, which is owner-scoped in the store like every other read and sends
**seven fields a report and nothing else**: the report's id, those five (the date, the kind, the
page, the paragraph, the words), and whether it shipped. Not the email, the address, the
diagnostics or the screenshot (`EarlierFeedback` in [`src/types.ts`](../../src/types.ts) says why).
Fifty at most, and the list says so when there were more. **Fewer, when they are long**: a report
may be 20,000 characters, so fifty can pass the 4.5 MB a response may be, and the list stops at the
last whole report that fits 3 MiB (`FEEDBACK_LIST_BYTES`; `/admin/feedback` and the admin's own
Earlier view use the same budget). No report is shortened, and the line then counts what it shows —
[261007j](../plans/261007j-feedback-takes-twenty-thousand-characters-and-admin-feedback-pages-by-size.md).

**The page is a label, not the address**, since 2026-10-03. Greg asked that a report carry the page
he was on (`spya-y4upzw`); it had since 2026-09-02, to the row, Sentry, `/admin/feedback` and the
admin's mail, and the dialog was the one place that never showed it. So each row now says
*on /admin/vouchers*. The label is the path alone, with no origin, query string or fragment, and
anything under `/add/` is just `/add`, because that is where a search term or somebody else's
credentialled URL would be. The store makes it, so the address never leaves `listMine`:
[`src/feedback-page.ts`](../../src/feedback-page.ts), and
[the plan](../plans/261003g-earlier-tab-shows-the-page-each-report-was-filed-from.md) has the
surface-by-surface check.

**And the label is a link to that page**, since 2026-10-05 (Greg, `spya-tqk7au`: *"Make it a
link."*). The browser refuses any label that is not a plain path on this site, so
a wrong value cannot become a link elsewhere.

**The link opens the article at the paragraph the report was filed at**, since 2026-10-06 (Greg,
asked whether it should: *"B whatever's simplest"*). The server picks the `at` block id out of the
stored address and sends it beside the label, only for an article's reading page and only when it
has a block id's fixed shape, which is what makes it safe: a value that passes cannot be search
terms. Nothing else from the query is sent, so the link does not restore the mode. The browser
checks the shape again. A reader already on that page at that paragraph stays where they are, and
the dialog just closes:
[261006b](../plans/261006b-earlier-link-carries-the-paragraph.md). Following it in this tab closes the dialog and
uses the app's router so an unsent Write draft survives on ordinary app pages; opening it in
another tab leaves the dialog open:
[261005m](../plans/261005m-earlier-tab-links-the-page-and-marginalia-tips-say-what-to-press.md),
which also records the check that one reader cannot see another's reports here.

### Shipped or not, since 2026-09-30

> It would be nice if we could provide a way to filter to things that have or have not been achieved
> and deployed.
>
> — Greg, 2026-09-30 (SPIDERYARN-READING2-63)

Each report also carries **`shipped`**, shown as a word in its meta line, and the tab
filters **All · Shipped · Not shipped** — on the server (`?show=shipped|unshipped`), so the fifty
are the newest *matching* ones, not a filter over the newest fifty.

**Nothing marks it; it is derived from the notes.** A note in `docs/user-feedback/` may start with a
header naming its report row id and its ending (`reports: spya-…` / `ending: shipped`);
[`scripts/feedback-endings.ts`](../../scripts/feedback-endings.ts) compiles the headers into
`src/feedback-endings.generated.ts`, which the server imports. So on production a report reads as
shipped **only once the commit carrying its note has been deployed** — that is the "deployed" half,
for free — and nobody writes to the production database. A report with no note, or a note with no
header, reads as not shipped: the label is never claimed without a note saying so. What this cannot
say is "on `dev`, not yet live"; declined and awaiting both read as *not shipped* (to every reader
but an admin: [§ What became of each report](#what-became-of-each-report-for-an-admin-since-2026-10-07)). The header format,
split reports (`parts:`), the accepted limits, and why this beat a status column are in
[260930e](../plans/260930e-earlier-tab-filters-by-done-from-the-notes.md).

**Each pill says how many, since 2026-10-03**: every answer carries `counts` for all three
filters, uncapped, counted over the same ids the filter uses and in the same snapshot as the list,
and the cap line reads "Showing the 50 most recent of your N not-shipped reports" (fewer than 50 when
the size budget cut the list) —
[261003b](../plans/261003b-earlier-tab-counts-on-the-pills.md).
`tests/feedback-endings.test.ts` goes red when a header does not parse or the committed map is stale.
**The same flip emails the reader**, since 2026-10-02, if they are not an admin: the deploy that
carries the note sends it once that deploy is live —
[email.md § Feedback that shipped](email.md#feedback-that-shipped).

**The Write panel is hidden, not unmounted, and hiding is not switching off.** Its microphone, the
paste and drop handlers on the whole `<dialog>`, and the form's submit all still reach a draft the
reader cannot see; each has a guard and a test. And `.fb-scroll[hidden]` needs its own
`display: none`, because the panel's `display: flex` outranks the UA's `[hidden]` — jsdom cannot see
that one. A send already in flight is allowed to finish: success shuts the dialog and shows the
ordinary thank-you toast, and failure returns to Write so its recovery panel cannot land hidden.
[260916c](../plans/260916c-your-earlier-feedback-tab-in-the-feedback-dialog.md).

### What became of each report, for an admin, since 2026-10-07

> When I look in feedback earlier, not shipped, there's still quite a few listed. […] let's give
> you another category for deferred or ignored, or maybe even both. […] write some kind of comment
> that would indicate why you deferred them, or what the question was […] And maybe you could give
> every single feedback report its own ID somehow, so that it would be easy for us to refer to them
> in conversation.
>
> — Greg, 2026-10-06 (`spya-cnbv8f`)

**For an admin only.** Every other reader's tab, and `GET /api/feedback`, are exactly as above. An
admin's tab reads `GET /api/admin/feedback/earlier` instead: still their **own** reports,
owner-scoped in the store as `listMine` is, but behind the `/api/admin/` gate
([admin.md](admin.md)) because it says three things no other reader is told. Whether to tell
everyone is a question for Greg, in the plan.

- **One of four statuses**, with five pills, **All · Open · Needs a decision · Set aside ·
  Shipped**. *Shipped*: the notes combine to shipped. Otherwise *Set aside*: an admin pressed
  Ignore, or the notes say declined. Otherwise *waiting*, which its row calls **Waiting**: the
  notes say awaiting. Otherwise *Open*: no note yet. The order is the rule, so an ignored
  report never asks for a decision. It is one SQL expression (`statusOf` in
  [`src/store/pg-feedback.ts`](../../src/store/pg-feedback.ts)), used for the row, the filter and
  the server's counts. No new ending was added to the notes.
- **Four pills count reports; *Needs a decision* counts threads**, since 2026-10-11 — the threads
  waiting on you, the same number as the button beside the tabs (§ Questions for an admin). Greg,
  `spya-h2d3my`:

  > the needs a decision in the top right next to Write and Earlier gives a different count than
  > the needs a decision next to open, shipped, etc. And one of them says it needs my decision for
  > something that I think I deferred
  >
  > — Greg, 2026-10-11

  The pill had shown the waiting *reports*, with `· N to decide` beside it. A report stays waiting
  until an agent's note lands, so it went on asking after Greg had replied or deferred, while the
  button, which counts threads, had already let it go. The button opens exactly what the pill
  opens, so they are one control and say one thing; and a waiting report's row says *Waiting*,
  keeping *Needs a decision* for a thread that needs one. What that gives up: the five pills no
  longer sum to All, and no pill counts the waiting reports (the server's `counts` still do, and
  are still checked). [261011ad](../plans/261011ad-needs-a-decision-one-count.md).
- **A number, `#212`**, at the start of the row; say "feedback 212". It is `feedback.number`: one
  sequence across all owners, stored, so it names one report and keeps naming it. Reports from
  before the column were numbered in the order they were filed.
- **One line from the note**, under the reader's words, in the model's face
  ([fonts.md](fonts.md)): the note header's `comment:`
  ([feedback-reports.md § The note](feedback-reports.md#the-note-in-docsuser-feedback)). An ignored
  report with no comment says *Set aside on /admin/feedback* and the date.

**The browser's `isAdmin` only picks which route to ask**; the server decides who is answered. If
the admin route answers 404 (a server from before it, during a deploy or after a rollback) the tab
falls back to the plain list and three pills for that opening. Any other failure, or an answer
that fails the browser's check of it, is the ordinary "would not load" sentence with Try again.

Nothing in this subsection writes to production: a status or a comment changes when a note
changes and the commit carrying it is deployed.
[261007d](../plans/261007d-earlier-tab-says-what-became-of-each-report-numbers-them-and-asks-greg-questions-in-place.md).

### Questions for an admin, and replies to them, since 2026-10-07

> Perhaps you could even find some way of signalling when you need input from me. […] you'd show
> my report and then their question from you, and then some kind of input box with a voice
> dictation button […] And in fact, it should be possible for you to ask my input on things that
> aren't tied specifically to a feedback report.
>
> — Greg, 2026-10-06 (`spya-sshjd2`)

**An agent asks by writing a file and publishing it; the admin answers in the dialog; an agent
reads the answer with a script.** No route was added outside the sign-in gate. How an agent writes
one and acts on the reply is
[feedback-reports.md § Asking Greg a question](feedback-reports.md#asking-greg-a-question-and-acting-on-his-answer);
this is what the app does with it.

**Since 2026-10-21 a question is live once published, with no deploy.** Until then the questions
were compiled into the build, so one about the thing blocking the deploy could never reach Greg.

> I guess I had assumed that the Needs Input sections are being stored and surfaced from the
> database. […] that way then you can always be sure that anything you've submitted there is going
> to be live to me immediately. And that if there's something blocking the deploy, you can alert me
> before the deploy has happened, and hopefully I can unblock it.
>
> — Greg, 2026-10-21

```
 docs/user-feedback/questions/q-….md ──▶ scripts/feedback-questions.ts --publish ──▶ feedback_questions (production)
 GET  /api/admin/feedback/earlier  ──▶ questions: every open row, with the admin's replies
 POST /api/admin/feedback/answers  ──▶ a row in feedback_question_answers
 scripts/feedback-questions.ts --answers  ◀── reads those rows from production, read-only
```

- **The file is the source; the row is its published copy.** Nobody edits a row: publishing
  overwrites it from the file, with every field the dialog needs and **never `refs:`**. The
  server reads the table and nothing else, in one read a request, so one response cannot mix two
  versions; a row that breaks the file's rules is a 500 and a log line, never a shorter list
  (`readFeedbackQuestions` in [`src/feedback-question.ts`](../../src/feedback-question.ts)).
  *Live* means the next time the dialog opens: it does not poll.
- **The one write an agent makes to production** is that publish: one fixed upsert into
  `feedback_questions`, in one transaction, nothing deleted, nothing written if any question file
  does not parse, and a row never moved backwards (an answered one is not reopened, an `acted:` id
  is not dropped) — [`scripts/feedback-questions-publish.ts`](../../scripts/feedback-questions-publish.ts).
  That is what the code guarantees; the production credential itself could do more.
- **A question nobody published is a question Greg cannot see**, so `--answers` ends by naming each
  file whose row is missing or differs.
  Plan [261021h](../plans/261021h-agent-questions-reach-needs-a-decision-without-a-deploy.md).

**Since 2026-10-08 each question is a thread** — Greg's eight reports of that afternoon, the bug
`spya-u6h6q8` first (*"there doesn't appear to be a reply button or input box"*), plan
[261008i](../plans/261008i-needs-a-decision-becomes-threads-you-can-reply-to-or-defer.md) and
postmortem [261008c](../postmortems/261008c-needs-a-decision-lists-reports-nobody-can-answer.md).

```
 POST /api/admin/feedback/deferrals ──▶ a row in feedback_question_deferrals ("not now")
 GET  …/earlier?questions=4         ──▶ threads: replies, a state, and the report's text and owner
```

- **Where they show.** *Needs a decision* is the threads, not a list of reports. It opens on a
  **contents**: three groups, *Needs a decision*, *You've replied, being considered* and
  *Deferred* (shut), one line a thread with its title, its `q-` id and its report's `#number`.
  Pressing one shows **that thread alone**, with *‹ All threads*, *N of M needing a decision* when
  it is one of those threads (otherwise just how many need one), and *‹ Previous* / *Next ›*, which
  step **only through the threads that need a decision** (and the one showing, so *Next* still works
  from a thread just answered or deferred); replied and deferred threads are reached from the
  contents. The pager is drawn again in the dialog's footer while a thread shows (below). At an end a button is `aria-disabled` with a tip (`data-tip`, our card), and pressed anyway it says the
  same on the row, for a phone
  ([261009m](../plans/261009m-needs-a-decision-pager-steps-only-through-waiting-threads.md)). The
  pills are hidden meanwhile, because on a phone with the keyboard up they cost three
  lines. Below the contents, and only there, are the waiting reports **no open question is about**
  — neither as its report nor in its `repeats:`, which the server sends as each row's `asked`
  ([261016a](../plans/261016a-a-repeat-folded-into-a-note-is-covered-by-the-question-about-that-note.md)) —
  under *Waiting, but no question written yet*, saying there is nothing to answer for them;
  `feedback-questions.ts` lists the same reports for the sweep to write one. A waiting report that
  has a question is inside its thread and nowhere else in this view, which is the bug fixed.
- **Which group.** The server decides, from every reply of the admin's, the question file's
  `acted:` ids and the admin's deferral: *Deferred* when the deferral is at or after the newest
  reply (a tie is deferred); otherwise *being considered* when a reply has not been acted on;
  otherwise *Needs a decision*, which includes a question an agent acted on and left open with a
  follow-up in its text. That one says *Needs a decision again* in its thread, and its contents
  row says *you've replied N×*, because until
  [261010h](../plans/261010h-needs-a-decision-shows-replies-an-agent-acted-on.md) it looked exactly
  like a question never answered (`spya-j4sg9g`: *"I could swear I have posted a reply … multiple
  times"*). Both times are the database's own clock
  (`questionState` in [`src/feedback-question-values.ts`](../../src/feedback-question-values.ts)).
- **What a thread shows.** The ids, `q-k3m9qt · about #301 (spya-mdp0em)`, the ones to say to the
  Overseer in a terminal (`feedback-questions.ts --show q-…` prints the file); when it was asked;
  its title and text, which an agent wrote, in the model's face and as plain text with its line
  breaks ([fonts.md](fonts.md)), and the lines between two lines that are exactly ```` ``` ````
  in the monospace, unwrapped and scrolling sideways, for an ASCII mockup (since 2026-10-28,
  [plan 261028b](../plans/261028b-feedback-discussions-monospace-mockups-and-admin-mockups-page.md);
  the compiler refuses an unclosed fence, and a row published with one is drawn as plain text);
  a mockup's id (`m-k3m9qt`) outside such a block, a button that opens the mockup after its
  surrounding plain-text run, inside the dialog, since 2026-10-29: a link to its page stranded Greg's home-screen web
  app outside the dialog ([plan 261029g](../plans/261029g-mockups-shown-inside-the-feedback-dialog-ascii-by-default.md));
  everything after a line that is exactly `Details`, outside such a block, shut under *Details*; the report it is about, whole and shut, under *Your report #301*, **or, since
  2026-10-20, a reader's** (below); and the admin's replies, in the reader's face: first those **an agent has
  acted on**, each marked *acted on*, with a line saying what happened next is written in the
  question; then those **no agent has acted on yet**. At most the newest five of each, with a count
  of the rest. The file's `refs:` line is never published; `acted:` reaches the browser only as the
  group and as which list each reply is in. A tab from before 261010h asks `questions=2` and gets
  threads without the acted list; one from before 261008i asks nothing and gets the six-key shape.
- **A reader's report in its thread, marked as theirs** (since 2026-10-20). Greg, 2026-10-19
  (`spya-y43ha0`): *"it's important that other users' feedback can show up in the needs input
  section, and it should be highlighted clearly as such, and that I can respond to that. And so I
  can basically be a gate, or a filter, or a judge, or a lens on what users are suggesting."* So a
  question whose `report:` is somebody else's shows that report too: *a reader's #650* before its
  number in the contents and the thread, in the orange text colour, and its words shut under *A
  reader's report #650 · from* the address it was filed under, with an orange rule down their left
  (*another admin's* for another admin's). The browser asks `questions=4`, whose report says
  `whose` (`yours`, `reader` or `admin`) and `from`; a tab from before asks `questions=3` and gets
  only the admin's own report, as it was built to check. The report is found **across owners**,
  through `adminStore`, and **only when exactly one account holds that id**: report ids are unique
  per owner, so an id two accounts share, the admin's own included, shows no report and logs a
  warning rather than guess whose it is
  ([261020p](../plans/261020p-greg-gates-readers-feedback-admins-filter-readers-reports-in-needs-a-decision.md);
  `questionReportsAcrossOwners` in [`pg-admin-feedback.ts`](../../src/store/pg-admin-feedback.ts)).
  What it shows is what `/admin/feedback` already shows the same admin.
- **Replying.** In a thread the box is simply there, one thread and so one box at a time, and each
  thread keeps its words when you move to another. It grows with what is in it and never scrolls
  itself (`useFitTextarea`), so the panel is the one scroller: two scrollers under one finger with
  an iPhone's keyboard up was `spya-za2tse`. Its own microphone ([dictation.md](dictation.md)): a
  second `useDictationField`, keeper name `feedback-reply`, stopped when the box goes out of sight
  as the Write box's is; *Send reply* is off while it listens or transcribes. A half-written reply
  holds the page against an automatic reload.
- **Where a reply goes.** `POST /api/admin/feedback/answers` with `{ id, question, body }` and
  nothing else. The `id` is minted by the browser, so a retry is safe: **201** for a new reply,
  **200** with the stored row for the same reply again, **409** when that id is already a different
  reply. A question id nobody has published is a 400. **A reply to a question already marked
  answered is accepted**: it may have been typed in a tab opened before that deploy.
- **Defer for now, and Bring back** (`spya-t6nmxt`). The alternative to replying, beside *Send
  reply*. `POST /api/admin/feedback/deferrals` with `{ question, deferred }`: a row in
  `feedback_question_deferrals`, keyed `(owner_id, question_id)`, with `deferred_at` (null once
  brought back), `updated_at` and the server's `environment`. Each direction writes only when it
  changes something, so a retry moves neither time; the answer is 200 with the deferral as it now
  stands. **Only an open question**: deferring one already marked answered is a 409, because a late
  deferral preserves nothing. `--answers` prints the deferrals in force so agents do not chase them;
  the question stays open.
- **What this page did, before the server knows.** A reply sent, or a deferral set, shows at once
  and moves the thread to its group, and stays so until an answer to a list read **started after
  it** arrives; a read that began earlier and lands later cannot put the old state back.
- **The rows.** `feedback_question_answers`, keyed `(owner_id, id)`: the question's id, the words
  (at most 20,000 characters through the route, `MAX_FEEDBACK_ANSWER_CHARS`), when, and the
  server's `environment`, which is what lets the script tell a production row from a local one.
  **A reply is not a report**: it is never in the Earlier list, on `/admin/feedback`, in Sentry,
  in the endings map or in a shipped email, and it is not rate-limited (the route is admin-only).
- **The way straight there.** For an admin, a button **Needs a decision N** beside the Write and
  Earlier tabs, N the threads waiting on a decision; its tooltip says how many, when the newest was
  asked, how many you have replied to and how many are deferred. It is a button with
  `aria-pressed`, not a third tab: it opens Earlier on that filter, which the pill inside does too.
  To have N before Earlier is opened, **an admin's dialog reads *Needs a decision* as soon as it
  opens**. **Earlier opens on *Needs a decision***, and moves to All when that first read says no
  thread is waiting, unless the reader has chosen anything in the meantime (a pill, the button, a
  thread). Every other reader's dialog is unchanged.
- **The same number on the Feedback trigger**, since 2026-10-27 (`spya-wwyw8y`). Greg:

  > Can you show a little number (perhaps in a subtle red) next to the Feedback button in the top
  > right if "Needs a decision" > 0? Probably this is only for Admins, not regular users.

  For an admin, every trigger shape draws N in `--danger` text beside its label or glyph when N >
  0, and nothing at 0. The Dock's number is a superscript outside the measured flow, so its late
  arrival cannot leave the bar on a stale fit rung. `FeedbackHost` makes the dialog's own opening
  read once when the page loads (`readWaitingCount`, counted by `waitingThreads`), and once the
  dialog has been opened its count replaces that one, so a reply or deferral moves the trigger at
  once; a failed admin read or an old-server fallback to the plain list removes it. A late page-load
  answer cannot replace that fresher result. An ordinary reader's page makes no extra request. It is
  not refreshed in the background: a question published while the tab sits open shows on the next
  page load or the next opening of the box.
- **Two builds at once.** The browser asks `questions=4`. A tab from before 261020p asks
  `questions=3` and gets the previous report shape exactly; one from before 261010h asks
  `questions=2` and gets threads without acted replies; one from before 261008i asks nothing and
  gets the six-key questions from then. In the other direction, this browser maps all three older
  shapes into today's threads, treating the report as the admin's own and adding whichever reply
  lists the older shape lacked. A 404 on a reply says to copy the words,
  reload and reply again. If the questions are not what the browser expects, the whole list shows
  the ordinary "would not load" sentence, never some of them. If a later list no longer contains a
  question while its thread is open or its box has words, that question stays beside the draft
  until it is sent; it is not counted.

A question leaves the dialog when an agent marks its file `status: answered` and publishes it,
unless the browser is still holding an unsent reply to it as above.

**The dialog is bigger on a big screen** (`spya-frpy22`, then `spya-tfp3zw`): from 1024px wide it
is up to 46rem wide rather than 34rem, and on a window at least 760px tall at least
`min(90%, 44rem)` tall; from 1280px wide, up to 56rem, and on a window at least 900px tall at least
`min(90%, 56rem)` tall. A phone is unchanged
([261011h](../plans/261011h-feedback-dialog-bigger-still-and-green-send-red-defer.md)).

**In a thread, Send reply is green and Defer for now red** (`spya-zjsqe6`): `--positive` and
`--danger`, on the text and border only, since a wash behind took Light under 4.5:1. Bring back and
the addendum box's send stayed neutral until 2026-10-20 (below). `tests/feedback-dialog-styles.test.ts`
holds the cascade.

**The pager again at the foot, and Send told apart from Close** (`spya-bvzavw`, Greg, 2026-10-17:
*"add Next/Previous buttons at the bottom of the box as well (since often that's where I am when I
finish responding)"*, and *"In the bottom right of Feedback/Write, the "Send" button submits. But in
the bottom-right of Needs-Input, the Close button effectively cancels"*). While a thread shows,
Earlier's footer reads *Close · ‹ Previous · Next ›*: the same pager as the thread's top row
(`ThreadPager`, drawn twice, each copy saying its own end sentence), outside the scroller, so the
bottom-right moves you on rather than shutting the dialog. Opening a thread, by any route, scrolls
the panel to its top. Write's *Send* is `--positive` green like *Send reply*; *Cancel* and *Close*
stayed grey until 2026-10-20. The app's convention of the way out to the left of the action is kept
([261017c](../plans/261017c-feedback-needs-a-decision-pager-at-the-foot-and-send-vs-close.md)).

**Green to send, red to back out, throughout the dialog** (`spya-as0et6`, Greg, 2026-10-19:
*"color the buttons red and green, and for close as well"*). One shared pair, `.tone-positive`
and `.tone-negative` in [`button-tone.css`](../../src/web/button-tone.css), replaces the
Feedback-only rules: Send, Send addendum and Send reply green; Cancel (Write's and the addendum's),
Close and Defer for now red. The pager, Bring back, *Add to this report* and the header's ✕ stay
neutral. Red is a direction, not a warning: the addendum's Cancel still discards its own draft
([261020f](../plans/261020f-feedback-buttons-coloured-positive-and-negative.md)).


### Adding to an earlier report, since 2026-10-10

> Make it possible for me to add a reply as a kind of addendum to any earlier open feedback reports.
>
> — Greg, 2026-10-10 (`spya-saz0yw`)

**For an admin, on their own reports that have not ended**: *Open* and *Waiting*, never
*Shipped* or *Set aside*. Each such row in the admin's Earlier tab has **Add to this report**, which
opens a box like the reply box (it grows, it has its own microphone, keeper
`feedback-addendum:<report id>`, and a half-written one holds the page against a reload). What was
added shows under the report's own words, oldest first, in the reader's face, on any status.
A box with words in it stays open whatever else is opened, even after its report closes (a send
then says so), because a hidden draft would be a reload hold nobody can see; *Cancel* shuts it and
throws its words away. A recording cut off by a pill change is offered back when that report's
box shows again.

- **Where it goes.** `POST /api/admin/feedback/addenda` with `{ id, report, body }`: a row in
  `feedback_addenda`, keyed `(owner_id, id)`, with a foreign key to `feedback (owner_id, id)`, so it
  can only name the signed-in admin's own report. The same three idempotent answers as a reply (201,
  200 with the stored row, 409 for an id reused). **404** when there is no such report of the
  caller's; **409** when the report has been shipped or set aside since the page loaded, judged by
  `statusOf` on the report's locked row, so Ignore pressed at the same moment cannot slip between
  the check and the insert; **409** when the report's addenda together would pass 20,000
  characters, which keeps a report and its addenda inside the list's byte budget.
- **Where it is read.** `GET /api/admin/feedback/earlier` carries `addenda` on each report, in the
  list's own snapshot, counted with its report against `FEEDBACK_LIST_BYTES`. A browser that finds
  no `addenda` key (a server from before) shows none and offers no box.
- **What agents see.** `feedback-reporter.ts` and `feedback-unswept.ts --show` print a report's
  addenda under its words, from the production rows; the sweep's list has every addendum
  nothing covers yet, so one written after the sweep took its report is not lost
  ([feedback-reports.md § An addendum](feedback-reports.md#an-addendum-to-a-report-already-taken)).
- **An addendum is not a report**: never in Sentry, `/admin/feedback`, the endings map or a shipped
  email, and not rate-limited. It cannot be edited or deleted.

[261010o](../plans/261010o-addendum-to-an-earlier-feedback-report.md) has the design, what the
review changed, and what was deferred (other readers, `/admin/feedback`).

### How old the release is, for an admin, since 2026-10-30

> In the feedback dialogue, for admins: at the top, can we include a link to the changelog and some
> kind of indication of when the most recent release came out? You know, three hours ago, six hours
> ago, whatever.
>
> — Greg, 2026-10-30 (`spya-hgpctx`)

At the far end of the tab row, after *Needs a decision*, for an admin only:
*"Released 3 hours ago · Changelog"*, the link opening
`/changelog` in a new tab. The time is the build time, which is what a release's `version` is
([changelog.md § The pending release](changelog.md#the-pending-release)); when the deploy watcher
has seen a different build live, that one is dated. The line says whether this tab is older or an
older release is live after a rollback; it does not mistake every difference for a newer deploy.
It comes after the head in the DOM, so Close is still what the dialog focuses first. It was its own
line under the title until Greg asked for the room back:

> Can we move that onto the same row as right earlier and needs a decision so that it doesn't use up
> vertical space?
>
> — Greg, 2026-10-31 (`spya-j8xe8w`)

At the panel's 34rem-or-narrower base width it is the short form, *"2h ago · Changelog"*, so it
does not make the row taller; the long form begins at the panel's 1024px widening step. It sits
beside the tablist rather than in it, because a link is not a tab.
`FeedbackDialog.tsx § ReleaseLine`;
[261030d](../plans/261030d-feedback-dialog-shows-admins-the-release-age-and-a-changelog-link.md),
[261031a](../plans/261031a-feedback-dialog-release-line-on-the-tab-row.md).

## The thank-you, and getting out of it

> After submitting a bit of feedback in the feedback dialogue, it says something like thank you that
> is filed. Can we make that slightly more appreciative? If they marked it as a problem, maybe
> something say something like okay, sorry to hear you've been having a problem, we'll look into it.
> If it's a suggestion, something like thank you for the suggestion. We really appreciate it … and
> when I click close on the thank you that is filed, there shouldn't be a delay, it should happen
> instantly.
>
> — Greg, 2026-09-05

**Four sentences, not two.** The toggle may be left alone and *"don't default to Problem"* makes
that the common case, so `THANKS` in [`FeedbackDialog.tsx`](../../src/web/FeedbackDialog.tsx) is
keyed by problem, suggestion, an admin's discussion, and neither. They carry **no bracketed code**
and are not in `src/messages.ts`, for the two halves of the same reason: that file is about failures
a model call can return, and a thank-you is not a failure
([copy.md § The bracketed code](copy.md#the-bracketed-code)).

**The kind is the one that was sent**, read from the send's own closure rather than from the live
`kind` state, so the sentence is a fact about the report that was filed rather than about a form
`discard()` is clearing in the same moment.

### A toast, not a panel

> Remove "It is filed" from the post-Feedback message. And in fact, that post-Feedback message
> should be a toast in the corner that disappears after a few seconds, rather than a blocking modal.
>
> — Greg, 2026-09-29

So the three sentences lost *"It is filed"* and nothing else, and a successful send now **shuts its
dialog opening at once** and shows the sentence in a small toast
([`Toast.tsx`](../../src/web/Toast.tsx)): bottom-right on a wide window, along the bottom less a
16px gutter on a phone, following the Dock when it slides away while staying above the home
indicator. It goes after about five seconds, **not while the pointer is over it or focus is inside
it**, and has a close button.
`role="status"` with `aria-live="polite"` announces it without taking focus; focus goes back
wherever the `<dialog>` returns it on `close()`, to whatever opened it. No animation under
`prefers-reduced-motion`. A library (`sonner`) was passed over: one message from one caller does
not earn a dependency.

**It ordinarily renders outside the `<dialog>`**, as a sibling in `FeedbackDialog`'s own return,
because the send that shows it is the send that shut the dialog, and nothing inside a shut
`<dialog>` is painted. A request can instead land after the reader has closed and reopened the
dialog: that success does not shut the later opening, and its toast renders inside the native
dialog's top layer rather than underneath it. **On failure nothing changes**: the dialog stays up
with the recovery panel.

**The form is emptied under the same rule as before**, only earlier — at the moment the send
succeeds rather than when the reader closed the thank-you panel: `discard(body !== sentBody)`,
which keeps any words typed after Send, since they were never in the POST (GPT Sol's P0, 2026-09-05).
A send that lands after the reader shut the dialog mid-flight now thanks them in the corner, which
is how they learn it went. If they have already reopened it, the completion leaves that opening and
any newer words alone, advances the report id, and shows the toast in that opening. Until 2026-09-29
a `thanksSeen` guard held the thank-you panel for the next opening instead.
[260929f](../plans/260929f-feedback-thank-you-as-a-toast-and-dictation-that-never-runs-out-of-tape.md).

### The delay was something extra being drawn

The 2026-09-05 half of Greg's report, *"there shouldn't be a delay"*, was about the old panel's
Close button, and the lesson outlives the panel. Nothing was slow: the button called `discard()`
and `onClose()` together, both landed in one commit, and React rendered the **emptied form** back
into a dialog that was still open — the frame the browser painted, because the shutting was a
passive effect and those run after the paint.

The show/close sync has been a `useLayoutEffect` since, so the shutting lands in the same commit,
before paint. **A successful send from the current opening depends on that directly**: it calls
`onClose()` and `discard()` together, exactly the shape that flashed. **jsdom cannot see a paint**,
so no test in `tests/feedback-dialog.test.tsx` can tell the layout effect from a passive one
([silent-success.md](../reusable/silent-success.md)); it is a browser check.
[260905c](../plans/260905c-contact-page-and-a-warmer-feedback-thank-you.md).

## The keyboard, and the button under it

> The keyboard on mobile devices should have a Done/Send button where
> appropriate, including this Feedback dialog box.
>
> — Greg, 2026-09-04

Filed from an installed iOS app, and the cause is more specific than the words:
`public/site.webmanifest` is `display: standalone`, so there is **no keyboard
accessory bar** — the strip that would otherwise carry *Done* — and the dialog's
only send chord is ⌘/Ctrl+Enter, which a phone has no way to type. So the reader
was in a box with Send below the keys and no way to reach it.

The fix is three changes and **none of them is the Enter key**, which would
insert a newline whatever it was labelled
([touch.md § What the Enter key promises](touch.md#what-the-enter-key-promises)):

- **`.fb-panel` stopped scrolling as a whole.** The header and the buttons are
  pinned and only `.fb-scroll` between them moves — `.cmt-dialog`'s shape, for
  `.cmt-dialog`'s reason: when the whole box scrolls, the things a reader aims at
  are content, and content scrolls away. `tests/feedback-dialog.test.tsx` holds
  the DOM shape. This is the part that makes a short panel usable at all, and it
  is engine-independent.
- **`interactive-widget=resizes-content`** on the viewport meta in
  [`index.html`](../../index.html), which *asks* for the keyboard to shrink the
  *layout* viewport so that `dvh` sees the room that is actually left. It is
  app-wide, and it had been deferred once as a change not worth making blind
  (the note on `.cmt-dialog`); a reader hitting the consequence is what settled
  it. **This is a Chromium fix.** WebKit's implementation bug is open
  ([259770](https://bugs.webkit.org/show_bug.cgi?id=259770)) and iOS pans the
  visual viewport instead, leaving `dvh` at full height.
- **The dialogs measure `window.visualViewport` themselves** —
  [`useVisualViewport.ts`](../../src/web/useVisualViewport.ts), which is the half
  that does not depend on the browser honouring anything. The Feedback dialog
  takes its `top` and `height` from the visible strip and `.fb-panel` is `90%` of
  *that*; the three bottom-anchored panels (`.cmt-dialog`, `.chat-dialog`,
  `.annotate-dialog`) get a `--kb-inset` that lifts them and shortens them by
  however much is hidden. `tests/visual-viewport-dialogs.test.tsx` drives it with
  a fake viewport.

**Nobody has yet watched any of this on a phone.** What *has* been measured, in
Chrome on 2026-09-04, is the sizing the third change rests on: `.fb-panel` came
out at 900px in a 1000px window and at 306px once the dialog was given the
340px-tall strip a keyboard leaves — 90% of each, with the buttons inside the
strip both times. That proves the box model, not the phone: a desktop window is
not iOS, where the layout viewport does not shrink at all. Until somebody opens
the installed app and reports back, this is a fixed Chromium case and a reasoned
iOS one.

## Where it came from

Greg asked for it on 2026-08-31:

> I want to add a `Feedback` button somewhere, perhaps top-right. It should pop up a dialog box,
> with a request from the user to describe "Steps to reproduce", "What you expected to see", and
> "What you saw instead". It should always send the user-email. It should give them the option
> (default-false) to send extra diagnostics (screenshot, relevant article contents, warning/error
> messages, contents of web browser errors/logs/console, etc). And anything else that will help us
> correlate it with our Vercel logs.

The design work, the options weighed and the two reviews that changed it are in
[the plan](../plans/260831aj-feedback-button-and-bug-reports-to-sentry.md). This doc is the map.

## The shape of it

```
FeedbackDialog.tsx  ──POST /api/feedback──▶  routes.ts  ──▶  Postgres `feedback`   (authoritative)
                                                        ├──▶  Sentry               (best effort)
                                                        └──▶  an email to us       (best effort, readers only)
```

**The row is written first and it is the report.** The reader is told the report landed because the
row landed; the Sentry item is a mirror for the sake of the tools that already watch Sentry, and it
cannot fail the request. Only a *newly created* row is mirrored — Sentry does not dedupe feedback
events, so a retry would otherwise file the same bug twice there while filing it once here.

**Sentry's copy of a long report may be cut short; the row never is.** Upstream Relay gives the
feedback context an 8,192-byte budget and trims strings against it
([contexts/mod.rs](https://github.com/getsentry/relay/blob/master/relay-event-schema/src/protocol/contexts/mod.rs),
[trimming.rs](https://github.com/getsentry/relay/blob/master/relay-event-normalization/src/trimming.rs)),
so a report much past 8,000 characters (the box takes 20,000) probably arrives in Sentry
shortened. Not yet observed on our hosted ingestion — GPT Sol's reading of the source, 2026-10-07.
For the whole of a long report, read `/admin/feedback` or the row.

**A reader's report is also mailed to us, since 2026-10-02**, at Greg's request (report
`spya-wwx6ks`): *"Anytime someone submits feedback that isn't from me, the admin, please send me an
email with their feedback."* Same rules as the mirror — a newly created row only, after the reader
has been answered, unable to fail the request — plus two of its own: never an admin's report
(`isAdmin`), and at most 20 a day across every reader and 5 from any one, because Resend's free
quota is shared with auth mail. The mail carries the words, kind, page address, slug and the reader's email address
(`/admin/feedback` already shows that address), as plain text with the words quoted and their links
defanged. [`src/feedback-notice.ts`](../../src/feedback-notice.ts); the mail side is
[email.md § Mail the server sends itself](email.md#mail-the-server-sends-itself); the plan is
[261002j](../plans/261002j-email-the-admin-each-reader-s-feedback.md).

**The browser posts to us rather than to Sentry directly**, which is the load-bearing architectural
choice and the plan argues it at length. In one line: it is the only arrangement where the
authentication, the validation, the consent and the durable copy all happen somewhere we control.

Its cost is real and named — **when our API is down, the way to report that our API is down is also
down** — and the answer is not a browser-direct backdoor but the Copy button the dialog shows on a
failed send, so the reader still has their words and somewhere to put them.

## The rate cap, and who has none

**Thirty reports an hour, per owner**, counted in the same transaction that is about to insert —
`FEEDBACK_HOURLY_CAP` in [`src/store/contracts.ts`](../../src/store/contracts.ts). Past it the
reader gets a 429, a `Retry-After`, and a sentence saying when. It stops a loop and one account
hammering; it is not a defence against account farming and does not pretend to be.

It was ten until 2026-09-04, when Greg hit it in an afternoon's testing — ten was low enough to stop
the person the button is *for*, somebody who has just found four things wrong on one page.

**The administrator has no cap at all.** `feedbackHourlyCap` returns `null` for an account
[`isAdmin`](../../src/admin.ts) recognises, and the store skips the counting query entirely — the
account that files reports on purpose all afternoon is the one we do not need protecting from. It is
the same id check that guards `/api/admin` ([admin.md](admin.md)), asked of the request's owner,
which *is* the verified account id.

## Where the code is

| what | file |
|---|---|
| the dialog's host, the four shapes of trigger, their hover card, and who sees them | [`src/web/FeedbackButton.tsx`](../../src/web/FeedbackButton.tsx) |
| the dialog | [`src/web/FeedbackDialog.tsx`](../../src/web/FeedbackDialog.tsx) |
| its Earlier tab: the reader's own reports | [`src/web/FeedbackEarlier.tsx`](../../src/web/FeedbackEarlier.tsx), and `GET /api/feedback` in [`src/routes.ts`](../../src/routes.ts) |
| whether each earlier report shipped | the notes' headers in [`docs/user-feedback/`](../user-feedback/), compiled by [`scripts/feedback-endings.ts`](../../scripts/feedback-endings.ts); read in [`src/feedback-ending.ts`](../../src/feedback-ending.ts) |
| an admin's Earlier tab: status, number, comment | `GET /api/admin/feedback/earlier` in [`src/routes.ts`](../../src/routes.ts); `listMineByStatus` in [`src/store/pg-feedback.ts`](../../src/store/pg-feedback.ts); the same `FeedbackEarlier.tsx` |
| questions for an admin: the files, the table, what the server reads | [`docs/user-feedback/questions/`](../user-feedback/questions/), [`scripts/feedback-endings.ts`](../../scripts/feedback-endings.ts) § `parseQuestionFile`, `feedbackQuestions` in [`src/db/schema.ts`](../../src/db/schema.ts), [`src/feedback-question.ts`](../../src/feedback-question.ts), the rules in [`src/feedback-question-values.ts`](../../src/feedback-question-values.ts) |
| replies to them: the route, the store, the table, the box | `POST /api/admin/feedback/answers` in [`src/routes.ts`](../../src/routes.ts); `submitAnswer` and `newestAnswers` in [`src/store/pg-feedback.ts`](../../src/store/pg-feedback.ts); `feedbackQuestionAnswers` in [`src/db/schema.ts`](../../src/db/schema.ts); `ReplyBox` in `FeedbackEarlier.tsx`, on the shared box in [`FeedbackSendBox.tsx`](../../src/web/FeedbackSendBox.tsx) |
| an admin's addenda: the route, the store, the table, the box | `POST /api/admin/feedback/addenda` in [`src/routes.ts`](../../src/routes.ts); `submitAddendum` in [`src/store/pg-feedback.ts`](../../src/store/pg-feedback.ts); `feedbackAddenda` in [`src/db/schema.ts`](../../src/db/schema.ts); [`FeedbackAddendum.tsx`](../../src/web/FeedbackAddendum.tsx) |
| listing, publishing and reading replies, for agents | [`scripts/feedback-questions.ts`](../../scripts/feedback-questions.ts), [`scripts/feedback-questions-publish.ts`](../../scripts/feedback-questions-publish.ts) |
| the microphone on its box | [dictation.md](dictation.md), and two guards this dialog needs that the others do not — see its header |
| the diagnostics allowlist, shared by both halves | [`src/feedback-payload.ts`](../../src/feedback-payload.ts) |
| the client ring buffer the diagnostics read | [`src/web/log-buffer.ts`](../../src/web/log-buffer.ts) |
| the route | [`src/routes.ts`](../../src/routes.ts), § feedback |
| the store, the idempotency and the rate cap | [`src/store/pg-feedback.ts`](../../src/store/pg-feedback.ts) |
| the Sentry mirror | [`src/feedback.ts`](../../src/feedback.ts) |
| the email to us about a reader's report | [`src/feedback-notice.ts`](../../src/feedback-notice.ts) |
| the guard on the final Sentry envelope | [`src/feedback-envelope.ts`](../../src/feedback-envelope.ts) |
| the reader's own article — source file and `article.json` — gathered for a consented report | [`src/feedback-article.ts`](../../src/feedback-article.ts) |
| the screenshot, taken apart and written again | [`src/feedback-image.ts`](../../src/feedback-image.ts) |
| the table | [`src/db/schema.ts`](../../src/db/schema.ts), § feedback |
| the reader-facing sentences | [`src/messages.ts`](../../src/messages.ts), § feedback |

## The one rule

**A feedback report is the one place in this app where a reader's own prose is deliberately allowed
to leave.** Everywhere else, [`safeEvent`](../../src/monitoring-scrub.ts) exists to stop exactly
that: [security-map.md](security-map.md) and [logging.md](logging.md) are built on the idea that
article text and reader text do not go to third parties.

So this is an **exception, and it is stated out loud rather than smuggled in**. What makes it
legitimate is consent: the reader typed what they typed into a box labelled with what happens to
it. Nothing else gets the same permission, and the exception does not widen `safeEvent` by one
byte — the feedback path builds its own payload rather than relaxing the scrubber.

That gives the rule for anyone adding a field:

> Everything in a report is either **something the reader typed into this dialog**, **a value from
> a closed vocabulary we wrote**, or **a fact the reader is told, on the page, that we take**.
> "It is probably fine" is not a fourth.

**The third clause is new and it was bought, not assumed.** The rule had two clauses until
2026-09-02, when Greg's call to store the whole address introduced a value that is neither — the
URL is an open string, validated but not enumerable. Rather than pretend it fits the second clause,
the rule widened and the price is written into it: the reader has to be *told*, which is why the
address appears in [privacy.md § What a bug report carries](privacy.md) and in the hover card on
the button ([tooltips.md](tooltips.md)). A field that nobody is told about does not qualify, and
that is the whole of the difference between this clause and "it is probably fine".

**The reader's own article is something a report can carry, since 2026-09-13**, and it gets in
under the third clause and no other. The reader ticked a box whose sentence says it *"may also send
the file the article was made from and our copy of its text"*, and `/privacy` says it again. Two
limits keep it inside the clause: it is only ever **the reporter's own** article, read through the
owner-filtered store, because nobody can consent for somebody else's piece; and its metadata is
**picked field by field, not copied**, because the reader's profile and purpose are text the
sentence promises stays behind. The build and its reasons are in
[plan 260913a](../plans/260913a-send-the-source-file-and-the-article-with-extra-diagnostics.md).

`kind` is the second sort: three values and a null, `FEEDBACK_KINDS` in
[`src/types.ts`](../../src/types.ts). It rides to Sentry as a tag, and **as no tag at all when the
reader did not say** — a tag whose value is `""` is one Sentry will group by, while "the ones nobody
classified" is a filter on the tag being missing.

Three things follow, and each of them was got wrong once before it was got right — the first of
them twice, in opposite directions:

- **The raw URL, since 2026-09-02, and knowingly.** It was a route *kind* from a closed list until
  Greg reversed it — *"I think it's fine (and even advantageous) to store the url with the Feedback
  - if that means we can get rid of the route_kind and simplify things"* — because the vocabulary
  cost a migration per page and a 500 whenever its four hand-mirrored copies drifted. The reason it
  was closed still stands and is now a decision rather than a defence: this app's address bar
  carries `?q=` and `?find=`, which are the reader's own typing, and `/add/<a whole third-party
  URL>`, which may carry a credential ([url-state.md](url-state.md) is what makes the address that
  rich). So the reader is *told* — [privacy.md § What a bug report carries](privacy.md), and the
  hover card on the button itself ([tooltips.md](tooltips.md)). `isWebUrl` and a 2048-character cap
  at the route are what remain of the guard. **This bullet said "Never the raw URL" for a day after
  the code stopped meaning it**, and so did two comments in the code; a cross-family review found
  all three on 2026-09-03.
- **Never an `Error.message` or a stack.** Error messages in this codebase have four separate times
  turned out to contain the article. Reports carry an error's *name*, and only a name **on a closed
  list** — `safeDiagnosticName` in [`src/feedback-payload.ts`](../../src/feedback-payload.ts), the
  built-in and `DOMException` names plus the three error classes `src/web/` authors. `Error.name` is
  writable, so a shape check was not one: `PROVIDER_BODY_MARKER` is a perfectly good identifier.
  Anything off the list is recorded as `Error` — reduced, not dropped, because the row's timestamp is
  half of what the buffer is for. Held at both ends, so neither trusts the other.
- **Never the `console`.** Greg's request said "contents of web browser errors/logs/console", and
  taken literally that is a leak — see below.
- **A failed import's *Report this* pre-fills where it came from and what went wrong**, since
  2026-10-08. The words are `importProblemReport` in
  [`src/web/import-report.ts`](../../src/web/import-report.ts): the job id, the slug, the status,
  the **source address** (whole, query string included) or the **uploaded file's name**, the failed
  step's name, the failure kind, the **error sentence**, and the timestamps. Until then it carried
  ids and times only, because a pre-typed value is not something the reader typed just because it
  sits in the box. Greg chose otherwise, knowing an address can carry a private token:

  > yes, it's fine for the filled-in report to carry information about the metadata that you
  > suggest, whether it's the source address, file name, error sentence, that's definitely fine.
  >
  > — Greg, 2026-10-08 (spya-f9c9pe, answering q-a7kffw)

  It enters under the **third clause**: the three values are in the box, where the reader reads them
  and can delete any of them before sending, and `/privacy` § *If you send us a bug report* says a
  report from there carries them. The article's title still does not go. The job id is still the way
  back to the full record — **Dismiss does not delete the job** (it stamps `jobs.dismissed_at`,
  [ingest-queue.md § The routes](ingest-queue.md#the-routes)), and since the same day an import's
  ending is copied into `import_records`, which no trim reaches
  ([ingest-queue.md § The record of every import](ingest-queue.md#the-record-of-every-import)).
  Nothing serves the uploaded file back by that id. Plan
  [261008j](../plans/261008j-a-failed-import-report-carries-the-address-and-a-record-of-every-import.md).

## The tick-box, and what is behind it

Default false, as Greg asked. Ticked, it adds:

- **The last few requests this page made** — method, route template, status, duration, and
  `x-vercel-id`. That last one is the answer to Greg's *"anything else that will help us correlate
  it with our Vercel logs"*: it is the id Vercel logs the request under, it is readable because
  these are same-origin, and **nothing else in this repo ties a browser to a line in a server log**.
  [vercel-hosting-deployment.md](vercel-hosting-deployment.md) is how you then find it.
- **The names of recent client errors.**
- **Which article and which passages** — ids, never prose. [block-ids.md](block-ids.md) is why an id
  is enough: every feature already addresses text that way, and we have the text in our own Postgres.
  The dialog's sentence stopped naming these on 2026-09-13, because the article below subsumes them;
  the blob still carries them.
- **Facts about the browser and the screen.** These are behind the tick-box rather than always-on
  because they are facts about *the reader* rather than about the application, and together they
  fingerprint.
- **On one of the reader's own articles, the article itself** — below.

Untick it and the collector is never called at all. Three separate things enforce that — the client,
the route (`[fb-consent]`), and a CHECK on the table — and the client's is the only one that stops
the collection happening rather than merely refusing the result.

### The reader's own article, since 2026-09-13

> Send up more diagnostic information including attaching source file when the user chooses Send
> extra diagnostics to help with debugging. Change the Feedback dialog message re extra diagnostics
> accordingly.
>
> — Greg, 2026-09-12 (SPIDERYARN-READING2-32)

Agents working reports have no production database or bucket access, so until then a report named
the piece and nothing in it. Now, when the box is ticked, the report names a slug, **and the
reporter owns that article**, the Sentry copy may get up to two attachments — each independently,
so either can be missing while the other arrives — read server-side from what we already hold.
Nothing new leaves the browser and the Postgres row is unchanged:

- **`source.pdf` or `source.html`** — the original document, up to **10 MiB**, which keeps the
  whole event under Sentry's 20 MB envelope limit so a big file cannot cost the reader's words.
  For a piece the site split over several pages
  ([plan 261024p](../plans/261024p-a-multi-page-article-imports-from-its-first-page.md)), each
  later page goes too, as `source.part-2.html`, `source.part-3.html`, … — numbered by page, all
  read from one revision, and **inside the same 10 MiB**: a page that would pass it is left out,
  and a `source_parts` tag (`attached/total`, `0/0` for one page) says how many went.
- **`article.json`** — the payload the reading page loaded plus a field-by-field pick of its
  metadata, up to **5 MiB of UTF-8**. Never the reader's profile or purpose.

Two tags, each a closed vocabulary, say what happened — `source_file` and `article_json`, each
`attached`, `too_large`, `none` or `failed`. `none` deliberately cannot tell "not yours" from "no
such slug", or the tag would say whether somebody else's article exists. Unticked, the gatherer is
not called at all. It is the *"relevant article contents"* of Greg's first request, above, twelve
days on. The numbers, the envelope nonce, and the options passed over are in
[plan 260913a](../plans/260913a-send-the-source-file-and-the-article-with-extra-diagnostics.md).

### The console is not scraped, and that is a correction to the request

Patching `console.error`/`console.warn` and shipping what they say would collect what *other* code
chose to print. The survey found the specific reason it is unsafe here: `logFailure` in
[`src/web/lib/api.ts`](../../src/web/lib/api.ts) prints 300 characters of a response body, and
`upload.ts` prints 400 — both of which can be article text.

Greg's own replacement is better and is what shipped:

> perhaps we could add some logging library that stores local state ephemerally that normally just
> gets thrown away (or has a fixed FIFO length), but could be included in the error message as a
> rich log of what happened in the runup to the problem?
>
> — Greg, 2026-08-31

That is [`src/web/log-buffer.ts`](../../src/web/log-buffer.ts): a fixed-capacity ring, written
through one narrow function, holding flat already-truncated values. **The property that makes it
safe is that we write the log calls**, so it is an allowlist by construction — the exact opposite of
a console interceptor. Its four rules, and the evidence behind each, are in the plan.

## The screenshot

The reader takes their own (⌘⇧4, PrtScn) and **pastes, drops, or picks** it. There is no one-click
capture: `html2canvas` cannot parse `oklch()`, which is what Tailwind v4 emits throughout our CSS,
so the most obvious library is the one that would visibly misrender every shot it took. The full
spike — including the candidate that *would* work and why it is still deferred — is in the plan.

**PNG only, and the server rebuilds it.** The bytes are taken apart and a new file is written from
the raster, so everything that leaves us is a constant, a validated number, or pixel data. A JPEG
cannot be given that treatment without a baseline decoder, so one is refused — in practice this is
nearly invisible, because the client's own canvas round-trip turns whatever was pasted into a PNG
before it is sent. The reasoning, and the 34 MB of Vercel bundle that the obvious alternative would
have cost, are in [`src/feedback-image.ts`](../../src/feedback-image.ts).

### Shrunk until it fits, since 2026-10-03

> I tried to upload a screenshot to a Feedback report. It wasn't actually very big. I think it was
> like 400KB, but I got an error saying something like the screenshot's too big. This feels like
> something we should be able to address, and I think we should really find a way to allow (if
> necessary auto-resizing) screenshots of at least 5MB?
>
> — Greg, 2026-10-03 (`spya-wa7wms`)

**The file the reader picks has no size limit.** Any image the browser can decode is drawn onto a
canvas and written out as a PNG, so what matters is how big a PNG of those pixels is, and PNG is
poor at photographs: a page with a cover image on it is one to three megabytes at 1600 pixels. So
[`src/web/feedback-screenshot.ts`](../../src/web/feedback-screenshot.ts) tries long edges of 1600,
1280, 1024, 800 and 640 in turn, never larger than the picture arrived, and sends the first whose
PNG is under 90% of the app's limit. Only if 640 does not fit is the reader told it is too big,
and with these numbers no real picture gets there: 640 × 640 of uncompressed noise is 1.64 MB.
The 10% is headroom, because the server writes the file again and its copy can be a little bigger.

**The app accepts at most 2,000,000 bytes** — `MAX_FEEDBACK_SCREENSHOT_BYTES` in
[`src/types.ts`](../../src/types.ts), enforced by the route. The table's CHECK is a much higher
ceiling against runaway writes ([sql.md](sql.md#get-the-database-to-do-the-work)), so changing the
app's limit needs no migration. **It is not Greg's 5 MB because of how the picture travels**: as
base64 inside a JSON request, and Vercel refuses a request over 4.5 MB before our code runs. Two
megabytes is 2.67 MB on the wire; five would be 6.7 MB. The plan is
[261003k](../plans/261003k-feedback-screenshot-shrinks-to-fit-and-profile-sections-collapse.md).

## Trying it locally

**`npm run dev`, and a database.** There is one store, so nothing has to be selected —
[supabase-local.md](supabase-local.md) is how to get Postgres running at all.

**There was a filesystem *refusal* until 2026-09-05**, and it is worth knowing what it was: `POST
/api/feedback` answered 501 with a sentence saying this copy of the app could not file reports,
because there is no feedback table on a filesystem and a button that accepts a report and drops it is
worse than no button. It went with the store it was refusing for
([260903f](../plans/260903f-delete-the-spideryarn-store-flag-and-the-filesystem-store.md) § F), along
with the same asymmetry in `AdminStore` and `VisibilityStore`.

## Reading the reports

**[`/admin/feedback`](admin.md)**, since 2026-09-02 — every reader's reports, newest first, with
the mirror state written as words. **Readers only** (since 2026-10-01) leaves out the
administrators' own, by `src/admin.ts`'s list, on the server (`?from=readers`); **Admins only**
(since 2026-10-20, `spya-kmqd7n`) shows only those (`?from=admins`). `psql` against the `feedback` table
([database.md](database.md)) still works, and Sentry
([sentry-error-monitoring.md](sentry-error-monitoring.md)) still has its copy.

**The page exists because Sentry was the only reader, and Sentry is the *second* destination.**
Greg filed a report on production on 2026-09-02 and asked where it had gone; it was answered out
of Sentry, because no agent holds a production `DATABASE_URL` and Vercel's runtime logs never
return in time. That works only for reports Sentry received. An unconfirmed row may or may not be
among them: `mirror_attempted_at is not null and mirrored_at is null` cannot tell which. A mirror
being the only way to read the original is backwards.
[260902l-admin-feedback-page.md](../plans/260902l-admin-feedback-page.md).

### Ignoring a report, since 2026-10-03

> I just saw feedback that I wished I could delete, and there wasn't a way to do it, or at least
> mark it as to be ignored.
>
> — Greg, 2026-10-03 (`spya-g95x4j`)

Each card on `/admin/feedback` has an **Ignore** button. It is a mark, not a delete: it stamps
`feedback.ignored_at`, the card stays in the list, dimmed, with its words, and **Undo** clears the
stamp. The report itself is never edited. It is the only write on the page
(`PATCH /api/admin/feedback/:ownerId/:id`, body `{ ignored: true | false }`, behind the same admin
gate as the reads).

**What it does is take the report out of the agents' queue**: `scripts/feedback-unswept.ts` drops a
marked row, and the sweep's list says how many were dropped ([feedback-reports.md § Where the queue lives](feedback-reports.md#where-the-queue-lives)).
Nothing a reader sees changes. The Earlier tab's shipped status comes from the notes, as before,
and Sentry's copy is untouched. An admin's own Earlier tab is the one exception, since 2026-10-07:
it shows their ignored report as *Set aside*
([§ What became of each report](#what-became-of-each-report-for-an-admin-since-2026-10-07)).

The list and the write take turns in the browser. A Refresh that read the old row and landed after
the write would draw *Ignore* again on a report already ignored, so neither starts while the other
is in flight (`setIgnored` in [`useAdminFeedback.ts`](../../src/web/useAdminFeedback.ts)).

Not built: a way to add a note to a report (Greg called it lower priority; it is in the Overseer's
queue), a delete, and a separate "invalid" state.
[261003j](../plans/261003j-mark-a-feedback-report-as-ignored-from-the-admin-page.md).

Two columns worth knowing when you do:

- **`mirror_attempted_at` and `mirrored_at` are different questions.** The first is set when we hand
  the report to the SDK; the second only when a transport acknowledgement comes back. They were one
  column until GPT Sol pointed out that the SDK sends asynchronously and swallows transport
  failures, so the single column said "delivered" about reports that never arrived. A row with an
  attempt and no confirmed delivery is the interesting one; it does not prove Sentry lacks the
  report.
  **Before the 2026-10-02 fix it was most rows, and it meant little.** Vercel froze the instance
  once the response had gone, and the mirror runs after it. So 86% of rows never recorded an
  acknowledgement, including many Sentry had received, and some were never sent at all.
  `handler` now registers its work with the platform's `waitUntil` (src/wait-until.ts). The rows
  from before that are left as they are, and they under-report delivery —
  [261002b](../postmortems/261002b-a-pipeline-whose-only-consumer-reads-the-lossy-copy.md).
  **Anything that must not miss a report reads this table, not Sentry:**
  `scripts/feedback-unswept.ts`, [feedback-reports.md § Where the queue lives](feedback-reports.md).
- **`request_vercel_id`** is the feedback POST's own id, read from the request headers on the
  server — the browser cannot put its own response header into its own request.
