Fixed **10 findings: one P0, six P1s, three P2s**. Locations below refer to commit `b679f5291`. Every fix has a regression observed failing first.

| ID | Severity | Original location | Reproduction and fix |
|---|---|---|---|
| Q1 | P0 | `scripts/overseer-needs.ts:439` | Uncertain delivery followed by an expired receipt marked a one-shot sweep notification “said” without confirmed delivery. **Fixed:** retains a persistent unhealthy state and never reposts automatically. |
| Q2 | P1 | `scripts/overseer-needs.ts:183` | A past wake-up with `overdue:false` suppressed idle-session review forever. **Fixed:** only a future wake-up suppresses review. |
| Q3 | P1 | `scripts/overseer-needs.ts:137` | A briefed session with an unreadable role disappeared into an empty result. **Fixed:** fails the reading, preserving existing needs. |
| Q4 | P1 | `scripts/overseer-needs.ts:441` | Delivery at 00:00, reply at 00:01, confirmation at 00:10 caused a false stuck alarm. **Fixed:** checks responses from the original attempt’s timestamp. |
| Q5 | P1 | `scripts/overseer-needs.ts:370` | A real assistant turn followed by a 9 MiB tool result returned “no turn.” **Fixed:** progressively widens the read; incomplete or unreadable evidence returns unknown. |
| Q6 | P1 | `scripts/overseer-needs.ts:474` | A failed lookup returned `ok`, including in manual mode. **Fixed:** returns `unknown`. |
| Q7 | P1 | `scripts/feedback-questions.ts:506` | A published question without its local file produced an empty JSON result. **Fixed:** refuses the incomplete reading and names the missing file. |
| Q8 | P2 | `scripts/overseer-needs.ts:403` | Invalid saved timestamps passed validation; `NaN` comparisons disabled reminders or overdue alarms. **Fixed:** validates durable state before acting. |
| Q9 | P2 | `scripts/overseer-needs.ts:480` | `overseer-watchdog.service-review.scope` passed timer authorization. **Fixed:** requires the exact cgroup path segment. |
| Q10 | P2 | `scripts/feedback-questions.ts:483` | An abuse entry without an ID silently acquired its first 40 characters as an identity. **Fixed:** rejects the malformed entry. |

Evidence commands included targeted control-plane Vitest runs for needs, gate, wrapper, watchdog, box jobs and systemd tests; app runs covered feedback questions and `last-runs`. Seven control-plane files passed **297 tests** before the final added regression; the final needs rerun passed **60/60**, feedback questions **42/42**, and isolated `last-runs` **1/1**. Typecheck passed; scoped lint had advisories only.

Crash probes confirmed that failed envelope persistence prevents posting, and failed persistence after delivery retains the same request ID. No further ordinary duplicate-typing path was found.

Live `/api/state` was unreachable. Eight app-command tests failed under sandbox IPC/Git restrictions. No commits, pushes, live messages, frozen-path edits, or writes under `~/.overseer` occurred.

**Verdict: all ten findings fixed; no known remaining P0/P1 in the reviewed scope, subject to the live-verification limits above.**

Files changed:

- [scripts/overseer-needs.ts](/var/tmp/spideryarn-worktrees/quiet-background-checks/scripts/overseer-needs.ts)
- [scripts/feedback-questions.ts](/var/tmp/spideryarn-worktrees/quiet-background-checks/scripts/feedback-questions.ts)
- [tests/overseer-needs.test.ts](/var/tmp/spideryarn-worktrees/quiet-background-checks/tests/overseer-needs.test.ts)
- [tests/feedback-questions.test.ts](/var/tmp/spideryarn-worktrees/quiet-background-checks/tests/feedback-questions.test.ts)