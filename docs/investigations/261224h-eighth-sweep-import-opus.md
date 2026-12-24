# Eighth sweep: the import path, read by Opus

Up: [Investigations](../project/investigations.md). Part of the [eighth sweep](../plans/261224h-eighth-codebase-sweep-umbrella.md). The reader's report as it came back; checked claims are in the plan.

**Overall: the shape is sound. The weak spot is `src/jats.ts`**, the newest reader. It was built and measured on six papers, and it has four small live defects on ordinary open-access papers. One of them hits every paper.

I changed no repo file and touched no database. Scratch scripts are in `/tmp/claude-1000/s/725258954895/scratchpad/opus-import/`.

**The live sample.** I fetched 27 open-access papers from Europe PMC's public API: BMC Med, Nat Commun, PLoS Med, eLife and BMJ Open, for 2018, 2023 and 2025. I ran each through `jatsToHtml` then `runExtract` (`g.mts`). The papers are in `live/`. This is a convenience sample, not production frequency.

## Findings

### IMP-1: every Europe PMC paper's blurb is its author list
Tier 0, ease 5, value 4. **Reproduced: 27 of 27 live papers, and all 4 repo fixtures I ran.**

- **Where:** `src/jats.ts` § `jatsToHtml`, `const byline = make(ctx, "p")`. The head carries no description.
- **What happens:** Readability finds no description, so it takes the first `<p>`, which is the byline we wrote. `meta.excerpt` becomes "Joel Pearson, Thomas Naselaris, Emily A. Holmes…".
- **Who sees it:** `src/library-scalars.ts` falls back to the excerpt when the tree root has no gist or summary, and labels it the author's voice. That feeds the shelf card and the public description. Once a root gist exists it is hidden there, but the stored excerpt stays wrong.
- **Fix:** write `<meta name="description">` from the first shown abstract, cut to a sentence or two. I checked that adding that tag makes `meta.excerpt` take its content.
- **Who might be hurt:** nobody that I found. Papers already stored keep the old value until they are re-extracted.

### IMP-2: registry numbers glued to the front of affiliations
Tier 0, ease 5, value 4. **Reproduced: 7 of 27 live papers.**

- **Where:** `src/jats.ts` § `affText`. It removes `label` and takes `textContent` of the rest.
- **What happens:** JATS puts `<institution-id>` (ROR, GRID, ISNI) inside `<institution-wrap>`. A real stored affiliation reads `https://ror.org/01jmxt844Department of Anatomy, University of Otago Dunedin New Zealand`. The masthead and Metadata page show these. The page then declares affiliations, so the front-matter model call that might have done better is skipped.
- **Why the tests miss it:** none of the six fixtures contains an `institution-id`.
- **Fix:** also remove every descendant `institution-id` in `affText`.
- **Same function family, synthetic input only:** `authorsOf` uses `textOf(collab)`. A `<collab>` holding a nested `contrib-group` gives the author name `The Big ConsortiumJonesBobLeeCy`. None of the 27 papers had that shape. Fix it in the same edit by ignoring a nested `contrib-group`.

### IMP-3: separate footnotes and reference ids run together
Tier 0, ease 4, value 3. **Reproduced.** Both are cases of missing separators in `src/jats.ts`.

- **a. Table footnotes.** 6 of 27 live papers, plus fixture PMC7357184, have a table foot with more than one `<fn>`.
  - `fn` is not in `BLOCKS`, so `renderFlow` treats each one as inline and joins them into a single `<p>`.
  - From the fixture: `CI = confidence interval.aSerbia and Montenegro separated in 2006`.
  - Fix: render each `fn` in `table-wrap-foot` as its own paragraph, with a space after its label.
  - Do not simply add `fn` to `BLOCKS`. That would also split a paragraph around an inline footnote. On a synthetic page, inline footnotes currently merge into the sentence (`an inline noteI am a footnote. and goes on`). I did not count how often real papers do that.
- **b. Reference ids.** 4 of 27 live papers.
  - Adjacent `pub-id`s have no space between them, so a DOI is followed directly by the PubMed id: `</a>23746901PMC7159289`.
  - The link's `href` is right; the visible text is not. Anything that reads a DOI from that text would get a wrong one. I did not trace whether Bibliography does.
  - Fix: in `renderInline`'s `pub-id` case, drop `pmid` and `pmcid`, or put a space before them. Dropping loses a printed id, so the space is safer.

### IMP-4: a page's declared date is barely checked, while the weaker sources are
Tier 0, ease 4, value 3. **Behaviour reproduced; how often real pages do this is a hypothesis.**

