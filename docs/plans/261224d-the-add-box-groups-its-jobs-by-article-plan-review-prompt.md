Review the plan docs/plans/261224d-the-add-box-groups-its-jobs-by-article.md (untracked, base 5a4212ce8da27d3a6ac5ca400f9acc668b2261f4, nothing built yet). Read-only.

Read the code it names: src/web/AddArticle.tsx, src/web/AddPage.tsx (its JobCard),
src/web/article/StillBeingAdded.tsx, src/web/Library.tsx, src/web/useShelf.ts, src/job-state.ts,
src/web/jobEngine.ts, src/web/import-report.ts, docs/project/ingest-queue.md § The box only shows this sitting,
tests/job-card-progress.test.tsx, tests/job-card-source-and-report.test.tsx.

First attack it independently: what would a reader lose or be told wrongly? Is a claim about the
code false? Is there a simpler version that gives Greg what he asked for?
The report is Greg's; the design choices are mine. My own suspicions, worth less: grouping by slug;
the failure sentence being one click away; accessibility of the disclosure row.

Findings: ID (F1...), P0 (data loss, security, wrong charging, unusable) / P1 (user-visible wrong
behaviour or contract broken) / P2 (design risk) / P3 (prose). For each: the input that fails, and
the smallest change. Refuse only on an established P0 or P1. End with: ready or not ready.
You have no network and no Postgres. You may run one test file with npx vitest run tests/<one>.test.ts.
