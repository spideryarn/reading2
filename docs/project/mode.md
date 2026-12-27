# Adding a mode

Up: [reading-view-overview.md](reading-view-overview.md)

## In this doc

- [§ Where else to look](#where-else-to-look) — visitors, auto-run on import, browser checks: what this list leaves to others
- [§ Adjacent shapes](#adjacent-shapes-that-reuse-part-of-the-machinery) — a pipeline step with no band, or a per-reader setting
- [§ The client](#the-client) — the total tables the compiler asks for, then the residue: band, surface, (i), voices, cacheable
- [§ Patterns requested for existing modes](#patterns-requested-for-existing-modes) — marks in the prose, thresholds, Marginalia candidacy
- [§ The card on the button](#the-card-on-the-button) — writing `description` and `how`
- [§ Moving a mode in or out of the switch](#moving-a-mode-in-or-out-of-the-switch) — the three edits, and why nothing counts modes
- [§ The artefact](#the-artefact-if-the-mode-shows-one) — store, step, route, export, public read, prompt version
- [§ The words](#the-words-the-mode-puts-in-front-of-the-reader) — plain words, paperwork, JSON schema
- [§ Its cost](#its-cost) — route table, `JOB_DISPOSITION`, cache group
- [§ Retiring a mode](#retiring-a-mode) — `RETIRED_MODES`, aliases, the tests that list the rest
- [§ Renaming a mode](#renaming-a-mode) — where the name is stored outside the unions, loud or silent, and the two precedents
- [§ Before you call it finished](#before-you-call-it-finished) — what a new mode turns red, and what only the suite finds

The one checklist for adding a mode to the reader — the client half and, if the mode shows a
generated artefact, the pipeline-and-store half. It was two sections until 2026-09-03,
[web-client.md § Adding a mode](web-client.md#adding-a-mode) and
[architecture.md § Adding an artefact-backed mode](architecture.md#adding-an-artefact-backed-mode);
Greg asked for one place, and those two now point here.

> We keep adding new modes because we're experimenting with what feels good. We want to make it
> easy/consistent/robust/reusable to add new modes.
>
> — Greg, 2026-09-02

**Modes that do the same kind of thing should do it the same way**, through the same code: a read
and its loading, empty and failed states, a threshold, a sort, the band's (i), the size of the same
kind of line. A difference nobody chose is a defect, and the periodic sweep looks for them —
[improve-the-codebase.md](../reusable/improve-the-codebase.md), *Look for siblings that have
drifted apart*.
Greg, 2026-10-06: *"looking for inconsistencies across modes is a good thing to try and improve"*.

What a mode *is* is [reading-view-overview.md](reading-view-overview.md); the reasoning, the
measured counts, and the shapes deliberately **rejected** — a mode registry, a sixteen-prop
`<ModeBands>`, a `Record<Mode, BandSpec | null>`, a `makeArtefactStage()` factory, a generic
`/api/artefact/:kind` — are in
[260902o-adding-a-mode.md](../plans/260902o-adding-a-mode-the-recurring-edits-and-how-to-make-them-one.md).
Read its *Rejected* list before proposing a registry again.

The shape of both halves is the same: **a closed vocabulary, total tables the compiler checks,
and then a residue nothing checks** — listed here with, in italics, what would tell you if you
forgot it. The rule behind the total tables is
[260830c § What would have caught the class](../postmortems/260830c-the-dialog-said-nothing-was-personalised.md#what-would-have-caught-the-class):
a hand-kept list falling behind a growing set.

## Where else to look

For things this checklist does not hold:

- **What the band shows while it waits** — the house spinner-and-sentence, `useSlow`'s delay,
  `role="status"` — is [web-client.md § The waiting state](web-client.md#the-waiting-state); the
  empty and failed states beside it are the rest of
  [§ Empty is not the same as not asked yet](web-client.md#empty-is-not-the-same-as-not-asked-yet).
- **What a signed-out visitor sees of the mode** on a public article is decided in three places: the
  client's `POLICY` in [`src/web/visitor.ts`](../../src/web/visitor.ts) (which band they get),
  `PUBLIC_PROJECTIONS` in [`src/store/public-reader.ts`](../../src/store/public-reader.ts) (which
  fields a public read selects at all), and the
  server's `REVISION_READ_POLICY` in [`src/store/pg.ts`](../../src/store/pg.ts) (which stored
  columns each kind of read may touch). The rule — a visitor sees whatever is already stored, and never
  starts a paid call — is Greg's, quoted in
  [260929c](../plans/260929c-a-visitor-sees-every-stored-mode-on-a-public-article.md); the threat
  model behind it is [security-map.md](security-map.md). The checklist's rows for it are `POLICY`
  below and [§ The artefact](#the-artefact-if-the-mode-shows-one)'s `PUBLIC_PROJECTIONS` bullet.
  Whether a new field reaches a visitor at all defaults to yes, on four conditions:
  [security-map.md § The allowlist](security-map.md#the-allowlist-has-two-failure-directions-and-only-one-of-them-is-loud).
- **A mode can start without being opened.** Besides the first press
  ([`auto-run-targets.ts`](../../src/web/auto-run-targets.ts), below), an import's publication
  queues every main mode — the modes outside `MODE_CATALOG`'s `experimental` flag. The server
  queues from a written list ([`src/auto-mode-steps.ts`](../../src/auto-mode-steps.ts)), and
  `tests/auto-modes.test.tsx` fails until that list matches the one derived from the catalogue
  ([`src/web/auto-modes.ts`](../../src/web/auto-modes.ts)): a new non-experimental mode is one
  line there, and is paid for on every import by a reader who has not switched it off.
  Marginalia is the one main mode left off: its relation words are made the first time its column
  is shown ([marginalia.md § Relation words](marginalia.md#relation-words)).
  [ingest-queue.md § The add page](ingest-queue.md#the-add-page).
- **Checking it in a browser**: [browser-control.md](browser-control.md), then
  [browser-testing.md](browser-testing.md); `CLAUDE.md` § Delegating says who does it.

## Adjacent shapes that reuse part of the machinery

Two existing shapes borrow half this page:

- **A pipeline step with no band** (a line on the Metadata page, a preprocessing pass like
  `crossrefs`) takes [§ The artefact](#the-artefact-if-the-mode-shows-one) and
  [§ Its cost](#its-cost) and skips the client tables. Existing steps have an entry in `STEPS`,
  described in [architecture.md § Stage ownership](architecture.md#stage-ownership), and whether
  one runs on every import is recorded in `DEFAULT_INGEST_STEPS` in
  [`src/pipeline.ts`](../../src/pipeline.ts) —
  [ingest-queue.md § `STEP_ORDER` is not the default list](ingest-queue.md#step_order-is-not-the-default-list).
- **A per-reader setting** is exemplified by the experimental switch, a column on the reader's
  profile row:
  [experimental-features.md § Where it lives](experimental-features.md#where-it-lives). (View
  choices carried in a shared link are URL parameters — [url-state.md](url-state.md). The add
  page's *generate the main modes* box is a second column on that row since 2026-10-04,
  `auto_modes_off_at` — [ingest-queue.md § The add page](ingest-queue.md#the-add-page).)

## The client

**The vocabulary is `MODES` in [`src/modes.ts`](../../src/modes.ts), and the compiler asks for the
rest.** A new word there is red until it has a row in each of these totals:

| Table | Where |
|---|---|
| `MODE_LABEL` | [`src/title-text.ts`](../../src/title-text.ts) — the only place a mode is spelled for a person |
| `OWNER_MODE_NOTE` | [`src/messages.ts`](../../src/messages.ts) |
| `MODE_CATALOG` | [`src/mode-catalog.ts`](../../src/mode-catalog.ts) — **what the mode *is***: the **two sentences** on its bar-button card (`description` and `how` — see [§ The card on the button](#the-card-on-the-button), which is where the second one is written), the words they might type meaning it (`aliases`, which the command bar matches on), and whether it is still behind the experimental switch. A pure module importing only `modes.js`, so both runtimes can read it. All four fields are required, so a new mode means choosing its aliases and **deciding whether it is finished enough to draw for everybody** — [experimental-features.md](experimental-features.md). Say why in the table there either way; moving one later is [§ Moving a mode in or out of the switch](#moving-a-mode-in-or-out-of-the-switch). The `description` and `experimental` fields were on the `MODES_UI` row until 2026-09-07 ([260906h](../plans/260906h-mode-catalog-and-a-command-bar.md)); `how` arrived the same day ([260907b](../plans/260907b-rich-tooltips-on-the-dock-modes.md)) |
| `MODES_UI`, via `ModesMissingFromDock` | [`src/web/Dock.tsx`](../../src/web/Dock.tsx) — an ordered array, because the order is Greg's; the type check stands in for the `Record`. **Layout only** since 2026-09-07: the row is `{ mode, group, keepLabel?, more? }` (the icon left for `MODE_ICON`, below, on 2026-10-05), `group` the run of related modes it sits in (a line is drawn between runs, since 2026-09-29 — put it next to its run, and add it to the hand-written order in `tests/dock-mode-order.test.ts`), `keepLabel` a fact about the bar's fit ladder, and `more: true` **whether the mode is gathered under the bar's More button** instead of drawn in it (since 2026-10-07, [261007c](../plans/261007c-bottom-bar-rises-in-on-first-load-and-a-more-button-gathers-the-lesser-modes.md)). A new mode's row says which: leave `more` off and it is a direct button whenever that reader is offered the mode; set it and, when offered, it is an item in the menu, drawn in the bar only while it is the open mode. Either way an offered mode is in an owner's command bar; visitors have no command bar and reach gathered modes through More. Setting it means adding the mode to the by-name lists in `tests/dock-more.test.tsx` and `tests/dock-experimental-modes.test.tsx` |
| `MODE_ICON` | [`src/web/mode-icons.ts`](../../src/web/mode-icons.ts) — the mode's icon, a Lucide component. The bar draws it, and so does a row of Chat's list that came from the mode, which is why it is not on the `MODES_UI` row: the panel cannot import the Dock |
| `MODE_DOES` | [`src/web/help/help-mode-when.tsx`](../../src/web/help/help-mode-when.tsx) — the few-word headline on the opening guide's card for the mode |
| `DRAWN` | [`src/web/mode-sketches.tsx`](../../src/web/mode-sketches.tsx) — the little drawing on that card |
| `POLICY` | [`src/web/visitor.ts`](../../src/web/visitor.ts) — what a visitor may see; there is no fall-through any more, a missing row is a typecheck error |
| `BAND_SAYS` | [`tests/public-network-trace.test.tsx`](../../tests/public-network-trace.test.tsx) — what a **visitor** is shown |
| `MODE_TARGET` | [`src/web/activation.ts`](../../src/web/activation.ts) — **whether pressing it spends money.** Total since 2026-09-06, over a tagged union: `fixed` carries the target, `delegated` carries **an arming function** (Diagram, whose target is whatever `?diagram=` says), `none` carries the reason in a sentence. A `delegated` row holding a *name* rather than a function was the first draft and GPT Sol refused it — nothing consumes a string, so a mode could claim delegation with no arming path anywhere |
| `SPENDS` and `DRAWS` | [`tests/every-mode-draws-its-surface.test.tsx`](../../tests/every-mode-draws-its-surface.test.tsx) — what an **owner's** press buys, and what the band actually draws. Both independently written, never derived from the tables above. `DRAWS` is total over `Mode` with no exclusions — a mode that draws no band says so as a `kind: "none"` row **carrying the positive control**, what is on screen instead. It was keyed `Exclude<Mode, NO_BAND_MODES>` until GPT Sol's F21 on 2026-09-06, and that one list both excused a mode from the table and skipped it at run time, so a mode added to it was checked by nothing |
| `modeBand()`'s `switch` | [`src/web/reader/Reader.tsx`](../../src/web/reader/Reader.tsx) — **which band the mode opens**, and it is a `switch` with a `never` default rather than a `Record`, because each arm is JSX with its own gates. A mode with no arm is a compile error; a mode that deliberately has no band says so in its own case — `plain` returns `null`, and `marginalia` draws only what sits outside its right-hand column. (It was `band()` until 2026-09-11; `band()` is now the wrapper that puts its answer, or a visitor's `VisitorBand`, inside the boundary below) |
| `MODE_CONTAINMENT` | [`src/web/reader/ModeBoundary.tsx`](../../src/web/reader/ModeBoundary.tsx) — **whether the band may break on its own**, without taking the article. `contained` is the answer for any mode with a band; the boundary is already at the call site. `exempt` needs a reason and a matching change to `EXEMPT` in [`tests/a-broken-mode-leaves-the-article-readable.test.tsx`](../../tests/a-broken-mode-leaves-the-article-readable.test.tsx). Give `WITNESS` an entry for each composition path the mode can draw: the owner's band, a distinct available visitor band, and `VisitorBand` when `visitorGap` can put it in the slot. Each names a `useRenderCount` label whose injected throw proves the component is really inside. If a press or a chip inside your band arms a token, add it to `bandTarget` in `activation.ts` so a band that throws before claiming it retires it ([web-client.md § A mode that breaks](web-client.md#a-mode-that-breaks-does-not-take-the-article-with-it)) |
| `selectPassages` | [`src/web/reader/passages.ts`](../../src/web/reader/passages.ts) — **which passage slot the ring, the paragraph bar and the rail are drawn from.** Same `never` default. A mode with no passage producer answers `NO_FOUND` explicitly — the switch is the list of which do. The **prose marks** are one step further on: `proseFound`, in the same file, adds the quotes, which are marked in every mode ([quotes.md](quotes.md)) — so a new mode gets those whether it asks or not, and must not add them to the other three |

Then the residue, which is why this page exists:

- ~~**The band branch**~~ — **it left this list on 2026-09-06.** It was seventeen sibling
  `{mode === "…" && <Band/>}` expressions that nothing checked, so a mode with no branch opened an
  empty band and errored nowhere; it is now the `modeBand()` switch in the table above, and so is the
  passage selection beside it. Both are compiler-checked, and what a new mode makes red is
  written out below.
- **The mode's URL params**, [`params.ts`](../../src/web/params.ts) — [url-state.md](url-state.md).
  *Nothing.*
- **A resolver in [`search-hits.ts`](../../src/web/search-hits.ts)** if the mode marks passages;
  `Found` is the one currency. *Nothing.*
- **A read hook** shaped like [`useIdeas.ts`](../../src/web/useIdeas.ts) — ordering from
  [`useOrderedRead.ts`](../../src/web/useOrderedRead.ts), the job from
  [`useStepJob.ts`](../../src/web/useStepJob.ts), rather than a ninth copy of either. *Nothing.*
- **Opening it for the first time starts it — always.** A mode the reader opens with nothing in it
  generates it, rather than offering a button and waiting, and so does each of its sub-modes:

  > opening a mode should always trigger generation if it hasn't happened already.
  >
  > — Greg, 2026-10-01 (7T; Summary was the last artefact mode that waited on a button —
  > [261002a](../plans/261002a-summary-generates-on-open.md))

  Modes with nothing to generate (Plain and Structure) open without a run. So do
  surfaces that need the reader's words first (Search, Chat, Referee's Criteria and Mirror,
  Learn's Recall). So a new
  artefact-backed mode wants a name in
  [`auto-run-targets.ts`](../../src/web/auto-run-targets.ts) and `useAutoRun` in its hook, called
  with the **unforced** verb. The traps, and the one mode deliberately left out, are
  [260906b](../plans/260906b-opening-a-mode-starts-it-generating.md).
  *[`tests/modes-that-start-themselves.test.tsx`](../../tests/modes-that-start-themselves.test.tsx)
  for the modes already in it, and since 2026-09-06
  [`tests/every-mode-draws-its-surface.test.tsx`](../../tests/every-mode-draws-its-surface.test.tsx)
  § `SPENDS` for a new one — an independently written table of what each press buys.*
- **The band itself**: render it with
  [`ModeSurface`](../../src/web/ModeSurface.tsx), which owns the `<aside class="mode-band">`, its
  **required** `aria-label`, the optional `head` and `foot` slots, the band's (i) (`mode` and
  `about`, below), and nothing else. Do not
  hand-write the `<aside>` — twelve panels did until 2026-09-07, and the two places that still do
  are documented exceptions rather than precedents: `FeatureBoundary`'s fallback (a deliberate
  circuit breaker — read the comment there before you touch it) and the `/design` band specimen.
  **Decide whether your header row is meant to persist when it has nothing in it**, because
  `ModeSurface` renders no header element at all for an absent, `null` or boolean `head`:
  - a row that should **stay put while its contents come and go** — because something below it
    would otherwise shift, or because it is the only line that cannot wrap — takes an
    always-present fragment, `head={<>{artefact && <X/>}</>}`;
  - a header that genuinely **should not exist** in a state takes the conditional directly,
    `head={artefact && <X/>}`, and no empty row is drawn.

  Five existing bands are in the first camp and it is not obvious from their code: Glossary, Ideas,
  Quotes and Timeline all empty their header while the artefact loads, and **Diagram's is empty in
  its ordinary state** — its only header child is a caveat that draws on the projected pictures,
  while Sketch is the default. Those five were migrated as fragments to keep exactly the row they
  already had. Do not copy the fragment by reflex; copy the question.
  [260906f](../plans/260906f-the-active-mode-gets-one-surface-and-one-way-to-fit-the-screen.md).
  *[`tests/mode-surface-changes-no-markup.test.tsx`](../../tests/mode-surface-changes-no-markup.test.tsx),
  which pins each band's **surface shape** — its root, its ordered direct children, its header's
  children — against what it was before the surface existed. Not a full-DOM oracle: it does not see
  descendants below a direct child, attribute values on children, or a branch no fixture mounts.*
- **The band's chrome**: the scroller is documented in
  [`styles/mode-band.css`](../../src/web/styles/mode-band.css) § mode band. A `.band-head` title row is **optional, and
  the default is not to have one** — since 2026-09-05 it must not carry the mode's own name, because
  the Dock at the foot of the page is already saying it (Greg: *"I think we can rely on the bottom
  bar to tell us what mode we're in"*). Add the row only if you have something else for it — a
  count, a sub-mode switch, a control that cannot wrap. Summary and Search have none at all.
  [260905d](../plans/260905d-declutter-the-reading-view-top-bars.md) § Stage 5. *Nothing.*
- **A second way into a mode from the bar is a view of the mode's state, never a copy of it.** One
  mode has one so far: Search's quick-search box (not drawn on touch screens), beside its button since
  2026-10-02. It shares the panel's draft through a small per-article store and hands its words to
  the band, which does all the asking — so there is still one request, one list and one set of
  marks. Its gate is `hasQuickSearch` in [`Dock.tsx`](../../src/web/Dock.tsx): only where the band
  that can answer would mount. [search.md § Search as you
  type](search.md#search-as-you-type-and-the-box-in-the-bottom-bar). *`tests/dock-quick-search.test.tsx`.*
- **No description line in the band.** A sentence saying what the mode is, how it was made or how
  to read it — *"Written by AI in plain words to help you get your bearings…"* — is not wanted, at
  the top, in a foot, or under the controls:

  > make a note in the new-mode.md (or similar) that we don't want these mode descriptions - they
  > waste space. Either put them as tooltips for an (i) icon, or just try and make things
  > self-explanatory.
  >
  > — Greg, 2026-09-30 (SPIDERYARN-READING2-7B)

  So, in order of preference: make the control or the content say it by itself; put it in the card
  on the control that opens it (`ControlTip`'s *what* and *how*, [tooltips.md](tooltips.md)); or
  put it in the band's (i), next. Empty states and failures are not descriptions — they say what is
  happening, and stay.
  [261001b](../plans/261001b-summary-controls-in-one-row-and-two-plain-words-levels-shaped-by-profile-and-goal.md)
  took Simple's foot out for this.
- **Every band has an (i) in its top-right corner**, and what a band says *about itself* goes there:

  > Move this into a tooltip for a (i) icon in the top-right. … Each mode should have such an (i)
  > icon, which contains information like: how many X (of y); other useful explanatory information
  > about what this is, why, how it works, caveats, how to understand it, etc; when it was
  > generated/ran; what model was used.
  >
  > — Greg, 2026-10-01 (spya-ucu35y), about the thread's *"Written by claude-sonnet-5 · tweets/5 · 1 Oct
  > 2026 · 20.0s"* foot

  Give `ModeSurface` your mode as `mode`, **unconditionally**: the card then opens with the mode's
  own `description` and `how` from [`MODE_CATALOG`](../../src/mode-catalog.ts) — the words the
  Dock's card on its button says, so write them there and not again — and the band has its (i) in
  every state, loading, empty, running and visitor included. `about` adds what only your mode
  knows, in this order: **counts** ("12 terms", "8 of 24"), **caveats**, and **who made it and when**
  with [`AboutMade`](../../src/web/BandAbout.tsx) — the model, the version, the exact time and how
  long ago ([design-css-overview.md § Dates](design-css-overview.md#dates)), how long it took. That
  last part is the owner's alone: a visitor's artefact carries none of it.

  **What stays on the band**: empty states, loading, running jobs and failures; anything the reader
  can act on; a count beside the control it describes (a threshold's "8 of 24"); navigation
  ("Question 3 of 8"); and a caveat the visible rows cannot be read without — Timeline's *"Everything
  dated here is in 2026"*, because its rows leave the year out. A head row whose only content was a
  count goes, and gives the space back. Every band has a corner (i); Referee was the one exemption
  until 2026-10-03, when its *how this works* card became its (i)
  ([referee-mode.md](referee-mode.md)).

  **Your top row has to leave the corner clear.** The (i) is out of flow (`position: absolute` in
  the band), and the band gets `has-about`, which sets `--band-about-room`. `.band-head` and
  `.gloss-sort` already pad their right edge by it; if your top row is anything else, add
  `var(--band-about-room)` to its right padding in your own stylesheet
  ([design-css-overview.md](design-css-overview.md) § The band's (i)). Plan
  [261001m](../plans/261001m-every-mode-gets-an-i-in-its-top-right-corner.md).

  **If your mode's output is written for the reader's profile**, hand its `<WrittenForYou … />`
  to `ModeSurface` as `profile`, not into a row of your own: it goes in the corner beside the
  (i), the same size and in the same place in every mode, and the room your top row keeps clear
  grows by itself when it renders. Plan
  [261002e](../plans/261002e-mode-corner-icons-and-gutter-icon-polish.md).
  *[`tests/every-mode-draws-its-surface.test.tsx`](../../tests/every-mode-draws-its-surface.test.tsx)
  § `PROFILED`: a profiled fixture draws one badge, a direct child of the band, right after the (i).
  Add your mode to the list.*
  *[`tests/every-mode-draws-its-surface.test.tsx`](../../tests/every-mode-draws-its-surface.test.tsx)
  § `DRAWS`: every band row says `about: "corner"` or names why it is exempt, and the sweep checks
  one (i), first in the band, in the empty and the populated state, and no "Written by" on the band
  itself.*
- **`CACHEABLE`** in [`lib/api.ts`](../../src/web/lib/api.ts), if the mode has a GET.
  *[`tests/cacheable-covers-artefact-routes.test.ts`](../../tests/cacheable-covers-artefact-routes.test.ts)*,
  which derives the list rather than repeating it.
- **The dock's mode page**, and the mode's line in
  [reading-view-overview.md § The modes in the band](reading-view-overview.md#the-modes-in-the-band)
  with the doc that owns it. *[`tests/doc-links.test.ts`](../../tests/doc-links.test.ts), for the
  doc; nothing for the line.*
- **Each voice in its face**: apply the provenance rule in [fonts.md](fonts.md), with a class per
  element in [`voices.css`](../../src/web/voices.css), or `voiceClass` from
  [`voice.ts`](../../src/web/voice.ts) where the voice depends on the data. *[`tests/voices-css.test.ts`](../../tests/voices-css.test.ts) §
  `VOICES_BY_MODE`, a `Record<Mode, …>`: the mode's AI classes, or why it has none. It cannot see an
  element you forgot to name.*
- **Each recurring line at its role's size**: a row's main line, a quotation, an explaining
  sentence, a provenance line, a count or a group heading takes its `--type-*` token —
  [typography.md § Text roles in a band](typography.md#text-roles-in-a-band). *[`tests/type-roles.test.ts`](../../tests/type-roles.test.ts)
  § `REGISTRY`, once you add your lines to it; nothing, if you don't.*
- **What [`Reader.tsx`](../../src/web/reader/Reader.tsx) asks about the mode outside the
  `modeBand()` switch.** A signpost, not a rule: the switch is compiler-checked, and the plain
  `mode === "…"` comparisons elsewhere in that file are not, so a new mode that needs one finds
  them by reading (search the file for `mode ===` and `mode !==`). They decide five kinds of
  thing: **the chrome** (whether a band is open at all, whether the breadcrumbs are drawn);
  **what ← and → step through** (Skim's stops, the quiz, the quotes, Structure's sections);
  **hand-offs that end when the reader leaves a mode** (Chat's, the quiz's arrival, the chat list
  asked for again on leaving Chat); **the Dock press** (Plain pressed with nothing left to close;
  a chat opened from the drawer while Chat's band has stepped aside); and **overlays, and what is
  drawn in the prose** (no floating chat over Chat or Learn; the comment and annotate boxes offer
  a placement only in Referee; the quote card knowing it is already in Quotes; Skim's door after
  the current stop).
  If the mode has **sub-modes**, two typed tables ask for it by themselves: `subModeViews` in
  `Reader.tsx` (§ `surface`, what counts as the reader having chosen something else) and
  `SUB_MODE_SELECTS_A_BAND_FOR` in
  [`ModeBoundary.tsx`](../../src/web/reader/ModeBoundary.tsx) (the reset key: whose band the
  sub-mode chooses). *The compiler, for the two tables; nothing, for the comparisons.*

A mode that shows nothing generated — Plain, Search — stops here.

## Patterns requested for existing modes

Nothing checks these. Each was asked of a particular mode and later implemented by the other named
modes; each item points to the mode doc that holds its machinery.

- **Generated Glossary, Quotes and Bibliography items are marked in the main text in every mode.**
  Asked first of
  the Glossary (Greg, 2026-08-26: *"Glossary entries should always be underlined in the verbatim
  text column, even outside Glossary mode"*), then of Quotes, then of what is now Bibliography:

  > And (just as we do with quotes and glossary), once generated, we should always visually
  > indicate Citations somehow in the main text (with tooltip/clickable, that pops up a panel for
  > the citation with various useful information & actions.
  >
  > — Greg, 2026-09-12 (SPIDERYARN-READING2-3M,
  > [260916b](../plans/260916b-citations-marked-in-the-prose-and-a-clearer-find-it-button.md))

  How it was done without making every reader fetch every list:
  [260908i](../plans/260908i-quotes-marked-in-the-prose-in-every-mode.md), and
  [bibliography.md § Marked in the prose, in every mode](bibliography.md#marked-in-the-prose-in-every-mode).
- **The rated lists in Glossary and FAQ open in a prioritised order, with a threshold the reader
  can move.**

  > perhaps we could even consider using the same approach we use for the glossary and other
  > places, where we give each question a rating for something like how difficult and how
  > central, as well as the ordering. And that way then we could have a prioritized ordering by
  > default with a threshold
  >
  > — Greg, 2026-09-29, of FAQ (SPIDERYARN-READING2-5D,
  > [260929g](../plans/260929g-faq-difficulty-centrality-and-a-threshold.md))

  The machinery is [`src/web/threshold.ts`](../../src/web/threshold.ts) § `applyThreshold` and
  [`ThresholdSlider`](../../src/web/ThresholdSlider.tsx); the reasoning is
  [glossary.md § The threshold, and whose it is](glossary.md#the-threshold-and-whose-it-is) and
  [faq.md § A few big questions first](faq.md#a-few-big-questions-first-and-a-threshold).
- **A mode whose items are anchored to blocks is a candidate for Marginalia**, shut by default.
  Asked when FAQ, Bibliography, Debate and comments went there:

  > And make a note in new-mode.md and/or docs for Annotation mode that we should keep an eye out
  > for where new mode-items might be useful to include/display in Annotations mode.
  >
  > — Greg, 2026-10-01 (SPIDERYARN-READING2-82,
  > [261002b](../plans/261002b-marginalia-shows-faq-citations-debate-and-comments-shut-by-default.md))

  So when you add a mode, ask whether its items belong in the right-hand column.
  [marginalia.md § Keep an eye out for new kinds](marginalia.md#keep-an-eye-out-for-new-kinds) says
  what adding one takes, and which kinds are not there yet.
- **An item can start a chat about itself, and the chat and the item each lead to the other.**
  The item's *Ask in chat* (Chat's icon, its words in a card) starts the chat; once there is one,
  the item shows its mark (the count and the chat's gist) in the button's place, a second press
  from anywhere reopens it, and the chat has a line back to the item.

  > any time we want this kind of same idea of Ask in Chat takes you to a chat thread, there's a
  > way to get back. Ideally then there's a summary of the chat thread in that caller mode, and
  > then you can also go from the caller mode to the chat, and it sort of indicates that there is
  > an existing chat. And maybe we make a minimal note in the docs for mode.md or wherever about
  > this pattern.
  >
  > — Greg, 2026-10-09 (spya-pdpnjf,
  > [261010s](../plans/261010s-ask-in-chat-resumes-its-thread-and-becomes-an-icon.md))

  Which modes have it and the twelve steps to add it to another:
  [chat-from-a-mode.md](chat-from-a-mode.md).

## The card on the button

Both halves of the card are `MODE_CATALOG` fields, so the compiler asks for them; what it cannot ask
for is that the second one is worth reading. The rule is
[tooltips.md § `ControlTip`](tooltips.md#controltip-which-is-what-most-of-them-are-now):

> The first sentence is what a reader could have guessed by pressing the control; the second is what
> they could not — where the answer comes from, what it costs, or what the control does *not*
> promise.

So `description` is the mode in one fragment — it is also what the command bar draws inline beside
the name, which is why it stays short — and `how` is the half a press would not have told them. For
the current modes that is almost always one of three things: **it reads something already built**
(Structure), **its content is a model pass over the article, written once and
stored** (Summary's plain-words levels, Glossary, Ideas, Quotes, Timeline, Reception, Claims, Bibliography, FAQ, Skim and Diagram's Sketch
or Illustrated picture — the artefact-backed surfaces a press on the reading view can start paying
for, `MODE_TARGET` in [`activation.ts`](../../src/web/activation.ts)),
or **it waits on the reader's own words** (Search, Chat, Referee, Learn). Plain is the remaining
one and generates nothing at all.

Five things to get right, and the first is the one that cost this field a whole review round:

- **Write about the mode, not about pressing the button.** The same string is read on four surfaces
  at least — the segment on the reading view, the links on the metadata page
  (which navigate and arm *nothing*), and either of those seen by a visitor, who gets an explanatory
  band rather than a generator. So *"opening it runs a model pass"* is false on three of the four.
  Four of the then fourteen cards opened that way in first draft (2026-09-07) and every one was caught by a cross-family
  review rather than by anything in the diff. *"One model call over the article, written once and
  then stored"* says the same thing and is true wherever the card is read — and it is what makes
  `how` an intrinsic fact about the mode rather than a Dock string parked in a shared module, which
  is the argument for it living in the catalog at all.

- **No price.** Say that work starts and roughly how long it takes, never what it costs. The command
  bar marks a generating row with the single muted word `generates` and no figure, because a bar
  with a price on it would be more disclosed than the button beside it
  ([reading-view-overview.md § The command bar](reading-view-overview.md#the-command-bar)) — and a
  tooltip on that button is the same surface. Diagram's empty state is the one place the number is
  said out loud, and the card points at it rather than repeating it.
- **Not the first paragraph again.** The cheapest way to fill `how` is to reword `description`, and a
  hover that costs a reader 300ms to learn nothing they knew is worse than no card at all.
- **Not something already on screen.** The band this button opens says its own thing, and the
  visitor's sentence is `markedModes`' — neither belongs here as a second copy.
- **Read it out of the source before you write it.** The known failure of this job is a *plausible
  invention* in the second paragraph: four of the nine cards on the shelf's action row were false in
  first draft, and two of the mode cards were thrown away for the same reason
  ([260907b](../plans/260907b-rich-tooltips-on-the-dock-modes.md) has both, and the table of where
  each claim was checked). The restatement check can see a card arguing with itself and cannot see
  one arguing with the code.

*[`tests/dock-mode-tooltips.test.tsx`](../../tests/dock-mode-tooltips.test.tsx) — that both exist,
that the second is not a copy of the first, that no price crept in, and that every mode's card opens
in **both** arms of the bar: the segment on the reading view, and the links on the metadata
page, which are a different component and were the arm left carrying a `title` attribute.*

## Moving a mode in or out of the switch

Three edits, and the second is the point:

1. **The `experimental` flag on its `MODE_CATALOG` entry**, [`src/mode-catalog.ts`](../../src/mode-catalog.ts)
   — it was on the `MODES_UI` row until 2026-09-07. That is the whole of the behaviour — the route,
   the band and the URL do not change, and a hidden mode was always reachable by `?mode=…` anyway.
   **With one exception since 2026-09-30: a mode whose press makes something** joins or leaves the
   steps queued on import, and `tests/auto-modes.test.tsx` is red until
   [`src/auto-mode-steps.ts`](../../src/auto-mode-steps.ts) follows — a per-import cost, so say it
   in the plan (Marginalia, [261005d](../plans/261005d-marginalia-out-of-the-experimental-switch.md)).
2. **Its name in `BEHIND_THE_SWITCH`**, [`tests/dock-experimental-modes.test.tsx`](../../tests/dock-experimental-modes.test.tsx).
   An independent copy of the policy on purpose, so that nobody moves a mode in or out of every
   reader's bar by editing one boolean: change the flag alone and six of that file's tests go red,
   in either direction. Deriving the list from `MODE_CATALOG` would assert that the bar draws what
   the table says, which is what `visibleModes` *means* — a check that cannot fail. GPT Sol weighed the
   alternatives on 2026-09-06 and this is the one it kept.
3. **The row, and the reason, in [experimental-features.md](experimental-features.md)** — going in
   or coming out, say why. That doc owns the argument.

**Nothing counts the modes, anywhere, and it must stay that way.** Promoting Quotes on 2026-09-06 was
one line of behaviour and 86 of bookkeeping, because "nine of fourteen" had been restated in five
source comments, two docs and a pile of assertions — and one of the two literal lists had already
drifted wrong and gone on passing, since a stale name in a `not.toContain` loop is a weaker
assertion rather than a failing one. Assert identities against `BEHIND_THE_SWITCH`; derive
everything else from `MODES`.

## The artefact, if the mode shows one

It starts at `ArtifactKind` and `ArtifactMap` in
[`src/store/artifacts.ts`](../../src/store/artifacts.ts) and `StepName` in
[`src/types.ts`](../../src/types.ts). **The compiler then asks for a row in each of these**, every
one of them a total record, so the new kind or step stays red until it has one: `SHAPE` and
`STAMP_SOURCE` (`artifacts.ts`), `STEP_BUDGET_MS`
([`src/jobs.ts`](../../src/jobs.ts)), `STEPS` ([`src/pipeline.ts`](../../src/pipeline.ts)) and — via
`StepsMissingFromOrder` — `STEP_ORDER`, which moved to
[`src/step-order.ts`](../../src/step-order.ts) on 2026-09-04 so the browser could read the order
without naming a server module, and which `pipeline.ts` re-exports; `ARTICLE_OUTPUT_FORMAT`
([`src/pipeline.ts`](../../src/pipeline.ts)), each article stage's answer format; `TASK_TIER`, `TASK_WIRE`, `MODEL_ENV_VAR`,
`STAGE_EFFORT` and `ARTICLE_RENDERER` ([`src/models.ts`](../../src/models.ts));
`REVISION_CARRY_POLICY` ([`pg-revisions.ts`](../../src/store/pg-revisions.ts)); and `ArticleReader`
([`contracts.ts`](../../src/store/contracts.ts)) with its adapter,
[`pg.ts`](../../src/store/pg.ts), *annotated* rather than
`Pick`-cast. (`DECODERS`, the filesystem adapter's per-kind decode table, was on this list too until
`artifacts-fs.ts` was deleted 2026-09-05; there is no Postgres equivalent, because the columns need
no decoding.)

Then the residue nothing refuses at compile time:

- **The SQL CHECK on `revision_step_runs.step_name`** — a migration is the truth and the literal in
  [`src/db/schema.ts`](../../src/db/schema.ts) is a hand-kept copy, because `drizzle-kit generate`
  cannot see a CHECK expression. *[`tests/db-step-constraint.test.ts`](../../tests/db-step-constraint.test.ts)*
  compares the last `ADD CONSTRAINT` in the journal's migrations with `STEP_ORDER`, both directions.
- **The per-kind GET route** in [`src/routes.ts`](../../src/routes.ts); each carries a different
  staleness contract, which is why there is no generic one. *Nothing.*
- **The put-chain in [`src/store/export.ts`](../../src/store/export.ts)** — one `await put(…)` per
  artefact, and a missing line exports nothing and says nothing. *Nothing.*
- **`PUBLIC_PROJECTIONS` and the public DTO** — and a visitor may read it by default. A mode that
  stores what it generates shows the stored output to a visitor on a public article, and only
  *making* it is the owner's; `owners-only` is for a mode whose stored output is the reader's own
  writing (Chat, Learn, Referee). Four modes took `owners-only` as "a staging decision" and a
  visitor was refused a Skim that had already been paid for —
  [the postmortem](../postmortems/260929a-one-policy-row-decided-who-may-make-a-mode-and-who-may-see-it.md):
  [`public-reader.ts`](../../src/store/public-reader.ts) and
  [`src/public/dto.ts`](../../src/public/dto.ts).
  *[`tests/store-revision-columns.test.ts`](../../tests/store-revision-columns.test.ts)* pins each
  read's projection exactly against `REVISION_READ_POLICY`'s grants;
  *[`tests/public-dto.test.ts`](../../tests/public-dto.test.ts)* pins the keys a public DTO may emit,
  against inputs deliberately over-full so a projection that copied its argument would fail.
- **And if what a visitor reads is a *table* rather than a column on the revision**, four more
  things, learned by doing it twice on 2026-09-04 (comments, then saved searches —
  [260904c](../plans/260904c-more-modes-on-a-shared-link.md)). A mode whose content is the
  **reader's own work** is a different job from a mode whose content is a generated artefact:
    - **its own query in `public-reader.ts`**, naming its columns and **repeating `publicSlug` in
      its own `where`**. Resolving an article id and handing it to the owner's reader is the exact
      escape hatch *[`tests/public-imports.test.ts`](../../tests/public-imports.test.ts)* exists to
      close, and that test's **table allowlist** has to be widened deliberately, with the three
      sentences its docblock demands written about the new line;
    - **the row filters in SQL, never in a `map`** — a filter in a projection is one satisfied
      typechecker away from being widened, and a row that was never selected has to be put back on
      purpose. *[`tests/public-reads.test.ts`](../../tests/public-reads.test.ts)* reads them off the
      generated statement;
    - **an `access` union on the panel**, whose visitor arm carries **none of the verbs** rather
      than a `readOnly` flag beside them — and none of the fetch state either, since a visitor makes
      no request. React forbids a conditional hook, so the owner/visitor seam is a component
      boundary ([reader-capability.ts](../../src/web/reader-capability.ts));
    - **a second fixture article in the Postgres test**, private, with rows of its own. With one
      article in the fixture a query filtering on nothing returns the same rows as one filtering
      correctly, so the predicate is untestable —
      *[`tests/public-visibility-pg.test.ts`](../../tests/public-visibility-pg.test.ts)*.
- **A read that failed, and a forced re-run** — signposts, both since 2026-10-04
  ([261004c](../plans/261004c-sweep-cluster-5-a-failed-read-can-be-retried-and-says-a-readers-sentence.md)).
  The panel draws [`ReadError`](../../src/web/ReadError.tsx) with the hook's `retryRead`, and the
  panel is a row in *[`tests/read-error-matrix.test.tsx`](../../tests/read-error-matrix.test.tsx)*,
  whose second half fails a `useOrderedRead` caller that is neither a row nor a named exclusion.
  **Once the server has said "none yet" for this article, a failed read does not unsay it**: a
  failed refresh or a failed *Try again* ends at `none`, with the failure shown beside the empty
  state and its Generate button, never at `error`. Only a failed *opening* read — nothing ever
  answered — ends at `error`. Each hook keeps the slug the server last said "none yet" for in a
  `saidNoneFor` ref, read by its catch; Thread's `answered` ref (`useArticleThread.ts`) was the
  precedent. The cost, accepted: the reader can start a run while the app does not know whether
  one has landed since — and so can a mode press made in that state, which `useAutoRun` reads as
  *none* and spends on, once. Twelve modes dropped the button there until the owner's answer:

  > ok, i'll go along with you on this. I don't quite follow
  >
  > — Greg, 2026-10-07, relayed by the Overseer

  ([261007g](../plans/261007g-keep-the-generate-button-and-drop-the-unused-queue-column.md);
  the rows are "Try again answered by another failure, after none yet" in the matrix test.) A
  forced verb goes through `useRewriteHold`
  ([`rewrite-hold.ts`](../../src/web/rewrite-hold.ts);
  [reader-profile.md § Regenerate waits for its own result](reader-profile.md#regenerate-waits-for-its-own-result)),
  every forced control in the panel honours `rewriting`, and the mode is a row in
  *[`tests/rewrite-hold.test.tsx`](../../tests/rewrite-hold.test.tsx)*, whose second half (since
  2026-10-07) fails a file under `src/web` that writes a `force` into a request and is neither a
  row's hook nor a named exclusion. It cannot see whether each forced control in your panel honours
  `rewriting`; the row's `forced` list is where you say which they are.
- **Pressing the control that opens it — a mode button, a sub-mode chip — runs the job when there
  is nothing there**; arriving does not. (One view starts on arrival instead: the thread, since
  2026-10-03 Summary's Thread view rather than a mode, kept the rule Greg asked of its page on
  2026-09-12 — `useAutoRunOnArrival` in the same file — and last-view's `opensTheThread` drops the
  mode from a restore that would open it, so a restore cannot spend. A new mode that wants the same
  needs both halves.)
  [`useAutoRun.ts`](../../src/web/useAutoRun.ts) is the whole rule, and
  [reading-view-overview.md § True across the whole view](reading-view-overview.md#true-across-the-whole-view)
  is why. *Nothing.*
- **`PROMPT_VERSION`, bumped, whenever you change what the prompt asks for** — the
  stamp says which prompt wrote the artefact, and an unchanged one makes every
  stored artefact claim it was written by the prompt that ships. Where the stage
  also has an `outdated` comparison ([`pg.ts`](../../src/store/pg.ts)) the bump
  marks old artefacts outdated — re-run from Metadata if wanted, but **not announced in the
  panel** (Greg, 2026-09-29, SPIDERYARN-READING2-55;
  [260929c](../plans/260929c-no-notice-when-a-mode-was-made-by-an-older-prompt.md)); only a
  *stale* result, where the article moved, gets a banner. `structure`'s
  is a stamp and nothing more; `labels`' has no comparison either but is inside
  `batchFingerprint`, so it invalidates checkpoint reuse. Check the version is
  *one* constant before you bump it: `sketch` had two literal
  copies in two files until 2026-09-03 — `SKETCH_VERSION`, which is what gets
  stamped, and `PROMPT_VERSION`, which is what gets compared — so bumping either
  alone marked every sketch outdated including one generated a second later.
  *Nothing.*

## The words the mode puts in front of the reader

A new mode's prompt takes the shared plain-words rule, `plainWords(...)`, naming each kind of text
it writes — [prompting-guide.md](prompting-guide.md) is the rule, the trade-off and how to measure a
change. If it is handed the whole article, it also takes `paperwork(kind)`, so the authors' list,
the acknowledgements and the funding stay out of what it writes, or it is listed in
`PAPERWORK_EXEMPT` with the reason (`tests/paperwork-coverage.test.ts` holds both) —
[prompting-guide.md](prompting-guide.md). If the model answers in JSON, the request sends a strict schema through
`withMessagesJsonSchema` (or `withChatJsonSchema`) — no `enum` of block ids, and the ids still
resolved after the parse — [prompting-guide.md § What the model writes back](prompting-guide.md).

## Its cost

**What it paid for is kept.** A model's answer is stored with when it happened, unless saving would
add enormous complexity or the answer is certainly ephemeral or worthless —
[database.md § AI output we paid for is kept](database.md#ai-output-we-paid-for-is-kept).

**Nothing to add, if the mode spends through a pipeline step or an article route** —
[cost-tracking.md](cost-tracking.md) is the three rules that make that true. A step's spend is
attributed to the article by `runStep`, and its `(step, job)` pair becomes its own line in the
**What it cost** section of the metadata page (administrator only); `npm run cost` counts the same
calls by job and category.

Two things to check:

- **A new route answers `article` in the route table** — `"first-capture"` when the slug is capture 1;
  the compiler makes you answer, but it cannot make you answer right. A slug that arrives in the
  query or the body is `"handler"`, and wrapped by hand with `withSpendAttribution`.
- **A new `AiJob` gets a row in `JOB_DISPOSITION`** ([`src/cost-categories.ts`](../../src/cost-categories.ts)),
  or its spend is shown in the `unknown` category. The compiler asks for this one too.

Then generate the mode once on a local article and open the metadata page: the mode's line should
be there. `/admin/costs` grouped by *mode or task* should show it too, under the name you expect
([admin-costs.md](admin-costs.md)). What these checks cannot catch — a call that goes round the
gateway to a provider the scan has never heard of — is in
[the 2026-10-05 audit § 5](../investigations/261005a-cost-tracking-audit-accuracy-and-completeness.md#5-will-new-work-be-tracked-without-anyone-remembering).

**Its cache group.** If the mode's marked article block is byte-identical to the shared `articleText`
or `articleWithIds` prefix, add it to `ArticleStage`, then give it a row in `STAGE_EFFORT` and
`ARTICLE_RENDERER` ([`src/models.ts`](../../src/models.ts)); once it is in that union, the compiler
asks for both. Same effort and renderer mean one group. Choose them for what the mode writes, never
to join a group, and say in the row's comment which group that puts it in, or that it is alone. If its
bytes cannot share — Bibliography's whole-document rendering and Illustrated's fenced rendering are the
examples — leave it out of `ArticleStage` and say why there instead. Expect a group to save almost
nothing: modes are separate jobs, and an ordinary stage marks its article only when another group
member is in that same job. **If the mode makes several calls over one article itself**, it owns a
different shape: stagger them on `MeteredCall.onStart` as Simple does rather than firing them together
— [prompt-caching.md § What production actually does](prompt-caching.md#what-production-actually-does).
*[`tests/article-cache-group.test.ts`](../../tests/article-cache-group.test.ts), for the grouping;
nothing for the comment.*

## Retiring a mode

The checklist above read backwards, plus two things adding never needs. Outline was the first to go,
on 2026-09-10, when its nested list became Structure's narrow face
([260910g](../plans/260910g-structure-mode-subsumes-outline.md)):

1. **Take the word out of `MODES` and put it in `RETIRED_MODES`** ([`src/modes.ts`](../../src/modes.ts)),
   pointing at the mode that took it over, so links readers already have land somewhere.
   `modeFromParam` is the one place both the view and the tab title read it.
2. **Give the successor the retired name as an alias** in `MODE_CATALOG` — on the sub-mode row when
   the successor is a sub-mode, so the old word opens the view that replaced it — and rewrite any
   `description` or `how` —
   the successor's and its neighbours' — that named it.
3. **The compiler lists the totals**: every table in [§ The client](#the-client), and in tests
   `BAND_SAYS`, `SPENDS`, `DRAWS` and `GENERATES`.
4. **The suite lists the rest**, and only the suite: `visitor-gaps`' `ALWAYS_FREE` and gap walk,
   `page-title`'s `named`, `BEHIND_THE_SWITCH`, `last-view`'s mode list, `shared-inventory`'s
   `WIRE_ROW` (any wire key the retired mode owned — Outline had `arc` and `navLabelStatus`) and its
   always-shares list, the rewrite targets in `address-settling` and `public-read-rewrite`,
   `SILENT` in `every-mode-says-which-passages-it-marks`, and the band shapes in
   `mode-surface-changes-no-markup`.
5. **Any rewrite that produced the retired mode** now produces its successor (the `lift…` rewrites
   in `settleAddress`, [`src/web/router.ts`](../../src/web/router.ts) — [url-state.md](url-state.md)), and the mode's line in
   [reading-view-overview.md § The modes in the band](reading-view-overview.md#the-modes-in-the-band)
   says where it went.

**A retired word for a mode that is not a band does not go in `RETIRED_MODES`**, which maps only to
band modes (`BandMode`). Marginalia's old word, `annotations`, has to land on the `?margin=1` switch
instead, so it is translated there by `isMarginaliaModeWord` in [`src/modes.ts`](../../src/modes.ts),
which the Reader, the Dock's links and the remembered last view all ask —
[261001n](../plans/261001n-rename-annotations-mode-to-marginalia-and-the-three-column-interface-vision.md).

## Renaming a mode

A rename is [§ Retiring a mode](#retiring-a-mode) for the old word, plus renaming everything stored
under it, in the same piece of work:
[rename-or-move.md § A rename on screen is a rename all the way down](../reusable/rename-or-move.md#a-rename-on-screen-is-a-rename-all-the-way-down)
(Greg, 2026-10-06). The TypeScript unions (`MODES`, `StepName`, `Task`) and their total tables go
red by themselves. These do not all, and `debate` is the specimen each was checked against on
2026-10-07; it was renamed by this list on 2026-10-09 (plan
[261009w](../plans/261009w-peer-review-becomes-sources-all-the-way-down.md), Stage 3), so each line
says `debate` as it was and the name it is now:

**Where a mode's name is stored**

- [`src/db/schema.ts`](../../src/db/schema.ts) § `articleRevisions` — the jsonb column named for
  the mode (`debate`, now `reception`: an expand migration added the new column and a trigger kept
  the old one equal for the deploy, and a contract migration dropped it — plans 261009w, 261227b).
  *Silent in the worst way:* `drizzle-kit generate` asks create-or-rename, and
  without a TTY it cannot take the answer —
  [database.md § That rename question needs a terminal](database.md#that-rename-question-needs-a-terminal-and-without-one-you-get-silence);
  the migration itself is [database.md § A new migration, in five lines](database.md#a-new-migration-in-five-lines).
- Same file § `revision_step_runs_step` — the hand-kept CHECK listing every step name, and the rows
  under it. *Loud:* [`tests/db-step-constraint.test.ts`](../../tests/db-step-constraint.test.ts).
  `jobs.steps[].name` and `jobs.reset.regenerate[]` hold the step name too, in jsonb. *Silent.*
  `jobs.work_key` hashes the ordered step names (`workKeyFor` in
  [`src/store/jobs.ts`](../../src/store/jobs.ts)); the Skim migration deliberately kept it, accepting
  a possible duplicate run across the deploy window.
- [`src/reception.ts`](../../src/reception.ts) § `PROMPT_VERSION` — stored in the artefact's `version` and
  `revision_step_runs.prompt_version` (still `debate/7`). A rename alone keeps this tag, as the Skim precedent did;
  changing it would mark unchanged output outdated. *A string, not checked by the compiler.*
- [`src/db/schema.ts`](../../src/db/schema.ts) § `chat_threads_origin_mode`, `chat_threads_origin_sources_claims`,
  `chat_threads_origin_reception`, `chat_threads_origin_lens_reception_only` — the mode as a chat's origin, with `ORIGIN_MODES` in
  [`src/types.ts`](../../src/types.ts) (`debate` was a claim or a lens; it became `sources-claims`
  and `reception`, and an
  old row was rewritten by its shape in plan 261227b). *The CHECK is loud at write time; the rows need an `UPDATE`.*
- [`src/cost-categories.ts`](../../src/cost-categories.ts) § `JOB_DISPOSITION` (compiler), and
  [`src/step-order.ts`](../../src/step-order.ts) § `currentLedgerName` — `ai_calls.purpose` and
  `ai_calls.step_name` are append-only and are **not** rewritten, so the old job/step name gets a
  row in `RETIRED_STEPS` or `RETIRED_JOBS`. The one canonicalizer is shared by every ledger reader.
  *Silent if forgotten.*
- Same schema § `feedback` — the saved URL and diagnostics (`article.mode`, `job.step`)
  keep old names as evidence. Incoming stale-tab names are normalised in
  [`src/feedback-payload.ts`](../../src/feedback-payload.ts); stored reports are not rewritten.
- [`src/models.ts`](../../src/models.ts) § `MODEL_ENV_VAR` — the key is checked, the value
  (`SPIDERYARN_RECEPTION_MODEL`) is a string, and so is wherever it is set. *Silent.*
- [`src/web/params.ts`](../../src/web/params.ts) — the mode's own URL words (`?debate=` until
  2026-10-09; `?debateby=` and `?debatethread=`, now `?receptionby=` and `?receptionthread=`,
  lifted in `liftLegacySources`) and `CHAT_FROM_WORDS`; the literal query keys are in
  [`SourcesMode.tsx`](../../src/web/modes/sources/SourcesMode.tsx) (`DebateMode.tsx` then). *Silent:* an old link loses the parameter.
- [`src/web/last-view.ts`](../../src/web/last-view.ts) § `REMEMBERED`, `lastViewKey` — localStorage
  keeps `mode=debate` and the mode's query keys in the saved search. Decide which old words restore;
  the Learn precedent also moves a retired query key to `NEVER_REMEMBERED` so an old link still wins.
  *The compiler does not check these strings; `tests/last-view.test.ts` checks the key inventory.*
- [`src/routes.ts`](../../src/routes.ts) and [`src/web/useReception.ts`](../../src/web/useReception.ts) —
  `/api/debate/:slug` (now `/api/reception/:slug`; the old path was an alias for one deploy), also in
  `CACHEABLE` and `NONE_YET_AS_NULL` in
  [`src/web/lib/api.ts`](../../src/web/lib/api.ts). The IndexedDB offline copy stores that URL
  (`keyFor` in [`offline-store.ts`](../../src/web/lib/offline-store.ts)). *The path is a string:*
  renaming it loses the old offline read until fetched again, a cost the Skim precedent accepted.
- [`src/public-types.ts`](../../src/public-types.ts) § `PublicArtefactSet` — the visitor's key.
  *Compiler.*
- [`src/store/export-bundle.ts`](../../src/store/export-bundle.ts) § `REVISION_WRITTEN_ELSEWHERE`
  and the `at("<name>.json")` lines — the file in the owner's zip. A mode with no file there
  (Reception) ships as its column's key in `content/revision.json`. *A file name is a string.*
- [`src/command-pick-catalogue.generated.json`](../../src/command-pick-catalogue.generated.json) —
  *loud:* [`tests/command-pick-catalogue.test.ts`](../../tests/command-pick-catalogue.test.ts)
  fails until `WRITE_COMMAND_PICK_CATALOGUE=1 npx vitest run tests/command-pick-catalogue.test.ts`.
- [`package.json`](../../package.json) § `eval:reception`, and `evals/reception/` (`eval:debate`
  and `evals/debate/` until 2026-10-09). *Silent.*
- [`src/store/contracts.ts`](../../src/store/contracts.ts) § `RateBucket` and `rate_limit_events_bucket`
  — a job's rate bucket (`debate-check`, now `sources-claim-check`). The rows carry the word for a
  day, so the limiter must count both spellings until a contract rewrites them (plan 261227b did). *Silent:* a reset allowance.
- [`src/stale-notice.ts`](../../src/stale-notice.ts) § `STALE_NOTICE_MODES` and its table's CHECK
  — a dismissed notice is stored under the step's word. *Loud at write time.*

**The precedents**

- **Trajectory → Skim**
  ([261001r](../plans/261001r-trajectory-becomes-skim-and-marginalia-rename-audit.md)) is the
  template for a mode with a pipeline step: one in-place migration for the column, the step CHECK
  and `jobs.steps` / `jobs.reset.regenerate` (`drizzle/20261001224759_skim.sql`), and what deliberately
  **kept** the old word — the prompt version tag, the input-hash namespace, `ai_calls`, feedback
  evidence and the immutable `jobs.work_key`.
- **Remember → Learn**
  ([261006a](../plans/261006a-remember-identifiers-become-learn-all-the-way-down.md)) is the
  template for a name stored as a value under a CHECK (`chat_threads.kind`, plus the partial unique
  index rebuilt with the new kind in its predicate), for which old URL words
  get an alias and which are let go, and for the list of what keeps the old word on purpose.
- **Citations + Debate → Peer review**
  ([261009l](../plans/261009l-peer-review-mode-merges-citations-and-debate.md),
  [sources.md](sources.md)) is the template for **two modes merged into one as its
  sub-modes**: both words in `RETIRED_MODES`, one lift from each old address to the sub-mode it
  meant (boot, navigation, Back *and* a restored last view), the old words as the sub-mode rows'
  aliases, one wrapper drawing the two panels under one chip row — and the stored names held, on
  purpose, until the provisional name was confirmed.
- **Peer review → Sources**
  ([261009w](../plans/261009w-peer-review-becomes-sources-all-the-way-down.md)) is the template for
  **renaming a mode whose stored names cannot break a reader across the deploy**: the mode word
  first (the old word in `RETIRED_MODES`, its sub-mode key lifted by the same canonicaliser and kept
  in `NEVER_REMEMBERED`, the old name kept as the mode's alias), then each stored name by expand and
  contract rather than in place, so the old code and the new schema agree for the minutes between
  the migration and the deploy.

**Two cautions.** An ordinary English word ("debate") also matches prose, comments and Greg's
quotes, none of which is renamed. And dated plans, postmortems and applied migrations are history:
they keep their words and their file names; retarget their links to renamed live files.

## Before you call it finished

The dock, the visitor's view, the exported bundle and the offline copy each have a test that
walks `MODES` or `STEP_ORDER`; if yours went green without a new row somewhere, one of the residue
items above is the reason — [silent-success.md](../reusable/silent-success.md).

**What a new mode makes red, measured rather than remembered.** Adding one word to `MODES` and
running `npm run typecheck` gives exactly six source errors and one test error — no more, and the
list is the checklist above with a compiler behind it. Measured 2026-09-06, on
[260906c](../plans/260906c-separate-article-access-reader-composition-and-mode-controllers.md)
§ Stage 4b:

| Red | What it is asking for |
|---|---|
| [`src/title-text.ts`](../../src/title-text.ts) § `MODE_LABEL` | the word a person sees |
| [`src/messages.ts`](../../src/messages.ts) § `OWNER_MODE_NOTE` | the owner's one-line note |
| [`src/web/Dock.tsx`](../../src/web/Dock.tsx) § `ModesMissingFromDock` | a row in the bar, in a run (`group`), saying whether it is gathered under More (`more`) — whether it is behind the switch is `MODE_CATALOG`'s `experimental` now |
| [`src/web/visitor.ts`](../../src/web/visitor.ts) § `POLICY` | what a visitor may see |
| [`src/web/reader/Reader.tsx`](../../src/web/reader/Reader.tsx) § `modeBand()` | the band, or an explicit `null` |
| [`src/web/reader/passages.ts`](../../src/web/reader/passages.ts) § `selectPassages` | the passage slot, or `NO_FOUND` |
| [`tests/public-network-trace.test.tsx`](../../tests/public-network-trace.test.tsx) § `BAND_SAYS` | what a visitor's band says, asserted against the network |

**Re-measured 2026-09-07, adding `structure`: seven source errors and four test errors.** The list
above is unchanged and still complete for `src/`; what moved is the test half, because two tables
written since have the same shape and the same purpose:

| Also red | What it is asking for |
|---|---|
| [`tests/every-mode-draws-its-surface.test.tsx`](../../tests/every-mode-draws-its-surface.test.tsx) § `SPENDS` **and** § `DRAWS` | two errors, not one — what the press buys, and what the band draws |
| [`tests/command-bar.test.tsx`](../../tests/command-bar.test.tsx) § `GENERATES` | whether the bar marks the row `generates`, checked against `MODE_TARGET` from the other side |
| [`tests/voices-css.test.ts`](../../tests/voices-css.test.ts) § `VOICES_BY_MODE` | which of the band's text uses the AI voice under [fonts.md](fonts.md)'s provenance rule (added 2026-10-02, not in either measurement) |

That is the mechanism working rather than drifting: each new table is an independently written
`Record<Mode, …>`, so every one of them adds a place a new mode has to be decided rather than
defaulted. **The count is the thing to re-measure, never the thing to trust** — it is a fact about
today's tables, not a rule, which is why it is written with its date each time.

**And four more tests go red that the typecheck cannot see**, because their tables are keyed on
`string` or written as a `case` list rather than as a `Record<Mode, …>`. Running the suite is the
only way to find them, so run it before believing the compiler was the whole checklist:

| Also red, without a type error | What it is asking for |
|---|---|
| [`tests/visitor-gaps.test.ts`](../../tests/visitor-gaps.test.ts) § `ALWAYS_FREE` **and** the gap walk | two failures — whether a visitor is short of anything, said twice from two directions |
| [`tests/page-title.test.ts`](../../tests/page-title.test.ts) § `named` | the word the tab says, checked against `MODE_LABEL` from the other side |
| [`tests/styles-entry-is-imports-only.test.ts`](../../tests/styles-entry-is-imports-only.test.ts) § `MANIFEST` | **where in the cascade the mode's stylesheet loads**, if it has one. The order *is* the cascade, so a new sheet has to say where it goes and what it sits between |

One test also goes red without the typecheck being run at all:
[`tests/every-mode-says-which-passages-it-marks.test.ts`](../../tests/every-mode-says-which-passages-it-marks.test.ts)
walks `MODES` and requires the new mode to be named a producer or a non-producer — which is the
guard against the cheap wrong fix, quietly adding it to the `NO_FOUND` arm to make the compiler
stop.

**Since 2026-10-02 Help asks too**, with two more `Record<Mode, …>` tables in `src/web/help/`: the
mode's own page, a Markdown file under `pages/modes/` since 2026-10-07 (since 2026-10-09 a
required `## In short` on why a reader would care, then when to use it and how to read it), and
its row in *Which mode when*. Write them for a reader, not a developer —
[help-page.md](help-page.md). Retiring a mode keeps its `/help/mode-…` link working on its own,
through `RETIRED_MODES`.
