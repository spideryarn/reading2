# Eighth sweep: history, schema and leftovers, read by Opus

Up: [Investigations](../project/investigations.md). Part of the [eighth sweep](../plans/261224h-eighth-codebase-sweep-umbrella.md). The reader's report as it came back; checked claims are in the plan.

**Lens: what the codebase already says about itself (since 2026-10-08).** I changed no file in the repo. All database access was read-only SQL on local Supabase. Two slips are under Coverage.

Evidence words: **opened** = I read the code. **grep** = searched only. Nothing was reproduced by running it.

## Findings

### L1. The Sources-rename contract is written but uncommitted, in a worktree on this box
Tier 1, ease 3, value 5.
- **What is stranded:** `/var/tmp/spideryarn-worktrees/qi-mzfxw3q2-sources-contract-b` (branch `worktree-qi-mzfxw3q2-sources-contract-b`) holds Stage 2 of `docs/plans/261011ae-sources-rename-contract.md`.
  - Tracked changes: 37 files, +246 −1,503.
  - Untracked: the migration `20261011194220_sources_contract.sql`, its snapshot, `tests/sources-contract-migration.test.ts` and a Sol plan review.
  - The branch has no commit that HEAD lacks, so nothing else holds this work. **Do not let a worktree sweep remove it.**
- **What stays on dev meanwhile**, each marked "for one deploy" (opened, or grep with the quoted line):
  - Old routes: the comments at `src/routes.ts` 10474, 12997, 13050, 13421, 13580 and 13637 (`/api/citations`, `/api/debate`, `/api/debate-claims`).
  - `src/public/dto.ts:1474` "Under both keys, the same object, for one deploy". Every public article sends its bibliography, reception and claims list twice.
  - `previousClientStepName` in `src/step-order.ts:283` and `currentClientJob` in `src/web/jobEngine.ts:110`.
  - Three legacy jsonb columns kept equal by triggers. On local that is about 2 MB over 1,888 revisions.
- **Is it due?** Yes. The three expand migrations and Deploy A (`42a8d8761`) are both in the last deployed commit, `56ed6f4aa`. 70 commits since 2026-10-10 match "record the production deploy". No caller of the old paths turned up in `src/web`, `extension` or `tools` (grep).
- **Smallest fix, in two parts:**
  1. Code only: remove the old routes, the duplicate payload keys and the job-name alias, with their tests. No database change. The item-8 list in `docs/plans/261009w-contract-queue-item.md` is the manifest.
  2. The migration drops production columns. The plan log says it is "still gated on Greg". It must be regenerated from today's schema: the log warns that the CHECKs have gained members since.
- **Who could be hurt:** a tab open since before 2026-10-10. I did not check whether MCP or API clients outside the repo use the old paths.

### L2. The owner is not re-checked under the article lock
Tier 2, ease 3, value 3. Already queued as `qi-3recafqm`.
- `src/store/pg.ts:478` `lockArticleRow(tx, articleId)` selects by id only (opened).
- The two callers I opened (`begin` and the retry, in `pg-chat.ts`) resolve ownership with `articleIdForOwned` before the transaction. A transfer that commits in between lets the old owner's write land on the new owner's article.
- **Instances** (`git grep "lockArticleRow("`): 12 call sites. 10 are in `pg-chat.ts`, one in `pg-referee-criteria.ts:171`, one in `pg-searches.ts:156`. I opened only the two above.
- `docs/postmortems/261027b-authorisation-by-a-parent-lookup-…` says only `pg-skim-briefs.ts` was fixed.
- **Fix to consider:** make the owner a required argument of `lockArticleRow` and refuse when no row comes back, so the compiler lists the callers. This covers locked writes only. Reads and unlocked writes need the owner in the query itself.
- **Evidence:** proved from the code for those two callers. I did not open the transfer's own locking, and Greg-side transfers are rare.

