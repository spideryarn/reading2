Review commit 2d59a3bc7be47184de3777895ed5005234cc063b (`git show` it; all its paths are in scope), built from
docs/plans/261224d-the-add-box-groups-its-jobs-by-article.md after your plan review (docs/plans/261224d-the-add-box-groups-its-jobs-by-article-plan-review-sol.md). You may write: fix what is wrong inside this
stage, narrowly and red-first; report, do not fix, anything wider. Do not commit. Edit no other paths
than those in the commit.

Start with src/web/job-groups.ts and src/web/AddArticle.tsx (JobGroupRow, JobCard's inGroup, Source, Times),
then src/web/Library.tsx's titles and tests/job-groups.test.tsx. Check docs/project/ingest-queue.md
§ The box only shows this sitting against the code.

First attack it independently. What would a reader lose or be told wrongly?
Evidence: 212 tests in the eight job-card/add-page suites and typecheck green; six mutations of the
new code each turned tests/job-groups.test.tsx red. A browser check is running separately.
My own suspicions, worth less: React keys built from summary text; the row's accessible name;
the time standing where a card's title was.

Findings: ID (F1...), P0 (data loss, security, wrong charging, unusable) / P1 (user-visible wrong
behaviour or contract broken) / P2 (design risk) / P3 (prose). Say which you fixed. Refuse only on an
established P0 or P1. End with: ready or not ready. No network, no Postgres; run single jsdom test
files with npx vitest run tests/<one>.test.tsx if the sandbox allows.
