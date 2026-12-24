No P0–P2 findings.

- **T1-01 · P3 · Fixed:** [registry test](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/tests/store-migration-registry.test.ts:303) still explained its evidence threshold by referring to the deleted `reason` check “above”. Made the explanation self-contained.
- **T1-02 · P3 · Fixed:** [health test](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/tests/health-schema.test.ts:9) still claimed filesystem-store bypass coverage and a mocked `STORE`. Corrected both comments.
- **W1 · P3 · Outside scope, unchanged:** [database.md](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/docs/project/database.md:302) and [db-schema.test.ts](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/tests/db-schema.test.ts:13) say missing Postgres skips schema tests. [`pgReady`](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/tests/helpers/pg-ready.ts:5) explicitly fails instead.

No surviving caller or current reference was found for the deleted exports or token. Lane, conversion and owner guards remain enforced. The new billing check accepts every plan kind the server emits; this commit does not change the response older pages receive.

The health test **does isolate the schema error**: removing only the schema-error condition made it fail with `200` instead of `503`. Restoring it returned the test to green.

Validation: 55 focused tests passed; one existing test was excluded after its `tsx` child hit the sandbox’s IPC restriction. Typecheck passed using `node --import tsx scripts/typecheck.ts`. Lint found one existing `any` warning. Postgres tests were not rerun.

Only the two comment fixes remain uncommitted; other builders’ changes were untouched.

**ship with fixes**