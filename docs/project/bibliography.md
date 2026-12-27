# Bibliography — every work the piece cites, with a link out

**Since 2026-10-09 this is [Sources](sources.md)' Bibliography**, the first of its three
sub-modes and the one it opens on; an old `?mode=citations` lands there. It was the Citations mode
until then, and this page was `citations.md`. The mode, its address and its chip row are
[sources.md](sources.md)'s; this page keeps the depth on the list itself.

**The stored names took the sub-mode's word the same day** (plan
[261009w](../plans/261009w-peer-review-becomes-sources-all-the-way-down.md), Stage 2): the step and
job `bibliography`, the column `article_revisions.bibliography`, the route `/api/bibliography/:slug`
(and `/:id/investigate`), `src/bibliography.ts`, `BibliographyPanel`, `useBibliography`, the root CSS
class `.bibliography`, the export file `bibliography.json`, the chat origin `bibliography`, and the
find-it job `citation-find` (`SPIDERYARN_CITATION_FIND_MODEL`). **What kept `citations`**, on
purpose: the list inside the artefact (`Bibliography.citations`, one entry per cited work), the
prompt version tag `citations/6`, the `cite-` CSS on a row, and everything that is a *web* citation
in chat or a comment. For one deploy the old column, step name, route and origin word were accepted
alongside the new ones; the contract
([261227b](../plans/261227b-finish-the-sources-rename-drop-the-old-columns.md)) removed them, and rewrote the stored chat origins.
An old step name a client sends, and the ledger's old rows, are still read as the new one
(`RETIRED_STEPS`, `currentLedgerName`).

A mode in the band between the spine and the prose. It answers *what does this piece lean on, and
where do I find it*: the works the article cites — through a bibliography, footnotes, or a name in
running text — each with a link. Asked for through the Feedback button on 2026-09-11
(SPIDERYARN-READING2-2Y):

> Add a Citations mode that looks at citations and looks at the bibliography and references and
> provides, you know, a link to all of them. And you can either order them by when they appear in the
> text, or how relevant they are, or how influential, or a prioritized score. (the default, with
> threshold bar, kinda like Glossary etc)

The design, the review that reshaped it and the real runs are
[260911g-citations-mode.md](../plans/260911g-citations-mode.md). This page says what is built.

Up: [reading-view-overview.md](reading-view-overview.md)

## Who makes the list

**One call to Haiku 5.5 at high effort, asked for every work the article cites, up to 300**
(`citations/8`, since 2026-11-01). `BIBLIOGRAPHY_MODEL` in [`src/models.ts`](../../src/models.ts),
held by `PINNED_MODEL`, so it is Haiku at both powers: [High-powered AI](high-powered-ai.md) does
not move it. The stored list's `generator` names the model that ran.

> Okay, I'm leaning towards A, but I'm wondering if we can split this into two stages. PMaybe Haiku
> to find them all, and then try some experiments to see if you can make this work better with Haiku
> to improve the notes.
>
> — Greg, 2026-11-01 (`spya-mgvawf`, answering
> [q-ns76uq](../user-feedback/questions/q-ns76uq.md))

Until then it was Sonnet at medium, told to keep "the 80 it leans on most". That instruction was half
of why long papers' lists stopped at a fraction; the other half was effort. On seven test papers,
production's request as shipped gave a reader 98–100% of the works on every article and every
completed run, against 22% (a footnoted Wikipedia page) and 6% (a superscript-numbered PDF) from
the old list, for about a seventh of the cost ($0.13 for all seven, against $0.89). Its one-line
`why`s were a little worse than Sonnet's in a blind read. The evidence is
[investigation 261101a](../investigations/261101a-citations-recall-haiku-vs-sonnet-prompt-eval.md);
the build and its measurements, [plan 261101c](../plans/261101c-citations-list-on-haiku-and-better-notes.md).

**Better notes from Haiku were tried, and none shipped**
([investigation 261101d](../investigations/261101d-citations-notes-from-haiku-three-ways.md)).
Rules for `why` and `relevance` in the one call reduced judged slips but cost recall. A second
Haiku pass that writes only the notes, from the passages that cite each work, met the aggregate
preference threshold and had no relevance slips, for about one cent a paper. But its error
comparison showed a harness mismatch: the pass could see more passages than the judges. It did not
establish that it made no more errors than Sonnet. That shape is the next thing to try.

What it takes:

- **The prompt** asks for every work, shows the shapes a citation takes (lists split by `;` or `,`,
  `2020a, 2020b`, `[3–6]`, superscripts run into a word, footnotes), and says to go block by block.
- **`MAX_CITATIONS` is 300.** Past it the model is told to list the first 300 it cites and say
  `capped`, and code keeps the first 300 it listed (`keepFirstListed`); the band's (i) then says the
  list holds fewer works than the piece cites, without naming a number, because an older list was
  cut at 80 by a different rule.
- **`max_tokens` is the model's whole 128K** (`bibliographyMaxTokens`): 300 rows' estimate plus the
  usual thinking headroom is over it. The longest measured answer used 76K.
- **Two to five minutes on a long paper**, one or two on a short one; the step's time budget
  (`STEP_BUDGET_MS.bibliography`) is 480 s.
- **The notes from abstracts reach a long list over several runs.** Their title searches stop at 60
  a run (`MAX_TITLE_SEARCHES`), so on a 272-row list the first run left 154 rows to try again and
  the second 94. That was already true of a long list's rows from code before the raise.

## In this doc