- **Where:** `src/extract.ts` § `publicationDate`. It checks only that the day exists.
- **What happens:** `article:published_time` of `0001-01-01T00:00:00Z` is accepted, and so are `1970-01-01…` and `2999-01-01`. The first is Go's zero date, which I expect from some Hugo themes but did not look for on live sites. My test page also printed "November 2, 2025" under its title and carried the date in its address. Both were ignored, because the bad date won.
- **It also blocks the registry.** `src/article-registry.ts` fills a day only when `publishedAt === undefined`, and `withAddressDay` behaves the same way (I ran that one).
- **Siblings that already guard:** `src/page-date.ts` refuses before 1990 and after the fetch. `realIsoDay` in `src/bibliographic.ts` accepts only 1500 to 2100. `src/situate.ts` § `pieceFacts` accepts 1500 to this year. Timeline's `dayFrame` returns null for year 1.
- **Fix:** have `publicationDate` call `realIsoDay(day)`, which replaces its hand-written round-trip check, and refuse a day after the fetch using `page-date.ts`'s latest-local-day rule.
- **Do not reuse the 1990 floor.** Newspaper archives legitimately declare older dates. That leaves 1970-01-01 accepted; refusing exactly that instant is a separate small choice.
- **Who might be hurt:** an embargoed page dated in the future loses its date.

### IMP-5: deeply nested HTML has no bound, and JATS does
Tier 1, ease 3, value 2. **Reproduced on synthetic pages; real-world frequency unknown.**

| Shape | Size | Result |
|---|---|---|
| nested `<div>` | 500 | 0.9 s |
| nested `<div>` | 1,500 | 6.8 s |
| nested `<div>` | 3,000 | 27 s |
| nested `<div>` | 6,000 | `RangeError: Maximum call stack size exceeded` after 17 s |
| unclosed `<font>`, old-page style | 200 | 4 s |
| unclosed `<font>`, old-page style | 400 | 11 s |
| unclosed `<font>`, old-page style | 800 | did not finish in 40 s |

The `<div>` rows ran in one process. Each `<font>` row was a fresh process, and its time includes loading jsdom (about 2 s). Other work was running on the box.

- **Where the time goes:** mostly Readability itself. `_setNodeTag` took 5.1 of about 10 s on the font page, and `_cleanConditionally` 3.8 s on the div page. Our own share is `readOpening` in `src/front-matter-authors.ts`, 0.9 s on the font page, from calling `closest` for every text node.
- **Why it matters:** the work is synchronous, so it holds the server process for that long.
- **The sibling:** `refuseOversizedTree` in `src/jats.ts` stops at depth 512 before converting.
- **Fix:** I have no proven one. Refusing past a depth is simple but turns away pages that import slowly today. Measure the depth of real stored pages first. I would log this rather than build it now.

### IMP-6: small dead or false things
Tier 1, ease 5, value 1. **Proved from the code.**

- `src/jats.ts` writes `citation_publication_date`, and nothing in `src/` reads it (`grep -rn "citation_publication_date\|citation_date" src` finds only the writer). So a paper whose JATS gives only a year loses that year unless the registry agrees on the paper. Either delete the line, or carry the year into `publishedYear`.
- `src/ai-call.ts` still says "`debate`'s route exactly" and "`debate`'s policy", after that job was renamed `reception`.
- `src/extract.ts`: the doc comments for `ReadabilityRefused` and `runExtract` have drifted. They now sit above the `ChallengePage` re-export and `MIGHT_HOLD_MATHS`, so an editor shows the wrong text for both.

**Suggested cluster:** IMP-1, 2, 3 and the JATS half of 6 are one job in `src/jats.ts`. Add one fixture with `institution-id`, several table footnotes and adjacent `pub-id`s (PMC12752180 has the first and third). IMP-4 is separate, in `src/extract.ts`.

## Is the shape sound?

Yes.

- **One path:** a web page, a multi-page piece and a JATS paper all meet at `readArticle`, with one order of DOM preparation and one place for refusals. JATS becomes HTML in stage 1, so it inherits the bot check, the length floor and the sanitiser.
- **Two mechanisms for one job:** I found none worth merging. The matter and front-matter-authors parsers look alike, but a shared model-answer reader is already rejected in the plan.
- **The recurring fault is the one the plan names:** a newer sibling lacks what an older one learned.

## Quadratic work

I found none beyond the plan's two and IMP-5. I timed nine page shapes at 400, 800 and 1,600 units: paragraphs, sections, footnotes, tables, code, callouts, figures, link lists and definition lists. All grew roughly in line with size. The slowest was tables, 9.2 s at 1,600.

## What I read

- **In full:** `extract.ts`, `read-article.ts`, `read-parts.ts`, `page-date.ts`, `front-matter-authors.ts`, `jats.ts`, `matter.ts`.
- **Changed parts only:** `latexml.ts`, `fetch.ts`, `assets.ts`, `collect-assets.ts`, `messages-stream.ts`, `pdf-read.ts`, `ai-call.ts`.
- **Not read:** `models.ts`, and the unchanged parts of the files above.
- **Not done:** no vitest run, no browser, no paid call, and no real multi-page article through `readParts`.

**Looked sound:**
- `finish_reason === "stop"` is required in all five import-time model readers I checked: authors, matter, opening title, multi-page and title tidy.
- Silent consoles in `read-article`, `read-parts`, `saved-from`, `backfill-registry-facts` and the JATS parser.
- The Europe PMC and Semantic Scholar doors in `fetch.ts`.
- Anchor renaming in `read-parts.ts`.
- The no-second-purchase rule for web searches in `ai-call.ts`.