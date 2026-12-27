# Part 1 independent review — Thread rename

Reviewed `ee0ab8075` and merge `a5971b97d`, independently before consulting another reviewer.
Scope: [the plan's Part 1](261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md),
[database rules](../project/database.md), and the Bibliography expand precedent. No network,
Postgres execution, commits, destructive Git commands or postmortem.

## Findings

### F1 — P1 — The expand can make the old runtime reject another mode's paid result

**Open; requires a release before this migration.** The column and run-row mirrors preserve the data,
but the pre-rename publication comparison does not recognise the extra spelling.

Reproduction while the code at `ee0ab8075^` is still running:

1. Apply `thread_expand`; start Tweets and Glossary jobs on the same published revision.
2. Tweets finishes first. Its publication changes both its `tweets` run and its new `thread` twin.
3. Glossary finishes. Historical `rebaseSharingDraftIn` (`src/store/pg-revisions.ts`, lines 3107,
   3129–3156 at that commit) excludes other sharing steps using `withRetiredSpellings`. Its list
   contains `tweets`, but historical `RETIRED_STEPS` knows no `thread` alias. The `thread` row is
   still compared, so `runs_same` is false and the rebase declines with `step-runs-moved`.
4. Historical `publishIn` (`src/store/pg-session.ts:378`) tries the original draft after the decline;
   `publishRevisionIn` (`src/store/pg-revisions.ts:2474`) refuses the moved base. The completed mode
   result is not published and the reader needs a retry. The current article remains intact.

This also happens if the new build fails and the old runtime stays live. Changing only the new
runtime cannot protect the already-deployed version. A second read-only reviewer independently
confirmed the control flow.

**Concrete prerequisite:** a bridge patch (not taken, and not kept: the plan's Log says why), against
`ee0ab8075^`, adds `thread: "tweets"` to the old runtime's alias map. Its old-name publication
comparison then excludes both spellings. Deploy that bridge without the expand; only after it is
live deploy this rename and migration. Do not apply the reverse alias to the renamed runtime.
The bridge requirement was seen to fail against the historical module and pass against the patched
module locally. An added SQL case (since removed) demonstrated the
old exclusion returning false and the bridged exclusion returning true; it still needs Postgres.

### F2 — P2 — Resuming a pre-rename plain-words arm buys Thread again — fixed

`evals/plain-words/artefacts.ts` could read `tweets.json` for reports, but its generation skip check
looked only for `thread.json`. Resuming an existing arm therefore paid for a fresh sample and wrote
it beside the old one; subsequent comparisons preferred that fresh sample.

Fixed the skip check and write guard to use the existing `storedResult` resolver. Added
`tests/plain-words-thread-resume.test.ts`, which drives the actual generator command with a saved
old filename and a stubbed model. Seen red with one generator call, then green with none; the old
file remains unchanged and no new file appears.

### F3 — P3 — Touched comments contradict Thread's current implementation — corrected

The renamed comments still claimed Thread uses the no-ID article renderer, keeps its prompt version
private, or awaits conversion from `isDone` to `stamp`. Corrected those comments in
`src/article-prompt.ts`, `src/source-hash.ts`, `src/store/pg.ts` and `src/pipeline.ts`. These claims
were stale before the rename too; the rename carried them forward. No prompt or runtime bytes changed.

### F4 — P2 — Rowwise data-only SQL restore needs the mirrors disabled — wider limitation

A data-only dump restored as individual `INSERT`s with triggers enabled would hit a duplicate key:
restoring `tweets` first creates its `thread` twin, so the subsequent saved `thread` insertion
conflicts before its AFTER trigger can run. This follows from the SQL; it was not run on Postgres
here. A full schema dump installs user triggers after the data, and COPY-based restore processes
the table in one statement, so these do not have that particular per-statement collision.

The Bibliography precedent has the same limitation. No repository restore workflow promises the
nondefault `--data-only --inserts` format: the test database uses schema-only custom archives,
and the documented article backup is `db:export`. Reported as a nonblocking, wider limitation;
no trigger change made to support that additional format.

## Other checks

- Traced old and new draft copying, per-step begin/finish/error, publication and rebase, extras reset,
  transfer and article/account deletion. The paired column writes, clearing and single-row finish
  counts are consistent by inspection. Transfer leaves the essence columns alone; deletion cascades
  address both run rows. No production article importer remains; old zip exports remain standalone
  readable files, with no production import decoder to update.
- `sources-contract-migration.test.ts` already replays Sources contract and Thread expand together in
  one transaction. Their reused function and trigger names are dropped before recreation. The expand
  takes its three locks together with NOWAIT/retry before changing data. A full schema dump restores
  user triggers after table data; a data-only restore with triggers enabled needs database verification.
- Added Postgres cases for bulk run updates/deletes and draft/article/account cascades. These are unrun here.
- Compared executable historical and current modules: identical `tweets/8`, system string, JSON output
  schema, four user prompts (with/without metadata and profile), both input fingerprints, and eight
  work keys varying force, profile and URL while retaining a reset scope.
- Reviewed queued job and reset decoding, dismissals, shelf conversion, public DTOs and caches, old
  reading addresses, MCP and feedback, append-only ledger names, CSS, route names, JSON keys, SSE and
  current eval readers. No additional finding beyond the accepted open-tab/offline-copy limitations.
- Reviewed merge changes against both parents. No additional executable rename mismatch found.

## Validation

- Initial focused unit run: **14 files, 357 tests passed**.
- Eval regression and documentation/migration metadata checks: **6 files, 83 tests passed**.
- Stored eval readers, documentation links and the resume regression: **3 files, 29 tests passed**.
- Final scoped run, including the test-lane/owner registry guard: **6 files, 85 tests passed**.
  The new cascade test's seeded owner is recorded in that registry.
- Typecheck via `node --import tsx scripts/typecheck.ts`: **passed**, including coverage and import
  loops. The normal `npm run typecheck` entry point cannot open tsx's IPC socket in this sandbox.
- Lint on touched files: the new tests pass. Existing diagnostics remain in the source files,
  including `src/source-hash.ts:81`'s control-character regex; no lint fixes applied outside scope.
- Full unit lane: interrupted after unrelated `tests/worktree-remove.test.ts` failures appeared
  (56 failures in that file). A focused reproduction fails in fixture setup at line 161 with
  `spawnSync git EPERM`. This is not a full-suite pass. The scoped suites above passed.

Postgres suites requested (not run here):

```text
tests/thread-expand-migration.test.ts
tests/sources-contract-migration.test.ts
tests/thread-old-names.test.ts
tests/pg-session-sharing-rebase.test.ts
tests/store-pg-session.test.ts
tests/store-carry-forward.test.ts
tests/reset-and-regenerate.test.ts
tests/article-transfer.test.ts
tests/article-delete-pg.test.ts
tests/store-article-thread-stale.test.ts
tests/public-visibility-pg.test.ts
tests/store-export-covers-tables.test.ts
```

Also verify a data-only dump restore with both run spellings and the user triggers enabled, and a
real old-runtime Glossary publication after a concurrent Tweets publication. The generic sharing
suite by itself runs the new runtime and cannot establish the bridge is live.

**DO NOT LAND** until F1's bridge is deployed and the Postgres checks pass. F2 and F3 are fixed in the
working tree; nothing was committed.
