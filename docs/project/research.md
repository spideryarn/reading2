# Research docs

`docs/research/` holds **the working behind a decision**: the options weighed, the sources, the dead
ends. A plan says what we're doing; a research doc says what else we could have done and why not, so
that reopening the question later costs an hour rather than a week.

It is for **external** work: web or literature deep dives, library or vendor selection,
best-practice surveys. Internal work — evals, model comparisons, spikes against our own code or data
— goes in `docs/investigations/` ([investigations.md](investigations.md)).

For mixed work, use the folder that holds most of its substance.

**How to write one is [write-deep-dive-as-doc.md](../reusable/write-deep-dive-as-doc.md)**, and
[third-party-library-selection.md](../reusable/third-party-library-selection.md) when the question is
which dependency to take.

## Naming

The same convention as a planning doc — `yyMMdd<letter>-kebab-description.md`, from
`npx tsx scripts/plan-name.ts --dir=research "<topic>"`.
[write-planning-doc.md § File naming conventions](../reusable/write-planning-doc.md#file-naming-conventions).

## A few principles

- **Every fact carries its source and its date.** A research doc ages faster than anything else here,
  and the reader six weeks later needs to know whether to believe it. Record the URL, when you
  fetched it, and how confident you were — [why](../investigations/260903b-facts-that-were-wrong.md).
- **A number is a dated example, not a fact.** Record the command and the scope that produced it, so
  the next reader can re-run it instead of trusting it.
- **Write down the dead ends.** The option you rejected in ten minutes is the one somebody will
  otherwise spend a day rediscovering. That is most of the value of the directory.
- **It is not where the decision lives.** When the research settles something, the decision goes in
  the plan and then in the `docs/project/` doc that owns it; the research doc keeps the working.

## See also

- [reading-research-overview.md](reading-research-overview.md) — the library of evidence on reading
  and learning deeply (2026-10-10): twenty-one topic files and a digest of what they say about each
  mode. Research on how people read goes there, not only here.

- [261030a-sources-digest-how-others-show-a-papers-citations.md](../research/261030a-sources-digest-how-others-show-a-papers-citations.md)
  — for the Sources digest: how scite, Semantic Reader, Scholar QA and others show a paper's
  citations, how often citations fail, and what planner–readers–writer pipelines learned

- [261024a-situating-a-paper-in-the-literature-how-researchers-read-and-check.md](../research/261024a-situating-a-paper-in-the-literature-how-researchers-read-and-check.md)
  — how researchers situate a paper, how often citations fail their claims, what changes the
  picture after publication, and what CiteSee and CiteRead learned about notes in the reading view

- [261021a-table-library-for-sortable-hideable-columns.md](../research/261021a-table-library-for-sortable-hideable-columns.md)
  — TanStack Table stays the table library (headless, behind `DataTable`); stay on v8 for now, and what
  a v9 move would cost

- [261005e-where-a-reader-s-paper-link-points-the-other-sources-measured-and-ranked.md](../research/261005e-where-a-reader-s-paper-link-points-the-other-sources-measured-and-ranked.md)
  — 45 places a reader's paper link points, what each imports as today through our own fetcher,
  which refuse us, and the ranking of which are worth an import rule

- [261005b-link-previews-and-seo-for-republished-articles.md](../research/261005b-link-previews-and-seo-for-republished-articles.md)
  — which tags each platform reads for a link preview, why `og:url` is ours while the canonical is
  the original's, and why Google asks a republisher for `noindex`
- [261005a-reading-time-estimates-and-text-difficulty.md](../research/261005a-reading-time-estimates-and-text-difficulty.md)
  — reading rates, the word-length equation, what readability formulas and model ratings can and
  cannot see, for the "~N min" estimate

- [261002c-recall-and-tutorial-pedagogy-for-remember-mode.md](../research/261002c-recall-and-tutorial-pedagogy-for-remember-mode.md)
  — retrieval practice, hint ladders, Socratic questions and one-to-one tutoring, for Remember's
  Recall and Tutorial prompts

- [plans.md](plans.md) · [postmortems.md](postmortems.md) · [tutorials.md](tutorials.md)
- [open-questions.md](open-questions.md) — the calls nobody has made yet. A research doc is often
  what turns one of those into an answer.
- [260910a-reader-study-protocol-do-the-reading-tools-help-understanding.md](../investigations/260910a-reader-study-protocol-do-the-reading-tools-help-understanding.md)
  — the reader study Greg can run to answer [Q6](open-questions.md#q6), *how do we know it's
  working?* Written 2026-09-10, not yet run.

---

Up: [product-vision.md](product-vision.md)
