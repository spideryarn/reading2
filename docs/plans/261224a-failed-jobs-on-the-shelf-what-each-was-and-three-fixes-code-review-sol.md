Fixed these findings; no commit made.

- **R1 — P0, privacy leak.** Input `{"arc":{"length":"PRIVATE_TEXT"}}` put that text into the count error, marked it `{ authored }`, and sent it through Sentry’s scrubber. Added runtime shape validation in [arc.ts](/var/tmp/spideryarn-worktrees/feedback-750-failures/src/arc.ts:335). The regression test failed first on the actual Sentry message.
- **R2 — P1, unusable JSON bypassed recovery.** `null`, `{}`, and numeric entries threw without retrying; an `arc` string whose length matched the part count published individual characters. The same validation now rejects these and permits the bounded second attempt.
- **R3 — P2, unsupported diagnostic certainty.** The feedback comment stated that the production Arc was miscounted, although its expired log makes that inferred. Corrected the comment, generated output, and postmortem wording.
- **R4 — P3, inaccurate lifecycle documentation.** Corrected “25 successes kept,” “only Dismiss or Retry,” old cards staying until dismissal, and comments claiming two calls when the deadline permits only one.

I found no concrete retirement/deadlock defect. Same-article transactions serialize before taking job locks; the sweep/trim snapshots don’t establish the suspected lock cycle. I found no verified real article falsely rejected by either recognizer.

Deletion checks:
- Bypassing Arc retry still passes the normal-answer, Stop, and truncation tests.
- Disabling both recognizers still passes their five negative controls and two article controls; both provider-positive tests fail.
- The retirement test “a second failure retires nothing” would pass without retirement, by inspection. Its positive companion detects removal.

**Validation:** 391 tests passed across eight focused files. Typecheck, scoped lint, doc links, and generated-note consistency passed. All temporary mutations were restored.

Could not run `tests/store-pg-session.test.ts`, Postgres concurrency/rollback checks, or live refetches.

ready