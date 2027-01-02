**F5 remains open at P1.** I ran the base worker’s job mapper on a replacement row. It discarded `replacing` and kept the forced fetch and URL. The old worker would fetch the page again instead of using the bytes the owner approved. Keep old workers from claiming replacement jobs during rollout and rollback. I left deployment changes outside this review.

I fixed the replacement checks for changed text, title and baseline, removed forged IDs from nested templates, restored stamped replay for textless blocks, and cleared stale offers in Metadata. [Review findings and fixes](/var/tmp/spideryarn-worktrees/replace-anyway-ecprm5/docs/plans/270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page-code-review-findings.md)

All six regression tests failed before their fixes and passed afterward. **1,060 unit tests passed**, and typechecking passed. The sandbox blocked local Postgres and the `stop-details` test’s IPC socket, so those suites remain unverified.

do not ship