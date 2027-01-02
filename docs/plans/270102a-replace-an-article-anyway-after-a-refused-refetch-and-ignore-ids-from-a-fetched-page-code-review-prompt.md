# Review the built code

Candidate: commit b4f45862c on this branch, against base bf5b8a1fa (`git diff bf5b8a1fa b4f45862c`). Plan: `docs/plans/270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page.md`, with its settled plan review at the end. Two changes to defences, and Greg's yes covers these two only.

First write your findings to `docs/plans/270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page-code-review-findings.md`, before changing any code. Then fix what is inside these two changes, with a test seen red first for each behaviour fixed. Report anything wider and leave it. Do not commit, do not touch src/labels.ts, do not run any git command that discards work, and do not point anything at the remote database.

Do your own pass first, reading the code rather than the plan's account of it. Attack it as a hostile page author (ids, anchors, titles, bidi, huge or odd text), as a stale or second browser tab, as another reader, and as a job interrupted and handed back at each step. Then check:
1. Stage 3 (src/blocks.ts): no id or name in our format from a document can become, block or duplicate a block id; in-page links still resolve; re-running over stamped HTML is a fixed point; blocksAreWhatTheirHtmlProduces has not regressed for ordinary articles.
2. The override (src/jobs.ts replaceAnyway and canBeReplaced, src/pipeline.ts, src/store/pg-jobs.ts, src/routes.ts): reachable only by the owner, for one refused fetch, installing only the bytes and the reading that were shown, over the baseline they were shown against; priced; spent after it succeeds; not carried by Retry.
3. Where the stranger's text goes: publicJob on every route that answers a job, MCP, logs, Sentry, import_records, feedback diagnostics, the admin views.
4. The client (src/web/RefetchArticle.tsx, useStepJob.ts): the offer survives leaving and reopening Metadata, goes when it is spent, and is never shown for another failure.
5. The migration is additive, and code that runs before it or after it behaves.

Tests: tests/page-ids-are-not-ours.test.ts, tests/replace-anyway.test.ts (`npx vitest run --project private-postgres`), tests/metadata-refetch-section.test.tsx, tests/mcp-tools.test.ts, tests/jobs.test.ts. Run them, and any others your fixes touch.

Severity: P0 data loss, exploitable security, wrong charging, service unusable; P1 user-visible wrong behaviour or a broken contract; P2 maintainability; P3 prose. Refuse only on an established P0 or P1 (direct evidence, no inferred step). Give each finding an ID, a file and line, whether you fixed it, and the smallest fix if not. End with one line: ship / ship with the fixes made / do not ship.

My own suspicions, worth less than your pass: a job row written by this code and read by the old deploy; `copy.raw` cast to RawManifest; forged ids inside <template> or SVG; the second refusal of a replacement whose page reads differently each time.