### L3. Import cycles still reach dev through the fast gate
Tier 1, ease 5, value 3.
- `docs/postmortems/261024m-…` proposed making `npm run cycles` a step of `scripts/typecheck.ts`: "Proposed, not done… Greg's call". Still not built: `typecheck.ts` mentions neither biome nor cycles (grep).
- I ran `npm run cycles`. It is clean: 4,961 files in 6 s, on a loaded box.
- **Fix:** one step in `typecheck.ts`. The cost is about 6 s per typecheck. It changes what a gate does, so the postmortem reserves it for Greg.

### L4. `STORE_MIGRATION` is about 2,190 lines nobody uses
Tier 1, ease 4, value 3.
- `tests/store-migration-registry.ts:225–2415` (opened in part). Its own test calls it "a closed record".
- The cases I found reading it are `names only files that exist on disk`, `gives every entry a reason…`, and one more loop at line 177 of the test that I did not open.
- It still charges rent: renaming or deleting a listed test file turns the first case red.
- **Must stay:** `TEST_LANES`, `LANES_BEYOND_THE_SCAN`, `OWNER_AUDIT`. I did not check who reads `STORE_CONVERSIONS` (2527–2651).
- **Also edit:** `docs/project/testing.md:663–668`.
- L1's stranded diff touches this file too, so order the two. It is a shared test file, so put it in the single grouped push.

### L5. Small dead code from the sixth sweep, still there
Tier 1, ease 5, value 2.

| Item | Today | Safe to delete? |
|---|---|---|
| 501 branch, `src/web/FeedbackDialog.tsx:1235`, with `FEEDBACK_NOT_AVAILABLE` (`src/messages.ts:6592`) | Still there. The comment says nothing in `src` sends a 501, and my grep agrees. No test names the constant. | Yes. Check `messages.ts`'s code tables for `fb-store`. |
| `writeRawFiles`, `src/fetch.ts:440` | Only caller is `tests/stage2c-raw-bytes.test.ts:367` | Yes, with that `describe` and `docs/project/fetching.md:434` |
| `schema !== undefined` / `=== undefined`, `src/vercel-health.ts:1301,1329` | `cachedSchemaCheck` always returns a value | Yes, plus the "Absent rather than null" comment |
| `--depth-0`, `tokens.css:186,556` | No `var()` reader | Yes, plus two comments: `SearchPanel.tsx:1021` and `search.css:239`. The second is false: it says "at the top of this file". |
| `"granularity zoom"`, `"gist column"`, `src/vocabulary.ts:62–63` | Still biasing dictation (261027g F4) | Yes. The plan already recommends it. |

### L6. `npm run db:reown` cannot move an owner who has linked rows (NEW1, wider than recorded)
Tier 1, ease 3, value 2.
- The script updates `owner_id` one table at a time.
- Local Postgres has **four** composite owner foreign keys, all non-deferrable with no `ON UPDATE` action:
  - `jobs` → `ingest_events`
  - `import_records` → `ingest_events` (new since the sweep)
  - `feedback_addenda` → `feedback` (new since the sweep)
  - `feedback_shipped_emails` → `feedback`
- **So reordering the tables cannot fix it.** Either order fails as soon as one linked pair exists. That follows from the constraint definitions; I did not run the script.
- It is latent here: the default `--from` owner (`…0001`) has no linked `jobs`, `import_records` or `feedback_addenda` rows. I did not count `feedback_shipped_emails`.
- **Recommend:** ask whether the script is still needed before repairing it. Its header says a fresh box never needs it. `db-reown-rules.ts` must stay, because `db-seed-dev.ts` and `eval-pdf-chunk-size.ts` import it.

### L7. *Dig deeper* has had no button since 2026-10-09
Tier 3, needs Greg.
- `src/web/useBibliography.ts:116` says "Nothing on the client calls `investigate`". The hook state, route and prompt code remain (`citation-investigate.ts` alone is 1,375 lines).
- It is not a clean delete. Kept answers are still drawn, and four live files import `citation-investigate-context.ts`: `citation-paper-passages.ts`, `paper-evidence.ts`, `read-cited-work.ts`, `store/pg.ts`.
- One question to Greg settles 261009k D5 and 261027g F2 together.

### L8. `checkedSummary` checks `purchase` but not `plan`
Tier 1, ease 5, value 1.
- `src/web/useBilling.ts:93` (opened). An unknown `plan.kind` reaches `describePlan`'s `switch`, which has no default, so it returns undefined during render.
- No server sends one today. It could happen only while an old bundle meets a newer server.

