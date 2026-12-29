# Review a plan before it is built

Candidate: `docs/plans/261228d-fetch-a-changed-page-again-from-metadata-and-the-command-bar.md` (uncommitted, in this worktree). Base commit: 04a5ce036. Nothing is built. Read-only: do not change any file.

Read first: the plan; src/web/useStepJob.ts (stepRunRequest, writesStep, useStepJob); src/web/ResetArticle.tsx; src/web/Metadata.tsx § RerunSection; src/web/article-commands.ts; src/web/CommandBar.tsx § metadataRows; src/web/ShelfEntry.tsx § rerun; src/jobs.ts § enqueue, cascadeForce, enqueueReset; src/routes.ts § parseJobRequest; src/blocks.ts § runBlocks; docs/project/block-ids.md.

Do your own pass first. Then say whether each statement is accurate:
1. The body `{ slug, force: ["fetch"] }` with no `steps` runs the default import, spends no billing slot, and works for an article with no stored raw source.
2. Every sentence proposed for the confirm (Kept / Changed / cannot be fetched) is true of the code, including for a public article and one shared by a private link.
3. No published revision is ever deleted, short of deleting the article.
4. Excluding reset jobs from `writesStep(job, "fetch")` breaks no existing caller.
5. The change makes neither defence in the plan weaker than it is on the shelf today.

Severity: P0 data loss, security, wrong charging, service unusable; P1 user-visible wrong behaviour or a broken contract; P2 maintainability; P3 prose. Refuse only on an established P0 or P1 (direct evidence, no inferred step). Give each finding an ID (F1, F2, ...), a file and line, and the smallest fix. End with one line: build / build with changes / do not build.

My own suspicions, worth less than your pass: whether the confirm is needed when the shelf has none; the word "refresh" in the bar; what a retry of such a job does.
