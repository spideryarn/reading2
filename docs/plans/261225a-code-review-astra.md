Fixed these findings, most serious first:

1. **P1 — Long runs disappeared from scheduling evidence.** The 24-hour filter hid live runs; the 48-hour lookback and retention sweep could hide fresh results. Removed the duration cutoff, preserved live records, and based completed-record retention on finish time.
2. **P1 — Startup bypassed the runner guard.** It could replace `.env.local` beneath a surviving check. Moved setup behind the request/live-check guard. Unreadable history now prevents checkout mutation or launch.
3. **P2 — Preparation preceded the decision.** A restart could install/migrate unnecessarily, even when evidence already answered the request or health required waiting. Reordered existing-runner preparation after those decisions.
4. **P2 — Relative request paths silently targeted another store.** Added absolute-path validation.
5. **P3 — Recovery messages and documentation were incomplete.** Restored `OUTPUT RESUMED`, corrected stale comments, and clarified `--once`.

Regression cases failed before their fixes. Added coverage for requests arriving during preparation and for avoiding retries after a claimed launch fails.

**The deploy gate was not weakened:** its predicates remain unchanged, completed evidence retains the 24-hour freshness requirement, and unfinished runs cannot become passing evidence.

Wider issues reported, unchanged: first-time runner creation still prepares before health admission; unreadable `/proc` can cause PID-only identity fallback.

Validation:

- Requested four test files, one worker: **411 passed, 8 failed** in existing subprocess/FIFO tests, with `EPERM` and missing child output/store errors. Both deploy files passed.
- Final focused checks: **62 passed**.
- Full typecheck script and final tests-project typecheck passed.
- Scoped lint: advisory findings only; `git diff --check` passed.

Recorded the [root causes](/home/greg/code/spideryarn2/.claude/worktrees/readiness-on-request/docs/postmortems/261225a-unbounded-readiness-runs-hidden-by-window.md). No commit, loop startup, full-suite run, or frozen-directory edits.