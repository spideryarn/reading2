# Narrow re-check of one fix: read-only

Change no file. Commit a4e96d547 fixes F8 from `docs/plans/270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page-code-review-2-sol.md`, in `retireMadeGoodIn` (src/store/pg-jobs.ts), with a test in tests/replace-anyway.test.ts. Look at that commit only (`git show a4e96d547`) and the callers of that function.

Does it fix F8? Can it dismiss a refusal that should still stand (another owner's, another article's, one recorded after the success), or fail or deadlock the publication it runs in? Is anything about ordinary failures' retirement changed? Severity P0 to P3; refuse only on an established P0 or P1. End with one line: ship / do not ship.
