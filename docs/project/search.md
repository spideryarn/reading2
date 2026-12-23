# Search — finding a passage by its words, or by what it says

Up: [reading-view-overview.md](reading-view-overview.md)

**Built 2026-08-26.** One box in the mode band, two matchers on its toggle — *words* and
*meaning* — and three ways of matching behind them, because a meaning search answers quick first and
then thorough ([§ One meaning button](#one-meaning-button-quick-first-then-thorough-since-2026-10-12);
the toggle had a third button, *quick*, from 2026-10-02 to 2026-10-12 —
[§ Quick search](#quick-search-a-meaning-search-in-about-a-second)),
and the passages that match get marked in the article beside it. Quick search can also be started
from a box in the bottom bar, from anywhere in the article, and searches as you type —
[§ Search as you type](#search-as-you-type-and-the-box-in-the-bottom-bar). Greg's ask:

> Add functionality for Semantic Search/Highlights.
>
> Take heavy inspiration from [docs/project/original-version/](original-version/overview.md)
>
> When active, it should replace the middle sections of the UI (i.e. right of the spine, left of
> the doc).
>
> Use a button in the bottom-bar to activate it.
>
> — Greg, 2026-08-26

Code: [`src/search.ts`](../../src/search.ts) (the model call),
[`src/quick-search.ts`](../../src/quick-search.ts) (quick search's call to Jev),
[`src/searches.ts`](../../src/searches.ts) (the rules — the cap, the palette, mint-or-retry) and
[`src/store/pg-searches.ts`](../../src/store/pg-searches.ts) (storage),
[`src/quote-match.ts`](../../src/quote-match.ts) (finding a quote in a block — the shared rule),
[`src/routes.ts`](../../src/routes.ts) § search,
[`src/web/SearchPanel.tsx`](../../src/web/SearchPanel.tsx),
[`src/web/search-hits.ts`](../../src/web/search-hits.ts),
[`src/web/useSearch.ts`](../../src/web/useSearch.ts), and `§ search mode` in
[`src/web/styles/search.css`](../../src/web/styles/search.css).

**When a search returns nothing, or less than it should**, these are the sections that say what can
empty one:

- **Which search it was.** There are four — the words box, the quick search and the meaning search
  in an article, and the shelf's box over every article — and they match differently:
  [§ The third search](#the-third-search-the-whole-library-at-once), and the table under the
  diagram below. A link may set `?match=` either way:
  [§ `match` defaults to `meaning`](#match-defaults-to-meaning-and-used-to-default-to-words).
- **A bar hiding the results.** *Prioritised* is the default order, and it hides everything under
  `?conf=` — including a `?conf=` that arrived in somebody's link:
  [§ Prioritised](#prioritised-place-order-with-a-bar-under-it) and
  [§ The four ways a filter lies](#the-four-ways-a-filter-lies-and-what-stops-each).
- **Hits the model returned and we dropped** — an unknown block id, a quote not found in its
  block. From outside that looks exactly like *no match*; the log line counts each:
  [§ The counts in the log line](#the-counts-in-the-log-line).
- **The text in the box was replaced** by a saved run's criterion arriving late:
  [§ And the fetch](../plans/261007g-search-history.md#and-the-fetch-which-can-still-take-the-text-away).
- **A quick search** shows only paragraphs Jev scored at 0.65 or more (or, when there are none,
  the best eight at 0.4 or more), never a heading, and at most twenty: [§ Quick search](#quick-search-a-meaning-search-in-about-a-second).
- **On the shelf**, only gistable blocks are indexed for passages (`searchLibrary` in
  [`src/store/pg-shelf.ts`](../../src/store/pg-shelf.ts)), so a heading or a figure is never a hit;
  [library.md § Finding an article](library.md#finding-an-article-and-finding-a-passage-in-one).
- **Known gaps** are in [§ What is still open](#what-is-still-open).

```
 ┌──────────────┬──────────────────────────┬───────────────────────────────────┐
 │              │  Mode: search            │                                   │
 │  ▇▇▇▇▇▇▇▇▇   ├──────────────────────────┼───────────────────────────────────┤
 │  ▇▇▇▇▇       │ ┌──────────────────────┐ │  Seth begins by asking what a     │
 │  ▇▇▇         │ │ arguments against    │ │  self is actually for.            │
 │  ▇▇▇▇▇▇▇     │ │ substrate independ...│ │                                   │
 │  ▇▇          │ └──────────────────────┘ │ ┃He rejects the idea that mind is │
 │  ▇▇▇▇        │  ( words ) ( ●MEANING )  │ ┃▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂ │
 │              │ ──────────────────────── │ ┃software running on wet hardware,│
 │  the spine —  │  3 passages [prioritised]│ ┃▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂         │
 │  where you   │  confidence 30 · 3 of 3  │ ┃and the reason is not squeamish- │
 │  are, and it │  ●─────────────────────  │ ┃ness about carbon.               │
 │  never moves │  ▐92▌ …mind is software  │                                   │
 │              │  ▬▭▭▭ running on wet…    │  Living things are self-maintain- │
 │              │       Answers the func-  │  ing in a way a chip is not.      │
 │              │       tionalist claim    │                                   │
 │              │  ────────────────────    │ ┃A thermostat has no interior.    │
 │              │  ▐61▌ …a thermostat has  │ ┃▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂▂     │
 │              │  ▬▬▬▭ no interior…       │                                   │
 │              │       An example, not    │  There is nothing it is like to   │
 │              │       an argument        │  be one.                          │
 ├──────────────┴──────────────────────────┴───────────────────────────────────┤
 │ ⊞Structure ▤Summary 𝐀Glossary 🔍Search ⌸Chat │ ✳Questions ⓘMetadata          │
 └─────────────────────────────────────────────────────────────────────────────┘

   ▐92▌ the model's confidence, printed as well as drawn
   ▬▬▭  where in the article the passage falls — on a literal result too
   ┃    the bar down a matched paragraph
   ▭    the outline, round the words the model actually quoted (a quick hit has none)
```

**Chat can now run both of these matchers as tools** — `search_article_meaning` is `findPassages`,
and `search_article_words` is the library box's query language pointed at one article: it imports
`parseQuery` and `fold` from [`src/library-search.ts`](../../src/library-search.ts) rather than
inventing a second idea of what a quoted phrase means. See [chat-tools.md](chat-tools.md).

There are three word-matchers here and they are deliberately three:

| | What "matches" means | Why |
|---|---|---|
| the reading view's box (`findLiteral`) | a plain case-insensitive substring | this is find-on-page, and find-on-page has a meaning readers already hold — including matching inside a longer word |
| the library box (`searchLibrary`) | `parseQuery` terms and quoted phrases, accent- and punctuation-folded, ANDed | you are looking for an article, not a place in one |
| chat's `search_article_words` | the same parsed query, matched on **whole words** | a model asking "does this piece discuss *ion*" must not be told yes by "opinion"; chat-tools.ts § the tool says why it diverges from `occurrences` |

The reading view's box shares nothing with the other two, and that is the design rather than an
oversight. What it does share is the *offset* discipline: since a GPT Sol review on 2026-08-26 its
case folding is length-aware, because `toLowerCase` is not length-preserving — one `İ` earlier in a
paragraph used to put every later offset out by one, which moved the wash and the snippet a letter
to the right and threw nothing. `library-search.ts` had that trap written down already, in a
function doing the same job.

## In this doc

- [§ The one decision](#the-one-decision-everything-else-follows-from) — why two matchers share one downstream
- [§ Quick search](#quick-search-a-meaning-search-in-about-a-second) — the meaning button's first answer (Jev, ~1 s), how it hands over to thorough, and why the toggle has two buttons since 2026-10-12
- [§ Search as you type](#search-as-you-type-and-the-box-in-the-bottom-bar) — the bottom-bar box, the command bar, the cross, the microphone
- [§ Why this is on the augment side](#why-this-is-on-the-augment-side-of-the-line) — the intent: finding, not answering
- [§ The mode band](#the-mode-band) and [§ The bottom bar](#the-bottom-bar) — where search sits in the chrome
- [§ Drawing the marks](#drawing-the-marks-and-the-wall-that-wasnt-there) — overlapping washes, and the wall that was not there
- [§ What a hit is anchored to](#what-a-hit-is-anchored-to) — block id first, quote second, never offsets
- [§ The confidence](#the-confidence-and-the-unit-that-changed-silently) — the 0–100 vs 0–1 unit bug, and what the number means
- [§ Where in the article](#where-in-the-article-on-every-result) — the "where" shown on each result
- [§ The counts in the log line](#the-counts-in-the-log-line) — reading a search's log line
- [§ The results arrive one at a time](#the-results-arrive-one-at-a-time) — the SSE stream, and how it can end silently
- [§ Saving](#saving-and-the-toy-it-stops-this-being) — why searches are stored
- [§ Several searches at once](#several-searches-at-once-each-with-a-colour) — the outline, colours, the row vs the box
- [§ The rail](#the-rail-and-the-shape-of-a-search) — spine marks for results, and the ruler
- [§ Prioritised](#prioritised-place-order-with-a-bar-under-it) — the order and the bar, and the four ways a filter lies
- [§ The URL](#the-url) — `?match=`, `?find=`, `?runs=`, `?order=`, `?conf=`, and why each pushes or replaces
- [§ How the pieces fit](#how-the-pieces-fit) — the diagram of files from box to marks
- [§ A visitor reads the saved searches](#a-visitor-reads-the-saved-searches-and-asks-nothing) — what a stranger sees and why it is enforced in three places
- [§ The third search](#the-third-search-the-whole-library-at-once) — the shelf's box, and the embedding choice for when it is wanted
- [§ Searches started from a chat](#searches-started-from-a-chat) — a chat button runs a quick search where it is, and what that does not share with this mode
- [§ What is still open](#what-is-still-open) — known gaps and undecided calls
- [§ See also](#see-also) — neighbours
- How it came to be — superseded designs, earlier numbers, the bugs along the way — is in
  [261007g-search-history.md](../plans/261007g-search-history.md)
- Tests: `tests/search*.test.ts(x)`, `tests/quick-search*.test.ts(x)`, `tests/use-search.test.ts`,
  [`search-hits.test.ts`](../../tests/search-hits.test.ts), [`searches.test.ts`](../../tests/searches.test.ts)

## The one decision everything else follows from

**One box, one results list, and a toggle that says how to match.** It was two matchers, the
letters or the meaning, until 2026-10-02, when *quick* came between them; since 2026-10-12 it is two
again, and the *meaning* button runs the quick column below first and the meaning column after it
([§ One meaning button](#one-meaning-button-quick-first-then-thorough-since-2026-10-12)). The table
is of the three ways of matching, which are still three kinds of saved run:

| | **words** | **quick** | **meaning** |
|---|---|---|---|
| what it matches | the characters you typed | paragraphs that mean what you described | passages that mean what you described |
| where it runs | in the browser | one decision-model call (Jev) per chunk of the article | a model call over the whole article |
| what it costs | nothing | about $0.0004, and about a second | a few cents (a $0.06 mean per provider call in the [sample](#a-quick-search-starts-the-thorough-one-by-itself)), and usually about ten seconds (the 90th centile is about twenty) |
| when it runs | every keystroke | as you pause typing (600 ms), and on **find** | [by itself](#a-quick-search-starts-the-thorough-one-by-itself) once a quick answer has settled, or as soon as it lands after **find**; and on a quick row's **thorough** (until 2026-10-12, also on **find** in a meaning matcher of its own) |
| what a result carries | a snippet, and where in the piece it falls | the same, plus Jev's probability as the confidence — the whole paragraph, no reasoning | the same, plus a confidence and one line of reasoning |
| is it saved | no — it is `?find=` in the URL | yes, beside the article, tagged *quick* — one row per typing session | yes, beside the article |

Greg chose words and meaning both over meaning-only. It is also what the previous version converged on, and its own
note is the argument:

> Text search and meaning-based search answer different questions and their version ran both, side
> by side.
>
> — the note the `Search` placeholder used to carry in [`Dock.tsx`](../../src/web/Dock.tsx),
> before the placeholder became this feature

and, on the relationship between them:

> **The same UI serves both literal and semantic search**, switched by a URL parameter. That is the
> right relationship between the two: one place to look for things, two ways of matching.
>
> — [original-version/search-and-chat.md](original-version/search-and-chat.md#text-search)

The matchers meet in [`search-hits.ts`](../../src/web/search-hits.ts): one `Found[]`, one list, one
kind of mark, one sort control. The panel uses the saved run's kind to explain each score. A third way
of matching would be a third arm of one ternary — and when one came, quick search, it went upstream
of that file instead: it returns the same `SearchHit`s as meaning, so it is a second generator behind
the same route and the same saved list.

The practical difference the panel is at pains to make obvious is *what pressing a key does*. In
words mode the results are already there as you type. Until 2026-10-12, in meaning mode nothing
happened until you submitted, because submitting spends money; since then the meaning button is what
the quick one was, and the rest of this paragraph is about it. Quick sat between them from 2026-10-02: it asks when you
pause, because a pause costs about $0.0004 and one typing session keeps one saved row —
[§ Search as you type](#search-as-you-type-and-the-box-in-the-bottom-bar). Since 2026-10-04 a quick
answer that has settled also starts one meaning search without a press, which Greg asked for; what
it costs is measured in [§ A quick search starts the thorough one by itself](#a-quick-search-starts-the-thorough-one-by-itself). A box that quietly billed you per keystroke would be the
worst possible version of this feature — so there is a **find** button in one mode and deliberately
none in the other, rather than a disabled one that invites you to wonder what you did wrong.

## Quick search: a meaning search in about a second

**Built 2026-10-02**, from feedback report `spya-c77zuq`. The plan is
[261002e-quick-search-v1.md](../plans/261002e-quick-search-v1.md) and every number below was
measured in [261002o-quick-search-spike.md](../investigations/261002o-quick-search-spike.md), and
again on 2026-10-03, when the question's wording changed, in
[261003c](../investigations/261003c-quick-search-recall-eval-jev-wording-floor-and-small-llm.md),
and a third time the same day, for the fallback floor, in
[261003f](../investigations/261003f-quick-search-category-words-score-under-the-floor.md). Both
floors were lowered on 2026-10-04, by score band, in
[261004d](../investigations/261004d-quick-search-lower-floors-precision-by-score-band.md).

> I really love the idea of our kind of search that can search by concepts or ideas or questions,
> but it's quite slow. And so I was wondering about using TypeSafe.ai's Jev model through OpenRouter
> to at least provide a quick version of it, even if it's not as powerful.
>
> […]
>
> So try and get a V1 working that's fun to play with without too much complexity, assuming that
> we'll evolve the UI from there.
>
> — Greg, 2026-10-01 (dictated; the whole request is quoted in the plan)

Jev (`typesafe/jev-1.13`, `QUICK_SEARCH_MODEL` in [`src/models.ts`](../../src/models.ts)) is a
*decision* model: it answers typed questions with probabilities rather than writing text. Quick
search asks it one yes/no question per block — *does this passage mention or discuss what the
reader is looking for?* — all in one request, and keeps the blocks it says yes to. What follows
from that shape:

- **A hit is a whole paragraph.** Jev scores blocks, so there is no sentence inside one to quote;
  the row and hover show a bounded preview of it rather than all of it (the snippet caps above
  still hold).
- **Its words are not washed.** A quick hit draws the bar down its paragraph and the mark in the
  spine, and nothing on the text (since 2026-10-03, below).
- **No reasoning line**, and that is what *thorough* is for (below).
- **The confidence is Jev's p(yes) × 100**, so a quick 88 and a meaning 88 are different numbers.
  It is still printed, because [§ The confidence](#the-confidence-and-the-unit-that-changed-silently)
  is about not hiding uncertainty; the row's *quick* tag, and each result's score explanation, say
  which number it is.
- **Floor 0.65 and fallback floor 0.4 since 2026-10-04**, down from 0.7 and 0.5; the two bullets
  below are the history of those earlier numbers.

  > for the Quick search, perhaps a more permissive threshold, so that more shows up
  >
  > — Greg, 2026-10-04

  Every passage the chosen lower floors would show on the three fixture articles was judged blind, and
  counted by score band. On phrase, question and topic searches 86% of what scores 0.7 or more is
  right, 62% of 0.65 to 0.7, 38% of 0.6 to 0.65 and 13% of 0.5 to 0.55:
  **the 0.65–0.7 band is majority right in all three query groups**. The next lower band is
  majority wrong on working and request searches; bare queries remain 61% right there. A
  search that already worked shows about 11% more. For the fallback, 0.4 to 0.5 is right about as
  often (52%) as the 0.5 to 0.55 it already showed (55%), and 107 of 111 bare-word searches now show
  something, against 99. What it costs: a fallback list is about half right (it was about 6 in
  10); the one absent topic that already showed wrong paragraphs ("human memory") now shows eight
  of them; and **6 of 111 bare-word searches show fewer than before**, because a search whose
  best paragraph scores 0.65 to 0.7 used to get the fallback's eight and now gets the one or two
  that clear the floor. A weaker result reads as weaker by its printed score and by the
  *Prioritised* bar, which a reader can raise; a quick hit's paragraph bar does not vary with its
  score. The measurement, the rule shapes passed over, and its limits (three articles, not six)
  are in
  [261004d](../investigations/261004d-quick-search-lower-floors-precision-by-score-band.md); the
  plan is [261004k](../plans/261004k-quick-search-lower-floors-so-more-shows-up.md).
- **Floor 0.7, cap 20, best first, until 2026-10-04** (`QUICK_FLOOR` in
  [`src/quick-search.ts`](../../src/quick-search.ts), `MAX_HITS` shared with meaning). There is no
  natural break in Jev's scores, so the floor is a measurement, not a gap: the plan said 0.8, and
  re-measured on the wording actually sent, 0.8 kept about half the meaning search's hits and 0.7
  about three-quarters before the cap, with what lay between nearly all genuine. The cap does real work on queries
  about the whole piece. What else was measured at 0.7 and 0.5 is in
  [261007g-search-history.md § Quick search](../plans/261007g-search-history.md#quick-search-a-meaning-search-in-about-a-second).
- **When nothing clears the floor, the best eight at the fallback floor or more are shown
  instead** (`QUICK_FALLBACK_FLOOR`, `QUICK_FALLBACK_HITS`; the numbers in this bullet are for
  0.7 and 0.5, as built), since 2026-10-03, from Greg's report
  `spya-jp5nxn`: *"The quick search still doesn't seem to find enough"*, on a search for "results"
  in a paper. Its best paragraphs scored 0.52–0.57 and were the right ones. A bare word naming a
  kind of passage or a field ("results", "examples", "linear algebra") scores the paragraphs that
  are instances of it under the floor: 62 of 111 such searches came back empty. The fallback
  fills 50 of them, with 71% of what it shows judged right, and it cannot change a search that
  finds anything, because it is read only when the list is empty. Its hits print their own scores
  and nothing else marks them; because the score is rounded to an integer, a value just under the floor
  can print as the floor itself (70 as built, 65 since 2026-10-04). The same thing typed as a question already scores far higher ("what were the
  results?": 0.93). All of it, with the rules passed over, is in
  [261003f](../investigations/261003f-quick-search-category-words-score-under-the-floor.md); the
  plan is [261003o](../plans/261003o-quick-search-falls-back-to-a-lower-floor-when-nothing-clears-it.md).
- **The question says *mention or discuss*, not *match*** — since 2026-10-03, from Greg's report
  `spya-ats9dk`: a quick search for *Buddhism* found nothing in an article with a paragraph on
  Buddhist no-self. In the eval that target was Jev's top answer at 0.70–0.75 on the old wording;
  Greg's zero-hit result was not reproduced with the identical query. On 18 short-topic queries
  the old wording returned nothing on 56% of runs and missed 109 of 141 literal-target
  opportunities (47 targets measured three times). The new one misses 17 and finds 27 of 27 on
  the reported held-back set (9 targets measured three times). It improves average reference
  overlap on phrases and questions (0.78 against 0.70), while adding known wrong results; full
  precision after the cap was not established on that set. The six absent-topic controls still
  return nothing. These measurements support the wording change, not a general non-regression
  claim; [261003c](../investigations/261003c-quick-search-recall-eval-jev-wording-floor-and-small-llm.md)
  records the judging and declaration limits.
- **Headings are never asked about.** Jev rates the title highly against any query about the
  article. They are dropped in `quickBlocks`, not in the shared `isSearchable`, because they are
  searchable — a meaning search may land on one. Notes and references stay in, as they do for
  meaning.
- **A long article is chunked** under Jev's 32k-token context and the chunks run in parallel; a
  chunk the provider refuses as too long is halved and retried, a few levels deep. Every question
  must come back answered or the run fails — never a quietly short result.
- **It is saved like a meaning search**, into the same list with the same colours, ticks, rail lane
  and *Prioritised* bar, and `search_runs.kind` says `'quick'` (meaning rows are `'meaning'`). The
  kind is stated on the row rather than inferred from the model, because a pending row has no model
  yet. It travels through export and the public reader, so a visitor sees the tag and the hits, and
  never *thorough*.
- **Thorough**, on a finished quick row, runs the full meaning search on the same words and
  **replaces** the quick row (below). It is a button on the row, and since 2026-10-04 it also
  starts by itself once the quick answer has settled
  ([§ A quick search starts the thorough one by itself](#a-quick-search-starts-the-thorough-one-by-itself)). Kind is part of a run's identity — retry resends with its own
  kind, and the guard against a duplicate in-flight search is per kind and criterion — which is
  what lets the meaning search start while a quick one with the same words is still on screen.

### Thorough replaces the quick row, and a quick hit has no wash

Both from Greg's reports of 2026-10-03; the plan is
[261003i](../plans/261003i-quick-search-eval-thorough-replaces-quick-colour-key-and-no-wash.md).

> If I do a quick search and then click flesh out, I think the flesh out should replace the quick
> search because the flesh out version is presumably going to be better in every respect.
>
> — Greg, `spya-z4bae4`. And, `spya-pra2h3`: *"I don't think that phrase, flesh out, is very clear.
> Perhaps we could replace it with 'thorough'."*

Now one press does three
things, all in the browser (`onAsk` in
[`SearchMode.tsx`](../../src/web/modes/search/SearchMode.tsx)), with no server change:

- **It asks the meaning search** for the same words, and ticks it.
- **It deletes the quick row at once**, not when the meaning search succeeds. If the thorough search
  fails, its row says so and has the retry button; the quick answer is gone, and is a second to ask
  again.
- **The new row wears the quick row's colour.** The slot the browser *resolved* for the quick row,
  because an automatic colour is not stored. It is passed to `ask`, painted on the pending row, and
  written with the ordinary colour PATCH once `begin` has said which row the server is using. So the
  new row's colour is a pinned one from then on.

> […] it looks like it also sort of highlights the actual text of the block with the same color,
> which I think is probably not helpful because at the moment search only works at the level of a
> block, so it doesn't make sense to highlight the actual text, and it's just a little bit too much
> extra visual noise on top of all the other annotations we already have.
>
> — Greg, `spya-m59qg0`

So a quick hit is **bare**: `Found.bare`, set from the run's kind, becomes `Mark.bare`, and
`annotateHtml` leaves a bare mark out of the wash, its strength and the coloured rules. The
`<mark>` is still drawn with its `data-hit`, because the scroll and the flash find the passage by it,
and a pressed quick hit gets one outline round its paragraph (on the cell, under its own attribute, `data-hit-open-bare`) and no wash. It is not the `whole` flag: that one means a
meaning hit's quote could not be placed, and that hit keeps its mark on the words, as a words match
does. Greg was asked whether a meaning hit should lose it too and kept it (2026-10-03, *"I didn't
realize that the thorough search does highlight sentences. If that's the case, I guess that's
cool."*). That mark is an outline since the same day (§ An outline, since 2026-10-03).

**On the wire** it is the product's one call on OpenRouter's Decisions API, through its own gateway
seam, `openRouterDecisions` in [`src/ai-call.ts`](../../src/ai-call.ts), as the job `search-quick` —
so it is metered and attributed to the article like every other call
([ai-gateway.md](ai-gateway.md), [cost-tracking.md](cost-tracking.md)). It is not streamed: the
endpoint answers in one body, so all the hits arrive together, under one deadline
(`QUICK_TIMEOUT_MS`) over every chunk and retry.

Why a third arm of the toggle rather than a new mode or a separate quick-search bar, and why it is
saved rather than thrown away: the plan's § The decision.

### One meaning button: quick first, then thorough, since 2026-10-12

**Built 2026-10-12**, from Greg's report `spya-sy4rn0`. The plan, the cost and the options passed
over are [261012e](../plans/261012e-search-meaning-is-quick-then-thorough-one-toggle.md).

> In search mode, it looks like we have something that checks for exact string match, and then a
> quick mode, and then a meaning mode, which is effectively the thorough version of quick. Let's
> collapse those latter two so that really you just have the string matching version and then the
> meaning version. And let's, as an experiment for the meaning version, maybe it does a quick
> version asap and then replaces it with a thorough version as soon after as it can.
>
> — Greg, 2026-10-12

The second half was already what *quick* did (below), so the change is the toggle: **words ·
meaning**, and *meaning* is what *quick* was. It searches as you pause, keeps one quick row per
typing session, and the thorough search replaces each settled answer. What went is the manual
meaning matcher, which asked the thorough search alone on *find*; nobody can now ask it without a
quick search first, and the row's *thorough* button still asks it on a quick row (for when the
automatic one failed, and for quick rows chat made).

- **`?match=quick` is still read, as `meaning`** (`matchParam` in
  [`params.ts`](../../src/web/params.ts)), for every link and chat card written before the fold.
- **The matcher is not the run's kind any more**: the meaning matcher asks `quick` runs (`kindFor`),
  and `search_runs.kind` is unchanged, so a row still says *quick* while it is the first pass.
- **What it costs**: the default matcher now spends without a press — a quick search per pause, and
  a thorough search per settled answer, as § below measures. Greg asked for it as an experiment.
- **The bar's box and the command bar's row keep the name *Quick search***: they are the quick way
  in, and what they start is still a quick search first.
- **Chat's in-place searches are unchanged.** They run a quick search and stop; the thorough search
  after them, and one search client shared with this mode, are still held as `qi-dhy8q2nq`.

### A quick search starts the thorough one by itself

**Built 2026-10-04.** The plan, its review and the options passed over are
[261004l](../plans/261004l-quick-search-starts-a-thorough-search-in-the-background-and-swaps-it-in.md).

> The quick searches seem much worse than the thorough searches, so I wonder if the
> best-of-all-worlds approach is to run a quick search immediately, and and also kick off a thorough
> search in the background that will finish a few seconds later.
>
> — Greg, 2026-10-04

A quick search shows its paragraphs in about a second, as before. Once the words have settled, the
thorough search for the same words starts unseen. The quick row shows a spinner, exactly the button's size,
where its *thorough* button was. When the thorough answer is complete it takes the quick row's
place: same colour, same tick, same place in the list, no press. If it fails, the quick row stays,
its button comes back, and nothing is said.

**When it starts.** One thorough search per settled quick answer, because a thorough search cannot
be cancelled once begun and quick asks at every pause. A quick row this tab's typing made is
upgraded when all of these hold:

- its quick answer has landed. A failed quick search is not upgraded; it has its own retry.
- Enter or *find* was pressed for this row's current words, which starts it at once. Otherwise the row has stayed
  finished with the same words for `SETTLE_MS` (2 seconds).
- the box does not hold an edit that has not been asked yet. If it does, it looks again 2 seconds
  later.
- no thorough search for the same words is already out from this tab, and this row has not already
  been tried with these words. A failure is not retried by itself.

An older finished thorough row for the same words is not reused: it asks again.

**What it costs.** From `ai_calls` in production, the 30 days to 2026-10-04, successful calls, one
row per provider call:

| purpose | calls | mean | median | 90th centile | time (median) |
|---|---|---|---|---|---|
| `search-quick` | 16 | $0.0006 | $0.0006 | $0.0008 | 0.4 s |
| `search` (meaning) | 25 | $0.059 | $0.060 | $0.113 | 9.1 s |

The mean meaning provider call in this sample costs roughly a hundred times the mean quick
provider call. That is not a per-search or per-typing-session ratio: a long article's quick search
uses several calls, and typing can trigger several quick searches. The sample is small (25 and 16
calls), and `search` includes chat's meaning tool. Each settled quick answer can start a thorough
search, so a typing session with several long pauses can pay for several thorough searches too.

**How.** In the browser only, with no server change. The two decisions are pure functions and the
hook that carries them out is beside them, in
[`auto-thorough.ts`](../../src/web/modes/search/auto-thorough.ts); `SearchBand` wires it.

- The thorough search is asked *quietly*: not ticked, and neither its start nor its failure touches
  the panel's error line.
- Its row is hidden until it is complete: not listed, not counted, not coloured, and its passages
  are not drawn as they arrive. It still counts as running, so a quick row's *thorough* button for
  the same words is disabled rather than silently refused. (Until 2026-10-12 so was *find* on the
  manual meaning matcher, which has gone.)
- At the swap the thorough row takes the colour the quick row is drawn in at that moment, replaces
  its id in `?runs=` where it was, and is listed at the quick row's time so it does not jump above
  rows asked meanwhile. Then the quick row is deleted. Nothing scrolls. A result that was pressed
  open closes, as on any change of list.
  As with the manual button, inheriting the resolved colour stores it as a pin, even when the quick
  colour was automatic. Reserving that pin can change other automatic rows' colours when the palette
  is full; see [`assignSlots`](../../src/web/hit-colours.ts).
- If the quick row's words change, it goes back to searching, or it is deleted while the thorough
  search is out, the answer is thrown away when it lands. It is not removed sooner, so the same
  words cannot be asked twice while the first request is still running.
- A manual press of *thorough* on any other quick row does what it did before.

**The limits, all from keeping it in one tab.** The swap happens only in the tab that asked, while
Search mode stays open.

- Leave Search mode, reload, or close the tab mid-search: the thorough search still finishes on the
  server, and both rows are in the list. They are tidied the next time the list is loaded in the
  same browser; see below.
- After a reload a swapped row sorts by its own time, not the quick row's.
- With 30 saved searches the server's trim may already have dropped the quick row; the swap's
  delete then names a row that is gone, which is harmless.
- The quick row is deleted without the server checking it is still the answer this tab saw. The
  swap requires the row to be finished here, and another tab cannot reset a finished quick row.

**A pair left behind is tidied at the next load.** Built 2026-10-05, for Greg's answer to the
plan's Q-reload:

> I do find having a quick and a thorough next to each other slightly annoying, but I can live with
> it if it gets tidied up after leaving Search mode
>
> — Greg, 2026-10-05

The saved rows cannot say which thorough row the app started for which quick row: a reader who asks
both by hand for the same words leaves the same two rows. So the pair is written down. When a
thorough search starts by itself, the browser records the two ids and the words in `localStorage`
([`stored-pairs.ts`](../../src/web/modes/search/stored-pairs.ts)), and, since 2026-10-06, whose
they are: a tidy run as one reader neither sees nor removes another's record in the same browser
([auth.md § Browser storage that is a reader's is keyed by that reader](auth.md#browser-storage-that-is-a-readers-is-keyed-by-that-reader)).
The record goes when that tab
swaps the pair, drops it, or marks its answer to be thrown away. Leaving, reloading or closing the
tab removes nothing, so what is still written is the pairs left behind.

When Search mode next opens and the list arrives, each record for the article is checked once
against the loaded rows (`tidyPair` in `auto-thorough.ts`):

- both rows finished, both still holding the recorded words, the thorough row not ticked: **the
  same swap as above**, with the colour, the tick and the place kept the same way.
- either row still running: nothing is touched, and the next load looks again.
- anything else (a row gone or failed, the quick row's words changed, the thorough row ticked by
  the reader): both rows stay for good.

What it leaves alone, on purpose: a pair with no record (made before this, in another browser, or
by hand); everything while the browser is offline or the list came from its saved offline copy; and
a failed thorough row. Come back to Search while the thorough search is still running and both rows
show until the list is next loaded. A tick or a press on the thorough row cancels the tidy for good,
even if it is unticked again; a gesture on the quick row does not. Each pair has its own storage
key, so one tab forgetting a pair cannot be undone by another tab's write.
Two tabs are still not checked against each other; the plan's § Follow-up says exactly what that can
lose and why it was accepted.

## Search as you type, and the box in the bottom bar

**Built 2026-10-02**, the same evening, from two asks of Greg's:

> I'm excited about the quick search. Can we add a searchbar somehow in the bottom bar that makes it
> easy to trigger a quick search from anywhere?
>
> Q-quick-ui let's try the search-as-you-type, just for fun. Will it automatically delete the
> obsolete versions as I keep typing?
>
> — Greg, 2026-10-02

The plan, its two reviews and the alternatives passed over are
[261002h-quick-search-bar-in-the-dock.md](../plans/261002h-quick-search-bar-in-the-dock.md).

**One typing session keeps one saved row.** That is the answer to Greg's question: nothing obsolete
is deleted, because nothing obsolete is made. The first pause (600 ms, at least three characters)
asks a quick search; later pauses with changed words of at least three characters **revise that
row** — the same id, so the same colour and the same place in the list. The saved row keeps the
last words submitted, which can differ from the draft if you shorten it below three characters or
leave Search before its pause. Enter or *find* submits changed words without waiting for the pause,
including shorter words, and ends the session; explicit submissions wait for the saved list to load with their
words sealed. The previous answer's marks stay on screen until the revision's arrive. The rules are a
pure reducer, [`src/web/quick-session.ts`](../../src/web/quick-session.ts), and its header is the
list; in short, a session **ends** on Enter or *find*, the box emptied, a matcher switch, ↺, ✕ or
*thorough* on its row (pressed, or swapped in by itself), leaving the mode or the article, and the box blurred for longer than a
pause — so a reader who searches, reads for five minutes and types again starts a new row rather
than overwriting one they may want. Words left in a box are inert: remounting never asks.

Chosen over **saving nothing until Enter**, which would have needed a second, unsaved kind of
result — the second search path this design refuses — and over **a new row each pause with the last
one deleted**, which repaints every mark each pause, because a row's colour is hashed from its id
(`assignSlots` in [`hit-colours.ts`](../../src/web/hit-colours.ts)).

**On the server** a revision is `revises: true` on the same `POST /api/search/<slug>`: `withRun`
([`src/searches.ts`](../../src/searches.ts)) resets an existing *quick* row in place with the new
words, a new attempt token, and its `createdAt` and colour kept. A revision naming a row that is
not there — another tab deleted it — gets a fresh id, never the old one back. The attempt fence
orders *finishes*, not *begins*, so the client sends **one request per session at a time**: a
revision waits for the previous request's `begin`, edits meanwhile coalesce to the latest words,
and only then is the old fetch aborted; each send has a generation, and a superseded one's frames
never touch the row (the race is
[261002g-transport-completion-is-not-server-acknowledgement.md](../postmortems/261002g-transport-completion-is-not-server-acknowledgement.md)).
A quick request whose reader has gone is cancelled through `sse(res).gone` and finishes as an error
through the fence. **A meaning search still runs to the end when the tab closes**, as before.

**What it costs**: about $0.0004 a pause on a typical article ($0.003 on a 540-paragraph one), so a
typed question of four or five words — three to six asks, some cancelled mid-flight but possibly
still billed — is roughly **$0.001–0.003 a session, and up to about $0.02 on a very long article**.
Every one is metered as `search-quick` in `ai_calls`.

**The box in the bottom bar** ([`DockQuickSearch.tsx`](../../src/web/DockQuickSearch.tsx)) is a
second view of the same draft ([`search-draft.ts`](../../src/web/search-draft.ts)), not a second
search: the asking is the band's typing session either way. Type into it with Search mode closed and
the first qualifying pause opens Search mode on `?match=meaning` (`?match=quick` until 2026-10-12;
switching from words if needed); the panel's box does not take focus from the bar. If the final fit rung, window width or
pointer setting hides the focused bar box, focus transfers to the panel with scrolling prevented.
While Search mode is open and the bar box is not focused it shows as a ⚡ button (where the bar
has room for the box at all). Both boxes can
be visible while the bar box has focus; they share the same words and typing session.

- **A cross empties it**, shown while the box has words in it (Greg, 2026-10-04:
  *"Can you add a little X to it so that after I've searched with it, I can easily wipe it?"*). It
  is Escape's clear — one function, `clear`, for both — except that the cursor stays in the box.
  The box does **not** wipe itself after a search: the words stay so they can be refined.
  [261004g](../plans/261004g-quick-search-box-clear-cross.md).
- **Where there is no room for the box, nothing is drawn**: a coarse pointer at every width, a
  mouse at fit rung 4, and a window under 732px. Rung 3 keeps a compact 7rem input after the button
  labels disappear. A text box in a fixed bar at the foot of an iPad is where the on-screen keyboard
  misbehaves, which is why a finger never gets one. Greg, 2026-10-05 (`spya-n8pgy2`):

  > if there isn't much room, don't bother showing the quick search icon alone without the input
  > text bar, because the quick search icon does just the same thing as clicking the search icon,
  > which we are already also showing, so the quick search icon alone doesn't add any value.

  **The two were not quite the same door**, and the difference is what a phone gave up: the ⚡
  opened Search on *quick*, while the Search button opened whichever matcher the URL named, and
  with none named that was *meaning*, then the thorough-only matcher (`resolveMatcher` in
  [`params.ts`](../../src/web/params.ts)). So on a phone quick took two presses through Search but
  one through `/`. Since 2026-10-12 the two doors are the same, unless the URL names *words*: the
  meaning matcher, the default, is the quick one.
  [261005h](../plans/261005h-narrow-window-chat-thread-list-gets-more-lines-and-no-lone-quick-search-icon-in-the-bottom-bar.md).
- **The ⚡ that is left** stands in for the box while Search mode is open and the box is not
  focused, at a width that has the box. It opens Search mode on *meaning* with the panel's box focused.
  When the panel is not yet mounted it focuses a render after the press.
- **Only on an owner's reading view**, where the band that can ask (`SearchBand`) would mount; a
  visitor's view has no control and no `/` (`hasQuickSearch` in
  [`Dock.tsx`](../../src/web/Dock.tsx)).
- **`/` focuses it** — [keyboard.md § Quick search: the slash key](keyboard.md#quick-search-the-slash-key).

### From the command bar

**Since 2026-10-05, *search for X* typed into the command bar opens a quick search**
([261005i](../plans/261005i-the-command-bar-opens-quick-search-and-the-search-panel-box-gets-a-clear-cross.md)).
Greg was asked how far quick search should move into the bar: keep the icon and change nothing (A),
keep the icon and make *search for X* open quick search (B), or remove the icon (C).

> Q-bar-3 actually I'm not 100% sure what's best. If you recommend B, I'm open to that
>
> — Greg, 2026-10-04

So B: **the box and the ⚡ stay** wherever they are drawn, and removing them is still open
([interface-vision.md § Decluttering the bottom bar](interface-vision.md#decluttering-the-bottom-bar)).
A phone and a touch screen draw neither since 261005h, above, so there the command bar is the one
step to a quick search.

Every `find` in the bar — a typed verb (*search for*, *find*, *does it mention* …) or a sentence a
model read as one — now draws two rows: ***Quick search “X”*** first, so Enter runs it, and
*Find “X” in this article* (exact words, as before) second. The quick row is marked `generates`
because it calls a model and saves a search, and like every argument row it is drawn and pressed,
never run from the words alone.

It is the bar box's Enter without the box (`quickSearchPress` in
[`command-runners.ts`](../../src/web/command-runners.ts)): the words go into the shared draft, an
`enter` handoff is left, and Search opens. So it is the same search either way in — a quick search
already being typed is revised rather than joined by a second, and one sent before the saved list
has loaded waits for it. The two routes share the rail and history rules; the command row also
avoids focusing a newly mounted box on a touch screen:

- **A hidden rail comes back**, as it does when the Dock opens Search (`arrivalBringsRailBack` in
  [`mode-press.ts`](../../src/web/reader/mode-press.ts)).
- **Back.** If Search was closed, one Back leaves it. If it was already open on words, the switch
  to meaning is its own history entry, so Back returns to words. If it was already on meaning,
  nothing switches and no extra entry is pushed, so one Back leaves Search.
- **On a touch screen the panel's box does not take focus** when it mounts for a search already
  sent, so the keyboard does not rise over the hits. The ⚡ still focuses it.

Only on the owner's reading view, the cut the box makes. A visitor, and the Metadata page, get the
exact-words row alone. A *Find “X”* chip in a chat answer still opens the exact-words search.

### The cross in the panel's own box

The Search panel's box has the same cross since 2026-10-05, for both matchers (Greg,
2026-10-04: *"Q-panel-box-cross yes"*). A phone has no Escape, and this is the only box a phone types a search into.
It is Escape's clear (one `clear` in `Box`,
[`SearchPanel.tsx`](../../src/web/SearchPanel.tsx)): it empties the box, leaves the ticked searches
alone, and puts the cursor in the box. `.srch-clear` in
[`search.css`](../../src/web/styles/search.css); its finger target is 40px wide but only as tall
as the field, because the matcher buttons sit just below and nothing clips it.

### A microphone in the panel's own box

> Search should have a microphone dictation button
>
> — Greg, 2026-11-02 (`spya-ubbygh`)

Since 2026-11-03 the box has the shared microphone, to the right of the field, in both matchers
(plan [261103a](../plans/261103a-microphone-in-the-search-box.md)). It is the one search box with
one: the rule gives the microphone to prose, *not a search*, and a meaning search's
*"describe what to look for…"* is prose; the shelf's filter and the bar's box stay without
([dictation.md](dictation.md) has the list).

**Half-heard words never ask a search.** The typing session asks a paid quick search after a pause,
so while the microphone is on — Chromium's live guesses, and keys typed meanwhile — nothing reaches
the session. When the words land, the session gets them once and they are typed words from there:
the quick search after the pause. Only an accepted transcript hands over; rough words left by an
empty or refused transcript wait for an edit or Retry. Enter or *find* while the microphone is busy
stop it and search when the words land, and so does a double press on Stop. Changing matcher
withdraws both the queued Enter (`doneKey`) and automatic submission, since a words-mode dictation
must not become a paid search because the toggle moved. The words still arrive in the box. Tests:
[`search-box-dictation.test.tsx`](../../tests/search-box-dictation.test.tsx).

## Why this is on the augment side of the line

[product-vision.md](product-vision.md) exists to refuse tools that read the article *instead of* you. A results list
is a place that could go wrong, so it is worth being exact about why it does not:

**Every row is an index into the piece.** Press it and the page goes there. That is the same
contract chat's citation chips hold ([260826a-chat-mode.md](../plans/260826a-chat-mode.md#the-citation-contract)),
and it is what makes this a way of *getting to* prose rather than a way of avoiding it.

**A hit is a highlight, not a summary.** The model's own words in a result are one sentence of
reasoning about why the passage matches — never the passage's content. The prose the reader ends up
in is the author's, unedited, uncompressed, in its own place in the argument.

**The marks are transient and the reader asked for them.** The article carries no search highlight
until somebody searches, and they go when the mode closes. That is the same rule the glossary
follows ([glossary.md](glossary.md)) and for the same reason: the article does not acquire marks the
author did not write on the model's initiative.

The two snippet lengths are part of this too — short in the row, longer on hover — and they are
capped so that the hover card is enough to *judge* a hit and never enough to *read* it.

## The mode band

`?mode=search` is one value in `MODES` — the fourth to arrive, after the table of contents (called
`toc` then and `hierarchy` since 2026-08-29), chat and the glossary. Greg's original framing of that
band, from
[260826a-chat-mode.md](../plans/260826a-chat-mode.md#gregs-reframing-which-is-the-actual-design):

> I'm thinking that this might be a common pattern, that when we switch into a mode (e.g. Chat,
> Glossary, etc) we'll want to keep the spine and article, but reuse the middle sections.
>
> — Greg, 2026-08-25

The cost was the one 260826a-chat-mode.md already stated: **the granularity columns were gone while
you searched, not shrunk.** You could not read the L1 gists and the results list at the same time. It
was a real loss on a wide screen and it was the deal the band is — until the gist columns themselves
were removed on 2026-09-29
([granularity-zoom.md § The tabular view](granularity-zoom.md#the-tabular-view)).

**← / → step the results list** while the band is open (since 2026-10-15), and a step is a press on
a result's row: [keyboard.md § ← / → in Search](keyboard.md#-in-search).

## The bottom bar

The bar had **two** dimmed placeholders for this, side by side: `Search` and `Highlights`. They are
one button now, and that is the design rather than a tidy-up — highlighting is what search *does to
the page*, not a separate thing to press. Greg's call.

Both placeholders carried a note about what the previous version learned. Neither is lost:

- **Search's** — *text and meaning search answer different questions* — became the design above.
- **Highlights'** — *overlapping highlights need the CSS Custom Highlight API; a library that wraps
  matches in tags cannot nest them* — turned out to be about a wall we had already gone round. See
  below. It now lives at the top of [`annotate.ts`](../../src/web/annotate.ts), where somebody
  adding a fifth kind of mark will meet it.

**There are no dimmed placeholders in the bar at all any more**, and Search is most of the reason:
of the five it once carried, four became buttons and the last one (`Reading time`) turned out to be
answered by the metadata page already. The convention survives on that page for its own unbuilt
rows; the bar is all live controls now. See
[260825c-bottom-bar.md](../plans/260825c-bottom-bar.md#the-dimmed-placeholders-are-gone).

Since 2026-10-02 the bar also carries **a quick-search box** (nothing on touch screens and narrow
windows, since 2026-10-05), beside the Search button rather than instead of it: the button opens the mode as it always
has, the box always searches *quick*. It is the one text box in the bar —
[§ Search as you type](#search-as-you-type-and-the-box-in-the-bottom-bar).

## Drawing the marks, and the wall that wasn't there

[original-version/highlighting.md](original-version/highlighting.md#the-technical-wall-highlights-cant-overlap)
is emphatic, and its advice was *"go straight to the CSS Custom Highlight API"*:

> a search hit, a glossary term and a semantic highlight can all land on the same span, and
> **Mark.js cannot express that**. The reason is structural, not a library defect — Mark.js wraps
> matches in `<span>`s, HTML elements nest and cannot partially overlap, so two highlights whose
> ranges cross each other have no valid markup.

**That is right about the problem and was aimed at a different solution to it.**
[`annotateHtml`](../../src/web/annotate.ts) does not wrap a range. It **cuts every text node at
every mark boundary and labels each piece with whichever marks cover it**. Nothing nests, so nothing
can fail to nest, and three marks that only partially overlap come out as a run of well-formed
`<mark>`s carrying two classes each. There is a test for exactly that case in
[tests/annotate.test.ts](../../tests/annotate.test.ts), and it is the evidence the approach holds —
if it ever fails, that recommendation becomes live again.

So a search hit is a third `MarkKind` and cost that file one entry in a union and one `if`.

What we *did* take from their implementation, verbatim, is the one visual trick worth having:

> **the left border is scaled harder than the fill** (`opacity * 1.5`, clamped). A wash faint enough
> to keep text readable is too faint to notice; the border carries the signal, the fill carries the
> extent.

That is the `┃` in the diagram: `td.text.has-hit` gets an inset shadow at 1.5× the block's strongest
confidence, and the wash behind the words is at 0.3×. (An inset shadow rather than a `border-left`,
because a border changes the cell's width and every matched paragraph would jump sideways as you
type.)

And the mistake we did **not** take: theirs drew search hits, glossary terms and semantic highlights
all in the brand orange, separated only by opacity. We can show all three at once, so the search
wash is a different **hue** — `--hit-rgb` in [`tokens.css`](../../styles/tokens.css) — not a
different alpha. On a near-black page a low-alpha orange is not subtle, it is invisible.

## What a hit is anchored to

A block id and the exact words, which is [the one contract](block-ids.md) — id first, text second,
offsets only ever as a tie-break between repeats. Their version anchored semantic hits by element id
too, and that is worth recording as evidence for the contract rather than as a coincidence.

The awkward part is that the two halves of the app measure text differently:

```
  what the MODEL is shown          what the BROWSER renders
  block.text                       renderedText(block.html)
  ────────────────────────         ─────────────────────────────
  whitespace collapsed             text nodes concatenated
  a space inserted at every        no separator at a block
  nested block boundary            boundary at all
                    ╲                    ╱
                     ╲                  ╱
                   src/quote-match.ts — findQuote()
                   one rule, used by BOTH sides
```

[`quote-match.ts`](../../src/quote-match.ts) is the shared rule, the same "one definition, two
sides" discipline [`term-match.ts`](../../src/term-match.ts) follows for glossary terms and for the
same reason: if the server's idea of "is this quote in this block" differed from the browser's, the
panel would list a passage and the article would show nothing marked — which looks like a rendering
bug and is not one.

It is forgiving about case, whitespace runs, curly quotes and dashes, in two passes of increasing
forgiveness. **Where it fails, the whole paragraph is washed and the row says so** — "whole
paragraph — the exact words have moved". That is a fallback rather than a failure: the model named a
block and said why, and that much is still true when the words have moved. Marking nothing throws a
good answer away over a whitespace difference; marking the wrong words is worse than either.

One thing there worth writing down, because it was wrong for about an hour and real data caught it:
**whether the fallback fired is read from `findQuote`'s own answer and from nothing else.** How the first version got it wrong is in
[261007g-search-history.md § What a hit is anchored to](../plans/261007g-search-history.md#what-a-hit-is-anchored-to).
A derived fact that *usually* agrees with a known
one is the shape of most of [silent-success.md](../reusable/silent-success.md), and the fix is always
the same: ask the thing that knows.

## The confidence, and the unit that changed silently

Their version had a real bug here, and it is the kind worth inheriting the fix for rather than the
code:

> a genuine inconsistency they left behind: the API documents `confidence` as 0–1, and the
> highlighting code takes it as 0–100. Somewhere between fetch and render there is a conversion. A
> unit that changes silently as it crosses a boundary is a bug waiting for someone to move a line of
> code.

So: **0–100, integer, one unit everywhere.** Stated on the type
([`SearchHit`](../../src/types.ts)), demanded in the prompt, enforced in `validateHits`, and never
rescaled anywhere else.

A value of 1 or less is **counted, not corrected.** Rescaling would be a guess about which unit the
model meant, and a confident wrong guess paints the whole article at the wrong intensity with
nothing at all to see. Counting it puts `subOne` in the log line instead — and the number is printed
beside every row, so a run whose confidences all read "1" is visible to a reader too.

Confidence is **printed as well as drawn**, which is the other note we took: *confidence should be
visible, not just used. A binary highlight hides the model's uncertainty, which is the opposite of
what we want.* A reader cannot tell 40 from 55 by looking at two washes.

There is a floor on the strength — a 0%-confidence hit still draws at 0.35 — because an invisible
mark is indistinguishable from a bug. (The strength was the wash's depth until 2026-10-03; it is now
how firmly the outline is closed, § An outline, since 2026-10-03.)

### What the number *means*, which printing it does not say

> for the meaning results, make it clearer what the confidence number means (e.g. with a tooltip)
>
> — Greg, 2026-08-26

Printing the number solved the previous version's problem (a wash cannot be read) and left a
different one standing: **a bare 92 beside a paragraph is a number with no noun.** The `title` it
carried said "The model's confidence in this match: 92%", which is the word already stencilled on the
chip. What a reader actually needs is *whose* judgement it is and how much weight to put on it.

So the explanation moved into the result's hover card, under the passage and behind a rule, and it says
the honest thing rather than the flattering one:

> **92 out of 100** — how strongly the model thinks this passage matches what you asked for. It is
> the model's own judgement about its own answer, not a measurement of anything: read it as *worth a
> look* against *probably*, not as a probability.

That is the same rule the glossary follows about the model's difficulty and centrality scores
([glossary.md](glossary.md)) — offer them, label them, never let them read as fact.

**The card hangs off the score, not off the row** — since 2026-09-15.

> I think it should only show that rich tooltip (that explains what the bar and the score is) if I
> click on the bar and the score, not on the entry itself, because I want to be able to click on the
> entry to be taken to that place in the text.
>
> — Greg, 2026-09-12

Now **the gutter is its
own button beside the row's**, not inside it (a button inside a button is invalid). Hovering the
gutter, focusing it or pressing it opens the card, and pressing it goes nowhere. Pressing the words
goes to the passage and opens nothing. The gutter is as tall as the row, so the whole left column is
the target, and its `aria-label` says everything it draws. Glossary, Quotes and Bibliography already
behaved this way, since `ScoreBars` puts their card on the bars rather than on the row.
[260915c](../plans/260915c-search-result-score-card-only-from-the-score.md).

There is still no native `title` on the number: a `title` under a floating card is two tooltips
fighting over one pointer.

## Where in the article, on every result

> perhaps also indicate somehow with a little sparkline or similar how far through the doc it is,
> i.e. so each result shows both confidence and place. And also show the place-sparkline for "words"
> results.
>
> — Greg, 2026-08-26

Every row now has a **second channel**: a thin bar in the left gutter that fills up to how far
through the article the passage sits. It is on a literal result too, where it is the only thing
besides the words that the row can tell you — a words-search has no confidence to report, and "the
fourth of nine matches" is a fact about the list, not about the piece.

**The ruler is characters, not blocks**, and that is the one part of this that is easy to get
silently wrong. Counting blocks is the obvious implementation and it lies in a way nobody would catch
by looking: an article whose last third is twenty one-line list items puts a hit in its long opening
paragraph at "halfway", because half the *blocks* are behind it. Characters are the cheap stand-in
for height, and the offset within the block is folded in as well, so two hits in one long paragraph
are not drawn on top of each other. There is a test for exactly the list-item case in
[tests/search-hits.test.ts](../../tests/search-hits.test.ts).

**And they have to be characters of the same string.** The first version summed `block.text.length`
for the ruler — it is already on the block and costs no DOM — while measuring the position along it
with an offset into the *rendered* text. Those are two different strings:
[`block.text`](../../src/blocks.ts) collapses whitespace and inserts a space at every nested block
boundary, `renderedText` is the raw concatenation of text nodes. For a paragraph they agree to within
a character or two; for a table or a deeply nested list they do not, and nothing would have *looked*
broken — the bars would simply have been wrong by an amount nobody could see. Raised by a GPT Sol
review, and the fix is to hand `ruler()` the rendered strings, which `findLiteral` has to produce
anyway. There is a test with the two lengths deliberately three-to-one apart.

**A filling bar and not a dot on a track.** "How far through" is a progress question and a filling bar
is the answer everyone already reads without being taught. The gutter is about 44px wide, which is
well under the size at which a mark's exact position can be read off, so this is deliberately a
*zone* indicator — near the start, halfway, near the end. The number that says exactly is in the
hover card ("62% in") and in the bar's accessible name.

**Neutral grey, not the search hue.** The hue means *a match* everywhere else in this mode — the outline
in the prose, the bar down a matched paragraph, the confidence chip — and a
second thing wearing it would be a reader having to learn that this particular blue sometimes means
something else. Two channels, two colours, and neither carries its meaning by colour alone: the
confidence prints its number, the place bar has a name.

**There is no legend above the list, since 2026-10-03.** What it was, and why it went, is in
[261007g-search-history.md § Where in the article](../plans/261007g-search-history.md#where-in-the-article-on-every-result).
Greg, 2026-10-03 (report
`spya-eqcbay`):

> And there's also a blurb explaining, you know, what the scoring and the visual bars are. Let's
> rely on tooltips for that, so we can get rid of that as well.

What made that safe is that the explanation is no longer hover-only. Since 2026-09-12 the gutter is
a button of its own (below), so a tap opens the card that says, in words, what the number is and
whose guess it is, and how far through the article the passage sits. The same report took the saved
searches' window down from 40% of the panel to a quarter (with a floor of about two rows for a
phone on its side), and the foot line under the threshold away when nothing is hidden. The
measurements are in
[261003p](../plans/261003p-search-results-get-the-room-on-a-landscape-ipad.md).

What this deliberately is **not** is a map. A number per row says *where*, and it does it for one
result at a time; seeing the shape of a whole search takes a picture of the article, which is the
rail. That arrived on the same day — [The rail, and the shape of a
search](#the-rail-and-the-shape-of-a-search) — and the two are complementary rather than
overlapping: the bar under a row places one result against the piece, the rail places all of them
against each other.

## The counts in the log line

Every finished search writes one line under `model` carrying, besides the usual timings and token
counts, a set of numbers that exist because **each of them is invisible from the outside**. A dropped
hit looks exactly like a passage the model chose not to return, and "nothing in this article matches
that" is a legitimate answer a reader sees. Textbook [silent-success](../reusable/silent-success.md),
handled by making it countable.

| Count | What it means when it climbs |
|---|---|
| `unknownIds` | the model is citing block ids the article does not have — the id contract has stopped working |
| `unquoted` | the model is paraphrasing what it claims to be quoting |
| `subOne` | the confidence unit has drifted to 0–1 |
| `clamped` | confidences are arriving outside 0–100 and being pulled back into range |
| `truncated` | a criterion is matching more than `MAX_HITS` passages and the list is being cut |
| `streamedHits` | how many hits the reader was shown *before* the authoritative parse ran — see below |

**Never logged**: the criterion, any quote, any reasoning, the article, the key. A criterion is as
private as a selection — it is what somebody was looking for. See [logging.md](logging.md).

## The results arrive one at a time

**Since 2026-08-26.** Search asks for one JSON object and used to wait for all of it, which is
thirty to sixty seconds of spinner. It now shows each passage as it lands.

Why streaming was first thought impossible is in
[261007g-search-history.md § The results arrive one at a time](../plans/261007g-search-history.md#the-results-arrive-one-at-a-time).
Hits come back **best first**, and a *complete hit object* is renderable the moment its
closing brace arrives. The apparent alternative — asking for JSON Lines instead — would have changed
the prompt and therefore the ranking, which is a question about result quality and belongs in
[`evals/`](../../evals/README.md); it is also unnecessary. **Nothing about the prompt changed.**

[`search-hits-stream.ts`](../../src/search-hits-stream.ts) is a brace counter with a one-character
lookahead for strings and escapes — deliberately not a JSON parser. It hands back each element of
the `hits` array as it completes. Braces inside quoted prose do not count, which matters because
article prose is full of them.

**What makes a brace counter acceptable is one property, and it is worth stating exactly**, because
it is what a future change must not quietly break:

> Everything fed in is kept verbatim, so the strict whole-response `parseHits` + `validateHits`
> still decides what gets stored. The extractor's output is a preview. A hit it misses, splits
> wrongly, or never completes costs a **late** hit — never a wrong one.

It keys on the `hits` key now.
The lesson generalises — **a comment claiming a safety property is not the property**, and this one
was the entire justification for the design.

Mid-stream hits go through `validateHits` one item at a time, the same function and not a copy, so a
hit shown while the reader watches has already passed the check the final pass will run again. That
is not tidiness: `validateHits` is where the quote is matched with `findQuote`, **the same function
the browser uses to decide which characters to wash**. A second set of rules here would let the
panel and the prose disagree, which is the thing this whole feature is built to avoid.

`streamedHits` in the log line exists for the one failure that is otherwise invisible: the reader
sees a row appear, and then quietly not be there once the run is saved.

One more consequence, in [`openrouter-stream.ts`](../../src/openrouter-stream.ts): **search reads
the stream strictly and chat and explain do not.** A malformed SSE frame costs prose a few words,
which is worth swallowing. It can cost one JSON object a whole array element while leaving text that
still parses — a confidently wrong answer, stored.

And, since 2026-08-26, **a clock on the bytes**. The hook already handled a stream that *ended*
without a `done` frame — that is the "The search stopped arriving" failure. It had nothing for a
stream that goes quiet without ending, which delivers no bytes and no error and leaves the reader
watching a spinner with nothing behind it. `readEvents` now gets the same 60-second `stallMs` chat
uses, and `sse(res)` beats a `: ping` down this route every 15 seconds so that silence means
something. There is nowhere for a search to *recover* to — unlike chat, which goes and looks for
the answer the server finished writing — so all this buys is the failure it already knew how to
show. See [260826r-sse-stall-recovery.md](../plans/260826r-sse-stall-recovery.md).

## Saving, and the toy it stops this being

Meaning-searches are stored in Postgres (`search_runs`, via
[`src/store/pg-searches.ts`](../../src/store/pg-searches.ts)) — reader state beside the article
rather than in it, the same shape as [`comments.ts`](../../src/comments.ts) and
[`chat.ts`](../../src/chat.ts). Greg chose to save these over keeping nothing.

The reason is the criticism the previous version earned in its own docs:

> Theirs vanished on reload, which quietly makes the feature a toy — nothing you produce with it can
> be returned to.

A search costs a model call and about ten seconds (the 90th centile is about twenty). Re-opening one from the list repaints the whole
article with **no model call and no wait**, because the answer is saved.

Words-mode searches are **not** stored, and that is not an omission: a substring match is instant and
free, and `?find=` in the URL describes it completely. Storing it would be caching a computation
cheaper than the read.

`MAX_RUNS` is 30, oldest dropped first — **except a search still running**, which is skipped and
dropped by a later search once it has finished or been swept. Deleting it mid-call threw away a
paid answer the reader was waiting on
([261001i](../plans/261001i-search-pending-rows-survive-the-trim-and-the-duplicate-guard-follows-a-renamed-run.md)).

## Several searches at once, each with a colour

> assign a categorical colour to each of the "Search" highlights. And then add a checkbox by each of
> them (default-false), and allow multiple to be active, showing their results overlaid somehow. And
> a box at the top of the "Search" column for select/deselect-all.
>
> — Greg, 2026-08-26

Now every saved search is on screen all the time with a box
beside it, several can be on at once, and their results are one list.

Four decisions, all Greg's, taken together as one design.

**The colour belongs to the search, not to the passage.** One hue per saved question, so a mark in
the prose answers *which of my questions found this*. Eight hues, from
[colour-scales.md](colour-scales.md) — that page has the palette, the colour-blindness argument and
the honest ceiling on how many anyone can tell apart.

### An outline, since 2026-10-03

**A search hit is drawn as an outline, and a quote as a fill.** Greg, `spya-xrgste`: *"I think the
quotes should be like with a highlighter pen, so filled in, and the searches should have an
outline."* It was the other way round from 2026-09-07.

- **The band of coloured rules under the words is the outline's bottom edge.** It is unchanged: one
  rule per search, stacked, full strength.
- **A 1px top edge on every fragment, and 1px ends on the true ends only**, in the first of the
  band's colours, or `--hit-rgb` for a literal match. `annotateHtml` writes `data-wash-start` /
  `data-wash-end` for the ends, because one hit across an `<em>` is three `<mark>` elements and
  three closed boxes would read as three hits.
- **Confidence is the alpha of the top edge and the ends**, `0.35 + 0.65 ×` the strength. A hedged
  hit reads as an underline with a faint box, a sure one as a closed box. The number is still
  printed on the row, which is where a reader can actually read it.
- **No fill at rest.** The slate wash (`--hit-wash-rgb`) is now only what a *pressed* hit gets,
  with its edges in the page's strongest ink.
- **A quick hit still paints nothing on its words** (§ Thorough replaces the quick row).

The rules are `annotations.css` § `data-wash`; the plan is
[261003l](../plans/261003l-quotes-filled-like-a-highlighter-pen-and-search-hits-outlined.md); the
quote half is [quotes.md § A highlighter pen](quotes.md#a-highlighter-pen-which-is-how-a-quote-says-how-much-it-matters).

**Overlap is stacked rules, not blended fills.** Where two searches cover the same words, the words
get *two* thin coloured rules under them, stacked. The alternative — each search painting
its own translucent wash, mixing where they meet — is prettier for two and turns to mud at three,
and the mud is a colour that **is not in the palette**, so a reader cannot look it up. Worse, each
extra layer eats the text's contrast. Stacked rules stay identifiable however many there are, and
the contrast of the prose underneath never changes at all.

That forced a split that turns out to be the good part of the design: **the outline's top and ends
carry confidence; its bottom rules carry identity.** The rules stay at full strength, so a
low-confidence match is still unmistakably *blue* rather than fading toward grey. A
35%-confidence blue fill and a 35%-confidence pink fill would both be nearly the same faint nothing.

The rules are drawn as a gradient inside the mark's own box, in `padding-bottom` — which grows the
mark's background downward into the leading **without touching the line box**, so switching a search
on cannot reflow the article. The band caps at 6px and the stripes inside it get thinner rather than
the band growing; past **six** they are not drawn at all (`HUE_STRIPES` in
[`annotate.ts`](../../src/web/annotate.ts)). The bar down the paragraph has no such cap, because it
is as tall as the paragraph and can show all eight. There is a `box-decoration-break: slice` on that rule, and the story behind that choice is worth keeping
because it is a good example of a plausible rationale that was simply untrue. It is in
[261007g-search-history.md § An outline](../plans/261007g-search-history.md#an-outline-since-2026-10-03).

The reason is what to remember: the stripe is sized and positioned in *percentages*, which resolve
against each fragment's own box. `slice` only differs where a declaration reaches for the unwrapped
box — an absolute background size, the inline-start/end padding, the corners a radius rounds.
`slice` is now needed so a wrapped outline is capped at its true ends rather than once per line.
The checked WebKit specimen shows the same wrapped and capped treatment; Firefox remains untested.

**The bar down the left of the paragraph is divided too**, and it answers a coarser question on
purpose: *is any of my searches in this paragraph*, which is the thing you catch while scrolling
past at speed. So a paragraph where one search matched the first sentence and another matched the
last gets two segments in its bar and one rule under each phrase, and both are true. `blockHues` in
[`search-hits.ts`](../../src/web/search-hits.ts).

**Default-false**, which is the rule the glossary and the summaries already follow: *the article
acquires marks when the reader asks for them and at no other time.* Asking a new question is the one
exception — it ticks its own box, because a search you just paid for and cannot see is not a result.

**One merged list.** Every ticked search's passages in a single list, sorted by place or confidence
across the lot, each row wearing its search's colour on a dot and its left edge. The alternative —
a sub-list per search — keeps provenance obvious but makes "the strongest match anywhere" a question
the panel can no longer answer. So provenance moves into the row instead: the dot, the edge, the
criterion in the hover card, and the criterion in the row's accessible name.

**A saved row says its colour three times**: the box, a solid swatch beside its words, and its left
edge. The swatch and the edge are at full strength whether or not the row is ticked.

> In the Search mode UI, it's not obvious enough next to the search terms which color they
> correspond to.
>
> — Greg, `spya-fwcwun`, 2026-10-03

The swatch is decoration inside the row's own button, not a control; the
palette icon is still how the colour is changed.

### Asking the next question before the last one answers

> In the search mode, I want to be able to kick off multiple searches in parallel.
>
> — Greg, 2026-09-29

**Since 2026-09-30, Find does not wait for a running search.** Each search was already its own
stream, its own row and its own id at every layer — `search` in `src/routes.ts`, `send` in
`useSearch.ts`, the append to `?runs=` in `SearchBand` — and the only thing holding a second one back
was Find being disabled while a ticked search was pending. That is gone; each search still streams
its own hits into its own row.

**The one refusal kept is the same question twice while this tab is still waiting for it.** The
draft stays in the box after Find, on purpose — it is what lets a reader edit one question into the
next — so a second press on an unchanged box would pay for an identical search. `useSearch` keeps
the requests this tab has out, ticked or not, **under the id the server answered with** — `begin`
can answer a retry under a new id, and a list keyed by the id the tab sent lost track of it
([261001i](../plans/261001i-search-pending-rows-survive-the-trim-and-the-duplicate-guard-follows-a-renamed-run.md)).
Find and the retry button are off (with a tooltip saying why) while one of them would send the same
question.
A `pending` row loaded from the server does not count: it may be another process's live work or a
fresh orphan protected by the server's 90-second sweep grace, and this tab gets no later event when
either one ends. Treating it as running would wedge that question until reload. Nothing caps how
many different questions run at once; the reasons, and what was passed over, are in
[260930f-parallel-searches.md](../plans/260930f-parallel-searches.md).

### Pressing the row is not the same as pressing the box

> if I click on a row, select that and deselect all the others (since usually we care about just one
> at a time). If I want multiple-selection, I'll use a checkbox.
>
> — Greg, 2026-08-27

What the row did before this is in
[261007g-search-history.md § Pressing the row](../plans/261007g-search-history.md#pressing-the-row-is-not-the-same-as-pressing-the-box).

Now there are two controls on the row, and the difference between them is the difference between
**and** and **only**:

| you press | what happens |
|---|---|
| the checkbox | this search is marked *as well as* whatever is already marked |
| anywhere else on the row | this search is marked and every other is unmarked |

The row is a `<button>`, so the keyboard reaches it and Enter does what the click does, and it is
**not a toggle** — pressing the row that is already the only one on leaves it on. "Show me just
this" is a place to arrive at rather than a switch, and a second press emptying the article would be
the panel punishing a reader for pressing twice. Unticking is what the box is for.

This is one more hit area on a row that already had three, which is the arrangement
[library.md § What you can do to a card](library.md) describes giving up on — a nested button inside
a clickable row does two different things a few pixels apart. What makes it survivable here is that
neither of these two is destructive, and both are one press from being undone: a mis-hit marks the
wrong searches until you press the right thing. The pixels still matter, so the box keeps padding of
its own rather than sharing the row's. [`SearchPanel.tsx`](../../src/web/SearchPanel.tsx) § Four
targets on a row, and `.srch-saved-tick` / `.srch-saved-body` in
[`styles/search.css`](../../src/web/styles/search.css).

**The honest cost, measured** in the browser at the narrowest band (`MODE_MIN`, 288px): the box's
target is **26 × 46px** and the row button's is **183 × 46px**, with a 3px gap between them, so the
box is a smaller thing to aim at than it was — it used to be the whole row, because the whole row
was its label. Tall enough for a pointer, and the four or five pixels to the right of the tick still
belong to the label rather than to the button, which is the direction a near miss actually goes. On
a touchscreen it is under the 44px square the guidelines ask for on one axis, and that is a real
debt rather than a resolved question. The row button keeps the app's own orange focus ring
(`--highlight`, the convention `.cmt-dialog button:focus-visible` explains) inset by 2px, because
the list is a scroller and an outward ring on the first or last row is clipped by it.

### Changing a row's colour

> In Search mode, I'd like to be able to change the colour for a given row.
>
> — Greg, 2026-08-27

The fourth control on the row: a palette icon that opens a popover with the eight hues in it, and a
ninth choice called **Automatic** which hands the row back to the hash. It is the day-after reversal
of a decision on this exact subject, and [hit-colours.ts](../../src/web/hit-colours.ts) argues its
own case both ways — the short version is that the objection to storing a colour was an objection to
storing a *derived* value, and a colour the reader picked is not one. What that objection was really
protecting is intact: **what gets stored is a slot number, and nothing outside `colourscales.css`
ever learns what colour it is.**

Three things about it are worth knowing before touching it, and all three are in
[260827l-search-row-colour.md](../plans/260827l-search-row-colour.md) in full:

- **The assignment is two passes now.** Every chosen slot is reserved before a single automatic run
  probes, so a pin is a pin rather than a preference. And two searches *may* share a hue if the
  reader says so — that is an instruction, not a collision.
- **The check on the stored value is deliberately looser than the palette** (sixty-four, not eight).
  The server does not know how many hues there are, so a tight bound would be a constraint holding
  an opinion it cannot keep current. A slot past the end of the palette falls back to automatic;
  a constraint pinned at 8 would instead refuse a reader's choice the day the palette grows.
- **Slot 0 is a colour and `null` is a command.** Every obvious shape of validation gets one of them
  wrong: `if (!colour)` refuses the first hue in the palette, `if (colour !== undefined)` lets a
  float through to a custom-property name, where it paints nothing and says nothing.

**Sixteen hues, arranged as a wheel** — Greg again, once the picker existed:
*"add more colours, arranged more naturally."* The grid is 4×4 in hue order, so
each row is a quarter of the circle (warms, greens, blues, violets) with the one
colourless slot parked at the end. Two things about that are worth knowing:

- **The hash still hands out only the first eight.** `CATEGORICAL_SLOTS` against
  `PALETTE_SLOTS` — growing one number instead of two would have recoloured
  every saved search anybody has ever run, and would have broken the
  distinguishability argument exactly where it matters, which is hues nobody
  chose overlaid on one paragraph. [colour-scales.md](colour-scales.md) has the
  measurements, including the pairs that collapse under dichromacy.
- **"Arranged more naturally" is a checked property.** The order is a list of
  slot *numbers*; a test reads `colourscales.css`, converts each triplet to
  OKLCH and requires that list to be sorted by hue angle. Move a hue and a test
  goes red rather than the grid quietly falling out of order.

**No colour-picker library**, and not for the usual reasons — `react-colorful` is 5.9M downloads a
week, zero dependencies and 4.8KB. It is the wrong tool because it picks an *arbitrary* colour, and
an arbitrary colour is the thing this control must not offer: the eight hues were chosen together
for a near-black page ([colour-scales.md](colour-scales.md)), and the first thing anybody reaches for
on a black background is a dark one nobody will be able to see. The picker is Floating UI, which was
already here for the tooltips, with `useClick` where the tooltip has `useHover`. Note that "more
colours" did **not** become a wheel — it became sixteen vetted ones, which is the same answer with a
bigger number in it. The reason for a fixed set is that every hue has to survive a near-black ground
and stand apart from its neighbours, and that is no less true of the sixteenth than of the eighth.

## The rail, and the shape of a search

> And also show the Spine by default when "Search" mode is active, and add dots/thin vertical lines
> of the relevant search-colour in all the places where there's a match in the Spine so it's easy to
> see at a glance where the results are in the doc (and how common).
>
> — Greg, 2026-08-26

The results list can tell you *what* matched and the marks in the prose can tell you *where a
particular one is*. Neither can tell you the thing you actually want to know after running a search:
**what shape is it.** Thirty passages clustered in one section and thirty spread evenly through the
piece are the same list. They are not the same finding, and only one of them means "this article is
about my question".

The [spine](granularity-zoom.md#the-spine-a-birds-eye-rail) is already a squashed picture of the
whole article, so it is the one place that shape exists. Search results now paint into it:
[`spine-marks.ts`](../../src/web/spine-marks.ts) does the arithmetic,
[`Spine.tsx`](../../src/web/Spine.tsx) measures and draws.

**One lane per search, down the right-hand edge.** With several searches on at once, a single
stacked column could only say "something matched here" — which is exactly the question the colours
were introduced so that it would not be the only one anybody could ask. Parallel lanes say *whose*
match, and where each search is dense. The lanes are **packed** rather than fixed to slot numbers:
two searches get two lanes whichever of the eight palette slots they happen to wear. Fixing them to
the slot would mean nothing ever moved sideways, at the price of a rail permanently divided into
eight tracks, six of them empty and each under three pixels wide — the wrong trade for a rail whose
whole job is to be readable out of the corner of the eye. The cost is stated rather than hidden:
switching on a search that sorts before an existing one shifts the existing one's lane. The
*colour*, which is what says whose match it is, does not move.

**One lane may be wider than eight lanes are.** The gutter is a fixed 10px slice of the 12px rail,
divided between however many searches actually matched, and capped at 5px so that one search draws a
tick rather than a slab. Two lanes fill the gutter exactly, so one search and two searches — nearly
all real use — each get a 4px bar. That cap was tuned by a browser pass which called an earlier,
narrower one "easy to miss with only one or two searches active, since the gutter isn't fully used
then", and the point survives every change to the numbers since: a cap tuned for the crowded case
leaves most of the rail empty in the common one.

**The gutter did not halve when the rail did**, on 2026-08-28. A mark's legibility is absolute
rather than proportional — 2.5px is not "the same bar, smaller", it is a bar you cannot tell from
the L2 hairline — so the numbers were chosen to keep the common cases identical rather than to keep
the ratio. What that costs is at the crowded end, and it is stated rather than hidden: the 1.5px
floor starts governing at four simultaneous searches and exceeds the pitch at seven, past which
adjacent lanes merge into one band of colour. No 12px rail can do better; eight distinguishable
lanes need 20px. The panel still lists every search whatever the rail can draw.

**A mark is as tall as the paragraph it names**, floored at three pixels. That is the same
proportional promise the bands themselves make, and it is what makes "how common" readable at a
glance — a search that matched six long paragraphs paints far more of the rail than one that matched
six list items, which is true and is what you want to know.

**The count *within* one paragraph is deliberately not a visual channel.** Three matches in one
paragraph and one match in it are the same mark. The rail has no room to say otherwise without
inventing a width or an opacity the reader would have to learn, and it already has two channels in
use. The number goes in the band's hover card instead — *"4 matches"* beside the word count and the
percentage — and into the band button's accessible name, where there is room for the word.

### The ruler, which is the thing this could have got silently wrong

A result row already says how far through the article it falls, and that number is measured in
**characters** — deliberately, because it is computed where there is no DOM and characters are the
cheap stand-in for height ([§ Where in the article](#where-in-the-article-on-every-result)). Reusing
it here would have been one line and wrong: twenty one-line list items hold very few characters and
a great many pixels, so a mark placed by the character ruler drifts out of the band it belongs to.
A bird's-eye rail that points at the wrong section is worse than no rail, because it is still
pointing confidently.

So the marks are placed from the **measured pixel geometry the spine already reads out of the DOM**
— the same `tr[data-block]` rects the bands are sized from, in the same coordinate system. It is the
same reasoning that made the bands measure heights rather than count words in the first place. None
of this is visible in a screenshot, which is why [`tests/spine-marks.test.ts`](../../tests/spine-marks.test.ts)
exists: every failure in this file renders perfectly.

### The words matcher has a lane too

`blockHues`, which divides the bar down the left of a paragraph, drops a `null` slot — a literal
match belongs to no saved search, and the bar falls back to the one fixed search hue it always had.
The rail has no such fallback, and reusing `blockHues` there would have meant it showed every search
that cost money and **nothing at all** for the free one, which is the matcher a reader is most
likely to be using. So `blockMatches` carries the `null` through and
[`spine-marks.ts`](../../src/web/spine-marks.ts) turns it into a lane in `--hit-rgb`. The two
functions are one implementation and two views of it, and a test pins that they agree.

### Entering search mode brings the rail back

`?spine=0` is a choice about the page rather than about the mode you happen to be in, so it
survives a trip through chat or the glossary ([layout.ts § fitMode](../../src/web/layout.ts)). But a
reader who has put the rail away and then opens search would find half of this feature drawn
somewhere they cannot see. So **pressing Search in the bottom bar clears `?spine=`** — back to
automatic, which in a mode means on.

On the transition and **not** as a standing rule, which is the part worth getting right. A rule that
re-asserted the rail whenever search mode was open would make the `Spine` pill dead in exactly the
mode this is about: press it off, and it comes straight back. "By default" is a fact about arriving,
not a fact about staying — so it is also gated on actually changing mode, since the dock calls its
handler for a press on the mode you are already in.

The cost is real and is not hidden: this **throws the preference away rather than suspending it**.
Come back to reading mode afterwards and the rail is there, with no memory that you had hidden it.
Suspending it would mean `?spine=` growing a per-mode shape — a lot of machinery for one bit — and
the alternative of leaving it alone means a reader who has hidden the rail opens search and finds
half a feature drawn somewhere they cannot see. The pill is one press away.

## Prioritised: place order with a bar under it

> add a "Prioritised" ordering/filtering (kinda like how we do with Glossary) that orders by place
> but thresholds by confidence, and a threshold slider to the UI
>
> — Greg, 2026-08-26

A third option beside *by place* and *by confidence*. It sorts exactly as *by place* does and
**hides** every passage the model was less than `?conf=` sure of — 30 to start with, on a slider. 30
is chosen so that a hit the model rated *worth a look* is not hidden by default — and not because
any number here means *more likely than not*: this confidence is
[not a probability](#what-the-number-means-which-printing-it-does-not-say), and a starting position
described as one would be the flattering reading the hover card was rewritten to avoid.

**It hid where the glossary grouped, and since 2026-09-03 the three numeric thresholds that existed
then all hide.** This one was the odd one out and became the model the others follow —
[glossary.md § It hides what is below it](glossary.md#it-hides-what-is-below-it-since-2026-09-03)
has Greg's words and the shared rule, [`src/web/threshold.ts`](../../src/web/threshold.ts). What
changed with them is that this panel gained the **foot line** saying how many are hidden, which it
did not have and which was the only thing Greg asked for that it was missing. (Since 2026-10-03 it
is printed here only when something is hidden: § The four ways a filter lies.)

The reference-list argument this section used to make, and why it did not survive, is in
[261007g-search-history.md § Prioritised](../plans/261007g-search-history.md#prioritised-place-order-with-a-bar-under-it).

The bar is on screen with
its number, the foot line says how many it is holding back, and dragging it left is one gesture — a
result is not lost when the control that hid it is the control in your hand.

What the argument got right, and what still holds, is that hiding is worth *more* here than next
door. (The prompt does tell the model to leave weak matches out, so this is not a claim that the
matcher is careless — it is that *the model's* bar and *this reader's* bar are different bars, and
only one of them can be moved.) It also fits *"orders by place"* better than grouping does: two
groups is not place order, it is group order with place inside it. The phrase is ambiguous and this
is a reading of it rather than the only one — GPT's review, which agreed with the call, was right
that the first draft of this paragraph overstated that.

**And hiding buys something a list cannot show.** The dropped results lose their marks in the prose
too, because [`SearchMode.tsx`](../../src/web/modes/search/SearchMode.tsx) computes one array and
hands it to both the panel and
the article — the same single-source rule the `hitMarks` prop in
[`TableView.tsx`](../../src/web/TableView.tsx) already existed for. So the bar declutters the page,
not just the list. Grouping would have left every weak wash exactly where it was. That is the
argument for the design rather than merely a consequence of it.

### The four ways a filter lies, and what stops each

A threshold can swallow the reader's results and look like an ordinary empty list, which is
[silent success](../reusable/silent-success.md) with a slider on it. So:

- **A result with no confidence always survives, at any bar.** Every result in words mode has a null
  confidence, so treating null as low would empty that list the moment an `?order=prioritised` link
  was opened there. Absent is not low — the same rule `orderFound` already followed when it sorted a
  literal match as certain. It is one line, `clears` in [`search-hits.ts`](../../src/web/search-hits.ts),
  and it has a test of its own.
- **The count says `3 of 11`, never `3`**, and under the track a line says *"8 passages
  hidden. Drag left to show them."* A filter that hides eight things must not look
  like a search that found three. When nothing is hidden there is no line, since 2026-10-03: `11 of
  11` already says so (Greg, `spya-eqcbay`: *"We can get rid of that, I think, because the, you
  know, n of m above kind of answers that."*). The other thresholds still print theirs in every
  state. Both come out of one pass over the list (`applyConf` in
  [`search-hits.ts`](../../src/web/search-hits.ts)), because a count that disagrees with the list
  under it is the worst thing this feature can do.
- **"Nothing matched" is not printed when the reader hid it all.** That empty state would have taken
  the slider off the screen along with the results, leaving no way back. The zero case keeps the
  slider and says what actually happened.
- **`?conf=0.5` parses to nothing rather than to zero.** `?gate=` is a 0–1 fraction and sits beside
  this in the same URL, so a fraction is exactly what somebody writes here by mistake;
  `Number.parseInt` would have made it `0`, a bar that hides nothing with nothing to see. `conf` is
  in the **same 0–100 unit the rows print**, which is the whole point given
  [the unit that changed silently](#the-confidence-and-the-unit-that-changed-silently) above — a
  threshold in a different unit from the numbers it hides would be that bug wearing a slider.

The slider is the glossary's `GateSlider` in every respect that can be shared: the number on screen,
the count on screen, the foot line (in every state but *none hidden*, where this panel alone
prints nothing), and a reset that only
appears once there is something to reset. Its track is the exception — a fixed 0–100, because that
is the unit the rows print, where the glossary's ends where its data does.

**The default since 2026-09-15**, on Greg's instruction:

> Make prioritized the default submode for search.
>
> — Greg, 2026-09-12

This section used to argue the opposite, and the argument is worth keeping next to its reversal. It
said **a reader who has not asked for a filter should not have results kept from them** — a
glossary is a list of the article's terms, there before the reader asked anything, while these are
the answer to a question they just typed. What answers it is the bar's new starting position rather
than the order: at 30, on the local runs, the default hides nothing at all, because the prompt
already tells the model to leave weak matches out. So a reader opens on the place-ordered list they
had before, with the slider and its foot line beside it. Search is deliberately the one prioritised
bar set *below* "most, not all" — [the plan](../plans/260915d-prioritised-by-default-in-search-and-lower-default-thresholds-everywhere.md)
has the measurement and the reasoning.

Two consequences, both accepted there:

- **A link with no `?order=` changes meaning.** nuqs leaves a default out of the URL, so every link
  written while *by place* was the default carries no `?order=`, and now opens prioritised. An
  explicit `?order=document` still means place order with nothing hidden.
- **A leftover `?conf=` wakes up.** A reader who chose prioritised, dragged the bar, then went back to
  *by place* left `?conf=` in the URL, where it filtered nothing; the same link now filters at that
  value. The bar is on screen saying what it hides, and nothing in an old URL tells it apart from a
  new one, so this is not migrated. `tests/search-opens-prioritised.test.tsx` pins it.

### What this removed

Worth recording, because each of these looked like a feature and was a consequence.

- **The list-or-results ternary** `SearchPanel` was built around. Both are on screen now.
- **The `dirty` ref in `Box`**, and the effect it guarded. That effect existed because a saved run's
  criterion arrived from the server a whole request after the box was focused, so it could overwrite
  what the reader was typing — a real race, found by a GPT Sol review. With no search "open", nothing
  arrives from the server wanting to be in the box. Putting a saved question back is now the ↺ button
  on its row, which is a click, and a click cannot land mid-word. The guard is gone because its
  *cause* went, not because it was unnecessary.
- **The retry button in the results area.** A failure belongs to the search that failed, and with
  several on there is no longer one failure for a shared area to be about. It is now a ⚠ on the row.

### The bug the key change prevented

A result's key was `blockId:n`, which was unique while exactly one search could be showing. With
three on, three searches that each found their second hit in the same paragraph all produce
`spya-k3m9qt:1`. React renders one and drops the rest with a warning nobody reads, `openKey` matches
whichever comes first, and **the mark in the prose belongs to a different search from the row the
reader pressed**. Every part of that is silent. The key is now `runId:blockId:n`, and it is pinned in
[`tests/search-hits.test.ts`](../../tests/search-hits.test.ts).

## The URL

Six parameters, which is more than any other mode wants, because search mode has two matchers in it
rather than one feature. The division: `match` says which matcher, and then exactly one of `find` and
`runs` is the thing being matched. (`run` is the sixth and is legacy — read on load, never written.)

| Parameter | Values | History | Why |
|---|---|---|---|
| `mode` | `search` | push | A mode is where you are, not a glance |
| `match` | `words`, `meaning` (default). `quick` (2026-10-02 to 2026-10-12) is still read, as `meaning` | **push** | It changes what the article looks like, like a column toggle. Back should undo it. The matcher is not the run's kind: `meaning` asks `quick` runs, and auto-thorough asks the `meaning` one — `kindFor` in [`params.ts`](../../src/web/params.ts) |
| `find` | any string | replace, debounced 200ms | Written on every keystroke. A Back button that walked back through a half-typed word one letter at a time would be useless — same call `?at=` makes |
| `runs` | comma-separated minted ids | replace | Which saved searches are switched on. Ticking one while you read is browsing; `mode` already put the entry on the stack Back should use |
| `run` | a minted id | replace | **Read, never written.** The single-search spelling from before 2026-08-26, kept so the links already in the world still open the search they name |
| `order` | `document`, `confidence`, `prioritised` (default since 2026-09-15) | push | Changing the order of a list is a deliberate act on the view |
| `conf` | `0`–`100` integer, **no default** | replace, debounced 200ms | Where the prioritised bar sits. Dragged, so the same call `find` makes; absent has to keep meaning *nobody has touched it* |

### `runs` and the singular `run` it replaced

Same shape as `match` below, and the same reason: **absence has to stay visible**, so `runsParam` has
no `withDefault` and `resolveRuns` decides.

```
  ?runs= says something   →  those
  ?runs= absent, ?run= set   →  just that one   ← the URLs already in the world
  ?runs= absent, no ?run=    →  none            ← default-false
```

Comma-separated and spelled out, exactly like `?cols=` and for the reason given there: these URLs get
pasted to people, and a reader should be able to see what a link is going to show them. Ids are
URL-safe by construction ([block-ids.md](block-ids.md)), so nothing needs encoding.

Two differences from `?cols=`, both deliberate. **Order is preserved rather than sorted** — sorting a
set of ids would order the reader's searches by a random six characters, which is not an order, so
what is kept is the order they switched them on in. And **one bad id drops only itself**, where
`?cols=` rejects the whole value: a depth list is short and hand-written, but a run list is
machine-written and long-lived, and the id most likely to be wrong in one is a search deleted on
another machine. Throwing away the other four because of it would be the worst available answer.

### `match` defaults to `meaning`, and used to default to `words`

Changed by Greg on 2026-08-26. The original argument for `words` was that **it is the free one** — a
reader who opens the panel and types should get instant highlights, not a bill.

That argument was about the wrong thing, and it is worth saying why rather than just flipping the
constant. **Nothing in meaning mode spent anything until the reader pressed find** — true until
2026-10-12, when the meaning matcher began asking as you pause and buying a thorough search per
settled answer, at Greg's request ([§ One meaning button](#one-meaning-button-quick-first-then-thorough-since-2026-10-12)
says what that costs). The cost was
attached to the submit, not to the mode; the free-ness of `words` was never at risk from the default,
because a default cannot spend money. What the default actually decided was which *question* the
panel opens on — and the interesting one, the one this app exists to offer, is *describe what you are
looking for*. Find-on-page is the thing every reader already has a keyboard shortcut for.

**The blast radius is bigger than the code that produces those URLs, and the first version of this
change missed that.** `?find=` with no `?match=` was the *only* spelling of a words search before
2026-08-26, so every one that was pasted into a message, bookmarked, or left in a history entry is of
that shape — the library's passage deep-link
([library.md](library.md#finding-an-article-and-finding-a-passage-in-one)) is just the one that is
still generating them. Flipping the default would not have broken those loudly. It would have opened
them in meaning mode with the words they were sent for sitting unread in a parameter nothing looks
at, which is the quiet kind of wrong this repo keeps a
[whole document](../reusable/silent-success.md) about. Caught by a GPT Sol review of this change.

So the rule is not a default at all. `matchParam` has **no** `withDefault` — absence has to stay
visible — and one exported function decides:

```
  ?match= says something   →  that
  ?match= absent, ?find= set   →  words     ← the URLs already in the world
  ?match= absent, no ?find=    →  meaning   ← the new default
```

`resolveMatcher` in [`params.ts`](../../src/web/params.ts), used in one place
([`SearchMode.tsx`](../../src/web/modes/search/SearchMode.tsx) § SearchBand), tested against the URL
shape rather than against
the constant. It is safe in the other direction because **`?find=` is cleared on the way into meaning
mode** (below): a live meaning search never has one set, so "has `find`" cannot mean anything else.
The library's link now also says `match=words` out loud, which is the canonical spelling rather than
the fallback.

### The box keeps what you typed when you switch matcher

> if I have text in the input box when I switch from "words" to "meaning" or vice versa, preserve it.
> Put the focus on the input box when opening the mode.
>
> — Greg, 2026-08-26

The two matchers have two lifecycles — words is `?find=` and therefore controlled, meaning is a local
draft and therefore not ([`SearchPanel.tsx`](../../src/web/SearchPanel.tsx) § Box) — and before this
the reader could see the seam: pressing the other matcher emptied the box. That is the worst possible
moment to lose it, because switching matcher *is* the act of saying "try this same thing the other
way".

`?find=` is cleared on the way **into** meaning mode rather than left behind, which matters more than
it looks: a literal query sitting in the URL while a meaning search is on screen is a parameter
nothing is reading, and the deep-link rule above would read that URL as a words search.

Focus was already taken on mount, and was silently lost on every matcher switch — the `<input>` was
keyed on the matcher, so switching **replaced the element** and a mount-only effect held a ref to a
node that no longer existed. The key is gone now: it was there under a comment claiming one mode's
input was uncontrolled, and neither half was true (`value` is always supplied), so all the remount
ever bought was throwing the caret position away.

**Which leaves the question of when focus should move at all, and the answer is: it depends how you
switched.** A pointer click on a matcher means *I want to type now*, so focus goes to the box. A key
press means *I am still using this pair*, so it does not. That is the same distinction, and literally
the same `e.detail > 0` test, as the bottom bar's mode switcher
([`Dock.tsx`](../../src/web/Dock.tsx) § the mode switch).

**The pair has no arrow keys**, since 2026-08-31, and neither does the bottom bar or the diagram's
three chips. It briefly had the full radiogroup pattern — a roving tabindex and the wrapping
arithmetic shared with the bar — which a GPT Sol review had rightly asked for, on the grounds that
`role="radiogroup"` is a promise about the keyboard. What that review could not weigh is that on this
page the arrows are *already* spoken for: ← / → choose the granularity stride and ↑ / ↓ step the
article ([keyboard.md](keyboard.md)), and the pattern's `stopPropagation` killed all four whenever a
matcher held focus. Greg met it as a bug and asked for the behaviour removed. Each button is its own
tab stop now, and Enter, Space or a click selects. The full reasoning, and what it costs, is in
[`Dock.tsx`](../../src/web/Dock.tsx) § the mode switch.

The race a saved run's criterion used to run against the reader's typing, and the `dirty` ref that
guarded it, are in
[261007g-search-history.md § And the fetch](../plans/261007g-search-history.md#and-the-fetch-which-can-still-take-the-text-away);
both went with the several-searches change.

`order` is a separate parameter from the glossary's `?sort=` rather than one shared one with five
legal values, because two modes' orderings have nothing in common but the word — and
`sort=difficulty` arriving in search mode would be a value with no meaning that something would
eventually have to guess at.

Every parser degrades rather than throwing: an unknown `match` is `meaning`, an unknown `run` is the
list, an unknown `order` is document order. Same rule as everything else in
[url-state.md](url-state.md).

## How the pieces fit

```
  SearchPanel.tsx ─── SearchMode.tsx ───────── useSearch.ts ──POST /api/search/<slug>──┐
   the box, the         the four ?params,       the client half,                       │
   toggle, the list      and the ONE place       one POST one answer                   ▼
        │                the two matchers                                        routes.ts § search
        │                    meet                                                      │
        │                       │                                             ┌────────┴────────┬──────────────────┐
        │                       ▼                                             ▼                 ▼                  ▼
        │              search-hits.ts                                   searches.ts        search.ts        quick-search.ts
        │            findLiteral / resolveHits                      pg-searches.ts        OpenRouter,      Jev, on the
        │            → Found[] → hitMarks()                     search_runs (+ kind)    no web search    Decisions wire
        ▼                       │                                                              │
  the results list              ▼                                                        validateHits()
                        App holds Found[] ──► TableView ──► annotateHtml ──► mark.hit     ▲
                                                                                          │
                                                     src/quote-match.ts ──────────────────┘
                                                     the same findQuote() both ends use
```

`routes.ts` § search picks the generator by the request's `kind`: `findPassagesStream` for meaning,
`quickPassagesStream` for quick. Both yield the same events and are stored the same way, so
everything to the left of that fork is shared.

The one seam worth knowing: **`SearchBand` computes the results and pushes them up to `Reader`,
which owns the prose.** Not because that is elegant — it is the awkward half of a hook that must
fetch only inside its own mode — but because the panel and the marks *must* be showing the same set.
Computing them twice from the same inputs would work until the day one side gained a filter, and
then the list and the highlights would quietly disagree. Same shape as the glossary's `onSelected`.

**How** it pushes them up is not search's own any more. Since 2026-09-06 the six producers that
publish passages — Ideas, Timeline, Search, Quotes, Criteria and Promises — share
[`passage-lifecycle.ts`](../../src/web/passage-lifecycle.ts): publish before paint, drop an open hit
the list no longer has, and clear on the way out. Search keeps its own `openHit`/`onOpenHit` names
and every one of its other triggers for clearing a hit; only the three shared rules moved.

## A visitor reads the saved searches and asks nothing

Since 2026-09-04 a shared link carries the owner's saved runs, and Greg drew the line at making one:

> Only owner can create new searches. Everyone else can see the ones they have already created.
>
> — Greg, 2026-09-04

So a visitor gets the list, the ticks, the colours, the marks in the prose and the sort controls.
They do not get the composer, the ↺, the palette, the delete, or the retry — and they do not get the
**words matcher** either, which is the one thing here that costs nothing and was left out anyway.
The reason is the box: it is one `<input>` over both matchers
([§ The box keeps what you typed](#the-box-keeps-what-you-typed-when-you-switch-matcher)), so
offering words alone would have meant splitting it. Greg's rule was the simpler version first, and
this is the note saying it is a small follow-up rather than a decision against it.

**How it is enforced, in three places rather than one**, because each closes something the others
cannot:

- [`SearchPanel`](../../src/web/SearchPanel.tsx) takes a `SearchAccess` union whose visitor arm
  carries **none of the four verbs**. There is no `onDelete` to call, rather than a disabled button.
  The three fetch fields — `loaded`, `loadError`, `error` — are on the owner's arm too, because they
  are facts about a request a visitor never makes. Its one field, `copy`, is not a verb: it draws
  a signed-in visitor's *Add a private copy to your shelf*, a link to `/add/`, where the owner's
  box would be ([261007m](../plans/261007m-a-private-copy-of-a-public-article-on-your-own-shelf.md)).
- `?match=` is **pinned** to `meaning` in `useSearchMode`
  ([`SearchMode.tsx`](../../src/web/modes/search/SearchMode.tsx)),
  in the component, whatever the URL says. Hiding the toggle would not have been enough: `?match=`
  is ordinary query state and a pasted link walks straight past a control that was merely not drawn.
  The same pin `DiagramPanel` puts on `?diagram=`.
- **`useSearch` is mounted in `SearchBand` alone.** `VisitorSearchBand` is a second component
  because React forbids a conditional hook, and it is handed no slug —
  [reader-capability.ts](../../src/web/reader-capability.ts) is the argument in full.
  `tests/public-network-trace.test.tsx` asserts `/api/search/:slug` is never requested.

**What crosses, and the one field that is disclosure rather than prose.** `PublicSearchRun`
(`src/public-types.ts`) is `id`, `criterion`, `createdAt`, `hits`, `colour?` and `stale`. `criterion`
is **the reader's own writing** — the same kind of thing a comment's body is — and it is named as
such so nobody has to rediscover it while deciding what a future field is. Out go `articleId`,
`ownerId`, `model`, `error`, `attemptId` and `attemptStartedAt`, and **only finished runs cross at
all**, refused in SQL by `PUBLIC_SEARCHES_WHERE` rather than in a projection.

**`sourceHash` is the interesting absence**, and the only column in the whole public surface that is
selected without being a promise about the wire. The visitor's question is *is this still about the
article I am reading*, and the hash is our way of answering it rather than theirs — so it crosses as
the derived `stale` boolean, computed by the same
[`isStale`](../../src/search-stale.ts) the owner's hook calls, against the fingerprint of the very
blocks in the same payload. **The failure that has is silent and one-directional**: get the hash
inputs wrong and every saved search on every shared article wears *older version*, which reads as a
fact about the article rather than a bug. `tests/public-visibility-pg.test.ts` therefore asserts a
run whose hash matches comes back **not** stale — the positive control, without which a derivation
hardwired to `true` passes.

The plan is
[260904c-more-modes-on-a-shared-link.md](../plans/260904c-more-modes-on-a-shared-link.md) § Stage 4;
what an owner is told about it is [privacy.md](privacy.md) and the sharing card's own inventory.

## The third search: the whole library at once

Everything above is **inside one article**. On 2026-08-26 a third search arrived, on the home page,
and it is worth naming all three together because they are easy to confuse:

| | scope | how | cost |
|---|---|---|---|
| `findLiteral` ([`search-hits.ts`](../../src/web/search-hits.ts)) | one article | substring, in the browser | free |
| `findPassages` ([`search.ts`](../../src/search.ts)) | one article | a model call | seconds, and money |
| the shelf's box ([library.md](library.md#finding-an-article-and-finding-a-passage-in-one)) | **every article** | a text index, on the server | free |

The third one **keeps this document's shape on purpose**: one box, two matchers, the free one the
default. There the two are "filter the cards" (in the browser, over the four fields a card shows) and
"find the passages" (on the server, `websearch_to_tsquery` under Postgres — until 2026-09-05 there was
a second implementation, a folded substring scan under the filesystem store, now deleted).

Two things travel between the two features, and they are what make the handoff work:

- **A hit is anchored the same way** — block id first, quote text second, offsets never as primary.
  [§ What a hit is anchored to](#what-a-hit-is-anchored-to) is as true of a library hit as of an
  in-article one.
- **A library result deep-links as `/read/<slug>?at=<blockId>&find=<query>`**, so landing on it lights
  the same words up through the machinery already described in [§ The URL](#the-url). Reusing `?find=`
  rather than inventing a third parameter is the whole reason that works.

What they do **not** share is the ranking. `ts_rank_cd` weighs term density and proximity for the
shelf's box; the model-driven `confidence` in this document is a third thing again, which is why
`LibraryHit` deliberately has no `confidence` and no `reasoning` field. There is nothing for a text index to be uncertain about and nobody to explain anything.

Meaning-based search across the library — embeddings, pgvector, a blended list — is **deferred**, by
Greg on 2026-08-26. The research is in [260826e-postgres-search.md](../research/260826e-postgres-search.md); the
short version is that Supabase gives you `ts_rank` rather than BM25, `pgvector` is available but not
enabled, and Anthropic has no embeddings API so it would mean a second vendor.

**When it stops being deferred, the embedding model is already chosen and it was measured rather
than argued.** How the four candidates were run, and why `voyage-4` and `3-small` came out tied, is
in [261007g-search-history.md § The third search](../plans/261007g-search-history.md#the-third-search-the-whole-library-at-once).

So the tie-break decides, and it is stated rather than implied: `voyage-4` is 1024 dims against 1536
and bills to OpenRouter credits, where Greg wanted the billing, against `3-small`'s BYOK to a
separate OpenAI account. **`voyage-4`** — with one prerequisite, below.

Numbers, method and the honest caveats — 18 queries, 221 judged pairs, three English articles, why
absolute scores may not be quoted across runs with different arm sets, and what happens to the
multilingual argument if the shelf stops being English — are in
[evals/results/embedding-retrieval-2026-08-26.md](../../evals/results/embedding-retrieval-2026-08-26.md);
the eval is `npm run eval:embeddings`.

**The prerequisite, and it is not a detail.** Voyage's models 404 on one of the two OpenRouter keys
in play here — *"No endpoints available matching your guardrail restrictions and data policy"*, which
looks like a bad model id and is actually that account's privacy settings refusing every upstream
that serves Voyage. `baai/bge-m3` and `openai/text-embedding-3-small` work on both keys; Voyage works
only on the one in `.env.local`. Whichever account's key reaches production has to have Voyage's
providers allowed at <https://openrouter.ai/settings/privacy>, or the choice falls back to `3-small`
and its billing comes with it. Note also that [`src/env.ts`](../../src/env.ts) lets an exported
`OPENROUTER_API_KEY` beat the file, so which key is in play is not always the one you are looking at.

The same run puts a number on what semantic search is *for*, which is the question this whole
document keeps circling. `searchLibrary` as it ships ANDs every term, so on those eighteen
sentence-shaped questions it returns **nothing at all — zero hits on all eighteen**. Even a
deliberately generous word matcher (OR over content words, ranked) finds under a quarter of the
relevant passages. That is the gap the embeddings are buying, stated as a measurement rather than as
a hope.

## Searches started from a chat

**Since 2026-10-11**
([261011aa](../plans/261011aa-guide-and-chat-run-in-article-searches-in-place-and-link-the-article-readily.md),
Greg's `spya-ma72mx`): a search button in a chat answer runs the search in the conversation
rather than opening this mode. The button and what it draws are
[chat-tools.md § A search button runs in the conversation](chat-tools.md#a-search-button-runs-in-the-conversation);
what matters here is what it shares with this mode and what it does not.

- **It is this mode's request.** `POST /api/search/<slug>`, kind `quick`, so the answer is a saved
  row in this mode's list, and *Open in Search* opens it here (`?mode=search&match=meaning&runs=<id>`).
- **It is not this mode's client.** [`chat-searches.ts`](../../src/web/chat-searches.ts) is a small
  second reader of the stream, outside `useSearch`, because `useSearch` lives inside the band and
  the band is not mounted while chat is. So nothing here hears of a chat search until the mode
  next loads its list: a Search band already on screen beside it (the passage dialog over Search)
  does not show it, and one opened in the second or so a quick search takes shows it pending until
  it is opened again. Lifting one `useSearch` above both was weighed (GPT Sol, plan review F1) and
  left for when that window is seen to matter.
- **No thorough search follows it** (`auto-thorough.ts` is this mode's); the row's *thorough* button
  is here.
- **A saved answer drawn again in chat is judged by its blocks, not its fingerprint**: the list this
  mode reads carries no current fingerprint (below), so a chat card reuses a finished quick search
  only while every passage it found still exists, and says the day it was found.

## What is still open

- **A second quick row in the two seconds before thorough starts.** If the box loses focus after a
  quick answer has landed and before the settle timer starts the thorough search, nothing is
  running, so *find* on the same words asks a second quick search and leaves a second row. Once
  either half is in flight, *find* is disabled for those words (GPT Sol's F1 on
  [261012e](../plans/261012e-search-meaning-is-quick-then-thorough-one-toggle.md)). Closing the gap
  means keeping the session's ownership past its end, or showing the panel auto-thorough's private
  settle state; it costs a fraction of a cent when hit, so it was left (Sol's F3).
- **Nothing steps between results with the arrow keys.** `/` opens quick search
  ([keyboard.md § Quick search: the slash key](keyboard.md#quick-search-the-slash-key)); there is
  no next-result or previous-result key.
- **The rail has no scroll-to-next.** Marks in the spine now show where the results are
  ([above](#the-rail-and-the-shape-of-a-search)), and each mark is inside a band you can click — but
  clicking lands on the section, not on the match. Chrome and Firefox put *both* on the scrollbar
  for find-in-page: the ticks and a way to step between them. The stepping half is the same gap as
  the missing keyboard shortcut above, and probably the same piece of work.
- **A hit that is real but wrong** — the model quotes an adjacent sentence that does not actually
  match — is undetectable from here and uncounted. Only a quote that is not in the block at all is
  caught. The same residual [260826a-chat-mode.md](../plans/260826a-chat-mode.md#what-is-still-open) has.
- **The two *matchers* still cannot be on at once.** You cannot hold a words-search and a
  meaning-search on screen together — one box, one matcher, and switching clears the other's
  selection. Several *saved* searches together stopped being a limitation on 2026-08-26 (see
  [Several searches at once](#several-searches-at-once-each-with-a-colour)); this half remains,
  and the case for changing it is much weaker, because "the letters I typed" and "what I meant"
  are not two criteria to compare so much as two ways of asking.
- **A stale search is usually not announced, and never re-run.** A saved search is answered against
  the article as it was; if the article is re-extracted, hits whose blocks are gone are silently
  dropped and the rest may have moved. The machinery to say so is all there — runs carry a
  `sourceHash`, [`src/search-stale.ts`](../../src/search-stale.ts) judges it, and
  [`src/web/SearchPanel.tsx`](../../src/web/SearchPanel.tsx) has the banners — but **the searches
  GET never sends the article's current fingerprint** (`sweepSearches` in
  [`src/routes.ts`](../../src/routes.ts) answers `{ runs }` only; nothing calls `SearchStore`'s
  `currentSourceHash` alongside `load` to attach one). So `useSearch` learns the fingerprint only from a
  `begin` frame, and a reader who opens an article and looks at yesterday's searches is told
  nothing. Referee mode's two panels do send it and do say it. Re-running from the banner is a
  separate thing nobody has built; the tweet thread page is the model
  ([260825g-tweet-thread-page.md](../plans/260825g-tweet-thread-page.md)).
- **Words mode has no whole-word or case-sensitive option.** Deliberately: find-on-page has a
  meaning readers already hold, and the reader who wants cleverness has the other toggle. But it is
  the first thing somebody will ask for.
- **A quick hit cannot point inside its paragraph.** Jev scores blocks, so it marks the whole
  paragraph, with the bar and the spine only; the quote is what *thorough* buys.
- **A small LLM that answers with block ids was measured and not adopted** (2026-10-03,
  [261003c](../investigations/261003c-quick-search-recall-eval-jev-wording-floor-and-small-llm.md)).
  The LLMs complete typical-article searches in 1.18–1.45 seconds against Jev's 0.37. DeepSeek
  improves short-topic recall while keeping more known wrong hits; its measured cached calls
  cost less than Jev's, and its cached long-article first hit arrives sooner. Its phrase/question
  reference overlap is also higher (0.91 against 0.78), with full-list precision unestablished.
  The eval favours keeping Jev for typical quick searches on speed grounds. A middle tier is
  Greg's call. So is putting
  literal matches of the typed word ahead of Jev's hits, which would take literal misses to zero.
- **Is a faint top edge enough of a confidence signal?** Since 2026-10-03 a hit is an outline and
  its confidence is how firmly the box is closed (§ An outline). The alternative is one strength of
  outline, with confidence only on the row. Greg has been asked; not decided.
- **A failed thorough search has already cost the quick answer**, when *thorough* was pressed.
  Accepted for v1, because it is a second to ask again; the alternative is in the plan (261003i,
  B2). The thorough search a quick answer starts by itself keeps the quick row if it fails.
- **Quick scores wobble from run to run** — up to 0.17 between identical requests in the spike — so
  the order of close hits, and whether a block near the floor makes it in, is not stable. Another reason
  the row says *quick*. Its known failure is *about* versus *against*: "things Claude should never
  do" scored a passage on being over-cautious nearly as high as the hard limits
  ([261002o](../investigations/261002o-quick-search-spike.md)).
- **No evidence it helps.** Which is the criticism the previous version earned for its chat, and
  repeating their mistake would mean never asking.
  [Q6](open-questions.md#q6) is where "how would we know we are failing at this" lives.

## See also

- [ideas.md](ideas.md) — **the third arm of this file's `Found` pipe**, and the evidence that "two
  matchers, one downstream" was the right shape: an entire mode's worth of marks, paragraph bars,
  spine lanes and ordering cost one resolver. It is also why `resolveOne` was extracted out of
  `resolveHits` rather than copied — the `whole` rule has been got wrong here once already, in
  exactly the way a second copy invites

- [colour-scales.md](colour-scales.md) — the eight hues a saved search can wear, where they came
  from, and the honest ceiling on how many anyone can tell apart

- [original-version/highlighting.md](original-version/highlighting.md) — the feature this is borrowed
  from, the overlapping-marks wall, and the confidence-unit bug
- [original-version/search-and-chat.md](original-version/search-and-chat.md) — their text search, the
  two snippet lengths, and why one UI should serve both matchers
- [block-ids.md](block-ids.md) — the contract every hit is anchored to
- [glossary.md](glossary.md) — the other mode that marks up the prose, and the rule both follow about
  when the article may acquire marks
- [comments.md](comments.md) — the older marks-on-prose feature, and where `resolveMark` came from
- [260826a-chat-mode.md](../plans/260826a-chat-mode.md) — the mode band this is the fourth tenant of
- [261002e-quick-search-v1.md](../plans/261002e-quick-search-v1.md) and
  [261002o-quick-search-spike.md](../investigations/261002o-quick-search-spike.md) — quick search's
  plan and the measurements behind its numbers
- [url-state.md](url-state.md) — `?match=`, `?find=`, `?run=` and `?order=` among the rest
- [design-css-overview.md](design-css-overview.md) — the tokens, and `--hit-rgb` among them
- [logging.md](logging.md) — what a model call may and may not write down
- [testing.md](testing.md) — why the model call itself is not tested and the validation is
