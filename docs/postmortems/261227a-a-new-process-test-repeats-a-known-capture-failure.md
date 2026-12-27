# A new process test repeats a known capture failure

During review of `f46f188ae` (`typecheck refuses import loops`), all nine tests in
[`typecheck-refuses-import-loops.test.ts`](../../tests/typecheck-refuses-import-loops.test.ts)
failed with `spawnSync /usr/bin/node EPERM` in the review sandbox, before their assertions.
This affected verification; no reader-facing behavior was changed by the fix.

The class is **a new harness bypassing an existing environment workaround**. The new test used
synchronous pipe capture. A direct control returned `error: EPERM`, `status: 0` and empty output;
the same child with file-backed output returned status 0 and captured its output. The workaround
already existed in [`check-steps.test.ts`](../../tests/check-steps.test.ts) and
[`wrapper-env.ts`](../../tests/helpers/wrapper-env.ts). The reported earlier green run did not
exercise this sandbox constraint. The new production loop runner uses asynchronous `spawn`.

The fix uses file-backed capture, retains stdout-then-stderr ordering and closes the descriptors.
The same nine tests then passed. Root-cause review was independently checked by a subagent.

Countermeasures, ranked by effort against value:

1. Reuse the existing capture pattern when adding a process test. Applied here and proved by the
   same suite failing before the change and passing afterwards.
2. Run new process tests in the intended sandbox during review. This run caught the mismatch.
3. A repository-wide process-runner refactor is rejected for this change: the existing helpers
   have different responsibilities, and the local fix needs no new abstraction.
