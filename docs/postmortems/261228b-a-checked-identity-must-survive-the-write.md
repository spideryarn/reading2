# A checked identity must survive the write

Found during the review of `a01974e7d`, before this stage was shipped. Temporary-file
fixtures reproduced two brief overwrites; no live briefs or sessions were accessed.
The review is [261228c](../plans/261228c-code-review-astra.md).

`carryBrief` checked conversation identity through a filename suffix but constructed the
destination with unrestricted first-occurrence replacement. A launch name containing the same
UUID therefore changed the wrong component. The new conversation received no matching brief,
and an existing brief at the incorrectly constructed destination was overwritten.

Separately, a directory listing established absence only at observation time. Ordinary
`copyFileSync` allowed a destination created afterwards to be replaced. Both defects were
introduced in `a01974e7d`. The original test used a simple launch name and no competing writer.

The class is **checking one identity, then writing another**: either a different substring
identifies the destination, or a later filesystem state invalidates the earlier observation.
The red tests expected `another brief` and `competing brief`; both received `original brief`.

The fix in [carryBrief](../../scripts/claude-session-move.ts) preserves the filename prefix,
replaces only the matched suffix, and uses `COPYFILE_EXCL`. Copy failure refuses the move
before Claude is terminated. Both regressions now pass in
[claude-session-move.test.ts](../../tests/claude-session-move.test.ts).

Countermeasures, ranked by effort against value:

1. Construct the write target from the exact component checked, and enforce exclusivity during
   the write. Implemented; these small changes eliminate both overwrite paths.
2. Test repeated identifiers and an intervening destination creation. Implemented with real
   temporary files; assertions check preserved contents as well as the new name.
3. A broader file-management abstraction or additional global lock was rejected. The filesystem
   primitive enforces the required property directly; another lock would not cover writers
   that do not participate.

The related containment check also discarded evidence: a failed `realpath` became an empty
checkout name, and the shell pattern then accepted every absolute path. Its red test observed
exit zero and a newly recreated checkout after the checked root had disappeared. The fix
requires both resolutions to succeed before matching. This does not make path checks atomic
against concurrent directory changes; that remaining limit is recorded in the review.