## Part 1: which classes repeat
The grouping is my judgement from titles, class sections and prevention sections, not a count.

1. **Part of the evidence reported as the whole** (261008c, 261009m, 261011c, 261019e twice, 261024b, 261027a, 261023b). No single mechanical defence: each fix was a denominator the code computes for itself. Not built: 261023b's note-sequence check ("Worth a queue item"). I found no such check under several names, but did not read all of `pdf-read.ts`.
2. **A gate or intent that lags the render, or loses its target** (261009k, 261011b, 261024c, 261024d, 261026a, 261030c, 261224e). Mostly defended now, by `useRewriteHold` and the shared `useCompletionLanding`. **261030c's "existing Situate sibling" is fixed**, although the postmortem reads as open. A generic exclusive-action hook was rejected there; I would not reopen it.
3. **The guard or test double lives in a file the author did not run** (261008d, 261009b, 261018b, 261024m, and your stale-double cases).
   - 261018b's named guard set (four files, about 15 s) still exists only as prose.
   - An import-based selector such as `vitest related` would find tests that import a changed file. It cannot find guards that read source as text. A broad grep matches 565 test files that read files or parse source, an upper bound.
   - 594 test files use `vi.mock`.
   - So the useful shape is probably a script printing three lists: tests importing the file, tests mocking it, and the fixed guard set. I found no such script in `scripts/`. Hypothesis, not tested.
4. **Check, then act** (261024f, 261027b): this is L2.

Other preventions written down and not found (grep only): a reasoning allowance keyed by model (261018a item 3); a re-ask rate in the cost analysis (261019d); unlinking dead in-page markers (261011a, waiting on Greg).

## Part 2: leftovers already done
- The command bar's *Run again* row honours the hold (261007i, per the seventh umbrella; not re-tested).
- The last six "none yet" reads are in `NONE_YET_AS_NULL` (`src/web/lib/api.ts:1065`, opened).
- 261025k: its own log says all four items landed. I did not re-check.
- 261224a: the two challenge providers, `ai-arc-unusable` and `retireMadeGoodIn` are all in the tree (grep).
- 261027g F1 (`tweets` → `thread`) and F3 are still open and need their own plans. I did not check F5 or F6.

## Part 3: schema (+2,047 lines)
I took the columns my pattern matched on added lines and searched `src` and `scripts` for each.
- **Retired columns:** only the three in L1.
- **Written, but I saw no product reader:** `paid_step_begun_at`, `severity_at`. Both are deliberate under CLAUDE.md's "Store when it happened". Leave them.
- **Duplicate indexes:** none. A catalogue query for identical indexes, and one for non-unique prefix indexes, both returned nothing on local.
- **Not checked:** enum values nothing produces, and constraints the code assumes beyond L2.

## Part 4: comments
- A narrow grep of added lines for "in step", "must agree", "copy of" and similar returned under 60 hits outside Quiz and Marginalia. I opened about five.
- The hand-copied `RETIRED_STEPS` in `src/feedback-payload.ts` is held by `tests/feedback-payload.test.ts`. `FONT_STACK_BY_VOICE` names a test; I did not open it.
- **Not enforced, as far as I found:** `src/web/PrivacyPage.tsx:196` "Kept in step with extension/store/listing.md". No test names `listing.md`. A lawyerly three-way text match is not worth a test.
- **False comment found:** the `search.css` one in L5.
- No `TODO` or `FIXME` in `src` or `scripts` outside the excluded tools.

## Coverage
- **Read:** the class lines and prevention sections of most postmortems from 261008 on, many cut short by my own output limits; the landed and leftover sections of both umbrellas; parts of the other three plans.
- **Did not read:** any postmortem end to end, or the "Considered and rejected" sections in full. Check L2 and L3 against those.
- **Slips:** my first catalogue query went to another project's local container (`supabase_db_hellozenno`). The session was read-only and every query errored. I also started `npx vitest list --changed HEAD~1`, which hit its 60 s limit with no output. I found no test database created at that time.