# Removing a runtime limit must remove its storage assumptions

Review of aecc39ac23fed764f5005605897252aee6c77601 found that an unbounded full run could disappear from scheduling evidence before it ended. No production incident was established; these are reproduced review defects.

The change removed the timeout and let a verified process resolve as running indefinitely, but the next boundary discarded that reading when its start was outside the 24-hour results window. A 25-hour surviving check therefore became invisible to a restarted loop. The 48-hour filename lookback independently hid fresh outcomes of sufficiently long runs. The seven-day sweep also deleted still-live checks and newly finished results based on their start time.

The class is **removing a producer bound while retaining consumers that depend on it**. Extending three hours to 48 hours preserved the same assumption rather than removing it. Existing tests checked the new resolver's answer in isolation; none round-tripped long runs through the store used by scheduling. The failing regressions cover live runs of 25, 100 and 240 hours, a month-long run finishing within the current window, stale finished evidence remaining excluded, and sweep preserving both a live run and a recent result with an old start.

The defect was exposed by aecc39ac23fed764f5005605897252aee6c77601, which declared runs unbounded. The store's filename filter originated in 139dc3eed (Readiness Stage 1), with the current location introduced by the 412cccc60 extraction. The repair removes the filename duration cutoff, retains running readings regardless of the results window, and ages retention from completion while keeping live records. A record that will not parse still goes by its start. Finished result age filtering and the deploy-evidence predicates remain unchanged.

Ranked prevention: (1) round-trip boundary tests at durations beyond every retention/window threshold, now implemented; (2) when removing a bound, trace every consumer of its start/finish timestamps, including retention and recovery; (3) a separate indexed running-job database was rejected because the retained per-run files can express this invariant without a second storage mechanism.

Related guard placement defect: `main()` called `ensureRunnerWorktree()` before `tick()`'s live-check guard; its existing-runner branch called `linkRunnerEnvLocal()`, which can replace an existing copy or link under a surviving check. The class is **a safety guard downstream of another entry point to the mutation it guards**. Startup preparation must pass through the same request/liveness decision as ordinary ticks. The producer's `cwd` is the checkout containing `scripts/readiness-run.ts` (`repoRoot()`), deliberately not the shell's working directory; fixture records must model that producer.

The tick also installed dependencies and migrated before deciding whether a request
was already answered or box health required waiting. A failing install could leave
an answered request pending indefinitely. Executing the tick with failing preparation
and reusable deploy evidence caught this; the pure decision tests could not observe
the order. Existing-runner preparation now follows the decision. First creation's
older setup path still prepares before health admission; that wider issue was reported,
not changed in this review.

Two smaller regressions in the same commit were reproduced and fixed: the new request
writer accepted relative store paths even though the loop refused them (**shared storage
identity enforced by only one participant**), and progress reported inactivity without
reporting recovery (**one-way reporting of a reversible state transition**).

I would check the consumer's input next time, not stop at the resolver's correct answer:
a correct reading that the next layer discards does not protect anything.

Parent: [readiness.md](../project/readiness.md).
