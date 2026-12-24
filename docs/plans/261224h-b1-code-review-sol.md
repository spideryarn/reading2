Fixed two P2 defects and added the missing wiring coverage. Changes are uncommitted and limited to six files from the candidate.

- **B1-R1 · P2 · Fixed:** Awaiting the bibliography refresh kept a completed search busy indefinitely when its GET stalled. It also blocked other web-note searches. [useBibliography.ts:714](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/src/web/useBibliography.ts:714) now refreshes independently. The server remains the attachment authority. Both normal and StrictMode regressions failed first, then passed.

- **B1-R2 · P2 · Fixed:** The claim-check latch protected cleanup, but frames, errors and recovery still trusted slug equality. After A→B→A, an abandoned request could publish rows or errors and resume polling. [useSourcesClaimChecks.ts:244](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/src/web/useSourcesClaimChecks.ts:244) now checks press ownership throughout, including after recovery reads. Three regressions failed before the fix. The original away/back test passed this wrong implementation because it checked only POST count and `sending`.

- **B1-R3 · P3 · Coverage added:** The panel tests would pass if Sources stopped forwarding bibliography errors. [where-it-sits.test.tsx:496](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/tests/where-it-sits.test.tsx:496) now mounts the real SourcesBand and WhereItSitsPanel under StrictMode, checking initial failure, preserved works, retry wiring and error removal. Temporarily removing forwarding made both cases fail.

The six original defects:

| Defect | Assessment |
|---|---|
| BROW-01 | Unsafe attachment removed; stalled-refresh regression fixed above. |
| BROW-02 | Lifetime guard passes both completion outcomes under StrictMode, unmount, slug change and away/back. Added navigation coverage. |
| BROW-03 | All three editors hold typing and transcription retry during saving, and unlock after failure. Concurrent route planning does not release the save hold. |
| BROW-04 | Duplicate admission is closed; stale-request ownership fixed above. Unmount stops recovery polling. |
| BROW-05 | Failure and retry reach Where it sits; retained works remain visible. |
| BROW-06 | Re-read errors remain visible across stale, empty and failed lists. Slug reset correctly drops the previous article’s error; a same-slug rerender preserves the current error until a successful read. |

**B1-W1 · P2 · Wider, unchanged:** Existing waits have no deadline. [Claim recovery](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/src/web/useSourcesClaimChecks.ts:116) can keep `sending` held while reads repeatedly fail or never reveal a terminal row; an unresolved [Skim save](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/src/web/SkimPurpose.tsx:157) can likewise retain its saving lock. This predates B1; timeout and recovery policy remain outside these fixes.

Validation: **150 tests passed across all seven B1 files**, run individually. All TypeScript projects passed. Scoped lint reported only the existing bibliography complexity advisory; whitespace checks passed.

**ship with fixes**