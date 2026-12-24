Two P1 findings block Stage 3 as written. No established P0.

1. **F1 — P1: a skipped step can hide an unfulfilled rebuild.**  
   [Stage 3, lines 65–68](/var/tmp/spideryarn-worktrees/feedback-750-failures/docs/plans/261224a-failed-jobs-on-the-shelf-what-each-was-and-three-fixes.md:65) compares step names without their outcomes.

   **Failing input:** an article already has a current Arc. A forced Arc regeneration fails. A later unforced `["arc"]` job skips the existing Arc and ends `done`. The proposed rule dismisses the regeneration failure, although nothing fulfilled that request.

   [stillForced](/var/tmp/spideryarn-worktrees/feedback-750-failures/src/jobs.ts:1271) explicitly preserves this distinction: artefact freshness cannot prove that a requested rebuild happened.

   **Smallest change:** require each forced step in the failed request to have status `done` in the successful job. A conservative first version can require `done` for every covering step.

2. **F2 — P1: matching step names conflates different requests.**  
   The `skim_brief` exception addresses one instance of a broader problem.

   **Failing input:** Illustrated fails with note A; another Illustrated job succeeds with note B. Both name `illustrated`, so Stage 3 removes A’s failure and Retry opportunity. Different frozen reader profiles create the same problem.

   [sameWork](/var/tmp/spideryarn-worktrees/feedback-750-failures/src/jobs.ts:4659) already treats profile, illustration note, source/upload and reset identity as meaningful distinctions.

   **Smallest change:** compare the relevant request identity fields as well as step coverage. A simpler initial scope is Arc-only failures retired by a later Arc step that actually completed.

3. **F3 — P2: “under 1%” is an assumption, not a measured result.**  
   [Line 60](/var/tmp/spideryarn-worktrees/feedback-750-failures/docs/plans/261224a-failed-jobs-on-the-shelf-what-each-was-and-three-fixes.md:60) squares an estimated failure rate from one miss in twelve.

   **Failing input:** articles whose count failures persist across consecutive draws. The second-call failure rate is then higher than the calculation assumes.

   **Smallest change:** label approximately 0.7% as conditional on independent draws and a true 1/12 failure rate; measure actual second-ask failures.

The causes have different evidential strength. The two bot-check classifications are supported by the reported captures and the absent registry entries. The Sources diagnosis has direct log evidence in the linked earlier plan. The Arc rerun establishes a real count-mismatch failure class, but cannot establish the historical job’s exact failure; retain that qualification throughout. The later successful Arc and persistent failed card support the retirement problem.

Stage 1’s narrow OpenReview conjunction does not establish a real-page false positive. Its callback name, status paragraph and login link do make it brittle, but another observed variant would justify broadening it. Keep an ordinary Turnstile form as a negative control.

Stage 2’s bounded second ask is reasonable. Explicitly thread `ctx.deadlineAt` through the pipeline’s Arc call: neither the current call nor `generateArc` accepts it. Preserve per-call ledger recording and sum all four token counters in the returned report. Two paid model answers are expected expenditure; this does not introduce a second ingest settlement.

I found no established deadlock against Retry: enqueue and both session settlement paths lock the article before job rows. Use a helper receiving the existing transaction for dismissal. Any failure there rolls back publication and settlement together; calling the public `forget` method would not participate in that transaction.

Read-only review at the supplied base. The permitted `tests/arc.test.ts` run passed all six tests; it does not exercise the proposed changes. No network or Postgres used.

not ready