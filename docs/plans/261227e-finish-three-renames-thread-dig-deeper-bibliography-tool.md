# Finish three renames: tweets → thread, Bibliography's old Dig deeper, and `article_citations`

Answers [q-vs5rct](../user-feedback/questions/q-vs5rct.md), and picks up F3, F5 and F6 of
[261027g](261027g-partial-renames-swept-and-the-rename-policy.md). Session `finish-renames`, 2026-12-27.

> If these are renames that we have already agreed to and have already more or less enacted, then yes, we would want to clean up/finish things off so that there aren't vestigial confusing things that need renaming.
>
> — Greg, 2026-12-27 (`spya-vr37uc`)

The Overseer reads that as 1A, 2A (or 2B if something still shows the old answers) and 3A. The Sources
contract ([261227b](261227b-finish-the-sources-rename-drop-the-old-columns.md)) is on `origin/dev`
(b50904deb), so the schema is free. The rule is
[rename-or-move.md](../reusable/rename-or-move.md): finished when a grep finds the old name only in
dated records, ordinary English, or a marked alias.

## What production holds (read-only, 2026-12-27)

| | |
|---|---|
| `article_revisions.tweets` not null | 346 revisions, 46 articles; every one an object whose `tweets` key is an array |
| `revision_step_runs` for `tweets` | 346, all `done` |
| `jobs` naming `tweets` in `steps`/`reset`/`paid_step_begun` | 7 |
| `import_records`, `stale_notice_dismissals` naming it | 0 |
| `citation_investigations` | **4 rows, 3 articles, one owner: Greg.** 1 at prompt version `/6`, 1 at `/7`, 2 at `/8` (the current one) |
| of those 4, **drawn today** | **0** |
| `rate_limit_events` in bucket `citation-investigate` | 2 |

"Drawn" was computed with the app's own functions (`investigateContextHash`, `attachInvestigations`)
over the production rows. `/6` and `/7` cannot attach at all. The two `/8` answers are of 4 and 5
October; the lists and blocks they were made from have not changed since, but the owner's profile,
which is in the fingerprint, was edited on 6 November. No press exists to make a new one.

## Part 3: `article_citations` → `article_bibliography`, and two dictation words

- The tool's name everywhere: definition, `GUIDE_TOOL_NAMES`, `runTool`, `describeCall`, the log lines,
  `read_cited_work`'s wording, `converse.ts`' prompt line, `ToolIcon`, tests, docs.
- One alias table, `RETIRED_TOOLS` with `currentToolName`, where the client can import it, read in the
  three places an old name can still arrive: a stored tool run being drawn (`ToolIcon`), a call from a
  live voice session opened before the deploy (`LIVE_SERVER_TOOLS`, `runTool`), and `describeCall`. Stored
  rows are not rewritten.
- The words a reader sees ("read this article's citations") stay: they are stored labels, and "citations"
  is English there.
- `SITE_TERMS` loses `granularity zoom` and `gist column`. Tests and the eval probes that copy the list follow.

## Part 2: Bibliography's old Dig deeper is removed (2A), and its table is not dropped

**Which of the two, and why.** The code would still draw a stored answer whose fingerprint matched, but
no stored answer in production matches, so nothing shows them. Remove. The four rows stay exactly as
they are; the Overseer settles the table separately (§ For the Overseer).

Goes:

- `POST /api/bibliography/:slug/:id/investigate`, `streamCitationInvestigation`, `makeInvestigateCitation`
  and its wiring; `src/citation-influence.ts`, `src/citation-paper-passages.ts`,
  `src/investigate-quote-guard.ts`; the *Look it up* **call** (`runCitationLookup`), whose only caller was
  this press; the AI jobs `citation-investigate`, `citation-influence`, `citation-paper-passages` and their
  env var; the `INVESTIGATE_RATE_POLICY` bucket in TypeScript; the refusal sentences kept for old tabs.
