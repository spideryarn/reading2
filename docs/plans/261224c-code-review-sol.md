**F4 — P1, established, fixed:** [useReadingPosition.ts:191](/var/tmp/spideryarn-worktrees/text-size-command/src/web/reader/useReadingPosition.ts:191). An instant return can leave `?at=` unchanged. A reflow before the next measurement then restores the stale paragraph, undoing the return. Successful returns now discard that note. The regression failed before the fix and passed afterwards.

Your tall-paragraph concern is confirmed: restoration puts its top at the reading line. The plan now explicitly records this paragraph-level precision limit.

Validation: requested files **62 passed**; matching/catalogue and documentation checks **70 passed, 3 skipped**. Typecheck and scoped lint passed. Help wording matches the code.

Files changed:

- [useReadingPosition.ts](/var/tmp/spideryarn-worktrees/text-size-command/src/web/reader/useReadingPosition.ts)
- [Reflow tests](/var/tmp/spideryarn-worktrees/text-size-command/tests/reading-position-holds-across-a-reflow.test.tsx)
- [Stage plan](/var/tmp/spideryarn-worktrees/text-size-command/docs/plans/261224c-text-size-commands-in-the-command-bar.md)
- [Root-cause write-up](/var/tmp/spideryarn-worktrees/text-size-command/docs/postmortems/261224h-an-unchanged-address-does-not-mean-an-unchanged-position.md)

Approval includes these uncommitted fixes. No commit, push, or index changes made.

VERDICT: approve