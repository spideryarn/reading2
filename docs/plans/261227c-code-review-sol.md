- **F1 — P2, established, fixed:** synchronous pipe capture made all nine new tests fail with `EPERM` before their assertions. File-backed capture, following existing tests, makes all nine pass.
- **F2 — P3, established, fixed:** the plan reversed the coverage-footer order, and the overview claimed four projects where the checker finds five. Corrected both.

Files changed, uncommitted:

- [Test harness](/var/tmp/spideryarn-worktrees/typecheck-cycles/tests/typecheck-refuses-import-loops.test.ts)
- [Plan](/var/tmp/spideryarn-worktrees/typecheck-cycles/docs/plans/261227c-typecheck-refuses-import-loops.md)
- [Quality overview](/var/tmp/spideryarn-worktrees/typecheck-cycles/docs/project/code-quality-overview.md)
- [Root-cause write-up](/var/tmp/spideryarn-worktrees/typecheck-cycles/docs/postmortems/261227a-a-new-process-test-repeats-a-known-capture-failure.md)

Validation: **75 focused tests passed**, checker passed across five projects, lint clean. Full `npm test` was blocked by unavailable local Postgres.

**Verdict: approve with these fixes. No established P0 or P1 findings.**