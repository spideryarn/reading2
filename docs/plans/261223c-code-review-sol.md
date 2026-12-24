No P0/P1 found.

- **F4 — P2: The quiet-box reading can be stale at launch.** [The loop](/var/tmp/spideryarn-worktrees/readiness-workers/scripts/readiness-loop.ts:937) samples load before fetch and preparation, then uses it at line 985. On 16 cores, a sample of 4 still selects 8 workers if unrelated work raises load to 14 meanwhile; the later health gate permits that load. Consider bounding the sample’s age or revalidating before launch. This needs balancing against preparation’s own load.

- **F5 — P2: The performance acceptance criterion remains unproved.** The [plan](/var/tmp/spideryarn-worktrees/readiness-workers/docs/plans/261223c-readiness-check-takes-half-a-quiet-box.md:64) requires a full check comfortably below two hours. Worker selection alone cannot establish that, especially with the database lane remaining serial. The current postmortem correctly marks this evidence as pending. I did not run that check during the deploy.

- **F6 — P3: The wiring test checks source spelling rather than execution.** [The test](/var/tmp/spideryarn-worktrees/readiness-workers/tests/readiness-check-workers.test.ts:43) would remain green if `runReadinessCheck()` stopped spreading `extraEnv` into its child. A runtime propagation test would protect the actual contract.

- **F7 — P2, already corrected:** The requested commit claimed repeated two-hour voids establish slowdown rather than a hang, and implied the mitigation’s success was established. Follow-up commit `e4896b522` corrects both claims. No further edit needed.

Your other suspicions checked out:

- A temporary harness exercised the actual wrapper and check script with stubbed commands: `8` reached every step and the real Vitest config; the config consumed the variable, requested 8 parallel workers, and retained 1 private-database worker.
- The precheck’s nominal 2 does not alter its refusal decision today: refusal depends on capacity being below one. Vitest independently reapplies memory admission.

The exact requested test command produced **98 passed, 4 failed**. Three failures reported `spawnSync git EPERM`; one received empty subprocess output. Standalone probes reproduced those sandbox symptoms, and the failing tests and relevant helpers are unchanged by this commit.

**Changes:** none. No commit and no full-suite run.

READY