- [§ Who makes the list](#who-makes-the-list) — Haiku 5.5 at high effort, every work up to 300, and why
- [§ A row](#a-row) — what one row draws, and where its two scores come from
- [§ Crossref's citation count](#crossrefs-citation-count) — why a row says "cited 357 times", and which rows never do
- [§ A note from the abstract](#a-note-from-the-abstract) — an AI's sentence or two about the work, from its abstract alone, and when it is shown
- [§ A note from one web search](#a-note-from-one-web-search) — the owner's *Open in Sources* on a row with no note: one search for the work's page
- [§ The one safety property](#the-one-safety-property) — why no link on a row can be invented by the model
- [§ What we have read of the work](#what-we-have-read-of-the-work) — said once in the band's (i), and on a row only when it differs
- [§ Nothing about the work beyond the article's bibliography](#nothing-about-the-work-beyond-the-articles-bibliography) — what the list never claims
- [§ Which citation, and whose entry](#which-citation-and-whose-entry) — matching a mention to a bibliography entry; numbered PDF lists
- [§ Rows from the text](#rows-from-the-text) — a work the body cites author–year that the model left out gets a row from code
- [§ The orders, and the bar](#the-orders-and-the-bar) — the five orders, the threshold, `?citeby=` / `?citebar=`
- [§ Marked in the prose](#marked-in-the-prose-in-every-mode) — the marks on the article's own text, and the hover card on one
- [§ Look it up on the web](#look-it-up-on-the-web) — finding a work that has no link (now a step of Dig deeper)
- [§ Dig deeper](#dig-deeper-a-closer-look-at-one-work-on-demand) — the one press that read a work and judged its influence:
  its button went on 2026-10-09; kept answers still show, the server half remains
- [§ Ask in chat](#ask-in-chat-a-conversation-about-one-work) — opening Chat anchored on one work; the row's button, and the hover card's
- [§ Already an article here](#already-an-article-here) — a cited work that is already on the shelf
- [§ Chat can read it](#chat-can-read-it) — the `article_citations` tool
- [§ Making it again](#making-it-again) — the Metadata redo
- [§ Who sees it](#who-sees-it) — owner, visitor, experimental switch
- [§ Deferred](#deferred) — what was left out, and where each reason is written
- [§ The code](#the-code) — the files, in one list

## A row

The title — a link out, opening a new tab ([links.md](links.md)) — then authors · year as the article
gives them, more than two authors shortened to *First et al.*, and a quiet line: relevance and influence as two small bars (the numbers in their tooltip, as in the glossary),
for some works a real citation count (§ [Crossref's citation count](#crossrefs-citation-count)),
where the link came from, and **first cited**, a jump to the passage
([`BlockRef`](../../src/web/BlockRef.tsx)). A work the article names only in its bibliography says
*only in the references* and jumps there. § [Which citation, and whose
entry](#which-citation-and-whose-entry) is what the by-line and *first cited* show since
2026-09-30.

**New lists ask for influence as a number only when the model is confident it knows the work;
otherwise the row says *influence unknown*.** Influence is the model's memory of the work, not anything in the article, and
until `citations/6` the prompt told it to give a low number for a work it did not know, so "I do not
know this" and "this is obscure" were the same number. Asked whether to keep the score at all
([261003j](../plans/261003j-citations-say-only-what-the-bibliography-supports.md)), Greg,
2026-10-03:

> Q-influence Hmmm, I'm torn. Maybe if the model is confident (e.g. because it's well-known), but if
> in doubt default to Unknown. And if we do a deeper dive on a Citation, try and populate it then.
>
> — Greg, 2026-10-03

So since `citations/6` the prompt asks for a number or `null`, the schema makes the field required
and nullable ([prompting-guide.md](prompting-guide.md) § What the model writes back), and a low
number means *known, and minor*. A `null` is stored as no `influence` at all, the shape an unscored
row already had, and counted on the step's log line as `influenceUnknown`, apart from
`influenceAbsent` (the field left out) and `influenceRejected` (not a number in 0–1). Two drafts of
one work fold to the known number. On the row, a work with a relevance and no influence draws the
relevance bar and then the words *influence unknown*, with a card saying no usable score was saved;
never a bar at zero. Storage does not distinguish an explicit unknown from a missing or rejected
score, so the card explains the new prompt's rule without claiming why this particular score is
absent. It opens on hover, focus or tap. A row with neither score says nothing, as before, and the
hover card in the prose draws no scores at all.

**A list made by `citations/5` or earlier keeps its numbers**, low ones for unknown works included,
until it is made again from the Metadata page (§ [Making it again](#making-it-again)). Nothing re-runs
by itself.

**A bar marked *from the web* is the second half of Greg's answer**: *Dig deeper* looked for the
work's standing on the pages its web search returned, and kept a number (§ [Dig
deeper](#dig-deeper-a-closer-look-at-one-work-on-demand), *It looks for the work's influence*). The words open a
card, on hover, focus or tap, saying it is *an AI estimate from web evidence*, the site, the day,
and the page's own words. Since 2026-10-09 nothing on the client asks for a new one (plan
[261009k](../plans/261009k-ask-in-chat-replaces-dig-deeper-and-a-chat-goes-back-to-its-item.md)): a kept number still shows, and the card on *influence unknown* no longer says Dig
deeper looks for it, for the owner or a visitor.

**Every reader of a row's influence goes through one function**, `effectiveInfluence` in
[`citation-effective-influence.ts`](../../src/citation-effective-influence.ts): the web number when
the row has a kept, current *Dig deeper* answer whose influence carries the current
`INFLUENCE_VERSION`, else the list's own, else unknown. The bar, the threshold, the influence order,
whether that order is offered, and chat's `article_citations` tool all read it. The web number
replaces the model's memory on that row, higher or lower, because it has a source and the memory
has none. **The list's own `influence` is never overwritten**, so a visitor's row, which is built
from the list alone, keeps the list's value.

**No by-line that only repeats the title.** When the article gives a work only as an author–year
label, the label is the title, and `Bartlett (1932)` over `Bartlett · 1932` said it twice
(SPIDERYARN-READING2-7W). `byLineRepeatsTitle` folds only the known presentation differences —
brackets, the middle dot, `&`, `et al.` — and the line is left off; never when the registry filled a
field, whose *from Crossref* mark must stay. Its hover card, with the reference-list entry, then
opens from the title, the link itself on a linked title, with reveal-then-commit on touch —
[261001m](../plans/261001m-citations-duplicate-by-line-and-a-flash-you-can-see.md). On that link the
card is also its focus description; the repeated author–year heading stays visible in the card but
is hidden from assistive technology, so the title and entry are each spoken once.

**The registry's record** (since 2026-10-01,
[261001a](../plans/261001a-citations-read-the-cited-paper-and-a-shared-bibliographic-lookup.md)
stage 5): at the end of the step, each row whose link is a DOI or arXiv address — at most
`MAX_REGISTRY_LOOKUPS` (80), independently of the list's 300-row model cap — is
looked up at Crossref or DataCite through the shared, cached lookup
([`bibliographic.ts`](../../src/bibliographic.ts)), and the record is kept on the row only when
`registryIdentifiesCitation` confirms it. Usually the titles agree. When the article gives only an
author–year label, its own reference entry must also contain the registry title; author and year
alone are inconclusive, because two works can share both. A disagreement is kept as a *conflict*,
and the row says the article's identifier points to a different title. The by-line stays as the article gives it; where
the article gives no authors or no year, the registry's are drawn, marked *from Crossref* / *from
DataCite*. A visitor's row carries a found record, never a conflict. Outside the stamp and the
prompt, and the step never fails for it ([`citation-registry.ts`](../../src/citation-registry.ts)).

### Crossref's citation count

A row whose DOI Crossref holds also says how many times the work has been cited, as the number
itself: *cited 357 times · Crossref*. It was [Q-crossref-count] in
[261003m](../plans/261003m-citations-influence-unknown-unless-confident-and-dig-deeper-fills-it-in.md),
and the answer was:

> Q-crossref-count yes
>
> — Greg, 2026-10-04

The plan is
[261005i](../plans/261005i-citations-show-crossref-citation-count-with-source-and-date-read.md).

- **Where it comes from.** Crossref's `is-referenced-by-count`, in the answer the registry lookup
  above already fetches. No extra request, no model, no press.
- **Which rows.** Only a `found` record from Crossref: the titles agreed, so the count is this
  work's. A *conflict* carries none (that DOI is another work), and so does a DataCite record,
  which is what every arXiv id resolves to. Most rows of most lists therefore have no count.
- **What the row says.** The count in words beside the bars, with thousands separators; *cited
  once* for one; and for zero ***no citations recorded · Crossref***, because Crossref counts only
  citations from works whose publishers deposit their reference lists, so zero is a statement about
  its records. The card on those words (hover, focus or tap, as *influence unknown* has) gives the
  day it was read and that caveat. The day is in the card and not on the line: with it the piece
  would be wider than the band at its narrowest. Owner and visitor alike: it is public data about
  a public DOI.
- **It is a dated snapshot.** The day is the day Crossref was asked, kept beside the count
  (`citedBy: { count, readAt }` on the row's `registry`). Nothing refreshes it on read; a list made
  again from Metadata gets the registry cache's answer, which is up to 180 days old.
- **It is alongside influence, not instead of it.** It is never drawn as a bar, because nothing
  maps a count onto 0–1, and it changes neither the threshold nor any order. Whether the bar should
  change now that counts exist is still [Q-bar-on-relevance] in 261003m.
- **An existing list gets counts when it is made again**, as every other registry fact does. The
  first such run asks Crossref once more about each DOI it had cached before 2026-10-05, because
  those answers were stored without a count. A failed ask leaves the record due again, so a
  Crossref outage can make a cached record unavailable to import, Reception, Claims and *Dig deeper* too until
  one ask succeeds (`freshSql` in [`pg-bibliographic.ts`](../../src/store/pg-bibliographic.ts) has
  the rule, and the `cited_by_count_read_at` column's comment in
  [`schema.ts`](../../src/db/schema.ts) says why it needs a second timestamp).

`readCitationRegistry` in [`registry-work.ts`](../../src/registry-work.ts) is the one reader, for
the panel, the public projection and chat: it keeps a count only beside a Crossref record, a whole
number, with a moment that parses, and otherwise drops the count and keeps the record.

### A note from the abstract

**Since 2026-10-18 a row can carry a sentence or two about the work, written by an AI from that
work's abstract alone** (plan
[261017h](../plans/261017h-sources-go-to-a-work-lands-and-flashes-and-a-blurb-per-cited-work.md),
stage 3; the design and its review are
[261017h-stage-3-design-citation-blurbs.md](../plans/261017h-stage-3-design-citation-blurbs.md)).
Greg, on the same report as the landing:

> And finally, the Source mode isn't that helpful. I know we had switched to "Ask in chat" for a
> deep dive on a source, but that's a bit heavy-weight/slow. I wonder if we should:
> - Whenever I click on "Go to Sources" for a citation, automatically run a websearch and provide a
>   brief (couple of sentences) blurb based on whatever's available for each source as part of
>   generating the Sources mode (with clear indication in info-tooltip that it's just a quick web
>   search, whether or not it's based on finding the Abstract, or the article itself, or what
>   other people said about it, better to say nothing than hallucinate if you can't find any
>   primary/authoritative sources, etc)
> - How expensive would it be to do this for all the citations when generating Sources mode? Run
>   some spikes/evals. If we can do a decent enough job of it for a few cents for all the
>   citations for a standard article, it's worth doing. (And the "Ask in Chat" remains for a deep
>   dive on any of them)
>
> I'm thinking we could get away with Haiku 5.5 for this brief-citation-blurb work.
>
> — Greg, 2026-10-17 (`spya-m53cdk`)

The spike ([261017c](../investigations/261017c-citation-blurbs-cost-and-quality.md)) chose the
abstract over a web search: a web search per work was about ten times "a few cents" and wrong more
often. So **the step runs no web search**: `citation-blurbs` looks each work up in a public
catalogue of papers — Crossref or DataCite by the row's DOI or arXiv id, OpenAlex's copy of the
abstract for a DOI the first two lack, and, for an article imported from a public address, a
Crossref search by title and first author — and Haiku 5.5 writes one sentence, a second only when
the abstract separately supports it. Each sentence carries a quote that code must find in **that**
work's abstract, and a separate call, shown only that abstract, must call every sentence supported,
or nothing is kept (`src/citation-blurbs.ts`). The model is never asked what it remembers of the
work.

**Two more sources since 2026-10-18, each off until its key is set**
([261018o § Stage 1](../plans/261018o-citation-notes-web-search-for-the-clicked-work-and-registry-keys.md);
Greg's *2B* on [q-ny49p3](../user-feedback/questions/q-ny49p3.md)). The cascade
([`src/citation-evidence.ts`](../../src/citation-evidence.ts)) runs in three phases: every row is
first resolved to a DOI or arXiv id — its own, or one a strict title match found — keeping any
abstract the registry gave; then **Semantic Scholar** is asked, by that id, for each work still
without one; then OpenAlex's reconstruction, as before. **OpenAlex's title search** runs only when
Crossref's found no match, under the same strict rule (one rule over both registries' records: the
title, the **first** author's surname, the year ±1, and each registry's kinds that are never the
work refused) and inside the same cap of 60 title queries a run. A Semantic Scholar answer counts
only when its own external id re-parses to the id we asked by **and** its title agrees — the same
DOI can sit on the wrong paper there — and only its `abstract`, never its model-written `tldr`.
Semantic Scholar needs `SEMANTIC_SCHOLAR_API_KEY` **and** `SEMANTIC_SCHOLAR_COMMERCIAL_USE=approved`
(its standard licence is non-commercial); OpenAlex's search needs `OPENALEX_API_KEY`, which every
OpenAlex call also sends for its larger budget ([setup-dev.md § Secrets](setup-dev.md#secrets)).
**Semantic Scholar stays off: Greg decided on 2026-10-25 not to use it**, so neither of its settings
is set anywhere, and its code stays dormant behind them:

> I'm not going to use Semantic Scholar then because I don't want to break their terms of use.
>
> — Greg, 2026-10-25

Which sources were on is stamped on the step and on each registry "nothing", so switching a key on
asks those rows again and keeps every note.

**On the row**, under the by-line: the note, in the model's face
([fonts.md](fonts.md)), and under it a quiet label — *From the abstract · arXiv*, *· Crossref*,
*· DataCite*, *· Semantic Scholar*, or *From OpenAlex's copy of the abstract*. A Semantic Scholar
note's card links to the paper's page there too, with `utm_source=api`, the link back its licence
asks for; its 40-hex paper id is re-checked at every read. The label opens a card on hover, focus or
tap: *A short note an AI wrote from this work's abstract, as arXiv holds it, read on 18 October
2026. It is a quick look-up in a public catalogue of papers, not a web search and not a reading of
the paper itself, so it can be wrong.* Then the words of the abstract code checked each sentence
against, a link to the work built by code from its identifier, and, for the owner, *To look closer,
ask in chat.* A work found by its title adds *We found this work's record by its title and first
author, so it is very likely, but not certainly, this work.* **Every other state draws nothing on
the row** — the model declined, no abstract we could be sure was the work's, a note that failed its
checks, a run still to come — because a row without a note says nothing about the work. The prose
hover card draws the same component (`CiteBlurb` in
[`BibliographyPanel.tsx`](../../src/web/BibliographyPanel.tsx)); there the card links nothing,
because the hover card is itself a card the pointer is in. Marginalia's opened *Cites* line draws
it too, under the entry, with the link, since an open panel is not a card (since 2026-10-18,
[261018i](../plans/261018i-marginalia-notes-that-save-a-click.md); Greg, spya-w99qsz: *"what's
that citation say"*). The
words, shared with chat, are [`src/citation-blurb-words.ts`](../../src/citation-blurb-words.ts).

**It runs by itself**, after every published Bibliography, in a job of its own, so the list never
waits for it; the band hears that job finish and reads again. It is queued when the list is
published and runs when the owner next has the app open (the design review's G7). About a cent an
article.

**A note is shown only while it still belongs to its row.** The column
`article_revisions.citation_blurbs` keeps one entry per work, and each read — the owner's
`loadBibliography` (`attachBlurbs`) and a
visitor's DTO — attaches it through one guard, `shownBlurb` in
[`src/citation-blurbs-identity.ts`](../../src/citation-blurbs-identity.ts), and only when the
entry's identity (id, title, authors, year, link and the registry's verdict) equals the one
recomputed from the row **as the list stores it**, and it passed the checks as they are today
(`CITATION_BLURBS_VALIDATION_VERSION`). A new prompt or model does not hide a kept note; a change to
the checks does. A list made again that changes a row's title or link takes that row's note down
until the next run.

### A note from one web search

**Since 2026-10-19, the owner's *Open in Sources* on a citation's card in the prose, for a row with
no note, runs one web search for that one work** (plan
[261018o § Stage 2](../plans/261018o-citation-notes-web-search-for-the-clicked-work-and-registry-keys.md),
as amended by its review's R1, R4, R7, R8 and R9). Greg's choice on
[q-ny49p3](../user-feedback/questions/q-ny49p3.md) was *1B*:

> B. Yes, for the clicked work only. It would take only the work's own page, never someone else's,
> and require a quote the code finds in the page. About 0.8 cents and 6 seconds a press. Even with
> those checks, expect roughly 1 sentence in 6 to say more than the page does.

**Since 2026-10-25 it may also take a page that looks like the work's own**
([261025d](../plans/261025d-citation-web-note-looser-page-rule.md); the yield is
[261025d](../investigations/261025d-citation-web-note-looser-rule-yield.md)). The strict rule found
a note for 4 of the Butlin paper's 42 works with none; Greg, on
[q-x9srvv](../user-feedback/questions/q-x9srvv.md):

> I don't think we want to be so restrictive that we only trust DOI or archive pages. I think we
> want to be looser.
>
> — Greg, 2026-10-25

Only that press: not opening Sources, not a row click, not a chat's way back, never a visitor's,
never for every work. `POST /api/bibliography/:slug/:id/web-note`
([`src/citation-web-note.ts`](../../src/citation-web-note.ts)), in this order:

1. **Free refusals**, answered from the store with no spend: a 404 for an unknown entry or a slug
   that is not the reader's; a 409 (`{ error, reason }`) for a row with an abstract note, a current
   web note, or a *none* under a week old.
2. **The work's identifier** — the row's DOI or arXiv id, or the DOI the strict title rule finds
   (Crossref, then OpenAlex with its key; a title search only for an article from a public address,
   as for the abstract notes). **None, and the row is searched by its title and first author**, but
   only when the article came from a public address (G6: an uploaded file's cited work may be
   unpublished, and its title is not sent out), the row has a first author, and the registries said
   no for a reason about themselves (`not-found`, `not-identified`). An author–year label, a work the
   list calls unpublished, a title too plain to search, and an identifier its registry record
   contradicts are refused for nothing (409 `no-identifier`, not stored). A registry that was busy
   is a 503, not a title search.
3. **Its own allowance**, `citation-web-note` — one at a time per reader, 10 an hour and 30 a day,
   a global fuse of 200 presses a day (about $5) — then the list, the article and the store are
   read again, so a note or an abstract that arrived meanwhile still makes the press free. **A
   second press while one runs is refused at once** (429 busy), not made to wait for the first's
   answer, which R4 had asked: there is no duplicate spend either way, the reader's own tab sends
   one press at a time, and waiting would need a disconnect-aware wait on the shared allowance
   (GPT Sol's review #5 on this stage).
4. **`searching`**: one Haiku call with one Exa search, five results, *Run ONE web search*, the
   prompt's JSON answer `{url, sentences: [{text, quote}]}` (not a `response_format` schema: none
   has been measured beside the search tool, and under `require_parameters` an unsupported field is
   a 404 — `src/reception.ts` found the same). Then code, every clause required: the URL is one of
   the call's own annotations and what is kept is the annotation's; **the page is one of two
   kinds**, decided by code and stored as `page_kind`:
   - **`own`** — the work's own by its identifier: `doi.org/<the DOI>`, or arXiv's own `/abs/`,
     `/pdf/` or `/html/` page for the exact id (`pageIsTheWork`);
   - **`looks-like`** — any other page whose search title names the work (`titleNamesWork`: the
     work's title, at most a short site tail; a cut title needs the year too), whose title or
     extract names the work's first author's surname, whose title is longer than two words or
     whose text has the year, and whose host is not Wikipedia, Goodreads, Amazon, NDPR or a summary
     site (`pageLooksLikeTheWork`). A doi.org or arXiv page for a *different* identifier is
     neither. **The residual risk, accepted:** a page off that list, titled exactly as the work and
     naming its author, that is somebody else's account of it — a blog post, a syllabus, a
     publisher's blurb. The label says so, and the check refuses praise.

   The prompt asks for the doi.org or arXiv result first when there is an identifier, otherwise a
   page titled as the work whose text names its first author, and states the note's limit (two
   sentences, under `BLURB_MAX_CHARS` characters), which an early live run overshot; the
   page is not the article being read (its address, or a copy of its prose by shingle density, or a
   quote in the article's own words); and `judgeNote` over the page's extract.
5. **`checking`**: the abstract notes' separate check, made provenance-neutral (it is told its
   evidence is *an extract of that work's own web page*, or for a `looks-like` page *an extract of a
   web page that may be that work's own or someone else's description of it*, and to refuse a
   sentence that gives praise or someone's judgement rather than what the work argues; the abstract
   notes' prompt is unchanged byte for byte), shown only the extract, fenced, with no tools.
   Anything but every sentence supported keeps no note.
6. **Stored, then `done`**: `{outcome: "note", webNote}` or `{outcome: "none", why}`. Only a
   completed *none* is stored, for a week; a call that failed, was cut off or could not be read, or a
   check that could not be read, stores nothing and the next press asks again.

**Stages, not words — a stated exception to *stream any model call a person waits on***. No
sentence may be shown before code and the check have passed it, a note is one or two sentences, and
a streamed sentence later withdrawn reads as the answer. So the stream carries `stage` frames, and
the row says what the ~6 s are for: *Looking for this work's page on the web…*, then *Checking
the note against the page…*. **Once the paid call has started the server finishes and stores
whatever the connection does**; before it, a gone connection frees the slot and spends nothing.

**On the row and on the prose hover card**, the same `CiteBlurb`, in the model's face, labelled
*From a web search · arxiv.org*. Its card: *A short note an AI wrote from one web search for this
work: the search engine's extract of its own page at arxiv.org, read on 19 October 2026. It is not
a reading of the paper, and a web page can say more or less than the paper, so it can be wrong. Code
checked that it rests on these words of the page:* the quotes, a link to the page
(`rel="noopener noreferrer nofollow"`) on the band's card, and *To look closer, ask in chat.* A
`looks-like` note is labelled *From a web search · philpapers.org · may not be the work's own page*,
and its card says the page's title matches the work's and it names the first author, that *it may
be someone else's description of it, such as a catalogue entry, a publisher's blurb or a review*,
and that it is not a reading of the work. A search that found nothing says, on that row, *We
searched the web for this work's page and found none we could use.* A failed press stores nothing and leaves its safe failure sentence on the
row for this session; a row with no identifier says nothing new. The band's (i) adds a sentence
about web notes once one is on screen. Marginalia's opened *Cites* line does not draw web notes in
v1; its hover card does, since it is the prose's `CiteCard` (2026-10-20,
[261020g](../plans/261020g-marginalia-tooltips-reuse-the-prose-citation-card-and-say-the-item.md)).

**Kept in `citation_web_notes`**, one row per `(article, entry)`, overwritten by a later press
([database.md](database.md)); it is reader state, so it goes with deletion, transfer, export and
rollback as `citation_finds` does. The owner's `loadBibliography` attaches it as `CitedWork.webNote`
through one read guard, `shownWebNote`
([`src/citation-web-note-shown.ts`](../../src/citation-web-note-shown.ts)) — every field rebuilt
and capped, the address `isWebUrl` with no credentials, the host recomputed — only while its
identity is the stored row's `rowIdentity`, its checks are today's
(`CITATION_WEB_NOTE_VALIDATION_VERSION`; a note — never a *none* — made under the strict `/3` still
stands, as `own`), an `own` note's address is one an `own` page can have, and **the row has no
abstract note, which always wins**. A null `page_kind` on a note is `own`: only the writer from
before the column leaves it null, and it took only the strict rule's pages.

**Prompt injection through the extract is a residual risk**, as for *Look it up*
([§ It reads the search extract](#it-reads-the-search-extract-never-the-work)): the search runs
inside the provider, so the extract reaches the model before we could fence it. The quote rule and
the check narrow what an injected page can make us show; they do not remove it, and the card says
the note can be wrong.

## The one safety property

**Every address a row presents as the work's own was in the article, and code found it.** The model
never writes a URL we keep: a DOI or arXiv id in the reference's text or hrefs, else one of the
article's own anchors whose text is the title or the mention, else — and on every ambiguity — a
**Google Scholar search**. `linkFor` in [`src/bibliography.ts`](../../src/bibliography.ts) is the order;
the plan says why a link to the wrong work is worse than a search.

The row always says which. An address shows its host and its rule (*doi.org · DOI in the article*); a
search is drawn as a search — the title is not a link, and the one link says *search Scholar*.
`sourceOf` in [`BibliographyPanel.tsx`](../../src/web/BibliographyPanel.tsx) is total over `linkFrom`.

## What we have read of the work

Asked for through the Feedback button on 2026-09-29 (SPIDERYARN-READING2-5G):

> be really careful to be clear about whether you could get the actual paper, so that we can be sure
> you're not hallucinating

Nothing that makes the list reads the cited work, so the band says so **once, in its (i)** — the
first thing the panel adds to the card — while a visible row has no line of its own:
*Unless a row says otherwise, we have read none of these works, only the article that cites them.*
It was a line above the list from 2026-10-11, and went into the (i) on 2026-10-17 to give the rows
the room:

> we can hide this (...) behind an information-tooltip, and anything else that's
> repetitive/not adding much information.
>
> — Greg, 2026-10-17 (`spya-m53cdk`), plan [261017h](../plans/261017h-sources-go-to-a-work-lands-and-flashes-and-a-blurb-per-cited-work.md)

Until 2026-10-11 every row and hover card said it (*We have not read this work, only the article that
cites it.*), and Greg asked for it to go:

> In bibliography mode, it warms "we have not read this work, just the piece that cites it" over
> and over and over again. It doesn't really add much. Since we've got rid of the vacuous summary
> phrase, so maybe we can get rid of that warming as well.
>
> — Greg, 2026-10-10 (`spya-rbp55k`), plan [261011c](../plans/261011c-bibliography-says-we-have-not-read-the-works-once.md)

It had been there to qualify `why`, which since 261003j is not drawn on a row nothing checked, so on
a plain row it qualified nothing. A row, and a hover card, still carry a line when there is
something different to say: a page *Find it* matched (*We found a web page matching its title,
but have not read the work itself.*). After *Look it up* it names what was read, which is only ever
a search engine's extract of a matching page, and never the work itself. Once *Dig deeper* has read the paper itself
(§ [Dig deeper](#dig-deeper-a-closer-look-at-one-work-on-demand)), the line says that instead,
with the host, the length and the day. `readNoteOf` in
[`BibliographyPanel.tsx`](../../src/web/BibliographyPanel.tsx) is the one source of that line for both
surfaces, total over `linkFrom` and the lookup's state, and `null` when there is nothing to add to
the line in the band's (i) (`CITE_LIST_NOT_READ`); a hover card then says nothing about reading. The design and its two plan reviews are
[260929g](../plans/260929g-check-a-cited-paper-supports-the-claim.md).

**Once a row on screen has a note from its abstract** (§ [A note from the
abstract](#a-note-from-the-abstract)), the (i) says a longer sentence instead
(`CITE_LIST_READ_ABSTRACTS`): *Unless a row says otherwise, we have read none of these works
themselves. A note under a work was written by an AI from that work's abstract alone, as a public
catalogue of papers holds it. A work with no note had no abstract we could be sure was its own, or
its note did not pass our checks.* When it is drawn at all is unchanged. An abstract is not the
work, so a note is not a reading line: `readNoteOf` does not count it.

## Nothing about the work beyond the article's bibliography

Asked for through the Feedback button on 2026-10-03 (`spya-zmdb7y`):

> we don't want to mislead the reader into thinking that that's what the paper actually says when
> actually there's no new information beyond what's in the text. So instead, I think citations mode
> should perhaps err on the side of saying, you know, nothing about a paper beyond what's available
> in the bibliography … better to say less and allow the user to ask for more
>
> — Greg, 2026-10-03

The model writes one sentence a work, `why`: *what the article uses it for*. It is written from the
citing paragraph and can only restate it. Until 2026-10-03 every row, hover card and Marginalia note
drew it; measured on 194 stored rows that was 2,143 words of paraphrase, about 11 a row
([the investigation](../investigations/261003d-what-a-citations-row-says-and-where-it-came-from.md)).

**Now `why` is drawn only beside something that was checked against it** (`showsWhy` in
[`BibliographyPanel.tsx`](../../src/web/BibliographyPanel.tsx)): in the band, once the row has a
quick-check verdict or a *Dig deeper* answer; on the hover card, once it has the verdict, since the
card draws no *Dig deeper* answer. There it is the claim under test, still labelled *what the article
uses it for* — the verdict reads *supports what the article uses it for*, which says nothing without
it. Marginalia's opened note never draws it, and shows the article's own reference entry instead. A
visitor has neither a verdict nor an answer, so never sees it.

**Authors and a year the article never gives are dropped**, by code, when the list is made
(`locateInArticle` in [`src/bibliography.ts`](../../src/bibliography.ts)). The prompt asks for both *as the
article gives them*; one stored row in 194 had an author from the model's memory instead (*The
Bitter Lesson · Sutton*, in an essay that never names Sutton). Every word of the authors must be a
word of the article's text or its PDF reference list, and a bare four-digit year must be in it
somewhere; a suffix or date phrase must occur together. Otherwise that field goes and the row stays;
`authorsUnfound` and `yearUnfound` on the step's
log line count them. It asks only whether the article says the name at all, not whether it says it
of this work, which code cannot know. A name the model corrected (the article's *Dojolonga*) goes
too. A row with a DOI can still get its authors from the registry, marked *from Crossref*. A list
made before 2026-10-03 keeps what it has until it is made again.

`why` is still written and stored: the quick check, the paper's passages and the *Dig deeper* answer
are all aimed by it, and chat's `article_citations` tool returns it as *used for*. The plan, with
what was passed over, is
[261003j](../plans/261003j-citations-say-only-what-the-bibliography-supports.md).

**The newer exception, and it is labelled: a note from the work's abstract** (since 2026-10-18,
§ [A note from the abstract](#a-note-from-the-abstract)). It is a sentence about the work that is
not in the article's bibliography, and Greg asked for it a fortnight after the rule above, in his
own words *"better to say nothing than hallucinate if you can't find any primary/authoritative
sources"* (2026-10-17, quoted in full there). So it is held to that bar rather than to "nothing":
written only from a source we fetched and code identified as the work — never the model's memory,
never the citing paragraph restated — with a quote from that source for every sentence, a separate
check that the source supports it, a label saying where it came from, and nothing at all when any
of that fails. `why` stays off the row as before.

## Which citation, and whose entry

Asked for through the Feedback button on 2026-09-30, from a PDF of a numbered-citation review
(SPIDERYARN-READING2-6J, then 6K):

> it would be more helpful to highlight specifically within the block where the citation is,
> because sometimes there are multiple citations in a block, and somehow citations mode doesn't
> make it obvious which citation corresponds to, you know, which footnote.

> I wonder if there's a way to include the author names as well somehow, even if in somewhat
> truncated form, and also the date. And/or, you know, provide a tooltip with extra metadata like
> journal/conference/etc.

[260930i](../plans/260930i-citations-mark-the-exact-citation-and-read-the-pdf-reference-list.md)
is the design and GPT Sol's review that reshaped it; this says what is built.

**First cited names the words, and lands on them.** The link is the words the article cites the
work with — *first cited “TV episodes [8]”* — the verified mention in the `firstCited` block,
shortened keeping its marker end (`citingWordsOf`). The jump passes `citePassageKey(work.id)`, the
second key shape `passageMarks` ([`rows.ts`](../../src/web/rows.ts)) reads: it finds the
`mark.cite` fragments whose `data-cite` names the work, so the centring scroll and the arrival
flash land on the phrase rather than the paragraph. Found at render time by `citeMarks`, never by
the stored offset ([block-ids.md](block-ids.md)). A work reached only through a footnote marker, or
a visitor, who has no marks, keeps the old behaviour — the block id, or a wash of the whole
paragraph. The key names a work, not an occurrence: two cites of one work in one paragraph flash
together, accepted.
**That flash is longer and stronger than a paragraph's** — 2.4 s, a stronger wash, and a pulse
near the start, since on a few words the paragraph's 1.2 s was too faint to spot
(SPIDERYARN-READING2-7X): `CITE_FLASH_MS` in [`flash.ts`](../../src/web/flash.ts) and
`--cite-flash-ms` in `tokens.css`, held equal by `tests/block-flash.test.ts`.

**A PDF's reference list is read from its text layer.** Stage 2 does not render a PDF's
bibliography (`RENDERED` in [`pdf.ts`](../../src/pdf.ts)), so before this the stage saw `[8]` and
nothing to say what it was, and the model described the cite instead of naming the work (*"Study on
recall of TV episodes"*). Now the `bibliography` step reads the stored PDF with `pass0`, strips running
headers, and [`citation-reference-list.ts`](../../src/citation-reference-list.ts) splits the text
under the bibliography heading **at the list's own numbers**. **A numbered run in which fewer than
half the entries carry a year is not taken for the list** (`mostlyDated`). LeCun's author–year
list has no numbers, so its appendix's numbered Table 1 was read as the list and sent to the model
as one (report `spya-ez2vus`). The model sees the list after the
article, one `[n] entry` a line, and names each work's entry **by number**. Code keeps it only if:

- the list has that number, and the work's verified mentions cite it (`[8]`, `[7,8]`, `[6–9]`) —
  entry 9 for a work cited as `[8]` is the pairing slip, and it would carry the neighbour's authors.
  **When the article's blocks carry no recognised footnotes or endnotes**, a number stuck to the
  text counts too —
  `studies15`, `mortality.¹`, `pattern5,51`, `disease.³⁻⁵` — the superscript cite of a biomedical
  paper, which otherwise lost every entry. It is read inside the quote and **straight after it in
  the block** (`markersInBlock`), since the model's quote usually stops before the superscript. With
  recognised notes, such a number may be a note's marker, so brackets only. The full block supplies
  the context even for a marker inside the quote: `dose5` quoted from `dose5mg` is no citation.
  `gluedNumbers` excludes quantities and delimited maths. A note the extraction left out or did
  not recognise leaves no block, so `hasNotes` cannot prove there are none; the licence therefore
  also needs **glued numbers in the body to match at least half of the list's numbers**
  (`citesMostOfListGlued`: 69 of 69 and 26 of 27 on the two papers measured, against one or two for
  a stray footnote). That counts matching numbers, not citations, and it narrows the gap without
  closing it: a paper that cites by superscript and also has an unrecognised numbered footnote, or
  labels such as `sample1–20`, can still pair a work with the entry of a footnote's number, if the
  model names that entry with its own title —
  [review postmortem](../postmortems/261004m-local-evidence-cannot-prove-an-article-wide-classification.md);
  [261004j](../plans/261004j-footnote-digits-census-root-cause-and-re-import-measurement.md);
- the model's title is in the entry — else the entry is dropped as disagreeing.

Then every author name must be a word of the entry, or the authors go, and the year must be one of
its years, stored as the entry's token (`2017a`). The entry text shown is the list's, split by code,
never a string the model copied. A numbered list only: an author–year PDF bibliography gets no list
yet. No list, a scan or an unreadable document never fails the step; the step's log line says which
(`referenceList`, `referenceListEntries`, `entries`, and the drops `entryUnfound`,
`entryMismatch`, `entryDisagrees`).

**An HTML bibliography's entry is its block's text**, when the block is `role: "reference"` and no
other work claims it — a shared footnote would show one work its neighbour's venue.

**A PDF entry's DOI or arXiv id is the row's link** ([261001a](../plans/261001a-citations-read-the-cited-paper-and-a-shared-bibliographic-lookup.md)
stage 4). The entry code split is the article's own text, so it joins rule 1 of `linkFor` as a
bibliography block does: exactly one DOI, or no DOI and exactly one arXiv id, gives `doi.org` or
`arxiv.org/abs` with the same `doi` / `arxiv` `linkFrom`. `entryIdentifiers` reads the entry
conservatively from the entry before dehyphenation: a DOI or arXiv id spanning a line-end hyphen,
a DOI ending in `-`, `/` or `_` before whitespace,
one followed without punctuation by another DOI-shaped run, one ending in a full stop before a
lowercase-or-digit run (`j.cell. 2020.01.001`), or an arXiv id followed by a digit might have been
cut, so the row keeps its search. Code never joins two runs into an address. The entry shown to the
reader is still dehyphenated, and the link is read from the whole entry, not the stored 400-character
cut. **A row whose search becomes a DOI keeps its
id** on the re-run — its old `workKey` is tried when its new `doi:` key finds nothing, only while no
other row in either list has that `workKey`. If the new identifier key and metadata key point to two
different old rows (a pair of works swapped their DOIs, for example), neither old id is used. Thus a
clear upgrade keeps its *Look it up*, find and investigation, while an ambiguous one cannot transfer
them to another work.

**Shown**: the by-line's tooltip holds the authors as given and the entry, labelled as the entry in
the article's own reference list, copied from the article and not from the work; the prose hover card shows the entry
in full, since a card is what a finger gets. **A visitor gets the entry only when it is its own
bibliography block's text**, every character of which is already on their page. An entry read from
a PDF's text layer stays owner-only: it can carry a publisher's one-page "Downloaded by …" stamp
that the furniture filter missed ([261001b](../plans/261001b-public-article-visitors-see-debate-threads-relevance-citation-entry-and-cross-references.md)).

## Rows from the text

Greg, report `spya-ez2vus` (2026-10-26), on LeCun's *A Path Towards Autonomous Machine Intelligence*:

> Why didn't it notice the citation for Levine 2021 in this paragraph? I feel like citations often
> seem to miss stuff.

The model had returned 23 of the 105 works the body cites, with `capped: false`. It never named
Levine, and nothing could tell, because the coverage witness counts notes and reference blocks and
a PDF has neither. Measured across six articles, a list is close to complete up to about 70 works
and falls to a quarter past 100
([investigation 261027a](../investigations/261027a-how-often-citations-are-missed.md); plan
[261027b](../plans/261027b-citations-missed-in-the-text-filled-by-code.md); postmortem
[261027a](../postmortems/261027a-citations-model-under-returned-with-no-witness.md)). Whether
another model or prompt does better — Haiku 5.5 at high effort, asked for every work, found far
more for a seventh of the cost — is measured in
[investigation 261101a](../investigations/261101a-citations-recall-haiku-vs-sonnet-prompt-eval.md)
and waits on Greg as [q-ns76uq](../user-feedback/questions/q-ns76uq.md).

**So code reads the body's author–year citations itself**
([`citation-author-year.ts`](../../src/citation-author-year.ts)): `(Craik, 1943)`, `(Bryson and
Ho, 1969; Levine, 2021)`, `Hafner et al. (2018, 2020)`, and a list whose items a comma separates,
`(Carruthers & Gennaro 2020, Rosenthal 2005)` — read only onwards from a cite already read, so a
stray year never starts one (report `spya-d5e2jk`, plan
[261029b](../plans/261029b-citations-in-a-comma-separated-list-are-all-read.md): 178 of an arXiv
paper's 243 works found before, 214 after). It reads only body prose, never a heading,
note or reference entry. **A work no model row stands for gets a row of its own**
(`rowsFromText` in [`bibliography.ts`](../../src/bibliography.ts)), with `listedBy: "text"`. Its
title, authors, year and mentions are the article's own characters (`Levine (2021)`, mentioned at
`Levine, 2021`). It has **no `why` and no scores**, because no model has read it. On screen it
says *found in the text*, with a card saying the model left it out. In the prose it is marked like
every other work, which is what the report was about.

What is not obvious:

- **Which model row already stands for a citation** (`covers`): one whose first author's last
  name and base year are the citation's, using the model's own words if the article guard took the
  author out (`Yann LeCun` is not in the article); one whose own entry names them; or one whose
  verified mention overlaps the citation **and holds no other**. A model row for Chua whose mention
  is the whole of `(Chua et al., 2018; Yu et al., 2020)` does not stand for Yu (GPT Sol's plan
  review). `2006` against `2006a` counts as one work, which errs towards a missed work rather than
  a duplicate.
- **One row per first author and year.** Two works by one surname in one year share a row.
- **A lone name before a year is weighed against the article.** `Levine (2021)` is a citation;
  `Voyelles (1871)` is a poem. A lone narrative name counts only where the article also cites
  author–year at least three times in the stronger forms (`AUTHOR_YEAR_ARTICLE`). A line that is
  itself a reference entry (`Russo, Lucio (2004). The…`) cites nothing. A surname must have a
  lowercase letter, so not `IV` and not `OECD`.
- **Its own ceiling, not the model's.** `MAX_CITATIONS` bounds the model's answer; these rows cost
  no tokens, so they come after it. They still have a ceiling, `MAX_TEXT_ROWS` (200), first cited
  first, and the rest are counted (`textOverCap`). `capped` stays the model's word. When a capped
  list has code's rows too, the band's (i) says how many (`cappedNote`), because a count of the
  model's rows alone would be false.
- **After the "nothing anchored" guard.** A model answer none of whose works could be anchored
  still fails. It never becomes a list code wrote alone.
- **The id crosses between code's row and the model's** for one work (`authorYearAlias`), when
  surname and year are unique on both sides. A chat about Levine's row survives the list being made
  again with the model naming it.
- **Readers of `why` say so.** Chat's `article_citations` tool and the lookup and investigate
  contexts write `WHY_NOT_DESCRIBED` rather than a blank. Sources › *Not cited* matches such a row
  by first author and year, since its title is only a label.
- **The witness.** The step's log line carries `authorYear` (works the body cites author–year) and
  `authorYearFilled` (rows code added). A large share filled means the model is under-returning.

Numbered and footnote citations get nothing from this yet. What waits for model calls (a checklist
prompt, splitting a long article) is in the investigation's last section.

## The orders, and the bar

Five, under the glossary's order buttons ([glossary.md](glossary.md)):

- **prioritised**, the default — `(2 × relevance + influence) / 3` against the threshold bar, in
  first-cited order: a score never moves a row, it only hides one. **A work whose influence is
  unknown is judged on its relevance alone** (`priorityOf`), since 2026-10-03; before that it
  survived every position of the bar, which was written for a rare unscored row and would stop the
  bar hiding anything now that unknown is common. That is the same arithmetic as assuming the work
  is exactly as influential as it is relevant, so it is not neutral: at relevance 0.30 an unknown
  work clears the default bar, and one known to be minor (influence 0.10) scores 0.23 and does not.
  Not knowing a work is not evidence against it. Whether the bar should use relevance alone for
  every row is an open question in
  [261003m](../plans/261003m-citations-influence-unknown-unless-confident-and-dig-deeper-fills-it-in.md).
  A work with no relevance still survives every position of the bar
  ([`threshold.ts`](../../src/web/threshold.ts)), and the line under it says how many are hidden. The
  bar starts at **0.25**, lowered from 0.40 on 2026-09-15 so most works come in by default — 92% on
  average on the local runs
  ([260915d](../plans/260915d-prioritised-by-default-in-search-and-lower-default-thresholds-everywhere.md)).
  Falls back to first cited
  when no position of the bar would hide anything.
- **first cited** — the artefact's own order.
- **relevance** — descending, a work with no relevance last. Offered only when some work has a
  relevance; a saved `?citeby=relevance` falls back to first cited otherwise (GPT Sol's F14: until
  2026-10-03 it reordered the rows while no button was pressed).
- **influence** — known influence first, descending; then the works whose influence is unknown, by
  relevance, descending, with no relevance last. First-cited order breaks ties. Offered only when
  some work has an influence; a saved `?citeby=influence` falls back to first cited otherwise.

**The influence in every one of these is the effective one** (§ [A row](#a-row)): a number *Dig
deeper* read from the web counts in the threshold's `(2 × relevance + influence) / 3` and in the
influence order exactly as the list's own would, and one press can make the influence order
available on a list that had none.

- **date** — publication year, oldest first, as Reception's date order is; same year in first-cited
  order, undated last. The year is the one the row draws (`workByLine`: the article's, the
  registry's only where the article gives none), read as its first four-digit year, so `2017a` is
  2017 and `n.d.` is undated. Offered only when some work has a year, and `?citeby=date` on a list
  with none draws first cited. Asked for by Greg, 2026-10-01 (`spya-xpxmjn`):

  > In Citations mode, add a `sort` option for publication-date.

  No newest-first: one direction until somebody asks
  ([261002j](../plans/261002j-citations-sort-by-publication-year.md)).

Only the two raw scores are drawn on a row, never the combination — the glossary's rule. An **(i)**
in the band's top-right corner (`BandAbout`, shared by every mode) says `influence` is the model's
memory, not a citation count, and what *influence unknown* means, whose count *cited 357 times · Crossref* is, and, **only when the model reported it**, that the list holds fewer
works than the piece cites; it also carries the work count and provenance. The two notes were a foot pinned under the list
until Greg, 2026-09-30 (`spya-nca765`), then briefly lived in the order row; the count was in that
row too, shown only outside *prioritised*, whose threshold row already says "n of m"
([261001l](../plans/261001l-compact-quotes-and-citations-band-tops-and-click-a-diagram-to-enlarge.md)).

**The URL keys are `?citeby=` and `?citebar=`, not the glossary's `sort` and `gate`.** Every
parameter survives a mode switch, and `Reader` reads `?gate=` in every mode to reveal a glossary
term from the prose, so a shared key would carry a citations bar into the Glossary as its threshold.
[url-state.md](url-state.md) has the rows.

## Marked in the prose, in every mode

Since 2026-09-16 every work is drawn where the article cites it, whether or not the band has ever
been opened — asked for through the Feedback button (SPIDERYARN-READING2-3M):

> And (just as we do with quotes and glossary), once generated, we should always visually indicate
> Citations somehow in the main text (with tooltip/clickable, that pops up a panel for the citation
> with various useful information & actions.

[260916b](../plans/260916b-citations-marked-in-the-prose-and-a-clearer-find-it-button.md) is the
design and the reasoning; this says what is built.

**What is marked** is each work's verified places — its `mentions` (at most 3) and its `reference`.
Those carry the *article's own characters*, sliced out of the block by `verifyPlace`, which is what
makes this a re-find rather than a search and what it has in common with a quote and nothing else the
model returns. A work's other citing paragraphs (`citedAt`) are **not** marked: past three mentions
we know only which paragraph, and marking a whole paragraph to mean *something in here cites
something* is the vague version of the question. The card closes that in words — *cited in 7
paragraphs*.

**Every work, not only those above the bar.** This departs from quotes, where the bar doubles as the
density control, and follows the glossary. `?citebar=` is reachable only inside Bibliography while
the marks are visible from every mode, so barring them would change a paragraph's appearance from a
control the reader cannot see.

**`citeMarks` in [`annotate.ts`](../../src/web/annotate.ts) is the fifth `MarkKind`**, and two things
about it are not obvious:

- **A place that cannot be re-found draws nothing** — not the whole block. That is why it is not
  built on `resolveOne` like every other passage source: `resolveOne` falls back to the whole block,
  which is right for a passage whose model-supplied locator may have drifted and catastrophic for a
  citation.
- **It takes the *only* occurrence, not the first**, through
  `quoteFinderWithMultiplicity`, the bulk counterpart to
  [`findOnlyQuote`](../../src/quote-match.ts). The quotes argument does not transfer: `verifyPlace`'s
  relocation branch establishes uniqueness across blocks, not within the one it settles on. So a work
  cited twice in identical words in one paragraph draws nothing there, which is the safe direction.

**The channel is `text-decoration`**, which nothing else uses — comments and terms draw a
`border-bottom`, quotes a `box-shadow`, hits a `background` — so a citation and a glossary term over
one phrase each keep their own line. The words themselves never change colour: that is `mark.cmt`'s
rule, and it is why the mention is not drawn in the link colour, which would also have made it look
like one of the article's own hyperlinks. `/design` has three specimens, including both overlaps.

**Pointing at one opens the work**, in the card the glossary and the links already share
([`ProseHoverCard.tsx`](../../src/web/ProseHoverCard.tsx)) — a fourth section, not a second card.
It draws the title with its link, authors · year, the entry, and *cited in N paragraphs* with a
jump to each (below) — or *only in the references* for a bibliography-only work. The provenance
is the panel's own `sourceOf`, so a `search` row is drawn here as a search exactly as it is there:
two surfaces disagreeing about whether an address is the work's own would teach a reader something
false. Not in the card, each deliberately: the score bars (the card says meaning, the band says
numbers), a kept *Dig deeper* answer (the row has the room), and a selected row in the mode (it
needs `?cite=`). What it has instead, since 2026-10-10, is ***Open in Sources***, which opens
Bibliography with the work's row centred in the list and flashed (Reader's `openBibliographyWork`,
a one-shot focus rather than a selection; centred and flashed since 2026-10-17,
[chat-from-a-mode.md](chat-from-a-mode.md) has the reason). Greg, report `spya-zux9w6`: *"Citation tooltips should include a
link to take you to the citations mode, just like I think quotes do"* —
[tooltips.md § Every card on a mode's mark has a way into its
mode](tooltips.md#every-card-on-a-modes-mark-has-a-way-into-its-mode), plan
[261010e](../plans/261010e-every-annotation-card-opens-its-mode.md).

**From the card, back to every passage that cites the work**, since 2026-10-09. Greg, report
`spya-tsd470`:

> When it comes to citations, I often want to be able to jump back from the list of references to
> the places where it's cited.

The reference entry was already marked, so it already opened this card. Now *cited in N paragraphs*
is followed by a numbered jump to each of them, 1 to N in document order (`citedAt`). Every marker
for a recognised note counts; direct citations keep at most three mentions (`MAX_MENTIONS`), so
once a work reaches that cap the stored list may omit later directly citing paragraphs, and the
card qualifies its known count as *cited in at least N paragraphs*. Each number is a
[`BlockRef`](../../src/web/BlockRef.tsx),
so its own card shows the section and the paragraph first. A press closes the card and jumps
aimed at `citePassageKey`: the citing words flash where the paragraph has them, the paragraph where
it does not, and Back returns to the entry. The paragraph the card was opened from is drawn
greyed and unlinked; a work cited only there gets no numbers. Past 20 it says *and N more*
(`CITED_AT_JUMPS_SHOWN`). A line in Marginalia beside each reference entry was the other way
offered, passed over for the margin's density —
[261009e](../plans/261009e-citation-card-jumps-back-to-every-passage-that-cites-the-work.md).

**The owner's card has *Ask in chat* in its foot.** Greg, 2026-10-03 (report `spya-c2qmbg`):

> I clicked search Scholar and it took me to another page. It's just a Google Scholar search. That
> wasn't that interesting. What I was hoping is that it would have a button for dig deeper in the
> tooltip.

From 2026-10-04 that button was *Dig deeper*: a press started the row's own dig, closed the card,
and opened the Citations mode with that row scrolled into view
([261004b](../plans/261004b-citation-hover-card-offers-dig-deeper.md)). **Since 2026-10-09 it is
*Ask in chat*** (plan [261009k](../plans/261009k-ask-in-chat-replaces-dig-deeper-and-a-chat-goes-back-to-its-item.md)): the Bibliography row's own sender (`askCitedWorkInChat`), so
the chat records the same origin as one started from the row, and the card closes. It is the
card's own `onAskCitedWork` prop, owner only. *search Scholar* stays beside it on a row with no
link.

**And *Does it say that?*, since 2026-10-11, on a card opened from a paragraph that cites the work**
(that paragraph is in the work's `citedAt`; not the reference entry). It is the research's idea 2,
Greg's 4B on [q-fkq30v](../user-feedback/questions/q-fkq30v.md): *does the cited work say that?*, at
the citing sentence. Since 2026-10-24 that chat has an identity of its own, origin `cite-check` (the work's
id and the citing block), so it is one chat per work and paragraph: a press opens the existing one
rather than asking again, and it is never the work's own *Ask in chat* chat (below). The question names the work,
fenced (`askDoesItSayThat` in [`chat-question.ts`](../../src/chat-question.ts)), and chat answers
it by reading the paper with `read_cited_work`
([chat-tools.md § Reading a cited paper](chat-tools.md#reading-a-cited-paper-read_cited_work)),
which is Dig deeper's paper read, offered to chat. A text button, one tap for a finger, owner only
(`onCheckCitedWork`). Plan
[261011w](../plans/261011w-does-the-cited-work-say-that-at-the-citing-sentence.md). The glossary card's is the same shape. The one-shot that opened Citations on a row
(`citeFocus`, `BibliographyPanel` § `Props.focus`, which lowers the bar if it hides the row) stays in
`Reader` for the way back from a chat to its row (that plan's stage 2).

**And since 2026-10-24 resting on the citation starts it by itself**, streamed into the card.
Greg, report `spya-mxk20e`: *"any time I hover over a source, let's automatically start … some
kind of deeper dive … and just stream in the response"*; asked to choose
([q-hc4y2j](../user-feedback/questions/q-hc4y2j.md)), *"C. Make it a main rather than experimental
feature"* (2026-10-24). When the prose card shows **exactly one** work, opened by a mouse rest or by
keyboard focus on a linked citation (**not a tap**: a tap asks to see the card, not to spend), from
a paragraph that cites it, on the owner's own article and not in view-as, **2 s with the card open**
starts the paragraph's `cite-check` chat. The card draws an activity line (*Reading the paper…*,
*Searching the web…*), then the chat's answer with Chat's own renderer in a scrolling box, and
*Continue in Chat*. The stream lives in a loader outside React
([`src/web/cite-check.ts`](../../src/web/cite-check.ts)), so closing the card loses nothing; the
server finishes the turn anyway. An existing chat for that work and paragraph is shown, not bought
again. The press goes through the same loader, so it adopts a start in flight.

What it costs and what bounds it: a turn is Opus 5.5 at high effort with the paper read, **$0.17
median, 21 s** ([261024d](../investigations/261024d-does-it-say-that-cost-and-latency.md)); about
30¢ the first time on an article (writing its prompt cache), about 8¢ after. Only an automatic start
takes the `cite-check` allowance (`CITE_CHECK_RATE_POLICY` in
[`src/cite-check.ts`](../../src/cite-check.ts)): 8 an hour and 20 a day per reader, 100 a day
across everybody, 2 at once, refunded on any refusal before the model starts. At a cap the card says
so in one line and points at the press, which is never capped. The server builds the question and
refuses a different one, checks the Bibliography is fresh and the block cites the work, and refuses
an edit of the chat's first question, since that question is its identity. The answer arrives
whole after the wait rather than word by word, because the provider holds back text written after a
tool result ([chat-tools.md § Still open](chat-tools.md)). Plan
[261024m](../plans/261024m-citation-card-streams-a-note-on-what-this-paragraph-cites-the-work-for.md).

**A finger gets the card on the first tap.** `mark.cite` is in `tapSelector` and in
`NOT_A_BLOCK_SELECTION` — both, and the pair is the point: the second alone would take the tap away
and give nothing back, leaving a dead hole in the paragraph wherever a work is cited. A bare
citation has no second-tap commit, because the card's action is the link it carries. If the cited
words are also the author's internal or outbound link, that link keeps its established second-tap
jump or open.

**The marks are owner-only by construction.** The list they are drawn from is read in `OwnedReader`,
so a visitor — who since 2026-09-29 sees the stored list in the band — has no marks in the prose and
no card section.

## Look it up on the web

**Since 2026-09-30 there is no *Look it up* button: it is a step of *Dig deeper*'s one press**
(*Investigate* until 2026-10-01; § [Dig deeper](#dig-deeper-a-closer-look-at-one-work-on-demand)),
asked for through the
Feedback button (SPIDERYARN-READING2-75):

> In Citations mode, can we amalgamate "Look it up" and "Investigate" buttons to get the best of
> both worlds?

Everything below still describes that step — the call, its identity rule, its checked quotes, its
store. Its own route, `POST /api/bibliography/:slug/:id/find`, stayed for a tab opened before the
change and was deleted on 2026-10-04; the step is `runCitationLookup` in
[`src/citation-find.ts`](../../src/citation-find.ts), called by the press. Where this section says
*Look it up*, read *the quick check*.

Every owner row offered **Look it up** — owner-only, one row at a time, a few seconds. It was *Find
it*, offered only on a row with no link, until 2026-09-29, when it also began reading what it
finds (§ [It reads the search extract](#it-reads-the-search-extract-never-the-work)). **It explains itself in a `ControlTip` rather than a `title`** since
2026-09-16, asked for through the Feedback button (SPIDERYARN-READING2-3K): *"make it clearer what
that does (e.g. rich tooltip) and the effect of running it"*. The card is bounded by what the code
checks rather than by what the sentence wants to say — no call count, no fixed price, and not *its
own page*, since `namesTitle` / `pageNamesTitle` accept a result whose title **or excerpt** carries
the work's title. What it adds over the `title` it replaced is the effect: it costs money, a press
that finds nothing stores nothing and leaves the Scholar search where it was.
[tooltips.md](tooltips.md) is why a `title` was not a small version of this — it does not exist at
all on a touch device, which is the device the report came from. The step makes one chat-wire call with
`openrouter:web_search` (Exa, `max_total_results: 5`) and a short prompt asking for one search for
this one work and a JSON answer naming which result, if any, is its own page
([`src/citation-find.ts`](../../src/citation-find.ts)). The model returns JSON; Investigate sends
the checked link and reading to the browser in its `lookup` SSE frame.

**What is kept is decided by code, and the model is only a pointer into the result set** — the
plan's [§ Stage 3](../plans/260911g-citations-mode.md#stage-3-find-it-on-the-web) and review
finding F4:

- the URL must be an exact key among the call's own `url_citation` annotations — a URL the model
  typed is refused however right it looks;
- what is stored is the **annotation's** URL and title, never the model's;
- the result must name the work: its title matches (`namesTitle`), or its excerpt carries the
  title's words as a run (`pageNamesTitle` in [`src/bibliography.ts`](../../src/bibliography.ts)).

Anything else stores nothing, the row says no page was clearly the work's own, and the Scholar
search stays. A kept page is a row in `citation_finds`, keyed `(article, entry id)` like the
glossary's lookups and attached at read time by `loadBibliography` (`attachFinds`), so it survives the
list being found again. It is drawn as `linkFrom: "web"`, *found on the web*, with the host — and
only a `search` row is ever upgraded, so a link the article gave always wins.

**It is one call, not one search.** Nothing in the request bounds how many searches the provider
runs, and searches are what is billed ([ai-gateway.md § The four things that fail
silently](ai-gateway.md#the-four-things-that-fail-silently)). The bounds are the prompt, the small
result cap and a 60-second deadline; the count is the alarm — `webSearches` on the ledger row, and
`searches` / `searchesFrom` on the `citation find` log line.

**And the presses are bounded**, since each one is billed and a no-match stores nothing to stop the
same row being pressed again. Since 2026-09-30 the bound is the press's own: the
`citation-investigate` bucket of the shared per-owner allowance (`INVESTIGATE_RATE_POLICY` in
[`src/citation-investigate.ts`](../../src/citation-investigate.ts)), one fill for the whole press,
taken after the checks that refuse for free. `runCitationLookup` takes none itself, so any new
caller must bring one. The step's first allowance policy (`FIND_RATE_POLICY`, added by the owed
code review, GPT Sol F11) went with the `/find` route on 2026-10-04. Its `citation-find` bucket
remains in the database's allowed values for historical rows; it is out of the `RateBucket` type,
so no caller can spend it. The condition for removing it is in
[`schema.ts`](../../src/db/schema.ts) beside `rate_limit_events_bucket`.

### It reads the search extract, never the work

Since 2026-09-29 (SPIDERYARN-READING2-5G) the same single call also judges the kept result's
**search extract** — the text Exa returns with each result, up to `MAX_EVIDENCE_EXCERPT`, typically
the abstract — against what the article uses the work for (`why` and the first citing paragraph):
*supports*, *partly*, or *the extract doesn't show it, though the full work might*. There is no
*does not support*: an extract is not the work. Greg's clarification set the scope — *"I was
basically thinking of ways to tweak that prompt/UI"* — so this rides on the retrieval Citations
already had rather than fetching the paper. Reading the paper itself came later, in what is now
*Dig deeper* (plan 261001a).

What code decides ([`src/citation-lookup.ts`](../../src/citation-lookup.ts)):

- **the result matches this work** before anything is judged (a match, not proof it is the work) — a row the article linked by DOI or arXiv
  keeps a judgement only if the result's URL carries that id, or its extract carries the DOI and its
  title names the work; any other row needs its title to name the work plus the first author's
  surname or the year. *Names the work* is anchored at the start: the result's title begins with the
  work's (a leading `[arXiv id]` dropped), followed by nothing or by short site parts such as
  "| Proceedings B | The Royal Society", never a notice ("- Retraction", "- Review") — so
  "Correction to: …" and "Comment on …" are refused. Stricter than `pageNamesTitle`, which still
  only chooses a link;
- **every quote shown is the extract's own slice**, found by `findQuote`'s strict `"spaced"` pass,
  at least six words; *supports* or *partly* without one becomes *doesn't show*, and *what the work
  does* without its own quote is dropped;
- **a known limit**: a search title the engine cut short (ending "…") is matched on its opening
  words, the first author and the year, so a different paper by the same author, in the same year,
  with the same opening words, could be taken for the work. The reader is only ever told it is *a
  page matching it*. Accepted, with the reasoning, in the plan's review log;
- **a stale reading is never shown**: it is stored with a fingerprint of everything sent, recomputed
  when the list is read, and attached only on a match.

What it says to the reader: the provenance line (§ [What we have read of the
work](#what-we-have-read-of-the-work)) names the extract, its size and host; the
verdict is labelled *the AI's reading of that extract*, the quotes *from the search extract*. **The
residual risk** is Reception's and Claims': a hostile page can steer the AI's reading while every quote shown is
genuinely in its extract. That is why the verdict is labelled as a reading and never as a fact.

On a row the article linked, the page found is used only for its extract: the row's `url` and
`linkFrom` never change. The reading lives in `lookup_*` columns on `citation_finds`, is attached as a
separate private `lookup` field by `attachLookups`, and never reaches a visitor.

**The search itself is shared.** `findWorkPage`, the call and its verdict without the route, the
allowance or the store, has a second caller: an uploaded paper's guessed web address
([ingest-queue.md § A guessed web address](ingest-queue.md#a-guessed-web-address-looked-for-once)),
which brings its own job id and allowance and judges the page more strictly than `pageNamesTitle`.

<a id="investigate-a-closer-look-at-one-work-on-demand"></a>

## Dig deeper: a closer look at one work, on demand

> **The button is gone, since 2026-10-09** (plan [261009k](../plans/261009k-ask-in-chat-replaces-dig-deeper-and-a-chat-goes-back-to-its-item.md)):
> Greg, *"we don't need the dig deeper button"*. *Ask in chat* stands where it was
> (§ [Ask in chat](#ask-in-chat-a-conversation-about-one-work)), and *Dig deeper again* went from a
> kept answer's foot. **A kept answer is still drawn on its row**, folded, read-only
> (`KeptInvestigation` in [`CitationInvestigation.tsx`](../../src/web/CitationInvestigation.tsx)),
> and so are a kept link and a kept *from the web* influence. Nothing new fills those fields: what
> is lost, said plainly, is in that plan's D1. The route, `src/citation-investigate.ts`,
> `useBibliography`' `investigate` and the allowance are untouched until Greg decides (the plan's
> D5). The rest of this section is how it worked and how kept answers were made.

Asked for through the Feedback button on 2026-09-30 (SPIDERYARN-READING2-5Q), following 5G:

> That would still be ideal, but it's probably too expensive to do for every single paper. Perhaps
> instead, in a citation-item in Citations mode, provide an "Investigate" button that triggers this
> deeper dive, i.e. don't do it automatically for every single paper every time we run Citations
> mode.

Every owner row has **Dig deeper** — *Dig deeper again* once it has an answer, and the kept answer's
footer reads *Researched <date> · Dig deeper again*. It was **Investigate** until 2026-10-01, when
it became the same action as the glossary's and a comment's: always a web search, and always the
bigger model ([glossary.md § Digging deeper into a term](glossary.md#digging-deeper-into-a-term) has
Greg's words and the shared half). The code and the route keep the old name
(`makeInvestigateCitation`, `POST /api/bibliography/:slug/:id/investigate`).

**A dig outlives the band** (2026-10-04, plan 261004b). The press's state
lives on the article's Bibliography read, not in the band, so the prose card can start one from any
mode; leaving Bibliography mid-answer no longer stops the reading. Its draft or result remains
available when the reader comes back; a replacement list clears the old press's failure and
no-match note once the press has finished. Leaving the article still stops the reading; the
server finishes and stores the answer either way.

A dig can change its own row's priority (it detaches the last answer's web influence while it
looks again). While the panel is mounted, a change in the last dug work's priority lowers the bar
if the prioritised order would hide it. Other orders leave their dormant bar alone, and moving
the slider alone does not trigger this reveal. This does not guarantee visibility when a dig
finishes with the band closed: the panel's last-work ref is gone, and the saved bar still applies
on return. See `BibliographyPanel`'s two reveal effects in
[`src/web/BibliographyPanel.tsx`](../../src/web/BibliographyPanel.tsx).

One press, in order:

1. **The forced web search** — `searchFirst` from [`src/dig-deeper.ts`](../../src/dig-deeper.ts),
   aimed with the work's title, authors, year and its own link when the article gave one, and the
   first citing passage that has any text, clipped (`CONTEXT_CHARS` in `src/dig-deeper.ts`)
   (*Searching the web…*). Its pages, and any matching passages from
   the reader's other articles, go after the cache breakpoint in `investigatePart`. A search that
   fails stops the press before anything else is spent, and the row keeps what it had.
2. ***Look it up*'s quick check** — unless the row already has a current reading that checked out —
   so code, not the model, decides which search result is the work, and the row's link and checked
   quote land first ([260930d](../plans/260930d-citations-one-button-look-it-up-and-investigate-merged.md)).
   A provider failure there stops the press before the larger call is paid for; finding nothing
   does not, and the reading goes on unconfirmed.
3. **The paper itself**, when it can be read (below).
4. **One streamed answer**, from the row and the article read again, kept on the row: *does it back
   the claim*, *how else it bears on this article*, and *for you* when the reader has written a
   profile or *why you're reading this one*. The quick check can land while this fails, and the row
   says so.

**Every call whose output the reader reads is on `DIG_DEEPER_MODEL`** — the quick check's verdict,
the paper's passages and the answer — whatever the article's
[High-powered AI](high-powered-ai.md) switch says, and whatever `SPIDERYARN_CITATION_FIND_MODEL` or
`SPIDERYARN_CITATION_INVESTIGATE_MODEL` is set to. Only the search step is on the quick tier, and it
writes nothing the reader reads. Nothing runs for every row. The design, its two plan reviews, the
probe and the code reviews are
[260930a](../plans/260930a-citations-investigate-one-work-on-demand.md); the move to Dig deeper is
[261001p](../plans/261001p-dig-deeper-one-action-always-searches-bigger-model.md) stage 2; this says
what is built.

**It never quotes a source, and code makes sure of that before a word is sent.** Verbatim evidence
belongs to *Look it up*, the one path whose quotes code has found in an extract. Dig deeper
paraphrases and names the host. The server holds back anything in quotation marks (`"`, `“`, `‘`, and the marks other languages quote with, such as `«…»` and `„…“`)
or on a `>` line until code finds it in the article, the work's title or reference, or *Look it up*'s
verified quotes. Anything else stops the answer, nothing is kept, and the reader's screen is
cleared ([`investigate-quote-guard.ts`](../../src/investigate-quote-guard.ts)).

**What was read is said by code, from what the search returned**: how many results came back with
an extract, their hosts, and the longest extract in words. It does not say "we did not read the
paper": the probe found an extract that was most of a PDF. It says *we did not fetch any page
ourselves; an extract may be an abstract or part of a paper's text*. Then one identity line, in
one of three forms: a result is *the page an earlier quick check matched to the work*; an earlier
quick check *matched a page this search did not return an extract from*; or *we could not confirm
that any result is this work itself* — and the prompt forbids describing a look-alike as the work.
"Earlier" is deliberate: the match may come from this press's quick check or a previous one
(260930d, the C-2 ruling).

**It reads the paper itself, when it can, and says what it did.** Greg, on 5G and 5Q:

> Oh, Citations definitely needs to read the paper! Especially the References/Bibliography section.
> Otherwise it's useless!
>
> — Greg, 2026-10-01

Between the quick check and the answer, a press reads the cited paper through
[`paper-evidence.ts`](../../src/paper-evidence.ts) (plan
[261001a](../plans/261001a-citations-read-the-cited-paper-and-a-shared-bibliographic-lookup.md),
stages 2 and 3): the row's own DOI or arXiv link, else the page the quick check matched. Only a PDF's
text layer counts as the paper, and code must confirm it is this work — the title at the top of page
one, then an identifier or the first author. A title restored only from repeated page furniture also
needs its author's by-line immediately after it, so an issue header cannot confirm the wrong PDF; an
author–year label needs the article's own reference entry to corroborate the registry title. A
registry title that disagrees with the article's is an identity conflict, so a registry-known
mistyped DOI is refused before its paper is fetched. The row then says,
from stored columns, one of six things — *we read the paper itself: a PDF from arxiv.org, 11,200
words; the AI was shown 4,900 of them…*, or why it could not — and the day it did so. It is a dated
snapshot: nothing re-fetches the paper on read, so the row never claims the remote paper is
unchanged. An answer from before this has no paper columns and is drawn exactly as before.

**The paper's words reach the reader only as passages code found.** When the paper was read, one
small JSON call (`citation-paper-passages`, *Dig deeper*'s model, no tools, the chunks and the
article's own fields — the title, `why`, the citing passages — each fenced as data with a reminder
after) offers up to three `{ chunk, quote, bears }`. Code keeps one only if
`verifyPassage` finds it in the one chunk it names, and stores that chunk's characters and page,
never the model's spelling ([`citation-paper-passages.ts`](../../src/citation-paper-passages.ts)).
They are shown under *the paper's own words, found by code in the text we read*, each with its page
and its bearing labelled as the AI's reading. None surviving says *the AI found no passage it could
point to in what it was shown*, never *the paper does not support*; a failed call does not fail the
press and says the pick failed. The streamed answer is sent the chunks and these passages to
paraphrase, told which state the paper is in, and still may not quote: the guard's allowed texts are
unchanged, because a quote presented as the paper's could otherwise be the article's words (GPT
Sol's plan review, P-1).

**It looks for the work's influence, on the pages its own search returned.** Since 2026-10-03 (plan
[261003m](../plans/261003m-citations-influence-unknown-unless-confident-and-dig-deeper-fills-it-in.md),
stage 2). After the press's last re-read of the row, and beside the paper read, one small JSON call
(`citation-influence`, on `DIG_DEEPER_MODEL`, no tools, a strict schema whose three fields are each
a value or null) is shown the work's title, authors and year and the forced search's pages,
numbered and fenced as data. It answers a number on the list's own 0–1 rubric, the number of the
one page it rests on, and the words on that page; or three nulls when no page says, or when the
only evidence is a bare citation count with nothing to read it by. It is told never to answer from
memory. Code keeps the number only when all of this holds
([`citation-influence.ts`](../../src/citation-influence.ts) § `keepInfluence`):

- the page is one of those shown, and its address and title are copied from the search result,
  never from the model;
- **the page's title names this work**, by
  the quick check's title rule (`resultIsTheWork` with no identifier anchor: the title begins with
  the work's; "Comment on …", "… - Review" and an untitled result are refused);
- the words are found in that page's own extract by the strict pass (`verifyQuote`: at least six
  words, at most 400 characters), and what is kept is the extract's slice;
- the number is finite and within 0–1.

No call is made when no page shown has a title naming the work, since nothing it answered could be
kept. The wait has its own 20-second deadline and ends before the streamed answer starts. The
deadline aborts the request, but cannot force a transport ignoring abort to stop; a late result
is ignored. It is best-effort: a refusal, the deadline, an unreadable answer or
a failed check stores no influence and never fails the press. The press's log line says
`influenceKept`, and `influenceWhy` when not.

**What that does not prove.** A page about the work can still carry a figure that belongs to
something else on it. Code checks the page and the words, not what the words are about. So the row
calls it *an AI estimate from web evidence* and shows the quoted words, for the reader to judge.

It is stored on the press's own row, in five nullable columns: `influence`, `influence_quote`,
`influence_source_url`, `influence_source_title` and `influence_version`. Two CHECKs: the number,
quote, address and version are all null or all present (the title may be null beside them), and the
number is within 0–1. When it happened is the row's own `at`. `influence_version` is
`INFLUENCE_VERSION`, the stamp of this call's prompt and checks: bumping it stops every older
number being read without hiding the answers beside them. **`CITATION_INVESTIGATE_VERSION` is not
bumped**, because the streamed answer's prompt did not change; an answer kept before this has no
influence, and *Dig deeper again* looks for one. The streamed answer is not told the number.

**It rarely finds one, measured.** The probe (`evals/bibliography-influence-dig.ts`, 2026-10-03) ran
the press's own search and this call on 13 works, most of them well known: **none was filled in**.
For 10 no page's title named the work, so no call was made; for 3 the work's own page came back
and said nothing about its standing, because a search for a work returns the work, and an abstract
does not say how famous it is. So today *Dig deeper* leaves influence as it was nearly every time.
A source that does say is a registry's citation count, and since 2026-10-05 a row with a DOI shows
Crossref's beside the bars (§ [Crossref's citation count](#crossrefs-citation-count)); it does not
fill in influence, which stays the model's. The probe's numbers are in
[261003f](../investigations/261003f-citations-influence-unknown-unless-confident-before-and-after.md).

**The prompt forbids quotation marks outright** since 2026-09-30. Allowing them round the article's
words and the work's title led the model to quote its own phrases, the paper's terms and result
titles too, and four of five real calls were stopped by the guard; with none allowed, seven of
seven finished (260930d). The guard still lets through a span it finds in the article or a checked
quote, so a harmless lapse does not stop an answer.

**Kept, private, and hidden when out of date.** One row per work in `citation_investigations`,
replaced by a second press. It is attached to an owner row only while its fingerprint matches.
The fingerprint covers what can be rebuilt on read: the article, the work's fields and link, `why`
and the citing passages, the reader's profile, *Look it up*'s current match, the prompt and
paper-selection versions, and the model's generation. The search's findings and the paper's fetched
content are not in it — they are a dated snapshot of what was read (`investigateContextHash` in
[`src/citation-investigate-context.ts`](../../src/citation-investigate-context.ts)). The model is `DIG_DEEPER_MODEL` on both the write and the read, so an environment override cannot
make the two disagree and hide a kept answer. Dig deeper bumped `CITATION_INVESTIGATE_VERSION`, so an
answer kept by *Investigate* no longer attaches and its row offers *Dig deeper* afresh. So did
fencing the passages call's article fields on 2026-10-04 (`/8`): that call has no version of its
own, and its passages go on into the answer's prompt. The answer's own prompt fences the same
fields, the matched search result and the paper's source host under the same `/8`, which had not been deployed
([261004i](../plans/261004i-fence-the-dig-deeper-and-quick-check-prompts-article-fields.md)); the
quick check's prompt was fenced with it and went to `citation-lookup/7`, so a kept *Look it up*
detaches too. It never
reaches a visitor, and it is in all three exports. A failed *Dig deeper again* leaves the earlier
answer in place, and the row says so.

**Bounded** by its own allowance bucket, `citation-investigate` — not the `dig-deeper` one the
glossary and comments share, so a press here is never charged twice and a dig running there does
not refuse this one. The figures are `INVESTIGATE_RATE_POLICY` in
[`citation-investigate.ts`](../../src/citation-investigate.ts): one at a time, a per-reader hourly
and daily count, and a global daily fuse sized so that fuse × `INVESTIGATE_PRESS_BUDGET_USD` (a
press's worst case, now on Opus with the search) stays under a $50-a-day ceiling — $20 until Greg
raised it on 2026-10-02, when it bought only about 25 presses a day for everyone. The comment on
that constant carries the arithmetic and says which figures are estimated and which measured. The
lease covers every deadline in a press — the forced search, the quick check, the registry and the
paper's 25 seconds, the passages call, the influence call, the answer — plus a margin. The answer's own optional Exa tool is pinned and bounded by
`INVESTIGATE_MAX_TOTAL_RESULTS` and `INVESTIGATE_MAX_CHARACTERS`
([`citation-investigate.ts`](../../src/citation-investigate.ts)) — separate from the forced
search's `DIG_MAX_RESULTS`. On the gateway a press can record up to five jobs: `dig-deeper-search`,
`citation-find` when the quick check runs, `citation-paper-passages` when the paper's passages are
picked, `citation-influence` when a page of the search is about the work, and
`citation-investigate` for the streamed answer.

## Ask in chat: a conversation about one work

Since 2026-10-06 every owner row has **Ask in chat**; it sat beside Dig deeper until 2026-10-09,
and stands in its place since (plan [261009k](../plans/261009k-ask-in-chat-replaces-dig-deeper-and-a-chat-goes-back-to-its-item.md)). It
opens a fresh conversation in Chat with the work quoted (its title, then the authors and year where
the article gives them) and a question after it, and sends that as the first question: the press
is the Send since 2026-10-06 ([261006j](../plans/261006j-ask-in-chat-sends-the-question.md)).

**The question starts from the article, not the work** (since 2026-10-11, plan
[261011ab](../plans/261011ab-ask-in-chat-about-a-citation-leads-with-how-the-article-uses-it.md)):

> When we ask in chat, for example, for this citation, I think I was hoping for a bit more about how
> it relates to the article, what the article is trying to say with it, and then whether it's
> justified, as well as all of this external stuff.
>
> — Greg, 2026-10-11 (spya-xv3q97)

So the seed also quotes the sentence around each mention (`citingSentences` in
[`chat-handoff.ts`](../../src/web/chat-handoff.ts); a mention's own quote is only a locator such as
"Tulving (1983)"), and asks what point the article uses the work to make, whether the work supports
that, to say so when it cannot check the work itself, and only then for anything else worth knowing
about it (`CITED_WORK_QUESTION`). A work cited only in a footnote or the references gets the
question without sentences. Older chats keep the question they were asked. Once a chat exists,
a line in the button's place shows how many questions were asked and the chat's gist (or how the
latest answer begins, until there is one), and pressing it opens that conversation beside Sources'
Bibliography; the hover card's button reopens it too
([chat-from-a-mode.md § One chat per item](chat-from-a-mode.md#one-chat-per-item), plan
[261010s](../plans/261010s-ask-in-chat-resumes-its-thread-and-becomes-an-icon.md)). Chat's list
marks the conversation with Sources' icon and *Bibliography* under its title. A visitor has neither
the button nor the line.

It is the Glossary's button with a different origin, `{ mode: "bibliography", itemId, quote }` (`citations` until 2026-10-09, still read): the
work's id, which a re-run inherits by its key, and a snapshot of its title. Matched by the mode and
the id alone, so a reworded title keeps the line. Everything else, and Greg's words, are in
[glossary.md § Asking about an entry in chat](glossary.md#asking-about-an-entry-in-chat); the
machinery under both is
[reception.md § Check a claim in chat](reception.md#check-a-claim-in-chat). The hover card in the prose
has it too since 2026-10-09, in Dig deeper's old place (§ [Marked in the prose](#marked-in-the-prose-in-every-mode)).

## Already an article here

Asked for through the Feedback button on 2026-09-30 (SPIDERYARN-READING2-5R):

> In Citations mode, we should also do a check to see if any of the cited-items are already present
> as articles in Spideryarn (on the user's shelf or in public articles), and if so, provide a special
> link to them.

A row whose work is already an article the reader can open gets one more line under its title:
**In your library** or **On the public shelf**, a link to our page in the same tab, with the
article's title and how it matched in the tooltip. A title match also names the matched article on
the row, because the same words are not the same identity and that is the one to check.
The design and GPT Sol's review of it are
[260930b](../plans/260930b-citations-say-when-a-cited-work-is-already-in-spideryarn.md).

**Never another reader's private article, not even its existence.** The candidates are one query,
[`pg-cited-in-spideryarn.ts`](../../src/store/pg-cited-in-spideryarn.ts), whose `where` is *mine (archived
or not), or public (archived or not, since 2026-10-31)*, readable, with the owner taken from the request rather than passed in. Of
a stranger's public article it matches only what its public page already publishes — the extracted
title and byline, never the owner's rename, and the source address only as `publicSourceUrl` passes
it, never the address it was requested from.

**Matching**, strongest first ([`cited-in-spideryarn.ts`](../../src/cited-in-spideryarn.ts)): the
work's DOI or arXiv id is the one the article's address *is* (a `doi.org` or `arxiv.org` path, parsed
by host); the same id as the one **we found** for the reader's own uploaded PDF; the same request
target (`sameTarget`); or the same extracted title by the identity normaliser `keysOf` uses — four
words not contradicted by the first author, or three with the author agreeing. The reader's own copy
wins over a public one, and their live copy over an archived one.

**Since 2026-10-01** ([261001i](../plans/261001i-already-in-spideryarn-on-the-hover-card-archived-and-uploaded.md)),
three things 260930b deferred:

- **The hover card in the prose** draws the same line, from the same component.
- **The reader's own archived articles** are matched too — archived is off the shelf, but the article
  still opens for its owner by link — and the line says **In your library · archived**, so nobody
  goes looking for it on the shelf. A stranger's archived *public* article has been a candidate
  since 2026-10-31, because archiving no longer takes anything off the public side
  ([261031c](../plans/261031c-archiving-leaves-a-public-article-on-the-public-list.md)) — and it is never said to be archived: that flag is the
  reader's own only.
- **An uploaded PDF** has no address, so it could only match by title. Now the reader's own upload
  also matches by the DOI or arXiv id we found for it (`upload_source_guesses`, a `canonical` row
  only — one built from an identifier checked against the PDF, never a page that merely looked
  like it). The tooltip says it is the id *we found*, not one the article gave. Only for the
  reader's own uploads: a stranger's shared upload shows its guess in the visitor's banner
  ([261002g](../plans/261002g-a-banner-on-every-public-readable-article.md)), but it is not used
  for matching here.

It does not change *what we have read*: a copy here is not a reading of the work, so the row still
says we have not read it. It is attached in the owner's `GET /api/bibliography` only — not in
`loadBibliography`, which chat, *Look it up* and *Dig deeper* also call — and never stored.

## Chat can read it

Chat — typed, a passage question, and Live — can read the stored list through the
`article_citations` tool, to answer a question about a work the piece leans on or to aim a web search
at the right paper. It reads the list and never makes one: no list is an ordinary answer, a stale one
shows no rows, and a capped one is counted as *the stored list*, never the article's total. The
experimental switch never governed the reader's own derived data (and since 2026-10-09 it no longer
governs this mode's screen either), so the tool is not behind it. [chat-tools.md](chat-tools.md) has the tool. Each row's influence is the effective one
(§ [A row](#a-row)): where *Dig deeper* found one on the web, the row gives that number and says it
is *an AI estimate from the web, from a page on* that host, and our words outside the fence say
what that means. The page's words and its address are not in the row. `loadBibliography` attaches the
owner's kept answers, so the tool needed no wider read. Crossref counts appear outside the article's
fence as *Row 2: cited 357 times (Crossref’s count, read 2026-10-04)*, built by code from the number
and the day `readCitationRegistry` let through. The displayed row number ties each count to its
work inside the fence, after filtering and caps; our words also say what the count leaves out.
A row with a note from its abstract (§ [A note from the abstract](#a-note-from-the-abstract)) carries
it inside the fence as *abstract note (AI, from the abstract at Crossref, read 2026-10-18): …*, cut at
about 300 characters, and when any row shown has one, our sentence outside the fence says what a
note is and is not, and that a row without one says nothing about the work.

## Making it again

From the Metadata page: *AI processing* has a Bibliography row (Citations until 2026-10-09), and it
is the usual place to redo a list the article still matches — the panel says nothing when its list
was made by an older prompt
([260929c](../plans/260929c-no-notice-when-a-mode-was-made-by-an-older-prompt.md)). When the
article has changed under the list, the banner that says so has *Find them again*, which is held
from the press until the new list has been read
([reader-profile.md § Regenerate waits for its own result](reader-profile.md#regenerate-waits-for-its-own-result)).
After a refused start, the panel's foot also offers *Find them again* on a current list, held in
the same way.
A press is one
model call (Haiku, a few cents) and no web search (that is *Look it up*, per row); the list is replaced only if the run
succeeds, and a work found again keeps its id, so a link *Look it up* stored stays with it. The
Metadata row is drawn independently of the experimental switch; Sources itself is outside it.
Why it is safe to offer is in [`src/rerun-steps.ts`](../../src/rerun-steps.ts).

**The notes from abstracts have a Metadata row of their own**, *Notes on cited works*. A list made
again queues them by itself; an unforced run keeps every note whose row is unchanged and asks only
for the rest, and a forced one asks for every work again (about a cent). Without a list it fails
rather than making one. `POST /api/jobs { slug, steps: ["citation-blurbs"] }` runs it alone.

## Who sees it

Making the list, and *Look it up*, are owner-only. It was behind the
[experimental switch](experimental-features.md) until 2026-10-09, when it came out as Sources'
Bibliography; the list is now made on every import (plan 261009l § On import). **Since 2026-09-29 a visitor to a public article
sees a stored list** in the band, from the page's own payload: each work's address re-judged by
`publicCitationUrl` (a refused one takes the link off the row, not the row), its dedupe `key` left
behind, and the owner's *Look it up* results kept private (SPIDERYARN-READING2-56,
[260929c](../plans/260929c-a-visitor-sees-every-stored-mode-on-a-public-article.md)).

**A visitor sees the notes from abstracts too** (since 2026-10-18): they are written from public
abstracts, never from anything the owner did. The public read selects the column itself rather
than going through the owner's `loadBibliography`, and `publicCitedWork` in
[`src/public/dto.ts`](../../src/public/dto.ts) attaches each note through the same `shownBlurb`
guard, rebuilt field by field: no hash, model or versions cross, `workId` is parsed again, and the
link is built from it by code. A visitor's card does not mention asking in chat.

**A web note is the owner's only** (plan 261018o): the press was theirs and the page a stranger's,
so the public DTO never carries `webNote` (tests/public-dto.test.ts), and chat does not read it in
v1.

## Deferred

**The web note's open edges** (plan 261018o stage 2): showing it to a visitor; giving it to chat's
`article_citations`; accepting a publisher's or repository's page as `own` by a list of hosts the
registry gives for the DOI (Crossref's `link`, a resolver redirect), so that such a page could
drop the *may not be the work's own page* label on evidence code holds. Drawing it in
Marginalia's opened *Cites* line (its hover card already does). Loosening to pages that look like
the work's own was built on 2026-10-25 (above).

**Not deferred, but next door:** the article's hyperlinks that are not works have their own list,
[Sources › Links](sources.md#links), whose row says *In Bibliography* when its address is a work's
here. Folding them into this list was the other option, and was passed over there. And the works
this list does *not* hold, papers close to the piece from OpenAlex, are
[Sources › Not cited](sources.md#not-cited), which reads this list as it stands to take out what the
piece cites.

Selecting a work to mark every passage that cites it (`?cite=`), and with it an *In Bibliography* foot
button on the hover card that starts nothing; marking every occurrence of a
mention in its block rather than only an unambiguous one; joining the citation section to the *link*
and *note* cards, so a work cited by a hyperlink or a footnote marker gets it too; *Find more* past
the cap; a citation count for a row Crossref does not hold (DataCite's `citationCount`, which would cover arXiv preprints and is thinly populated, and OpenAlex's `cited_by_count`, which is up to 80 more requests a list), a *most cited* order, feeding the count to *Dig deeper*'s influence call, and refreshing a count on read ([261005i](../plans/261005i-citations-show-crossref-citation-count-with-source-and-date-read.md) § Passed over); searching every unlinked row at once; marks in the prose for a visitor; *Dig deeper* on every row at once; placing a cited work in the debate's threads (option C2 of [261004b § Part 2](../plans/261004b-citation-hover-card-offers-dig-deeper.md); folding Citations into Debate as a sub-mode was built on 2026-10-09 as [Sources](sources.md)); an HTML page as the paper's full text; quoting the paper inside the streamed answer; *In your library* for a visitor, or used as the text *Look it up* reads; a stranger's public upload matched by our guess at its DOI; an author–year PDF bibliography's entries; a PDF list's entry for a visitor; OpenAlex (needs an account). Each is in one of the plans' lists of what is deliberately not built, with the reason.

## The code

[`src/bibliography.ts`](../../src/bibliography.ts) (the stage) ·
[`citation-reference-list.ts`](../../src/citation-reference-list.ts) (a PDF's numbered list) ·
[`citation-author-year.ts`](../../src/citation-author-year.ts) (author–year citations read by code; § Rows from the text) ·
[`useBibliography.ts`](../../src/web/useBibliography.ts) (`useBibliographyRead` is the half `OwnedReader`
mounts) ·
[`BibliographyPanel.tsx`](../../src/web/BibliographyPanel.tsx) ·
[`CitationInvestigation.tsx`](../../src/web/CitationInvestigation.tsx) (a kept Dig deeper answer on its row) ·
[`citation-influence.ts`](../../src/citation-influence.ts) (Dig deeper's influence call and what
code keeps of it) ·
[`citation-effective-influence.ts`](../../src/citation-effective-influence.ts) (the one read path) ·
the notes from abstracts: [`citation-evidence.ts`](../../src/citation-evidence.ts) (which abstract,
and whether it is the work's), [`citation-blurbs.ts`](../../src/citation-blurbs.ts) (the step),
[`citation-blurbs-identity.ts`](../../src/citation-blurbs-identity.ts) (the fingerprint and the
read guard, `shownBlurb`), [`citation-blurb-words.ts`](../../src/citation-blurb-words.ts) (what the
band, the card and chat say) ·
the note from one web search: [`citation-web-note.ts`](../../src/citation-web-note.ts) (the press),
[`citation-web-note-shown.ts`](../../src/citation-web-note-shown.ts) (the read guard, `shownWebNote`),
[`pg-citation-web-notes.ts`](../../src/store/pg-citation-web-notes.ts) (the store) ·
[`cited-in-spideryarn.ts`](../../src/cited-in-spideryarn.ts) and
[`pg-cited-in-spideryarn.ts`](../../src/store/pg-cited-in-spideryarn.ts) (already an article here) ·
[`SourcesMode.tsx`](../../src/web/modes/sources/SourcesMode.tsx) (the band, since 2026-10-09; it was `CitationsMode.tsx`) ·
[`bibliography.css`](../../src/web/styles/bibliography.css) ·
[`annotate.ts`](../../src/web/annotate.ts) § `citeMarks` (the prose marks) ·
[`ProseHoverCard.tsx`](../../src/web/ProseHoverCard.tsx) § `CiteCard` (the card).

The tests are the `tests/citation*.test.ts(x)` and `tests/bibliography*.test.ts(x)` files, one per
piece above (for instance [`bibliography.test.ts`](../../tests/bibliography.test.ts),
[`citation-marks.test.ts`](../../tests/citation-marks.test.ts),
[`bibliography-panel.test.tsx`](../../tests/bibliography-panel.test.tsx)). The probe behind the
influence numbers is [`evals/bibliography-influence-dig.ts`](../../evals/bibliography-influence-dig.ts).

---

Up: [reading-view-overview.md](reading-view-overview.md)
