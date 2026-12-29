VERDICT: land with the fixes made

I wrote the [review findings](/var/tmp/spideryarn-worktrees/refetch-changed-article-reusv7/docs/plans/261228d-fetch-a-changed-page-again-from-metadata-and-the-command-bar-code-review-findings.md) before editing and left the fixes uncommitted. No P0 findings.

- **P1** [useStepJob.ts:411](/var/tmp/spideryarn-worktrees/refetch-changed-article-reusv7/src/web/useStepJob.ts:411) could show progress or success for a first import, upload or partial fetch. The row now watches forced web rebuilds, including those started from the shelf.
- **P1** [RefetchArticle.tsx:41](/var/tmp/spideryarn-worktrees/refetch-changed-article-reusv7/src/web/RefetchArticle.tsx:41) could revive a stale confirmation or show an earlier success after a later failure or cancellation. I fixed both and restored focus on Cancel.
- **P1** [RefetchArticle.tsx:125](/var/tmp/spideryarn-worktrees/refetch-changed-article-reusv7/src/web/RefetchArticle.tsx:125) and [Adding an article:50](/var/tmp/spideryarn-worktrees/refetch-changed-article-reusv7/src/web/help/pages/adding-articles.md:50) overstated which comments keep their place. I corrected the confirmation, help and Retry advice.
- **P2** [metadata-refetch-section.test.tsx:190](/var/tmp/spideryarn-worktrees/refetch-changed-article-reusv7/tests/metadata-refetch-section.test.tsx:190) mocked Retry with a reset job. I corrected the fixture and added checks for the exact tooltip, double presses, completion and stale confirmations.
- **P3** [Metadata.tsx:1862](/var/tmp/spideryarn-worktrees/refetch-changed-article-reusv7/src/web/Metadata.tsx:1862) put Start again first when experiments were on. I moved the web fetch first as planned and corrected the documented aliases.

The [URL preference](/var/tmp/spideryarn-worktrees/refetch-changed-article-reusv7/src/store/find-article.ts:161) only breaks ties among the owner’s published final URLs. Ordinary lookups retain their order. One wider case remains if a later publication changes the preferred article’s URL before Retry. The old address can then resolve to another article. The command bar’s owner and web-address gates passed.

**Verification:** 940 unit tests passed and 22 were skipped. One documentation check failed on links I added. After correction, all 31 documentation and refetch tests passed. The sandbox blocked `npm run typecheck` at the IPC socket. The same script passed via `node --import tsx scripts/typecheck.ts`.

The sandbox also blocked local Postgres, so I couldn’t run the database-backed lookup, ownership, deduplication and Retry suites. I didn’t run a browser or live fetch.