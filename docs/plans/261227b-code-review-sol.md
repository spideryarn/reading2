No data-loss or reader-breaking SQL defect found. SQL unchanged; review fixes remain uncommitted.

The refusals are null-safe and compare every step-run field except `step_name`. Trigger removal precedes deletion. Lock retries release partial acquisitions; successful locks remain through commit. Current FKs create no deferred trigger-event hazard. The migrator sets timeouts using SQL `SET`, avoiding the pooler’s startup-option issue.

No statement in production `86c7fb677`’s reader paths requires the dropped schema. Its browser client already uses the new routes, origins and public keys, and accepts canonical job names.

Remaining test limits: no held-view interleaving, arbitrary out-of-band schema objects, or locks inherited from earlier pending migrations. The replay helper supplies its own rollback; your real-migrator rehearsal supplies the stronger transaction evidence.

Validation: **314 targeted unit tests passed**, doc-links rerun passed, tests TypeScript project passed, lint and whitespace checks passed. PostgreSQL tests could not start because this sandbox blocks local Postgres/Docker access; the strengthened migration tests need running there.

Findings:

- **P2 — [schema-drift.ts:111](/var/tmp/spideryarn-worktrees/sources-contract-drop/src/db/schema-drift.ts:111) — Not fixed; wider deployment issue.** The current production build reports the removed columns as drift, making `/api/health` return 503 until the new build is live. Readers do not call it, and deployment verifies health afterwards. Avoiding that temporary warning requires a preceding compatibility release.
- **P2 — [sources-contract-migration.test.ts:240](/var/tmp/spideryarn-worktrees/sources-contract-drop/tests/sources-contract-migration.test.ts:240) — Fixed, database rerun pending.** Original assertions missed corruption outside selected fields, several NULL cases, and some retired spellings. Added whole-row preservation checks, populated claim-check history and broader refusal cases.
- **P2 — [sources-contract-migration.test.ts:495](/var/tmp/spideryarn-worktrees/sources-contract-drop/tests/sources-contract-migration.test.ts:495) — Fixed, database rerun pending.** The lock probe could run before migration acquisition began. It now observes retry sleep and released locks.
- **P3 — [pg.ts:4480](/var/tmp/spideryarn-worktrees/sources-contract-drop/src/store/pg.ts:4480), [reception.md:328](/var/tmp/spideryarn-worktrees/sources-contract-drop/docs/project/reception.md:328) — Fixed.** Corrected stale identifiers, removed-constraint references and claims that old origins remain accepted.

VERDICT: SHIP WITH FIXES