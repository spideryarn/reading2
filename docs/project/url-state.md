# URL state

Up: [reading-view-overview.md](reading-view-overview.md)

## In this doc

- [§ The parameters](#the-parameters) — what a `?param=` means, which push and which replace, and which old ones are retired
- [§ The library's own five](#the-librarys-own-five) — the shelf's parameters (there are ten now), and the superseded `?about=` and `?spine=` spellings
- [§ One conversation id, two ways of drawing it](#one-thread-id) — why `?thread=` serves both Chat and the other modes
- [§ Which article is the path](#which-article-is-the-path) — the path/query split, and the old `?slug=` and `#hash` addresses
- [§ Three decisions](#three-decisions) — replace versus push, debouncing, and why the unit is a section
  - [Position replaces history](#position-replaces-history-deliberate-acts-push) — why scrolling never adds a Back entry
  - [The way back](#the-way-back-lives-until-you-leave-the-article) — the pushed entry, the "back to X" chip (which moves the position and leaves the modes alone), and jumps landing centred
  - [The unit is a section](#the-unit-is-a-section-not-a-position) — what `?at=` addresses
- [§ Reopening an article where you left it](#reopening-an-article-where-you-left-it) — the remembered last view, what is never remembered, and the default for a new article
- [§ Why the query string and not the hash](#why-the-query-string-and-not-the-hash) — the double-scroll reason
- [§ The library: nuqs](#the-library-nuqs) — why this library, and what was rejected
- [§ `note` replaces](#note-replaces-even-though-opening-a-dialog-is-deliberate) — `?note=` against `?at=` when both are present

Code: [`params.ts`](../../src/web/params.ts), [`router.ts`](../../src/web/router.ts) (the legacy-address rewrites), [`last-view.ts`](../../src/web/last-view.ts); tests [`url-state.test.ts`](../../tests/url-state.test.ts), [`router.test.ts`](../../tests/router.test.ts).

Everything about *how you are looking at an article* lives in the query string — and, since
2026-08-26, everything about how you are looking at **the shelf** does too
([§ The library's own five](#the-librarys-own-five)). Which article you are looking at is the
**path** — see [§ Which article is the path](#which-article-is-the-path).

**Nothing about *how you are looking at an article* lives in `useState` or `localStorage`**: if a
link should carry it, it is in the URL. Browser storage holds only what belongs to this browser
rather than to the view, and only sparingly and for a stated reason:

> I do still have reservations about caching and browser-storage, so we should use this sparingly
> and for good reason.
>
> — Greg, 2026-10-01

What it holds today: the address you last left an article at
([§ Reopening an article where you left it](#reopening-an-article-where-you-left-it)), and
per-browser preferences and dismissals — hidden shelf
columns (`src/web/shelf-hidden-columns.ts`), the
install and small-screen hints, the chosen microphone and its placement, the offline cache's
partition, the `spya-perf` flag and the auth SDK's session (by `grep -rln localStorage src/web`,
2026-10-01). Every direct access in our code is wrapped because a private window can throw; the auth
SDK owns its own persistence. A new key says in its file's header why it is not in the URL and not a
column.

> Ideally, I would like to be able to remember the state. So if I, for example, scroll down to a
> particular place in the doc for example (or changed something else, etc etc), that should update
> the URL somehow.
>
> — Greg, 2026-08-25

> if I reload the page, I'd like it to return to the same location
>
> Or if I send someone a url

Those last two are not two features. They are one property — **the URL is always current** — looked
at from two sides. Reload reads the address bar; copy-paste reads the address bar. Neither needs any
storage, any server, or any code of its own, and the two can never disagree about where you were.

The code is [`src/web/params.ts`](../../src/web/params.ts) (what a link means) and
[`src/web/position.ts`](../../src/web/position.ts) (the section arithmetic behind `?at=`). Both are
pure and both are tested — [`tests/url-state.test.ts`](../../tests/url-state.test.ts).

## The parameters

| Param | Meaning | History | Example |
|---|---|---|---|
| `cols`, `text` | **Retired on 2026-09-29** with Hierarchy mode, the only thing that read them; both are ignored like any unknown parameter, and `?mode=hierarchy` opens Structure ([260929d](../plans/260929d-remove-hierarchy-mode-and-heading-numbers.md)). They were the gist columns that were on, and reading versus outline mode. | — | — |
| `spine` | whether the bird's-eye rail is on screen. **Absent means on**, in every mode ([granularity-zoom.md § the spine](granularity-zoom.md#the-spine-a-birds-eye-rail)); `0` is the only thing that takes it away. **Read-only since 2026-09-05** — see below | push | `?spine=0` |
| `at` | the section in view, as its first block's id | **replace**, debounced | `?at=spya-tgnssb` |
| `note` | the explanation dialog that is open, as its comment id — [comments.md](comments.md) | **replace** | `?note=spya-k6fpme` |
| `panel` | which drawer panel is open, or absent for a shut drawer — [260825c-bottom-bar.md](../plans/260825c-bottom-bar.md) | **replace** | `?panel=questions` |
| `mode` | which **mode** owns the band between the spine and the prose, absent for `plain` — the article on its own, and the default since 2026-08-31 — [260826a-chat-mode.md](../plans/260826a-chat-mode.md). **A retired mode's name still resolves**, to the mode that took it over: `?mode=outline` opens Structure since 2026-09-10, and `?mode=hierarchy` does too; `?mode=trajectory` opens Skim; `?mode=remember` opens Learn; `?mode=tweets` is rewritten to `?mode=summary&summary=thread` (`liftLegacyTweets` in [`router.ts`](../../src/web/router.ts)) (`RETIRED_MODES` and `modeFromParam` in [`src/modes.ts`](../../src/modes.ts), called by both `modeParam` and the server's `readMode`). The address is not rewritten; it keeps `mode=outline` until the reader changes mode — [260910g](../plans/260910g-structure-mode-subsumes-outline.md) | push | `?mode=chat` |
| `margin` | whether **Marginalia's column of notes** is on, right of the prose — a switch of its own beside `mode` since 2026-10-01, so the notes can sit beside any band; absent is off. **`?mode=marginalia`**, and the old **`?mode=annotations`** from the one day the mode was called Annotations and was a value of `mode`, read as Plain on both client and server and are rewritten on arrival (a *replace*) to `?margin=1`; a remembered one is translated the same way (`rememberableSearch`). Which words count is `isMarginaliaModeWord` in [`src/modes.ts`](../../src/modes.ts). Not `notes`, which is one letter from `note` — [261001i](../plans/261001i-annotations-column-beside-a-band-mode.md), [261001n](../plans/261001n-rename-annotations-mode-to-marginalia-and-the-three-column-interface-vision.md) | push | `?margin=1` |
| `thread` | which conversation is open — **`mode` decides how it is drawn**. **One exception pushes**: an answer's link to another of the reader's conversations is a real link and a navigation they chose, so Back returns to the conversation it was in, and it does not scroll the page ([chat-tools.md § An answer links the conversation it mentions](chat-tools.md#an-answer-links-the-conversation-it-mentions), `threadHref` in [`thread-links.ts`](../../src/web/thread-links.ts)) | **replace** | `?thread=spya-k3m9qt` |
| `guide` | **open this article's guide in Chat**, whether or not it exists yet (one per article, so a link cannot know its id). Chat's band reads it once its list has loaded, opens the stored guide or begins one, replaces `thread` with its id and drops `guide`, so the address becomes the ordinary `?mode=chat&thread=<id>`. Acted on only while `mode=chat`; never restored — [261007j](../plans/261007j-the-guide-a-conversation-about-how-to-read-this.md) ([`params.ts`](../../src/web/params.ts) § `guideParam`) | **replace** | `?mode=chat&guide=1` |
| `chatfrom` | which source Chat's list of conversations is narrowed to: `chats`, `sources` (Bibliography, Reception and Claims together; `debate` and `citations` until 2026-10-09, then briefly `peer-review`, each lifted to it on arrival), `glossary`, `ideas`, `summary` (a chat from the ask box under Brief or Fuller, since plan 261030b), `learn` (Recall and Explore together) or `passage`; absent is All, and so is an unknown word. A word this article has no conversation from is replaced with All once the list has loaded — [chat-tools.md § Chat's list shows every conversation about the article](chat-tools.md#chats-list-shows-every-conversation-about-the-article) ([`params.ts`](../../src/web/params.ts) § `chatFromParam`) | **replace** | `?chatfrom=learn` |
| `term` | which glossary term is selected, absent for a list nobody has picked from — [glossary.md](glossary.md) | **replace** | `?term=spya-h4r2wd` |
| `idea` | which idea is selected, absent for a list nobody has picked from — [ideas.md](ideas.md). Mirrors `term` above in every respect, including the reason it replaces rather than pushes | **replace** | `?idea=spya-k3m9qt` |
| `quote` | which quote is selected, absent for a list nobody has picked from — [quotes.md](quotes.md). Mirrors `term` and `idea` above in every respect | **replace** | `?quote=spya-k3m9qt` |
| `depth` | how deep Skim walks — `1` Gist, `2` More, `3` Most — absent for Gist; or `figures`, the walk through the article's figures, tables and media (since 2026-10-11, [plan 261011b](../plans/261011b-skim-figures-walk-and-structure-figure-marks.md)), which an article with none draws as Gist. Parsed into the client-only `SkimPart`; the stored route's `SkimDepth` never holds `figures`. A switch between a pass and `figures` is one pushed entry, like a depth change. **Always written together with `stop`**, in one `useQueryStates` update, so a depth change and the stop it lands on are one entry. A depth the route does not offer draws the deepest offered below it, and a `stop` on the route wins over it: the asked pass is drawn when the stop is walked in it, otherwise the stop's own — the shallowest it is in. A stop is in one pass ([260929e](../plans/260929e-trajectory-each-pass-walks-only-its-new-stops.md)) unless the route carries it into a deeper one too ([261003l](../plans/261003l-skim-arrows-stay-in-the-band-and-stops-shared-across-depths.md)), so on a route with no carried stop the stop's own pass is always the one drawn. A depth change can land on the stop already stood at; it is still one pushed entry — [skim.md](skim.md) | push | `?depth=2` |
| `stop` | which Skim stop the reader is on — a quote id, so it validates like `quote`; under `depth=figures`, the figure's block id, and one naming no figure falls back to the first. A step along the route (← / →, the band's ‹ ›, the door in the prose) replaces it; a stop on no pass falls back to the asked pass's first stop. A link that carries one scrolls to that stop and flashes it, once, when the band opens | **replace** | `?stop=spya-k3m9qt` |
| `brief` | which Skim route is drawn — an added brief's id (minted by the client, so it validates like `thread`), absent for the default, the route planned for the reader profile and the article's *why you're reading*. `stop` and `depth` are a place **on this route**, so the three are one position: written in one update by the ▾ that switches briefs ([skim.md](skim.md)), remembered together in the last view, and an id the owner has no brief for falls back to the default and is cleared together with its `stop` and `depth`. Like them it outlives a mode switch, so leaving Skim and coming back reopens the brief you left. Owner only; a visitor's Skim ignores it — [plan 261027d](../plans/261027d-several-skim-briefs-per-article-and-a-picker-between-them.md) ([`params.ts`](../../src/web/params.ts) § `briefParam`) | **replace** | `?brief=spya-k3m9qt` |
| `rank` | how the quote list is ordered, absent for `document` — which is the **default**, on Greg's own instruction, unlike the glossary's `sort` below | push | `?rank=prioritised` |
| `bar` | the bar the quotes' prioritised order hides under — `max(importance, striking)`, where the glossary's `gate` is a product. **Absent means nobody has touched it**, which the panel reads as `QUOTE_BAR_DEFAULT` ([`QuotesPanel.tsx`](../../src/web/QuotesPanel.tsx)) | **replace**, debounced | `?bar=0.55` |
| `sort` | how the glossary list is ordered, absent for `prioritised` | push | `?sort=document` |
| `gate` | the bar the glossary's prioritised order hides under — `difficulty × centrality` — **absent means nobody has touched it**, which the panel reads as `PRIORITY_GATE` ([`GlossaryPanel.tsx`](../../src/web/GlossaryPanel.tsx)) | **replace**, debounced | `?gate=0.45` |
| `match` | which matcher search mode is using: the letters you typed (`words`), or what they mean (`meaning`, the default — a quick search first, then the thorough one in its place). `quick` was a third matcher from 2026-10-02 to 2026-10-12 and is still read, as `meaning` — [search.md](search.md) | push | `?match=words`, `?match=meaning` |
| `find` | the literal text being matched, in words mode | **replace**, debounced | `?find=wet+hardware` |
| `run` | which saved meaning-search is showing, absent for the list of them | **replace** | `?run=spya-p7w2dn` |
| `runs` | which saved meaning-searches are switched on, as a comma list of ids (`none` for the empty set); a bad id drops only itself — [search.md](search.md). `?run=` alone is still read, for links from before 2026-08-26 ([`params.ts`](../../src/web/params.ts) § `runsParam`) | **replace** | `?runs=spya-p7w2dn,spya-k3m9qt` |
| `order` | how the results list is stacked: `document`, `confidence` or `prioritised` — the default, and absent, since 2026-09-15 ([search.md](search.md)) | push | `?order=document` |
| `conf` | the bar the search results' `prioritised` order hides under, 0–100, in the unit the rows print. No default: absent means untouched | replace, debounced | `?conf=65` |
| `sources` | which of Sources' ten sub-modes is showing: `where` (*Where it sits*, the default since 2026-10-25, and absent — what came after the piece, what it leans on, and the literature search; the owner's, so a visitor reads it as `bibliography`), `bibliography` (the default until 2026-10-25 — the works the piece cites, [bibliography.md](bibliography.md); an old `?mode=citations` is lifted to it explicitly), `not-cited` (papers close to it its bibliography does not list; the owner's), `links` (the article's own hyperlinks), `reception` (what others have written about the piece itself), `claims` (the list of the claims the piece rests on, and an older search's claim sources under it — [reception.md § The claims list](reception.md#the-claims-list)) `investigate` (questions handed to Chat; the owner's), `digest` (the prose digest of its sources, the owner's, a chip behind the experimental switch — [sources.md § Digest](sources.md#digest)), or one of the two experiments behind the switch, `guess-first` and `evidence-first`, which the tools row offers only with the switch on and which draw whatever it says ([sources.md § The experiments](sources.md#the-experiments)). An unknown value reads as Where it sits, and for a visitor it, `digest`, `not-cited`, `investigate` and the experiments read as Bibliography. The owner's chips are `where`, `bibliography` and `links`, and `digest` with the switch on (or when the address names it); the other four and the experiments are inside `where`, which their chip row lights (`chipOf`). *Papers that cite it*'s *About "keyword"* view is not in the address, on purpose ([sources.md § Where it sits](sources.md#where-it-sits)). Writing it never spends: each sub-mode's work starts on a press, not on arrival ([`params.ts`](../../src/web/params.ts) § `sourcesParam`, [sources.md](sources.md)). **It was Debate's `debate`** (`reception` or `claims`) until 2026-10-09, and then, for the day the mode was called Peer review, `peer-review`; an old `?mode=peer-review&peer-review=X` becomes `?mode=sources&sources=X` the same way, and `peer-review` is never remembered, so a lone old one wins over a stored view. An old `?mode=debate&debate=claims` is lifted to `?mode=sources&sources=claims` on boot, on Back and on a restored last view ([`router.ts`](../../src/web/router.ts) § `liftLegacySources`), and a stray `debate` is otherwise read by nothing | push | `?sources=claims` |
| `receptionby` | how Sources' **Reception** list is ordered: `prioritised` (*as found* — the default, and absent), `date` or `stance` (most critical first), each within Reception's two groups. An order the rows cannot support, or one that would draw the same list, draws *as found*, and the bar presses the order actually drawn ([`reception-order.ts`](../../src/web/reception-order.ts) § `effectiveReceptionOrder`). Claims ignores it: that sub-mode is always grouped by claim. Its own key for `citeby`'s reason. **The old key was `debateby`, and `claim` was a fourth value until 2026-10-03**; `?debateby=claim` is rewritten to Claims at boot and on Back ([`router.ts`](../../src/web/router.ts) § `liftLegacyDebateBy`), while other old values are lifted to `receptionby` | push | `?receptionby=stance` |
| `bears` | Sources' (Claims) **relevance bar**, shown in Claims when some row carries the AI's judgment: how directly a claim row bears on its claim — **the word, not a number**: `loosely`, `partly` or `directly`. **Absent means nobody has touched it**, which the panel reads as `RELEVANCE_DEFAULT` — `loosely`, which hides nothing ([`reception-order.ts`](../../src/web/reception-order.ts)). Claim rows only; a row the AI did not judge is never hidden | **replace** | `?bears=partly` |
| `receptionthread` | which Reception thread narrows its list: a theme's id, or `key` for the key sources; absent is no filter, and an id this Reception search does not have reads as no filter — as does one with no stored row in the sub-mode on screen. The old `debatethread` key is lifted on arrival. **Not `thread`**, which is the open conversation ([`params.ts`](../../src/web/params.ts) § `receptionThreadParam`, [reception.md](reception.md)) | **replace** | `?receptionthread=key` |
| `citeby` | how the citations list is ordered: `prioritised` (the default, and absent), `document` (first cited), `relevance`, `influence` or `date` (oldest first; a list with no year draws first cited) — [bibliography.md](bibliography.md). **Not the glossary's `sort`**: every parameter survives a mode switch, and a shared key would carry one mode's order into the other | push | `?citeby=relevance` |
| `citebar` | the bar the citations' prioritised order hides under — `(2 × relevance + influence) / 3`. **Absent means nobody has touched it**, which the panel reads as `CITATION_BAR_DEFAULT` ([`BibliographyPanel.tsx`](../../src/web/BibliographyPanel.tsx)). Not the glossary's `gate`, which `Reader` reads in every mode | **replace**, debounced | `?citebar=0.55` |
| `faqby` | how the FAQ is ordered: `prioritised` (the default, and absent), `document` (reading order), `centrality` (most central) or `difficulty` (hardest); one the list has nothing for falls back to `document` — [faq.md](faq.md). Its own key for `citeby`'s reason | push | `?faqby=document` |
| `faqbar` | the bar the FAQ's prioritised order hides under — `centrality × (1 − difficulty)`. **Absent means nobody has touched it**, which the panel reads as `FAQ_BAR_DEFAULT` ([`faq-order.ts`](../../src/web/faq-order.ts)) | **replace**, debounced | `?faqbar=0.35` |
| `explby` | how Explanations is ordered: `prioritised` (the default, and absent), `document` (reading order), `difficulty` (hardest) or `centrality` (most central); one the list has nothing for falls back to `document` — [explanations.md](explanations.md). Its own key for `citeby`'s reason | push | `?explby=difficulty` |
| `explbar` | the bar Explanations' prioritised order hides under — `difficulty × centrality`, Glossary's product. **Absent means nobody has touched it**, which the panel reads as `EXPLANATIONS_BAR_DEFAULT` ([`explanations-order.ts`](../../src/web/explanations-order.ts)) | **replace**, debounced | `?explbar=0.20` |
| `event` | which timeline event is selected, absent for a list nobody has picked from — [timeline.md](timeline.md). Mirrors `term`, `idea` and `quote`; the id survives a re-run ([`params.ts`](../../src/web/params.ts) § `eventParam`) | **replace** | `?event=spya-k3m9qt` |
| `structure` | how Structure is drawn: `fisheye`, opened up around the part you are reading (the default, and absent), or `expanded`, every part and section with its gist in one scrolling list, or `figures`, a list of its figures and tables (since 2026-12-24, [261224f](../plans/261224f-structure-figures-submode.md)), or `hover`, Fisheye where a mouse resting on a row goes there (behind the experimental switch, since 2026-10-24, [261024k](../plans/261024k-structure-hover-submode.md)) — [structure.md](structure.md). Nothing to generate in any. [261001q](../plans/261001q-structure-fisheye-expanded-and-arrow-keys.md) | push | `?structure=expanded` |
| `summary` | which of Summary's three views is showing: `brief` (the default, and absent — Greg's 8N, [261002c](../plans/261002c-summary-opens-on-brief.md)), `fuller` or `thread` — [summaries.md](summaries.md), [tweets.md](tweets.md). `simple` was a value until 2026-10-03 and reads as `brief`. Arriving on a length never spends; an explicit press on Summary's button or command row, or on Brief or Fuller, can. **`thread` is the exception**: its band writes the thread when its owner arrives, so a remembered view on the thread is restored without `mode` (below). `?summary=gists` and its partner `?deep=` went with Summary's outline on 2026-10-01: an old link carrying either lands on `brief`, and `deep` is in `last-view.ts`'s `NEVER_REMEMBERED`, so a restored view cannot override that link | push | `?summary=fuller` |
| `diagram` | which of the five pictures diagram mode is drawing, absent for the default `sketch` — [diagram.md](diagram.md) | push | `?diagram=trail` |
| `dx` | on `drift` only: what sideways means — `lanes` (the default) or `spread` | **replace** | `?dx=spread` |
| `dhue` | on `drift` and `trail`: what a dot's colour means — `section` (the default), `progress` or `topic` | **replace** | `?dhue=progress` |
| `referee` | which of Referee's six sub-modes is open: `criteria` (the default), `promises` (`claims` until 2026-10-11, lifted on arrival), `mirror`, `notes`, `candidates` or `hidden` — [referee-mode.md](referee-mode.md) | push | `?referee=mirror` |
| `crits` | which Referee criteria are painting the prose, as a comma list of ids, `none` for the empty set. **Absent is the empty set**: the article is not marked until the reader asks — [referee-mode.md](referee-mode.md) ([`params.ts`](../../src/web/params.ts) § `critsParam`) | **replace** | `?crits=spya-k3m9qt` |
| `refscale` | which diverging colour ramp the whole of Referee mode is drawn with: `rg` (the default, omitted) or `br`. A URL param rather than a column, so it applies to criteria already run; [`params.ts`](../../src/web/params.ts) § `refScaleParam` says whether a control writes it yet | **replace** | `?refscale=br` |
| `learn` | which part of Learn is open: `recall` (the default), `explore` or `quiz` — [learn-mode.md](learn-mode.md). `tutorial` until 2026-10-20, when Recall took Tutorial in: an old `?learn=tutorial` is lifted to Recall on arrival and from a remembered last view ([`router.ts`](../../src/web/router.ts) § `liftLegacyLearnTutorial`). Recall and Explore each open their own one conversation and write its id to `?thread=`. **Switching to Quiz clears `?thread=` in the same navigation**, and a pasted URL carrying both keeps Quiz and drops the thread with a *replace* — a conversation selected and invisible is the state this defines away | push | `?learn=quiz` |

**`key` is not in this table, because it is not view state.** `/read/<slug>?key=<key>` is a private
link, and the key is a credential
([public-readable-sharing.md § A private link](public-readable-sharing.md#a-private-link-the-same-republishing-to-fewer-people)).
No parser owns it and nothing in the app writes it. It stays on the address because nuqs and
`carriedSearch` both keep parameters they do not own, so a mode change, a passage link and the trip
to the Metadata page and back all carry it. It is read in one place
([`src/web/useShareKey.ts`](../../src/web/useShareKey.ts)), never remembered (`last-view.ts` writes
an allowlist it is not on), and taken off the address a bug report records.

**The Learn words said `remember` until 2026-10-06** ([261006a](../plans/261006a-remember-identifiers-become-learn-all-the-way-down.md)). `?mode=remember` still opens Learn, as a retired mode word. `?remember=<sub-mode>` and `?chatfrom=remember` did not carry over: an old link opens Learn at Recall, and Chat's list shows All.

**`referee` and `learn` are `diagram`'s shape, deliberately** — *which thing, within this mode* —
so all three push, and all three land an unrecognised value on the default rather than on an error
page. [`src/web/params.ts`](../../src/web/params.ts) says why beside each parser.

**A sub-mode parameter outlives its mode, deliberately.** `learn`, `diagram`, `referee`,
`summary`, `structure` and `sources` each say *which thing, within one mode*, and the bar's mode
buttons write `mode` alone. So `?mode=chat&learn=quiz` is not a leak: the parameter is read only
by its own mode and does nothing under any other, and it is what makes pressing Learn again
return the reader to the Quiz, or Diagram to the picture last chosen. One return writes a second
key: back to Learn with `learn=quiz` kept also clears `?thread=`, in the same pushed entry,
because Quiz and a selected conversation cannot both be shown
([`sub-modes.ts`](../../src/web/sub-modes.ts) § `returnToSubMode`;
`tests/sub-mode-param-outlives-its-mode.test.tsx`;
[261004l](../plans/261004l-four-small-queued-fixes-fetch-failure-sentences-composer-focus-stale-remember-param-marginalia-head-at-the-top.md) § C).

**`dx` and `dhue` replace where `diagram` pushes**, and the split is the one this
file draws everywhere: `?diagram=` is a *different picture* and Back should undo
it, where the other two are ways of looking at one picture — a reader flicking
between lanes and spread to compare them should not have to press Back eight
times to leave. Same call `?gate=` makes on either side of the same
line.

**Diagram mode's one exception, and it is deliberate**: which sections the
reader has *collapsed* is not in the URL at all. Node ids are positional and a
re-run of `npm run structure` renumbers them ([block-ids.md](block-ids.md)), so a
pasted link would open the wrong sections on an article that had been
re-ingested. `dx` and `dhue` are safe for exactly the reason that one is not —
they are stable words rather than ids, so no amount of re-ingesting can make
them quietly wrong.

Those are all `/read/<slug>`. One more is the Metadata page's own, `/read/<slug>/metadata`:

| Param | Meaning | History | Example |
|---|---|---|---|
| `section` | which Metadata section to **open, scroll to and flash on arrival** — an instruction, not a place: the page carries it out and then takes it off the address (*replace*), and only once the section has actually been found, so a section still mounting is waited for rather than skipped. A closed list, `METADATA_SECTIONS` in [`params.ts`](../../src/web/params.ts) (`ai-processing` and `access-sharing` today); anything else does nothing. Written by the command bar's *Run again* rows, which land a run here rather than in the mode, and by its section rows (*High-powered AI*, *AI processing*, *Access & sharing*). In `last-view.ts`'s `NEVER_REMEMBERED` — [261002c](../plans/261002c-commands-do-more-and-an-interface-model-vision.md) | **replace** | `?section=ai-processing` |

The five below are `/`.

### The library's own five

The homepage was the one page not keeping this rule: until 2026-08-26 its search box was `useState`
and its order was whatever the server had sent, so neither survived a reload and neither could be
sent to anybody. Now:

| Param | Meaning | History | Example |
|---|---|---|---|
| `q` | what is in the shelf's search box — [library.md § Finding an article](library.md#finding-an-article-and-finding-a-passage-in-one) | **replace**, debounced | `?q=seth` |
| `by` | which keys the shelf is ordered by, coarsest first: `added`, `published`, `opened`, `title`, `length`, `opens`, `questions` | push | `?by=length,title` |
| `dir` | `asc` or `desc`, paired with `by` by position. **May be shorter than `by`, or absent, and the rest fall back to each column's own natural end** — newest first for a date, longest first for a length, A-to-Z for a title | push | `?dir=desc,asc` |
| `view` | `cards` (the default) or `table` — the same list, painted the other way | push | `?view=table` |
| `show` | `all` (the default) or `unread`, which is "never opened" | push | `?show=unread` |
| `topics` | the chosen topics' keys, ANDed. A key not among the shelf's topics is never applied while they load, and is dropped — with `replace` — once they have — [shelf-terms.md](shelf-terms.md) | push | `?topics=memory,neural network` |
| `tags` | the reader's own tags chosen in the Tags row, ANDed with each other and with `topics`. A tag no article in scope carries is ignored, and never rewritten away — [shelf-terms.md § Your own tags, in the row above](shelf-terms.md#your-own-tags-in-the-row-above) | push | `?tags=ai,memory` |
| `archived` | `1` when the **Include archived** chip is on: the archived articles join the shelf's one list — sorted, narrowed, searched (passages too) and counted with it, each marked — and the topics' scope — [shelf-terms.md](shelf-terms.md) | push | `?archived=1` |
| `topicsView` | `detail` for one row per topic; absent is the row of pills — [shelf-terms.md](shelf-terms.md) | push | `?topicsView=detail` |
| `public` | `1` when the **Include public** chip is on: what other readers have shared, in its own section under the shelf and narrowed by the same search box — [library.md § Include public](library.md#include-public-and-an-empty-shelf-that-says-where-to-go), [public-shelf.md](public-shelf.md) | push | `?public=1` |

Ten today (`topics`, `archived` and `topicsView` arrived 2026-09-28; `tags` and `public` since); the heading keeps "five" because other
docs and source comments link to its anchor. Each is parsed in [`params.ts`](../../src/web/params.ts) (`library*Param`).

**A list rather than one value**, because a shift-click adds a second sort key, and a compound order
the URL cannot carry is an order you cannot reload into or send to anybody. One key is a list of one.

**`dir` is allowed to be shorter than `by`, or missing entirely.** A default of `desc` would be
right for every key except Title, where it means Z-to-A; so the gaps are filled from each column's
own `sortDescFirst`, read through `naturalDirections` in
[`lib/DataTable.tsx`](../../src/web/lib/DataTable.tsx). That is what makes `?by=title` a link
somebody can type. The conversion both ways lives in
[`lib/table-sort.ts`](../../src/web/lib/table-sort.ts) and is tested there — an id the table does
not have is dropped rather than passed on, because an unknown column sorts by nothing while looking
like it sorted.

**They are not called `sort` and `order`, and that turns out to be load-bearing.** Those two names
are taken, by the glossary's ordering and the search results' ordering, both on `/read/<slug>`. An
ordinary link off the shelf is a bare path (`readHref`) and `carriedSearch` only runs between one
article's own views — but the superseded `/?slug=x` spelling is rewritten to `/read/x` **keeping
every other parameter it arrived with** ([`main.tsx`](../../src/web/main.tsx)), so
`/?slug=x&by=length` really does land on an article page carrying `by=length`. Distinct names are
what make that harmless. A cross-family review found the first version of this paragraph claiming
the boundary was sealed, 2026-08-26. Beyond that: a URL should be readable without knowing which
page it is for, and a table with two rows called `sort` is a table apologising for itself.

The reasoning, including the three sorting rules that fail silently, is in
[260826y-library-sorting.md](../plans/260826y-library-sorting.md).

**Two superseded spellings, both still working.** `?about=1` was the masthead's details disclosure
and `?panel=about` was the drawer panel that replaced it. Both are gone: the article's details are a
page now, `/read/<slug>/metadata` ([260825e-metadata-page.md](../plans/260825e-metadata-page.md)). Old links carrying
either spelling are rewritten to that page before React mounts, by
[`main.tsx`](../../src/web/main.tsx), keeping every other parameter they arrived with. `about=0` is
left alone — it meant the panel was shut, which is not a reason to send anybody anywhere.

**`?spine=` is what this file said would happen, and it is worth keeping the sentence.** Until
2026-08-26 the bird's-eye rail was deliberately *not* a parameter: its visibility was derived rather
than chosen — off in outline mode, ticks rather than labels when the labels would cost a gist column,
both decided by `fitView`
([granularity-zoom.md § fitting](granularity-zoom.md#too-many-levels-fit-the-columns-dont-just-scroll-them))
— and nothing the reader set meant there was nothing to remember. This paragraph then said: *if it
ever gains a toggle it gains a param, and `parseAsBit` is already the right parser for it.* It gained
a toggle, and that is exactly what it cost.

Note which half of the old rule survived. The parameter says **on or off** and the derivation keeps
everything else: full-vs-narrow is still `fitView`'s, because how much room there is was never the
reader's question.

**And then the toggle went again, on 2026-09-05, and the parameter stayed.** Greg: *"we don't need
the 'Spine' button (let's just default to always showing it)"* — so the rail is on wherever nobody
has said otherwise, outline mode included, and nothing on screen writes `?spine=` or `?text=` any
more ([260905d](../plans/260905d-declutter-the-reading-view-top-bars.md)). `?spine=0` is still
honoured on arrival and still hides the rail; `?text=` was too, until 2026-09-29, and is now ignored.

> **2026-09-29: this whole history is moot.** Hierarchy mode, `?cols=`, `?text=` and the `liftStrandedText`
> rewrite are gone; `?mode=hierarchy` is a retired mode that opens Structure, as `?mode=outline` does
> ([260929d](../plans/260929d-remove-hierarchy-mode-and-heading-numbers.md)). What follows is what happened before.

**`?text=0` does not survive arrival, since stage 3 of that plan.** It was the one address the
reader could not leave: the `Text` pill was the only way back to the prose and it went with the bar.
So `settleAddress` rewrites it (`liftStrandedText` in [router.ts](../../src/web/router.ts)) —
**`?mode=hierarchy&text=0` → `?mode=structure`, and the `text` pair is dropped whatever the mode was.**
The target was `?mode=outline` until 2026-09-10, when Outline became Structure's narrow face
([260910g](../plans/260910g-structure-mode-subsumes-outline.md)).

Three things about that rule are not the obvious ones, and each is why it is written as it is:

- **It is the Hierarchy spelling that strands anybody**, not a bare `?text=0`. `inMode` is
  `mode !== "hierarchy"` and `proseVisible` is `modeBand || showText`, so a mode band shows the
  article whatever `?text=` says — `?mode=glossary&text=0` has always been a no-op.
- **The pair is dropped anyway, in every mode**, and that is defusing rather than tidying: leave
  `text=0` on a Plain address and the reader walks into the stranded state the moment they press
  Hierarchy on the Dock, because the parameter is still in the URL.
- **Outline, not Plain** — arbitrated by Fable, 2026-09-05. Neither restores the no-prose state, so
  "honour what they asked for" cannot decide it. What does is that the reader who saved that link was
  looking at a bar that said **OUTLINE**: the old `reading`/`outline` chip flipped whenever `text=0`
  was on, and this file's neighbour calls the compact table "outline mode" throughout. That mode is
  now Structure, whose narrow face is the same nested list, so the reasoning carries over.

The **server predicts the same rewrite** — `readMode` in [read-address.ts](../../src/read-address.ts)
— or the tab would read Hierarchy and be replaced a second later
([page-titles.md](page-titles.md)). It is also out of `REMEMBERED` in
[last-view.ts](../../src/web/last-view.ts): a restore runs after the rewrite, so a stored `text=0`
would walk straight past it.

Deleting the parameters outright would save little — `fitView` still needs a three-state answer, and `Reader` puts
`?spine=` back to *absent* when Search or Ideas opens for a reader who had hidden the rail — and it
is a URL-contract change, which is a different kind of change from taking a button off a bar. So
this is now a parameter with no writer, which is a fair description of a **link format**.

`cols=none` exists because the empty list would otherwise serialize to an empty string, which is
indistinguishable from the parameter being absent — and absent means *automatic*, which is the
opposite of "the reader turned every column off".


### One conversation id, two ways of drawing it <a id="one-thread-id"></a>

`?thread=` names the open conversation and **`mode` says where it is drawn**:

| `?thread=` | `mode=chat` | what you see |
|---|---|---|
| set | yes | the conversation in the band, full width |
| set | no | the same conversation floating over the article |
| unset | either | no conversation open |

So "open in full chat" from the floating panel is `setMode("chat")` and nothing else — the id is
already right.

**A reader's switch to any other mode clears `?thread=`**, in the same pushed entry, and closes an
unsent passage chat with it (its words are kept by block). Until 2026-10-24 the id survived the
switch and the conversation followed the reader into the next mode as the floating panel. Greg,
spya-mj4b56: *"If I switch modes, I've switched away from it."* A sub-mode inside the mode the
reader is in keeps it, and so does a switch to Chat, which draws that conversation in its band.
Back brings it back with the rest of the address. The rule is `leaveTheChat` in
[`Reader.tsx`](../../src/web/reader/Reader.tsx), called by the Dock's `onMode`, including
Marginalia swapping a band out, and `showBand`. Navigations that write their destination and
`?thread=` together also close Reader's local passage target themselves —
[261024r](../plans/261024r-switching-mode-leaves-the-chat.md).

**In `mode=chat` the id has to name a chat.** Learn writes its own conversation's id into
`?thread=`, and it survives a switch to Chat. Chat's band opens only
`chat`-kind conversations, so once its list has loaded it clears an id of another kind, by replace,
and shows the list. Going the other way is one navigation: a press on a Learn row in Chat's list
sets `mode=learn`, `learn=<sub-mode>` and `thread=<id>` together, pushed.

A second parameter was drafted for the floating panel and rejected in review: it would have carried
nothing `mode` does not already carry, and two ids that can disagree is a bug waiting to be written.
See [260826ab-chat-as-gateway.md](../plans/260826ab-chat-as-gateway.md).

**The passage a *new* conversation is about is not in the URL.** Before the reader sends anything
there is no conversation to link to, and the quote is the article's words sitting in their selection
— which [logging.md](logging.md) keeps out of logs, and this keeps out of browser history and out of
any link they share. It lives in component state and is lost on reload, which costs one re-selection.

## Which article is the path

`?slug=` is gone. An article is `/read/<slug>`, and the parameters above describe how you are looking
at it. One rule divides them:

**The path says which article. The query string says how you are looking at it.**

That arrived with the library ([library.md](library.md)) on 2026-08-25, and it is the reason an
article now has an address rather than a setting. `/` is the shelf; **an address nobody minted is
the 404 page**, since 2026-09-03 — it was the shelf until then, on the reasoning that a mistyped
link lands somewhere useful, which is true and silent
([library.md](library.md#an-address-nobody-minted)).

**A mode is a parameter, not a segment.** `?mode=chat`, `?mode=glossary` and `?mode=search` replace
the middle band between the spine and the prose ([260826a-chat-mode.md](../plans/260826a-chat-mode.md),
[glossary.md](glossary.md), [search.md](search.md)).

**The default is `plain` since 2026-08-31**, and it was `hierarchy` before that. Plain is the
article and nothing else — no band — so a bare `/read/<slug>` opens the
prose. (`?mode=hierarchy` used to ask for the gist columns; since 2026-09-29 it opens Structure.)
([plain-mode-and-the-way-out.md](../plans/plain-mode-and-the-way-out.md)). Two consequences at the
time: `?mode=hierarchy` began to appear in copied URLs where nothing had appeared before, since `withMode` in
[`Dock.tsx`](../../src/web/Dock.tsx) omits whichever mode is the default; and **every link written
before that day that said nothing about a mode now opens Plain rather than the hierarchy.** So does
every `?mode=toc` link, from before the 2026-08-29 rename, which used to survive on the
unrecognised-value rule landing it on a default that happened to be the view it named. Greg, asked:

> Can we tidy up/get rid of `toc` altogether. I'm not worried about breaking urls — we're in alpha
> and have no users yet.
>
> — Greg, 2026-08-31

What is left of that rule is still true and still worth having: **an unrecognised mode lands on the
default**, so a link from a future version degrades to the article rather than to an error page.

**And `?mode=` decides which passages are marked, totally.** Five bands publish `Found[]` up to
`Reader` — Ideas, Quotes, Timeline, Referee and Search — and which of those five slots the prose,
the ring and the rail are drawn from is `selectPassages` in
[`reader/passages.ts`](../../src/web/reader/passages.ts): one function, exhaustive over `Mode` with a
`never` default, returning the marks and the open key **together** so they cannot come from
different bands. The nine modes with no passage producer get the shared empty constant by name. It
was two parallel ternary chains inside `Reader` until 2026-09-06, and both ended in Search's slot —
so `?mode=plain` was drawing Search's, correct only for as long as the outgoing band cleared it on
the way out (earlier the same day that clear became a layout cleanup, which is what stopped it
painting a frame). A fifteenth mode is now a compile error there rather than another inheritor
([mode.md](mode.md),
[260906c](../plans/260906c-separate-article-access-reader-composition-and-mode-controllers.md)
§ Stage 4b).

Modes push history, because a mode is where you are rather than a glance. Each
carries its own parameters — `?thread=` for the open conversation, `?term=` for the selected glossary
term, `?run=` for the saved search being shown, all `replace` because stepping between them is
browsing. `?sort=` orders the glossary and `?order=` orders the search results; both push, because
reordering a list is a deliberate act on the view.

**`?sort=`'s default changed on 2026-08-26**, which is worth stating because a default is what an
absent parameter *means*. It was `document`; it is now `prioritised`, so a bare `/read/<slug>` in
glossary mode hides what is below the threshold, and `?sort=document` is the one you now have to ask for. Old
links are unaffected — they all say what they want — and a glossary whose scores cannot support
prioritising falls back to `document` in the panel without touching the URL. See
[glossary.md § Prioritised, which is now the default](glossary.md#prioritised-which-is-now-the-default).

**`?bears=` is the only threshold that carries a word**, and that is a decision rather than a shortcut.
The others sit on scores, so a number is the fact itself; Claims' sits on one of three named
judgments — *loosely*, *partly*, *directly* — and there is a rank inside the panel only because
`applyThreshold` needs one. Putting that rank in the URL would be our arithmetic dressed as a
measurement, which is the composite the feature refused
([260906b § 2](../plans/260906b-an-evaluation-for-debate-mode-and-what-it-finds.md)). A word also needs
none of `snapToStop`'s machinery: it is a stop or it is nothing, and anything else reads as untouched.

**`?name=` was the first such threshold, and it is retired** (2026-10-03): Reception's identification
bar — `named`, `quoted` or `linked` — whose default, `quoted`, hid the citing papers and published
replies the search was changed to find
([postmortem 261003h](../postmortems/261003h-debate-default-bar-hides-the-citing-papers-the-search-was-changed-to-find.md)).
Nothing reads it now, so a link carrying it shows every row; Reception draws the title-only rows
under their own heading instead ([`reception-levels.ts`](../../src/web/reception-levels.ts)).

**`?gate=`, `?bar=` and `?conf=` are deliberately left without parser defaults**, which is the same
call `?cols=` makes and for a related reason. Each carries the threshold its mode hides under, and
the panel — not the parser — resolves an absent one to its own starting constant. Giving them
defaults here would put those constants in two files each and, worse, make *the reader set it to the
starting value* indistinguishable from *the reader set nothing* — a distinction that matters because
the whole condition on the glossary's scores is about the difference between a judgment somebody
asked for and one that simply arrived
([glossary.md § The threshold, and whose it is](glossary.md#the-threshold-and-whose-it-is)). All
three replace rather than push, and are debounced, for the reason `?at=` and `?find=` are: a range
input writes on every pixel of a drag, and Back should undo the decision that got you here rather
than the drag. **`?bears=` makes the same call about the default and, alone, is not debounced**: it
has three stops, so a drag across the whole track writes twice and there is nothing to rate-limit.

`?term=` is in the URL for a reason worth stating: **a selected term underlines every one of its
occurrences in the prose**, so "the article as I am currently looking at it" is not fully described
without it. Sending someone a link to a term sends them the underlines too. `?find=` and `?run=` are
there for exactly the same reason, and it is the same reason a fourth time: a search outlines the
passages that match, so a URL without it shows you a different page from the one you were sent.

**Search mode has six parameters**, which is worth explaining rather than treating as sprawl: one
mode holds a literal matcher and a saved meaning-search pipeline. `match` says which matcher;
`find` holds the literal words; `runs` says which saved quick or thorough answers are showing; and
the singular `run` is its legacy spelling. Its `?order=` and `?conf=` describe the shared results
view. `?order=` is deliberately not the glossary's `?sort=` — two modes' orderings have nothing in
common but the word, and `sort=difficulty` arriving in search mode would be a value with no meaning
that something would eventually have to guess at.

`match` **defaults to `meaning`** since 2026-08-26, and the one consequence worth writing down here
is a URL that carries `?find=` and no `?match=`. There is exactly one producer of those — the
library's passage deep-link — and it now says `match=words` out loud rather than relying on the
default to mean what it used to. Anywhere else, reaching words mode is something the reader did, and
doing it pushed the parameter. See [search.md § The URL](search.md#the-url).

**A third segment says which of the article's pages**, added the same day:
`/read/<slug>/metadata` (and `/read/<slug>/tweets` until 2026-09-29, when the thread became the `?mode=tweets` mode — [plan](../plans/260929f-tweets-become-a-mode-with-a-wide-band-and-block-links.md) — and then, on 2026-10-03, Summary's Thread view; both old addresses now land on `?mode=summary&summary=thread`, on a cold load, an in-app link and Back or Forward, with any carried `mode` or `summary` replaced: `liftLegacyTweets` in [`router.ts`](../../src/web/router.ts), [plan](../plans/261003l-fewer-top-level-modes-tweets-become-summary-s-thread.md)). That does not bend the rule — those are still the
same article, and which page you are on is not something you would want to reset by changing a
parameter. An unknown third segment is the shelf too. The query string travels between all three, so
stepping out to the metadata page and back returns you to the paragraph you left; `?panel=` is the
one thing left behind, because a drawer is not a place you were. The way back is the bar's own
Metadata button, pressed again (or ⌘-Enter): on the metadata page it points at the article with the
same query string, so a second press closes Metadata the way it closes a band — Greg, 2026-10-02,
spya-bpczdx ([261003c](../plans/261003c-glossary-find-more-at-the-top-and-metadata-press-closes.md)). See `carriedSearch` in
[`router.ts`](../../src/web/router.ts) and
[library.md § The routes](library.md#the-routes).

**`/add/<a whole URL>` is the one path whose parameter is not ours**, added 2026-08-26:

> Add a url that I can use to add something directly, e.g. `/add/[my-full-url-here]` or
> `/?add=[my-full-url-here]` or similar
>
> — Greg, 2026-08-26

It bends the rule above rather than breaking it — the path still says *what*, the query string still
says *how you are looking at it* — but what it names is somebody else's address rather than one of
our slugs. Three spellings arrive and one reaches React:

| You type | What happens |
|---|---|
| `/add/https://example.com/x` | rewritten to the encoded form before React mounts |
| `/?add=https://example.com/x` | the same |
| `/add/https%3A%2F%2Fexample.com%2Fx` | what the app itself mints, and what the address bar ends up showing |

**The encoding is not tidiness.** A raw pasted URL with a query string — `/add/https://x.test/a?utm=1`
— has already been split by the browser into a pathname and a `location.search` by the time anything
looks at it, and from there `utm=1` is indistinguishable from one of the parameters in the table
above. Percent-encoding puts the whole address in one path segment, where nothing can take a bite out
of it. `addUrlFrom` in [`router.ts`](../../src/web/router.ts) is handed the whole location for
exactly that reason, and tells the two spellings apart on an exact test rather than a guess:
`encodeURIComponent` escapes both `:` and `/`, so an encoded segment can contain neither and every
URL worth adding contains both.

`/add` and `/add/` with nothing after them are the shelf, where the add box is — the same
"anything else is the shelf" rule as everywhere else on this page. See
[ingest-queue.md § The add page](ingest-queue.md#the-add-page) for what the page then does.

Old `/?slug=x` links keep working. [`main.tsx`](../../src/web/main.tsx) rewrites them to `/read/x`
before React mounts, carrying every other parameter across untouched — the same trick, and for the
same reason, as the `/#spya-…` rewrite below. It uses `replaceState`: the old address is not a page
the reader visited, it is a spelling they arrived in, and Back should not return them to it.

The routing is [`src/web/router.ts`](../../src/web/router.ts), fifty lines of our own rather than a
router library. [library.md § Fifty lines of router](library.md#fifty-lines-of-router-not-react-router)
has the argument, and the load-bearing half of it is about nuqs: told to, it patches
`history.pushState`, so calling `pushState` ourselves means nuqs sees our navigations exactly as it
sees its own. **Told to** is the operative part — `main.tsx` calls `enableHistorySync()`, and until
it did (2026-08-25) none of that was true and a debounced `?at=` write could land on the next
page's URL.

## Three decisions

### Position replaces history; deliberate acts push

> scrolling should replace rather than adding to history because we don't need the back button to
> change scrolling
>
> — Greg, 2026-08-25

So `at` is `history: 'replace'` — the address bar stays current without ever adding an entry. Back
then undoes the last thing you *did*: switched article, toggled a column, went to outline mode. It
never crawls you back up the page one screen at a time, and it always eventually leaves the page,
which a scroll-history would make miserable (browsers throttle rapid Back, so 200 entries is not
merely tedious).

The exception is **a deliberate jump**, which pushes. That is a scroll, but you flung yourself
across the article and may well want it undone. Clicking a gist is the original case; choosing a
question out of the comments drawer is another, added 2026-09-06
([comments.md § Opening a question is a jump](comments.md#opening-is-a-jump)) — and the dialog's
Prev/Next deliberately are *not*, because stepping through twenty questions must not cost twenty
presses of Back. The override is per-call in
[`useReadingPosition.ts`](../../src/web/reader/useReadingPosition.ts) § `jumpTo` — the one
scroll that passes `history: "push"` — and not in the parser.

#### The pushed entry says where you came from

Since 2026-09-06 a jump does not only push: it also **rewrites the entry it is leaving** so that
`?at=` names where the reader was actually standing, and puts a stamp on `history.state` naming that
same place. That is what lets [`ReturnChip.tsx`](../../src/web/ReturnChip.tsx) offer *↩ back to
&lt;section&gt;* on a home-screen PWA, where there is no browser Back to press —
[260906g](../plans/260906g-back-to-where-you-jumped-from.md).

Three things about it are worth knowing before you touch anything near here:

- **The origin is measured, not read.** `?at=` is the wrong thing to stamp, in three separate ways:
  it is absent at the top, it deliberately holds a stale fine block while the reader moves inside one
  section (§ The unit is a section), and a jump's `throttle(0)` *cancels* the write queued behind the
  300ms debounce rather than flushing it. `measureOrigin` ([`keynav.ts`](../../src/web/keynav.ts))
  asks the layout instead.
- **Both writes belong to `watchHistoryWrites`** ([`router.ts`](../../src/web/router.ts)), not to the
  caller, and that is not a stylistic choice: nuqs keeps pending updates in a `Map` keyed by
  parameter name, so two `setAt` calls in one tick are not a transaction — the second overwrites the
  first, one push lands, and the predecessor rewrite silently never happens.
- **What a push does with an inherited stamp is decided, never inherited.** nuqs hands `pushState`
  the *current* entry's state verbatim, so a `cols` or `mode` toggle after a jump would otherwise
  carry that jump's origin by accident. `stampFor` ([`router.ts`](../../src/web/router.ts)) decides
  it instead, from the entry the reader is standing on — see the rule below.

Nothing about it rides along in a shared link: the record lives on `history.state`, per entry, which
is why it is not a `?from=` parameter. The stamp is not a parameter and so is not in § The
parameters; the one place it is written down is
[`jump-history.ts`](../../src/web/jump-history.ts).

#### The way back lives until you leave the article

**Every ordinary push that stays on this article carries the stamp unchanged.** A jump or return
writes its own transition, as the table below says. The ordinary-push rule dates from 2026-09-16 and
replaces the flat rule this section used to state — *any push strips the stamp* — which was right
about a reader who had moved on and wrong about one who had not moved at all. On a phone the mode
band **covers** the article ([narrow-windows.md](narrow-windows.md)), so leaving the mode is the only
way to *see* where a jump landed; the chip was therefore destroyed at exactly the moment it was
needed. What Greg asked for:

> ideally we want things across modes to use reusable machinery so that if we build something like
> that back to X when you click on an entry in a mode, that should be true across citations and
> quotes and ideas and search and everything else that has that similar kind of ability to jump us
> around the article.
>
> So then the back to would work robustly and universally.
>
> — Greg, 2026-09-12 (SPIDERYARN-READING2-41,
> [260916a](../plans/260916a-back-to-where-you-were-survives-a-mode-change.md))

**Or until it has spent thirty seconds without the reader interacting with it**, since 2026-10-18.
The *stamp* lives as above; the *chip* fades and takes it off the entry, exactly as its × does, so
Back is untouched. A mouse resting on it or focus inside it holds the clock, and a new jump restarts
it:

> But after a while, if I haven't clicked it, probably I'm never gonna. And so maybe we could have,
> I don't know, 30 second timeout on it, and after that it just disappears, because otherwise I have
> to dismiss it explicitly, and it's just like a slight distraction.
>
> — Greg, 2026-10-17 (spya-vzrjju,
> [261018e](../plans/261018e-a-tap-on-a-cross-reference-shows-its-card-first-and-the-way-back-chip-goes-after-thirty-seconds.md))

`RETURN_CHIP_MS` in [`ReturnChip.tsx`](../../src/web/ReturnChip.tsx). The band's own pill,
*back to ⟨mode⟩*, does not time out: the band is hidden behind it
([touch.md § A passage link in a covering band](touch.md#a-passage-link-in-a-covering-band-shows-the-passage)).

That is already the design: every band's jump is the `onJump` it is handed, which is `jumpTo` in
[`reader/useReadingPosition.ts`](../../src/web/reader/useReadingPosition.ts), so a mode that uses
it gets the chip with no code of its own.

| The push | The stamp on the entry it creates |
|---|---|
| a jump armed it | new, naming the measured origin, with the journey the reader was on kept behind it in `earlier` |
| the return chip armed it | the journey before the one just undone, or none |
| same pathname | the current entry's, unchanged |
| a different pathname | none |

**The condition is only the pathname, and that is the whole of it.** "Carry it only when the reader
has not moved" was tried first and refused in review: `?at=` names a *section* and deliberately holds
still while the reader moves inside one (§ The unit is a section), so it is not a statement about
where the reader is — and its write is debounced, so whether a genuine move had reached the address
by the time the reader pressed Plain would decide whether the chip survived. The same gesture, twice,
with different answers 300ms apart.

#### The chip moves the position, not the modes

> I think it would be better if it just changed the position, and so if I changed modes since, those
> modes would stay as they are currently.
>
> — Greg, 2026-10-08 (spya-q3dfmw,
> [261008g](../plans/261008g-the-way-back-chip-moves-the-position-and-leaves-the-modes-alone.md))

Until then the chip was `history.go(-depth)`, a Back that walked to the entry the jump had left — and
that entry's `?mode=` came back with its position. Now a press **pushes today's address with only
`?at=` changed** to the origin (removed, for the top), through nuqs's `setAt` like any jump, and
moves the page itself: `beginReturn` in [`keynav.ts`](../../src/web/keynav.ts), beside `beginJump`.
Three things about it were findings, not choices:

- **Through nuqs's queue, not a raw `pushState`.** A raw write makes nuqs abort whatever it still had
  queued, so a mode pressed a moment before the chip would be taken back. Through the queue, the two
  go out in one push. GPT Sol, plan review.
- **It scrolls unconditionally.** The restore effect moves the page only when `?at=` *changes*, and a
  reader who jumped from a section's first block and wandered inside that section already has it in
  the address. GPT Sol, plan review.
- **Repeated presses still unwind the journeys in order**, which used to come free with the browser's
  stack. A press now lands on a new entry and nothing can read another entry's state without going
  there, so each stamp carries the origins of the journeys before it as `earlier` (at most fifty).

The browser's Back is unchanged, and so is now the one that undoes everything: after a return, Back
goes to where the jump had landed, modes and all. **On a phone with a band over the prose**, the
press steps the band aside as a passage link in it would, so the landing is seen and the mode is
kept ([reading-view-overview.md](reading-view-overview.md) has the band; `Reader.tsx` §
`returnFromJump`).

**The stamp's shape is versioned**, `{ v: 3, origin, earlier }`. That is what an older bundle reads
after a rollback, and it must fail *closed*: the v2 parser sees a `v` it does not know, the one before
that looks for `from` and finds none, and both draw no chip rather than stepping some number of
entries to somewhere their label does not name. This code reads v2 `{ v: 2, origin, depth }` and the
older `{ from }` as an origin with no earlier journeys.

#### A jump flashes where it lands

Since 2026-09-28 the prose of the block a deliberate jump lands on washes warm for about a second
([`flash.ts`](../../src/web/flash.ts), called from `beginJump`), so "which one is it" is answered on
the page. It fires when the scroll reports it has **settled** — a glide the reader's wheel cancelled
flashes nothing — and it also fires when the reader is **already there**, which used to do nothing at
all and now answers the question without moving them or costing a Back. The same line as the push:
stepping, Back, the return chip and a pasted link do not flash. Under a band that covers the article
it waits until the prose is exposed; with the prose column off there is nothing to flash.
[260928b](../plans/260928b-one-block-link-component-with-a-rich-tooltip-and-a-flash-on-arrival.md).

#### A jump lands centred, and holds the position until you move

> In the Trajectory mode (and anywhere else that a block-link triggers a jump to the appropriate
> place in the text), perhaps the linked-to block should be vertically-centred on the page so it's
> easy to see its context.
>
> — Greg, 2026-09-29 (SPIDERYARN-READING2-4M)

Since 2026-09-29 every `beginJump` — so every block link in every mode — and every Skim
arrival puts what it was sent to **in the middle of the free area** between the bars and the dock,
rather than its top just under the bars. What it was sent to is the passage when the jump names one
and its marks are drawn (a Skim stop, a quote), and the block otherwise. Something taller than
the free area goes to the top as before: centring a long paragraph shows its middle and hides its
start. Stepping (↑ / ↓, swipes, the comment dialog's ‹ ›), restoring `?at=` (a load, Back, the
chip) and the re-flow re-anchor stay top-aligned — a stride reads down the page, and a restored
position is a top-of-section fact. `ScrollAlign` in [`scroll.ts`](../../src/web/scroll.ts).

**A centred arrival is where the reader is until something else moves the page.** Everything that
asks "where is the reader" — the spy that writes `?at=`, the next jump's origin (so the chip),
`beginJump`'s "already there", ↑ / ↓, `whereIsBlock` — measures at the reading line just under the
bars, and a centred block's top sits below it, so every one of them would otherwise name the block
*above*. Structure's current row (`useColumnContext`, since 2026-10-05) reads at 40% of the window;
a short centred heading sits below that line too. `scroll.ts` keeps one *arrival anchor*, set when
a centred movement settles and cleared by the next movement of any kind or by the reader scrolling;
those callers answer with it while it holds. "The reader scrolling" means a scroll event at
**a different pixel** from the one the arrival
reached: the jump's own scroll event can turn up a second late behind a render, and until 2026-10-05
a clock decided whose it was, so `?at=` was rewritten to the section before the one clicked
([postmortem](../postmortems/261005d-whose-scroll-was-that-decided-by-a-clock.md)). [260929a](../plans/260929a-trajectory-opens-on-stop-one-two-end-of-pass-doors-centred-jumps-compact-position.md)
§ After the plan review, F1.

### Debounced, not throttled

Greg's suggestion, and the right one. Mid-flick the URL is of no use to anybody, so there is nothing
to gain by keeping it live through the movement and something to lose: browsers rate-limit
`replaceState` (~50ms in Chrome, ~120ms in Safari) and warn when you push past it. Waiting for the
reader to settle also means the URL records where they **landed**, rather than every section they
flew over on the way. `POSITION_SETTLE_MS` is 300ms.

### The unit is a section, not a position

> store the section rather than the exact position?
>
> — Greg, 2026-08-25

`?at=` always holds a **block id**. Ordinary scrolling writes the id of the **first block of the
section the reader is in** — depth `leafDepth - 1`, what the reader sees called "Sections"
(`sectionDepth` in [`position.ts`](../../src/web/position.ts)). **When that first block is hidden,
the section's first visible block is written instead**: a section that starts in the front matter
folded away under the title is written as the first block after it, and an id a fold has since
hidden is replaced by the folded heading (`visibleFrom` in [`fold.ts`](../../src/web/fold.ts)), so
that restoring `?at=` never opens something the reader did not open. A deliberate jump may name a
finer block, and the spy preserves it while the reader
stays inside that block's section; that is the paragraph below on what the spy writes. Three things
follow from the unit the spy works in:

- **The update rate collapses.** The example article is 139 blocks but 36 sections, so most scrolling
  writes nothing at all.
- **The URL means something.** "The section that starts here" survives the article being re-extracted
  at a different length. A pixel offset would be a lie the moment anything reflowed — and it reflows
  constantly here, because toggling a granularity column changes every row height.
- **It is a block id**, so it obeys [the one contract](block-ids.md). Position is a block id, never an
  offset and never a selector.

Stated plainly, the cost: after ordinary scrolling, reopening a link puts you at the top of the
section you were in, not on the paragraph you were on. Within a section that is a few paragraphs of
backtracking. A URL last written by a jump to a finer block reopens on that block.

**A section is what the *scroll spy* writes, not a limit on what `?at=` may hold.** A deliberate jump
is allowed to leave a finer block there, and one routinely does: the diagram panel's ↑ / ↓ buttons
step by paragraph on Drift and Trail ([diagram.md § the step bar](diagram.md#the-step-bar-and-the-key-that-was-firing-twice)).
The spy's rule is therefore **"is the reader still inside the section the address already names?"**,
not "does the address equal the section I just measured" — those are the same question only while
every value in the address is a section, and the day one was not, the spy wrote the section's first
block over the paragraph when the queued position write landed. The mark moved and sprang back, and
the next press, computing from the top of the section again, moved nothing at all.

Since 2026-08-31 that panel **measures** the reader's row off the page rather than reading it out of
`?at=`, so the address is no longer the input to its next press — but the rule above stays, because
the address is still what a paragraph-fine jump leaves behind and springing back over it would still
move the mark.

The other half of that rule is that **a jump of ours in flight writes nothing.** `glide`
([`scroll.ts`](../../src/web/scroll.ts)) animates by calling `window.scrollTo` on every frame, so a
long jump fires exactly the scroll events a hand would; without the guard the spy names every section
the page flies *over* and lands holding the destination's section rather than the block the jump was
aimed at. This is not the "was that scroll mine or theirs?" guess the rest of the app refuses to
make — `glideTarget()` is the animation's own handle, and the reader taking over with a wheel or a
finger clears it. It is checked **before** the top-of-the-article branch, or a jump passing near the
top clears the address on its way past.

Both rules are `positionToWrite` in [`position.ts`](../../src/web/position.ts) — pure, so each clause
can be watched failing, which is how they were checked
([`tests/reading-position.test.ts`](../../tests/reading-position.test.ts)). GPT Sol found the glide
half of it in review of the first fix, 2026-08-30. The whole story, including the two commits between
which the assumption stopped being true and why it stayed invisible for five days, is
[260830b-the-spy-wrote-a-section-over-the-paragraph.md](../postmortems/260830b-the-spy-wrote-a-section-over-the-paragraph.md).

**It is emphatically not a node id.** Node ids (`n0003`) are handed out sequentially when the tree is
generated and are regenerated whenever `tree.json` is rebuilt, so a URL holding one would silently
point somewhere else after the next run. Block ids are minted once and preserved. The distinction is
easy to lose because the section *is* a node — hence the id of its first **block**.

## Reopening an article where you left it

> If I close and then reopen an article, it should ideally return me to the position/state/view that
> I was in. It's fine for this to be local to the device/browser, or whatever is simplest
>
> — Greg, 2026-09-05

Everything above is why that was nearly free. The state was already in one string; the only missing
piece was something to keep a copy of it and put it back. So: **the query string is copied into
`localStorage` under the reader and the slug as the reader moves, and put back when that reader
opens that article at an address that says nothing.** (Under the reader since 2026-10-06, because
two readers can share a browser:
[auth.md § Browser storage that is a reader's is keyed by that reader](auth.md#browser-storage-that-is-a-readers-is-keyed-by-that-reader).) [`src/web/last-view.ts`](../../src/web/last-view.ts), pinned in
[`tests/last-view.test.ts`](../../tests/last-view.test.ts), wired into `App` above its auth branches
([`src/web/App.tsx`](../../src/web/App.tsx)). Per-device, no server, no schema — which is what he said was
fine, until 2026-10-29: [§ A browser that has never seen it asks the server](#a-browser-that-has-never-seen-it-asks-the-server).

**This does not make `localStorage` a second source of truth**, which is what the rule at the top of
this file is protecting. What is stored is a copy of an address the reader has already left, read
exactly once — in a layout effect, before anything paints — to decide which address they arrive at.
After that the URL is the only writer, exactly as before, and the two can never disagree because
only one of them is ever consulted.

**The link always wins.** A restore happens only when the incoming address carries **none** of the
article's parameters — not merely none of the remembered ones. So a shared `?at=`, `?note=` or
`?find=` beats this browser's memory outright, which it has to: getting that backwards would mean a
link you sent somebody opened somewhere else on their machine.

Some things are deliberately **not** put back, and the reason is one sentence — a dialog, a drawer,
an open conversation and a search are things the reader **did**, not places they **were**:
`?note=`, `?panel=`, `?thread=`, and search mode's whole matcher (`?match=`, `?find=`, `?run=`,
`?runs=`, `?order=`, `?conf=`).

**And three values of `?mode=` are remembered as *no mode*: `chat`, `diagram` and `learn`.** Each
of those starts something merely by being arrived in — Diagram POSTs `/api/similar` or
`/api/projection` for three of its five pictures, which costs a model call; Learn and Chat both
open a conversation. Their subordinate parameters are still remembered, so pressing Diagram or
Learn later returns the reader to the picture or the half they had chosen. The list is
`NEEDS_AN_EXPLICIT_PRESS` in [`last-view.ts`](../../src/web/last-view.ts), with the evidence for
each beside it. **Summary is remembered as no mode too while its view is the thread**
(`mode=summary` with `summary=thread`, or the older `mode=tweets`): opening the thread with none
stored writes one, and a restore is the one arrival nobody chose. `summary=thread` itself stays
remembered, like the others' subordinate parameters — `opensTheThread`, same file. Two of the three were found by a cross-family review after a survey had reported all
thirteen modes inert — so **check the mode's own hook before adding one back**, and note that a
`?mode=` a reader *sent* in a link is untouched either way: this is only about what is replayed
unasked.

**A parameter this file gains later is neither remembered nor recognised**, and the second half of
that is the one that bites: a link carrying only the new parameter would look like a bare address
and be written over. `tests/last-view.test.ts` scans the client for `useQueryState` keys and fails on
one that neither list has heard of, so the next parameter is a decision rather than an
omission.

### The paragraph you were on, and an arrival that holds

> When I reopen an article that I've already been reading, it should ideally reopen at roughly the
> position where I was on last, where I was, yeah, the paragraph that I was reading most recently.
>
> — Greg, 2026-10-18 (spya-qspg5a)

Two changes since then, both in
[261019a](../plans/261019a-reopen-lands-on-the-paragraph-you-were-reading.md):

- **The stored copy keeps the paragraph, not just the section.** `?at=` stays a section while the
  reader scrolls (`position.ts`), and on Greg's book a section is about 1,650 words. So the spy also
  notes the paragraph at the reading line (`readingRow`), and `useLastView` stores that paragraph as
  `at`. It saves as soon as the note is made, ahead of the address's 300ms debounce, and on an
  address change only while the address still names the `at` the note was made against. A note
  belongs to the `useLastView` that registered it, so it is never saved under another reader,
  article or view (`noteReadingPlace`, [`last-view.ts`](../../src/web/last-view.ts)). A restore
  therefore puts a paragraph in `?at=`, which the app already honoured from jumps: the spy leaves a
  finer value standing while the reader stays in its section. A reload or a copied link then keeps
  that paragraph.
- **An arrival at `?at=` holds until the reader moves** (`arriveAt`,
  [`scroll.ts`](../../src/web/scroll.ts)). The prose face arrives seconds after a cold load and
  rewraps every row above, and the spy used to write down where that left the page. Each reopen
  started a section further back:
  [postmortem 261019a](../postmortems/261019a-a-reopen-drifted-back-a-section-each-time.md).

### A browser that has never seen it asks the server

> I just reloaded this article, and even though I've read it before and I was like halfway through
> it, it hasn't seemed to remember where I was, and it's opened it again at the top
>
> — Greg, 2026-10-29 (spya-e23tee)

His place was in another browser's storage ([postmortem 261029a](../postmortems/261029a-a-place-kept-per-browser-read-as-the-readers-own.md)).
Since then the owner's paragraph is **also kept on the server**, sent with reading time's flush
([reading-time.md](reading-time.md)), and an arrival with **no key** in this browser, signed in, at a
bare address, waits for the owner's article read, which carries it. A paragraph arrives as a restore
does; a row at the top, or reading time with no row, opens plain; nothing anywhere is a first open,
below. A browser with a key trusts its own copy, so laptop, iPad, laptop takes the laptop back to its
own last place — the trade Greg chose (option A of
[q-mpq9dp](../user-feedback/questions/q-mpq9dp.md)). Only the paragraph travels, not the mode.
`settleSavedPlace` and `savedPlaceHref`, [`last-view.ts`](../../src/web/last-view.ts) § The
server's place; plan [261029f](../plans/261029f-your-place-in-an-article-follows-you-to-another-device.md).

### An article never opened here arrives at a default

> When I open an article for the first time, default to Summary/Briefer in left-hand (if there's
> room) and (if there's even more room) Marginalia mode in right-hand
>
> — Greg, 2026-10-04 (spya-ax5tmm)

> yes. but perhaps with a fixed starting message?
>
> — Greg, 2026-10-07, asked whether the guide should replace Summary as that band (q-kgrhm4)

> Actually I think the UI complexity is overwhelming for new users so let's not open Marginalia
> mode by default.
>
> — Greg, 2026-10-11 (spya-mw08mv)

One more case in the same decision, since 2026-10-05
([261005a](../plans/261005a-no-home-icon-beside-the-logo-and-a-first-open-default-of-summary-and-marginalia.md)),
the guide rather than Summary since 2026-10-07
([261007p](../plans/261007p-the-guide-acts-without-a-press-and-opens-every-new-article.md)), and
without Marginalia's column since 2026-10-11
([261011o](../plans/261011o-marginalia-off-the-first-open-and-notes-of-its-own.md)); from 900px it
had arrived at `?mode=chat&guide=1&margin=1`.
A signed-in reader who opens an article at a bare address, in a browser that holds **no key** for
it, arrives at:

| Usable width (rail on) | Arrives at |
|---|---|
| below 700px | the article alone — a band would cover the prose |
| 700px and up | `?mode=chat&guide=1` — the guide, with its fixed greeting |

Chat turns `guide=1` into the article's guide, stored or empty, and then drops it, so neither it
nor `mode=chat` is remembered (§ `NEVER_REMEMBERED`, `NEEDS_AN_EXPLICIT_PRESS`): the next bare
open puts back nothing: the article alone.

The width is not written down in `last-view.ts`: `firstOpenSearch` asks `bandCoversProse`
([`layout.ts`](../../src/web/layout.ts)), which is what the reading view uses, with the reader's
usable width ([`reader/measure.ts`](../../src/web/reader/measure.ts)). So the default cannot name a
band the layout would decline to draw. It is measured once, on arrival; resizing afterwards never reapplies
it.

- **The link always wins**, as for a restore, and so does anything the reader has done: the default
  is applied only while the address still says nothing.
- **It does not override a later choice.** An empty view is stored as `""` rather than the key being
  removed, so going back to Plain at the top and reopening stays Plain. Only *no key* is a first
  open.
- **"First open" means this reader's first open in this browser.** An article read on another
  device gets the default once here. A bare Metadata visit does not use up the article's first
  open. The key is written on every open of the reading view, so a visit on a window too narrow
  for a band uses the first open up: the default is not held over for a wider window. A visit
  while signed out used it up too until 2026-10-06; the key is the reader's now, so that visit is
  recorded for nobody and the reader's first open is still to come. An article already in this
  browser that was last left in Plain at the top had no key before this shipped, so it gets the
  default once.
- **No first open waits for the settings store** since 2026-10-08: "signed in" comes
  from the reader id `App` hands the hook once the session is known, so the address is settled
  before paint whether settings have answered or not. Until then the ordinary default waited for
  that store, and a read that failed or served an offline copy left the arrival in Plain (CR3 of
  [261007p's code review](../plans/261007p-code-review-sol.md)).
- **Signed-out readers get none.** A stranger's first sight of a shared article is the article.
- **A storage that cannot be read, or cannot take the marker, means no default** — otherwise every
  open would be a first one. `readLastView` tells *failed* from *no key* for this.
- **It starts nothing.** The guide's greeting is ours, and the reader's first message is its first
  model call. From 2026-10-05 to 2026-10-11, while the notes came too, it made their relation words
  ([marginalia.md § Relation words](marginalia.md#relation-words)).
- **And the add page's "Why are you reading this?" is asked by the guide where it can be**
  ([261007j](../plans/261007j-the-guide-a-conversation-about-how-to-read-this.md) F4, simplified by
  [261007p](../plans/261007p-the-guide-acts-without-a-press-and-opens-every-new-article.md)). While
  the add page's *ask why* mark names this article, the arrival is applied at once, without waiting
  for the settings store, and the owner's purpose read decides only the modal
  ([`first-open-purpose.ts`](../../src/web/first-open-purpose.ts)): with room for a band, the
  guide's greeting asks why in the conversation (261009i) and there is no modal; on a phone, no reason stored gets the
  modal over the article alone, as before. A failed read keeps the mark, so the next load asks with
  the modal, which is what it always did ([reader-profile.md](reader-profile.md)).

Deferred, and named in
[260905d](../plans/260905d-remember-where-you-were-in-an-article-and-move-the-design-link-into-admin.md):
anything cross-device, pruning old entries, remembering the matcher, remembering which of the
article's three pages you were on, and any visible "start from the top" affordance.

## Why the query string and not the hash

Deep links used to be `/#spya-k6fpme`. They now arrive as `?at=spya-k6fpme`;
[`main.tsx`](../../src/web/main.tsx) rewrites the old form before React mounts, so old links keep
working.

The hash had to go for two reasons. Blocks carry their id in the HTML, so the browser scrolls to the
block *itself* on load — and then our own code scrolls again to offset it below the sticky bars, so
you watch it land twice. And a hash-based position beside query-string everything-else is two
unsynchronised state systems, with `hashchange` and `popstate` to reconcile. One query string, one
listener.

Related: [`main.tsx`](../../src/web/main.tsx) sets `history.scrollRestoration = 'manual'`. The
browser's own restore is both wrong and late — wrong because the offset it remembers was measured
against whichever columns happened to be open, and late because it lands after ours and therefore
wins.

## The library: nuqs

Chosen 2026-08-25 against
[third-party-library-selection.md](../reusable/third-party-library-selection.md). **nuqs 2.10.0**,
published five days before it was picked; ~4.5M downloads a week, 10.8k stars, commits the same week.
`useQueryState` is deliberately `useState`-shaped, parsers are composable and typed, and it has one
runtime dependency.

Two things decided it over the alternatives:

- **It does not require a router.** `nuqs/adapters/react` is the plain-SPA adapter: one
  `<NuqsAdapter>` in `main.tsx`, no route tree, no Vite config. Still true after the library added
  path routing, because [that router](library.md#fifty-lines-of-router-not-react-router) is fifty
  lines of `history.pushState` rather than a library — and nuqs patches `pushState`, so it stays in
  step with no adapter change. If a real router ever arrives we change that one import and every call
  site is untouched.
- **Rate-limiting and replace-vs-push are the API**, not something bolted on. Those are exactly the
  two decisions above, and they are one option each.

| Rejected | Why |
|---|---|
| **react-router v7** `useSearchParams` | Would mean adopting a router for state alone, and gives raw strings — no parsing, no defaults, no rate limiting. We'd hand-roll a parser layer on top and arrive back at nuqs. |
| **TanStack Router** | The strongest typed-search story of the lot, but it needs a full route tree. Real framework churn while the ideas are still moving; revisit if we ever get genuine multi-document routes. |
| **use-query-params** | The previous generation of this idea, and now inactive — last publish nine months ago. |
| **Hand-rolled `URLSearchParams` + `pushState`** | The four traps are all ones we'd hit: history spam from un-throttled writes, `push` where `replace` was meant, forgetting `popstate` so the UI drifts from the URL on Back, and re-parsing every render. Perhaps 150 lines to get right and then own. |

Gotcha worth knowing: `throttleMs` is deprecated as of nuqs 2.5.0. Use
`limitUrlUpdates: debounce(ms)` / `throttle(ms)`, which is what `params.ts` does.

## See also

- [library.md](library.md) — the homepage, and the path half of a link
- [web-client.md](web-client.md) — the reading view this is the state layer for
- [granularity-zoom.md](granularity-zoom.md) — what the columns and the spine actually do
- [block-ids.md](block-ids.md) — **read before touching anything that resolves an id**
- [browser-testing.md](browser-testing.md) — the URLs worth checking by hand
- [testing.md](testing.md) — what's pinned deterministically

## `note` replaces, even though opening a dialog is deliberate

Every other deliberate act pushes. `note` is the exception, and the reason is arithmetic rather than
principle: opening a panel and closing it again is *two* state changes, so pushing would put two
entries on the stack for one gesture and Back would walk the reader through panels they had already
finished with. Replacing keeps the paste-a-link property, which is the part that earns the parameter
its place.

A comment id is minted by the same `mintId` as a block id ([block-ids.md](block-ids.md)), so
`parseAsBlockId` validates it and a mangled `?note=` degrades to "no dialog" rather than to an
error — the same bargain as `?at=`.

### When `?note=` and `?at=` disagree, the note wins

Two parameters in one URL can both sound like a position. Until 2026-08-26 only one of them moved the
page: `?at=` restored the section, `?note=` opened the dialog, and nothing connected them. So
`/read/<slug>?note=<id>` **with no `?at=` beside it** opened an explanation of a paragraph that was
somewhere off screen, with no way to tell where. That is not an edge case — it is the ordinary shape
of a link somebody *sends*, because `?at=` is only in the URL if the sender happened to have scrolled.
It was recorded as open in [260825e-metadata-page.md](../plans/260825e-metadata-page.md) and is fixed now.

The rule, and the reason for it: **`?at=` is a byproduct and `?note=` is the point.** Position is
written by scrolling — debounced, replacing rather than pushing, saying where the sender's eye was
when the address bar last caught up. A `?note=` is only ever in a URL because somebody opened a
dialog. When the two point at different parts of the article, one of them is what the link is *about*.

Nothing is lost when they agree. If the note's passage sits inside the section `?at=` restored, the
passage is simply the finer of the two answers — and the code checks whether it is already on screen
before moving, so that case costs no movement at all. Same check `goToComment` makes for stepping
between comments, and for the same reason: two comments in one paragraph are the common case, and
jolting the page between them loses the reader their place for nothing.

Two things about *when*, both worth knowing before you touch it:

- **It waits for the fetch.** A pasted link carries a comment id; the block that comment is anchored
  to arrives over the wire. So the jump happens when the comments land, not when the URL is read.
- **It fires once, for the note the page opened with.** After that, moving between comments belongs
  to `goToComment`. Two things moving the page is two things to keep in agreement.

The rule itself is `arrivalTarget` in [`scroll.ts`](../../src/web/scroll.ts) — pure, and pinned in
[`tests/scroll.test.ts`](../../tests/scroll.test.ts). The wiring is one effect in
[`reader/Reader.tsx`](../../src/web/reader/Reader.tsx), beside `goToComment`.

We do **not** rewrite `?at=` to match. The scroll moves the page, the position tracker notices, and
the URL catches up 300ms later exactly as it does for a wheel — which is the same arrangement
`goToComment` and the arrow keys already rely on. One writer for `?at=`, and it is the page.
