Review the plan docs/plans/261224a-failed-jobs-on-the-shelf-what-each-was-and-three-fixes.md (untracked, base 118fcdd71c3b9c1037283d309382d53445ab4449, nothing built yet). Read-only.

Read the code it names: src/challenge-page.ts, src/arc.ts, src/structure.ts (the second ask, and
reaskReserveMs), src/pipeline.ts (the arc step), src/store/pg-session.ts § settleIn,
src/store/pg-jobs.ts (list, forget, lockRetriedAttempt, trimFinished, finishIn), src/web/AddArticle.tsx,
src/web/jobEngine.ts (a job vanishing from the list), docs/project/content-extraction.md § Adding a provider.

First attack it independently. Is each cause supported by the evidence given? What breaks in each
stage: a real page refused, a double charge, a lost failure the reader still needed, a deadlock or
a rollback of a publication? Is there a simpler version of any stage?

The design choices are mine, not the user's. My own suspicions, worth less: stage 3's lock order
against a concurrent Retry; whether a skipped step counts as made good; the openreview entry being
fitted too tightly.

Findings: ID (F1...), P0 (data loss, security, wrong charging, unusable) / P1 (user-visible wrong
behaviour or contract broken) / P2 (design risk) / P3 (prose). For each: the input that fails, and
the smallest change. Refuse only on an established P0 or P1. End with: ready or not ready.
You have no network and no Postgres. You may run one test file with npx vitest run tests/<one>.test.ts.
