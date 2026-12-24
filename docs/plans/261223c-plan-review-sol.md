The timeout diagnosis is supported: I found 111 completed loop attempts since 17 November, all void at **120m 10s**, with passing runs immediately beforehand on the same `eabe44fd` commit. A readiness-only worker override is a small, reasonable mitigation; the draft preserves memory admission and the serial database lane. No P0/P1 found.

- **F1 — P2: The explanation is more certain than the evidence.**  
  [Plan lines 8–28](/var/tmp/spideryarn-worktrees/readiness-workers/docs/plans/261223c-readiness-check-takes-half-a-quiet-box.md:8) establish a sustained regression, but the exact **09:38 onset** remains inferred from the clock warning and other jobs. Likewise, comparing different dates at 8 versus 2 workers does not establish that **1.37× is a lower bound**: background work, changed file contents and cache state remain uncontrolled. “Ruled out: a slow file” also exceeds what matching completed files from a killed run proves.  
  **What settles it:** qualify these conclusions and retain the underlying measurements; a matched comparison would establish the magnitude. The worker change does not require proving a host migration.

- **F2 — P2: The acceptance check could prove the override works without proving the loop selects it.**  
  [“Done when”](/var/tmp/spideryarn-worktrees/readiness-workers/docs/plans/261223c-readiness-check-takes-half-a-quiet-box.md:58) allows a check launched with the intended environment. But [the actual decision](/var/tmp/spideryarn-worktrees/readiness-workers/scripts/readiness-loop.ts:943) follows dependency installation, fleet compilation and database checks. Their recent activity contributes to `load1`; a quiet machine could conservatively fall back to 2 workers and retain the original failure. The synthetic threshold tests cannot establish whether this happens. **The risk is reasoned, not observed.**  
  **What settles it:** exercise the automatic selection after both cold and warm preparation, recording the sampled load, selected workers, actual admitted workers, phase durations and final verdict. Change the threshold only if those readings show a problem.

- **F3 — P3: State the deploy decision boundary precisely.**  
  [The costs paragraph](/var/tmp/spideryarn-worktrees/readiness-workers/docs/plans/261223c-readiness-check-takes-half-a-quiet-box.md:44) correctly accepts overlap, but “as every other run’s is” hides a distinction. Ordinary runs inspect the deploy lock when Vitest loads; readiness will choose before the full check’s typecheck/build stages. A deploy starting during those stages will therefore encounter a *newly starting* 8-worker suite: the injected explicit override bypasses the later yield.  
  **What settles it:** explicitly include that preparation window in the accepted cost. Mid-suite resizing would add substantial complexity and is unnecessary for this plan.

Read-only review completed; no files changed.

**READY**