- The client half nothing calls: `useBibliography`'s `investigate` and its state, and
  `CitationInvestigation.tsx`, `CitedWork.investigation`, `attachInvestigations`, and the influence taken
  from a kept answer (`effectiveInfluence` then only reads the list's own number, so it goes or shrinks).
- Its tests, probes and the eval arms that send its prompt.

Stays:

- **`citation_finds` and its read side** (a found link or a quick check already on a row is still shown),
  and `findWorkPage`, which `source-guess-run.ts` uses.
- **`readCitedPaper`, `investigateContext`, `matchedPageOf`**: chat's `read_cited_work` uses them. They
  move to files named for that job, and lose the word `investigate`.
- **The table `citation_investigations`**, its schema declaration, its place in the article export, the
  bundle, the article transfer and the admin count, because the rows are a reader's. Its row codec
  shrinks to what the export needs. The schema comment says it is kept only until the Overseer settles
  it, naming this plan.
- The ledger: `ai_calls` keeps the old job names for ever, so `cost-categories.ts` still files them, under a
  key type that is the current jobs plus the named retired ones (plan review F4).
- `citation-find.ts`' shared constants and `SPIDERYARN_CITATION_FIND_MODEL`.
- `src/dig-deeper.ts` (glossary and comments): a different server half, not in the question.

**No migration in this part.** Narrowing the rate-bucket CHECK would be one, so it goes with the table's.

## Part 1: tweets → thread

### The names

"Thread" already means a chat conversation in the code (`loadThread`, `ThreadRef`, `thread-source.ts`,
`chat_threads`). So the stored and address word is `thread`, as Greg asked, and code says
**`ArticleThread`**, so one grep finds each.

| Thing | Today | After |
|---|---|---|
| step and AI job | `tweets` | `thread` |
| column | `article_revisions.tweets` | `article_revisions.thread` |
| the posts inside the stored artefact | key `tweets` | key `posts` |
| route | `GET /api/tweets/:slug` | `GET /api/thread/:slug` |
| server file, types | `src/tweets.ts`, `TweetThread`, `Tweet`, `generateTweets`, `loadTweets`, `TWEETS_*` | `src/article-thread.ts`, `ArticleThread`, `ThreadPost`, `generateArticleThread`, `loadArticleThread`, `ARTICLE_THREAD_*` |
| client | `Tweets.tsx`, `TweetsMode.tsx`, `useTweets.ts` | `ArticleThreadPanel.tsx`, `ArticleThreadMode.tsx`, `useArticleThread.ts` |
| CSS | `.tweets*`, `.mode-band.tweets` | `.article-thread*`, `.mode-band.article-thread` |
| public payload | `tweets: { tweets }` | `thread: { posts }` |
| export file | `tweets.json` | `thread.json` |
| doc | `docs/project/tweets.md` | `docs/project/thread.md` |

Kept on purpose, each with a comment naming this plan: the prompt version tags `tweets/N` (changing one
marks every stored thread outdated) and any `tweets` literal inside a hash; the old addresses
`/read/<slug>/tweets` and `?mode=tweets`; the typed aliases (`tweets`, `twitter`, …) in the command
bar; `RETIRED_STEPS.tweets` for the ledger, queued jobs and a stale tab's job request. The prompt's
own words do not change, and neither does the JSON schema the model answers in, **unless** it already
says `tweets`, in which case the key is mapped on the way in and the prompt bytes stay.

**In the browser's own store** (plan review F3): a saved shelf holding `has.tweets` is read as `has.thread`
where saved shelves are read. An article's saved offline copy of its thread, keyed on the old address, is
lost until it is next opened online, as in 261009w.

**Accepted:** a tab open across the deploy gets a 404 in the Thread view until it reloads. Greg was told
that in the question.

### The database: expand now, contract later

As [261009w](261009w-peer-review-becomes-sources-all-the-way-down.md) § The database, because
`npm run deploy` migrates before the new code is live. One additive migration:

1. `ADD COLUMN thread jsonb`, filled from `tweets` with the key renamed; a `BEFORE INSERT OR UPDATE`
   trigger keeps the pair equal **through that key rename**, in both directions, null included. If both
   change in one statement the new column wins.
2. `revision_step_runs`: CHECK admits both words, rows copied under `thread`, and the mirror trigger
   (as 261009w's, one pair) keeps the two spellings of a run equal, so neither version starts a
   duplicate paid run.
3. `stale_notice_dismissals`: CHECK admits both, and `RETIRED_STALE_NOTICE_MODES` gains `tweets: "thread"`:
   the old code can still write a dismissal in the window, and it must be honoured (plan review F2). The
   contract rewrites any such row before narrowing.
4. `jobs` rows are not rewritten: read through `RETIRED_STEPS`. **`workKeyFor` goes on hashing the step as
   `tweets`**, or an active job queued by the old code and the same request to the new code get different
   keys and a forced thread is bought twice (plan review F1).
5. A postcondition that raises if any pair differs or any run lacks its twin.

`legacyTweets` stays declared in `schema.ts`, listed in `LEGACY_REVISION_COLUMNS`, policy `mirror`.

**The contract is not in this work.** It can only ship after this has been deployed. It drops the old
column, triggers and old-named runs and narrows the two CHECKs, and is handed to the Overseer.

**Simpler option passed over:** rename the column in place. Shorter, no second migration, but the code
running in production selects `tweets` by name, so every article read would fail between the migration
and the new build.

### Tests

- A migration test that puts the private database back to before the expand, seeds old-shape rows, runs
  the migration's own SQL, then writes as old code and as new code and reads both ways.
- The existing suites, renamed. The old addresses' tests stay as they are and must stay green.
- A stored old work key equals the new request's, forced included; a dismissal written as `tweets` is
  honoured; a shelf saved in the browser before the rename still opens.
- `RETIRED_STEPS`: a queued `tweets` job runs as `thread`.

## The follow-ups from 261027g

- **F3** `OutlinePanel.tsx`, `outline.ts`, `styles/outline-mode.css`, `.outln-*`, `data-outline-rung` →
  `StructureListPanel.tsx`, `structure-list.ts`, `styles/structure-list.css`, `.strl-*`,
  `data-list-rung`. No stored value.
- **F5** Lowercase "a debate" for the stored artefact, in comments and test titles, says Reception.
- **F6** `glossary-card.png` re-shot, by a Sonnet subagent.

## Stages, each landed on `dev` by itself

1. Part 3. 2. Part 2. 3. Part 1 with its migration. 4. The follow-ups.

Each: tests seen to fail first where behaviour changes, typecheck, the touched suites, GPT Sol's code
review, push. A final grep per old name, every hit read. Browser check of the Thread view, Bibliography
and Structure's list, owner and visitor.

## For the Overseer

- **`citation_investigations`** (4 rows, all Greg's). To export: one JSON file per row from a read-only
  select, or the article export, which already carries them. Then a migration drops the table, deletes the
  bucket's old rate rows and narrows that CHECK.
- **The Thread contract**, after this has been deployed.

## Log

- **Plan review, GPT Sol** ([answer](261227e-plan-review-sol.md)): *do not build until F1 and F2 are
  addressed*. F1, F2 and F4 taken, F3 taken for the shelf and declined for the offline copy. It would keep
  the inner key `tweets` as an alias, as a non-blocking preference. Kept as `posts`: the translation is one
  expression in a trigger the contract deletes, and the alternative leaves `thread.tweets` in the code for good.
- **Part 3 built and reviewed** ([answer](261227e-part-3-code-review-sol.md)): *land after fixes*. The alias
  was read only at the routes; `scripts/live-spike.ts` calls the dispatcher directly, so `runTool` and
  `describeCall` read it too. Its postmortem was dropped: nothing had shipped.
- **Part 3 landed** on `dev`.
- **The follow-ups built.** F3: also `outlineProjection` → `structureListProjection`. `OutlineEntry`,
  `renderOutline` and Skim's `outline` stay: they mean an article's outline, not the old mode. One line a
  reader could see still named the old mode ("the top rung of Outline", in the sharing list) and now says
  "in Structure's list". F5: about 230 replacements; what is left is history, aliases, version tags, the
  prompt's fence and ordinary English. F6: re-shot, with its alt text and the Help corpus.
- **Follow-ups reviewed** ([answer](261227e-follow-ups-code-review-sol.md)): *land after fixes*, all wording. No class or attribute was renamed on one side only.
- **Part 2 built** (removed, 2A). Two of this plan's facts were wrong: chat never used `readCitedPaper`, so it
  went, and the exports read the table directly, so the row codec went whole. The survivors are
  `cited-work-context.ts` and `cited-work-influence.ts`. `citation_finds` now has no writer in the app; its kept
  quick checks are still shown.
- **Part 2 reviewed** ([answer](261227e-part-2-code-review-sol.md), [audit](261227e-part-2-independent-review.md)):
  *land after fixes*. The `citation_finds` writer, which only tests called, went too. A transfer clears
  `citation_investigations` rather than moving it, as it does all reader state; the docs had said the opposite.
- **Part 1 built.** The expand migration is `20261227124947_thread_expand.sql`; its contract is described in its
  header and is not written. A few suites use the shared local database, so they need it applied there. Links in 23
  dated records were repointed, because `doc-links.test.ts` checks them; their prose was left.
- **Part 1 rehearsed** on a full copy of the local database (1,888 revisions, 471 threads, 472 runs): the real
  migrator applied it in 3.5 seconds, every thread kept its number of posts, and checksums of every revision,
  other run and job are unchanged. **The deploy window**: production's source (86c7fb677) with the two pending
  migrations, on 14 database suites. Two failures are this migration's, both a test noticing the mirror (the
  extra column, the twin run). The others are the Sources contract's, already explained in plan 261227b.
- **Part 1 reviewed** ([answer](261227e-part-1-code-review-sol.md), [evidence](261227e-part-1-independent-review.md)):
  *do not land*, on F1 alone. F2 and F3 were fixed. **F1 is declined, knowingly.** Between the migration and the new
  build, if a Thread and another mode of the same article are written at once and the Thread finishes first, the old
  code refuses the other's result and the reader has to retry. Nothing stored is lost. The remedy was a one-line alias
  in its own deploy first. For a window of minutes and a step production had queued seven times, that is not worth a
  second deploy; `20261010030345_bibliography_expand.sql` had the same gap.
- **Browser check** of all three parts, on a migrated copy: Thread (owner, visitor, both old addresses), the shelf,
  Bibliography, Structure's two faces and Chat, at 1440 and 390. All passed; no request for an old path.
- **The full suite**: 40,991 passed. The one failure, `admin-store`, reads the shared local database, and passed once
  the migration was applied there (2026-12-27). **Production is not migrated**: the deploy does that.
- **Finished in [261228a](261228a-drop-the-old-thread-column-and-the-old-dig-deeper-table.md):** the thread contract
  migration, and `citation_investigations` (§ Part 2), which is dropped.
