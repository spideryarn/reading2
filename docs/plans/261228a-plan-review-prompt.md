# Review a plan before it is built: an irreversible migration

Candidate: `docs/plans/261228a-drop-the-old-thread-column-and-the-old-dig-deeper-table.md` (uncommitted, in this
worktree). Base commit: 0fe2cba4a. Nothing is built yet. Read-only: do not change any file.

The migration deletes data in production and can only be undone from a backup. It runs through
`npm run deploy`, which migrates first and then waits for the new build.

Read first: the plan; `drizzle/20261227124947_thread_expand.sql` (what is being undone);
`drizzle/20261227093244_sources_contract.sql` (the model); `scripts/db-migrate.ts`; `src/db/ssl.ts` §
`isLocalDatabaseUrl`; `docs/project/database.md`. For the code in production: `git show a1a5ed9be:<path>`.

Do your own pass first. In particular, is each of these statements accurate?
1. With this order and these locks, no path deletes a thread, a `thread` step run, or a Dig deeper answer that is
   not one of the four, on a database `db-migrate.ts` considers remote.
2. The setting `spideryarn.local_database` fails closed.
3. a1a5ed9be, on the new schema, breaks only what § The deploy window lists. Look for any other query that names
   the dropped column, the table, or an old word: raw SQL, `returning()`, bare `select()`, inserts that list every
   declared column, health and startup checks, cron or cleanup jobs.
4. The list of code that goes and stays is complete. Grep for more.

Severity: P0 data loss, security, wrong charging, service unusable; P1 user-visible wrong behaviour or a broken
contract; P2 maintainability; P3 prose. Refuse only on an established P0 or P1 (direct evidence, no inferred step).
Give each finding an ID (F1, F2, ...), a file and line, and the smallest fix. End with one line: build / build with
changes / do not build.

My own suspicions, worth less than your pass: holding `auth.users` exclusively; the twin check in both
directions refusing a harmless state that production could reach before the deploy; two pool connections and which one runs the
migration.
