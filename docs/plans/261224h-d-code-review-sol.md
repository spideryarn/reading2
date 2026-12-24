Six findings, all fixed narrowly after observing failing regressions:

- **D1-01 · P2 — Fixture readers disappear.** Changing `tests/fixtures/europe-pmc/PMC4595480.xml` omitted `jats.test.ts`, which reads a template path. The finder discarded its usable folder prefix. [Fixed matching](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/scripts/test-which.ts:67), including readers reached through helpers.

- **D1-02 · P2 — Discovery and execution disagree.** `--run` excluded known affected folder guards, including the `reading-comfort` guard behind a motivating failure. Excluding that list for speed was wrong. The regression selected only a folder guard: previously nothing ran; now all three lists reach the runner. [Fixed selection](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/scripts/test-which.ts:189) and updated the docs.

- **D1-03 · P2 — Outside paths loop forever.** An argument such as `../outside.ts` reaches `dirname("..") === ".."` indefinitely. The regression intercepted that non-progressing traversal. [Outside paths now return 2](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/scripts/test-which.ts:159).

- **D1-04 · P3 — Naming the repository selects nothing.** `.` becomes an empty relative path, then directory expansion searches for filenames beginning with `/`. [Fixed expansion](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/scripts/test-which.ts:168); the regression previously returned 2 instead of selecting its suite.

- **D1-05 · P2 — Runner errors can return success.** A process result containing both `error` and `status: 0` printed an error but returned zero. The regression demonstrated that exact result. [Errors now return 1](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/scripts/test-which.ts:197).

- **D2-01 · P2 — Busy Send silently does nothing.** This behavior was inherited from the old doubles and centralized in the new helper; I found no conversion that dropped an existing probe. The real hook stops recording and queues sending. The strengthened command-bar test failed with zero microphone stops. [The helper now models that immediate intent](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/tests/helpers/dictation-field-fake.ts:68), including transcription and recording-cap cases. It still leaves transcript delivery to tests using the real hook.

What could go: the per-file `reach` map, its “over 100” diagnostic, and the separate List 1 command. The displayed counts and one combined command would suffice.

Validation: finder tests **28 passed**; its two process integration cases remain unverified because of sandbox `EPERM`, also observed before edits. D2 suites passed individually: **55/55, 51/51, 26/26**. The tests TypeScript project, scoped lint and whitespace checks passed. The normal typecheck entry point was blocked by tsx’s IPC socket restriction.

Only seven files from the candidate commit changed. No commits; other builders’ changes were left alone.

**ship with fixes**