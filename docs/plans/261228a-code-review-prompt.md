# Review and fix: an irreversible migration, and the code that goes with it

Candidate: the latest commit on this branch, `git show HEAD` (list: `git show --stat HEAD`). Plan and evidence:
`docs/plans/261228a-drop-the-old-thread-column-and-the-old-dig-deeper-table.md`, whose § Log says what was run.
Your plan review is `261228a-plan-review-sol.md` beside it. Your F1 was accepted as true, and one release was kept
all the same, on an Opus arbiter's conditions (plan § For the deploy). That is my decision and the arbiter's, not Greg's.

Start with `drizzle/20261228002808_thread_contract.sql`, then `scripts/db-migrate.ts` and
`scripts/migration-ledger.ts` § `targetSettingSql`, `tests/thread-contract-migration.test.ts`,
`tests/helpers/before-thread-contract.ts`, then the rest of the diff. This does not limit scope.

You have no network and no Postgres, so the database tests are mine to run: 46 of 46 pass, and seven spoiled copies of
the migration each turn some red. The unit tests you can run, e.g. `npx vitest run tests/migration-ledger.test.ts`.

Do your own pass first. Is each statement accurate?
1. On a database `db-migrate.ts` calls remote, no path in this file deletes a thread, a `thread` step run, or a Dig
   deeper answer other than the four named, and any refusal leaves everything as it was.
2. After the lock statement nothing in the file waits for a lock it does not hold.
3. `DROP FUNCTION ... CASCADE` can take only the trigger with it.
4. Nothing left in `src/`, `scripts/` or the live docs still needs, or still describes as present, what was dropped;
   and nothing a reader may still arrive with (`/read/<slug>/tweets`, `?mode=tweets`, a retired step name in a job, an
   old ledger name, an old tab's request) lost its reading.
5. The plan's § The deploy window and § For the deploy are true of a1a5ed9be (`git show a1a5ed9be:<path>`).

**Fix what you find inside this stage, narrowly, test first where behaviour changes. Report anything wider; do not fix
it.** Do not touch tools/fleet, tools/overseer, gjd-remote or infra/hetzner. Do not commit. Do not put words in a
person's mouth in any doc. If you change the SQL, say so first and plainly: I will rehearse it again.

Severity: P0 data loss, security, wrong charging, service unusable; P1 user-visible wrong behaviour or a broken
contract; P2 maintainability; P3 prose. Refuse only on an established P0 or P1. Number findings from F4. End with one
line: ship / ship with fixes / do not ship.

My own suspicions, worth less: the `md5(answer)` keys being enough; the two-sided twin check.
