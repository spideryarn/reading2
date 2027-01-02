# Review a plan before it is built

Candidate: `docs/plans/270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page.md`, uncommitted, in this worktree. Base commit bf5b8a1fa. Nothing is built. Read-only: change no file.

Read first: the plan; docs/project/block-ids.md; docs/project/security-map.md; src/blocks.ts (stampAuthorAnchors, splitIntoBlocks, blocksAreWhatTheirHtmlProduces, assertIdsCarried, runBlocks); src/pipeline.ts (the fetch, extract and blocks steps); src/jobs.ts (enqueue, runStep, retryJob, sameWork); src/store/jobs.ts (workKeyFor); src/store/pg-jobs.ts (settledSteps, retireMadeGoodIn); src/routes.ts (publicJob, the /api/jobs routes); src/mcp/tools.ts; src/web/RefetchArticle.tsx and src/web/useStepJob.ts.

Greg approved exactly two changes to defences: an owner's one-off "replace it anyway" after a refused re-fetch, and ignoring our ids in a fetched page. Do your own pass first: attack both, as a hostile page author and as a stale browser tab. Then say whether each is accurate:
1. The override cannot be reached from POST /api/jobs, the shelf, the CLI, MCP, Retry or an automatic requeue of a different job.
2. Reusing the recorded manifest installs the text the reader was shown, and is safe in the store (raw sources, parts, PDF page pricing).
3. Nothing relies on reading our ids from a document, including stage 3's own freshness check and any reader of stampedHtml.
4. The change widens no other defence, and stores or shows a stranger's text nowhere unsafe (job rows, MCP answers, logs, Sentry, feedback diagnostics).
5. Nothing later in the run or at publication breaks when no id survives.

Severity: P0 data loss, exploitable security, wrong charging, service unusable; P1 user-visible wrong behaviour or a broken contract; P2 maintainability; P3 prose. Refuse only on an established P0 or P1 (direct evidence, no inferred step). Give each finding an ID, a file and line, and the smallest fix. End with one line: build / build with changes / do not build.

My own suspicions, worth less than your pass: whether a text hash is needed as well as the manifest; whether the steps JSON is the right home; the work key and retireMadeGoodIn.
