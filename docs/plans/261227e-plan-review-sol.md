Two P1 gaps need fixing before building. I reviewed code at `9075d2c39`, checked production commit `86c7fb677`, and made no repository changes.

- **F1 — P1: preserve the job deduplication hash across the rename.**  
  The plan preserves hash *literals*, but [`workKeyFor` hashes runtime step names]( /var/tmp/spideryarn-worktrees/finish-renames/src/store/jobs.ts:101). A pure probe confirmed that otherwise identical forced `tweets` and `thread` requests produce different keys. [`jobs_active_work` deduplicates by that key](/var/tmp/spideryarn-worktrees/finish-renames/src/db/schema.ts:3403), so an old active job and a new request can both be inserted. Forced runs can then buy the same work twice; mirrored step rows do not prevent that. The `sameWork` fallback only covers [allocation adopted from the queue](/var/tmp/spideryarn-worktrees/finish-renames/src/jobs.ts:4277).

  **Smallest fix:** serialize `thread` as legacy `"tweets"` inside `workKeyFor`, with a comment naming this plan. Test an old stored key against a new request, including forced runs.

- **F2 — P1: widening the stale-notice CHECK needs a reader alias.**  
  [Plan line 120](/var/tmp/spideryarn-worktrees/finish-renames/docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md:120) says there are no rows to rewrite. Old production code can still create `tweets` dismissals after the migration. The [store normalizes names, then discards unrecognized modes](/var/tmp/spideryarn-worktrees/finish-renames/src/store/pg-stale-notices.ts:43); the [alias table currently covers only `claims`](/var/tmp/spideryarn-worktrees/finish-renames/src/stale-notice.ts:61). Renaming the accepted mode without adding its alias silently stops honoring those dismissals.

  **Smallest fix:** add `tweets: "thread"` to `RETIRED_STALE_NOTICE_MODES`. Test a dismissal written by old code after expansion and read by new code. The eventual contract must handle those rows before narrowing the CHECK.

- **F3 — P2: persisted browser responses need an explicit compatibility decision.**  
  Offline responses are [retrieved by URL](/var/tmp/spideryarn-worktrees/finish-renames/src/web/lib/offline-store.ts:458), so `/api/thread/:slug` cannot retrieve an existing `/api/tweets/:slug` copy. Saved shelf responses also contain [`has.tweets`](/var/tmp/spideryarn-worktrees/finish-renames/src/web/lib/cached-shelf.ts:245). Mechanical renaming either rejects the saved shelf or leaves old payload fields reaching new consumers. This extends beyond the accepted open-tab 404.

  **Smallest fix:** normalize legacy cached URLs and payload fields at the cache-reading boundary, with an old-cache fixture. Cover both the thread response and the shelf response.

- **F4 — P2: historical cost classification needs a type separate from runnable jobs.**  
  The plan removes three `AiJob` members while retaining their historical classifications. But [`JOB_DISPOSITION` is `Record<AiJob, JobDisposition>`](/var/tmp/spideryarn-worktrees/finish-renames/src/cost-categories.ts:171), and the [three entries belong to that same object](/var/tmp/spideryarn-worktrees/finish-renames/src/cost-categories.ts:231). Keeping them after removing the union members fails typechecking; deleting them loses historical request classification.

  **Smallest fix:** extend the classification key type with those three retired job names while retaining exhaustive coverage of current `AiJob`s.

Your removal suspicion did **not** reveal another runtime caller of `runCitationLookup`, `citation-influence`, `citation-paper-passages`, or the quote guard. The planned survivors are appropriate. Also preserve `citation-web-note.ts`’s shared `citation-find.ts` constants and `SPIDERYARN_CITATION_FIND_MODEL`, which the surviving find path still uses.

I found no repository SQL function or view that reads the nested `tweets` key. The important consumers are TypeScript storage, public projection, export, fixtures, and browser caches. I would keep the inner key as a documented storage alias: renaming it buys naming consistency while adding translation between stored, legacy, and model-output shapes. Keeping `posts` is nevertheless a nonblocking design choice. Preserve the [`sentIds` version parser](/var/tmp/spideryarn-worktrees/finish-renames/src/tweets.ts:221) alongside the retained `tweets/N` tags.

Production row counts were taken from the plan; I did not query production.

**Verdict: DO NOT BUILD until F1 and F2 are addressed.**