Review the code built from the plan docs/plans/261224a-failed-jobs-on-the-shelf-what-each-was-and-three-fixes.md. The diff is everything since 118fcdd71
(git diff 118fcdd71, plus the new files it lists; ignore evals/results). You may edit: fix what you
find inside this work's own files, and report anything wider instead of changing it. Do not commit.

Attack it independently first. Then these, which are my own suspicions and worth less:
- src/store/pg-jobs.ts § retireMadeGoodIn: can it hide a failure the reader still needs, or make a
  good publication fail or deadlock? It runs inside the settlement transaction after finishIn.
- src/arc.ts: is a second paid call ever made when it should not be? Is any outside text able to
  reach Sentry through { authored }?
- src/challenge-page.ts: name a real page, one with an article on it, that either new entry refuses.
- tests: which of the new ones would still pass with its fix deleted?
- the three docs/postmortems/261224[bcd] files and docs/user-feedback/261124_1020-*.md: any claim the
  code or plan does not support.

Findings: ID, P0 (data loss, security, wrong charging) / P1 (user-visible wrong behaviour) / P2 / P3,
the input that fails, and what you changed. You have no network and no Postgres, so say which tests
you could not run. Run only the test files you need. End with: ready or not ready.
