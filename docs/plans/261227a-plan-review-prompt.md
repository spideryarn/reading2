Review a plan before it is built. Repo: this checkout, branch of `quiet-background-checks`, base commit fee554708. Read-only.

The plan: docs/plans/261227a-quiet-background-checks-scripts-check-models-act.md (untracked).
Start with: scripts/overseer-watchdog.ts, scripts/overseer-watchdog-checks.ts, scripts/box-health.ts, scripts/box-notify.ts,
scripts/overseer-tools/{standing-jobs.md,feedback-sweep-once.sh,prompt-feedback-sweep.md}, scripts/overseer-feedback.ts,
tools/overseer/feedback-list.ts, scripts/feedback-questions.ts, docs/project/overseer.md, docs/project/feedback-reports.md,
docs/reusable/silent-success.md. That list does not limit scope.

Goal: on a quiet day the box makes close to zero Claude calls; new feedback is still picked up about as fast as now; a broken
check is loud and never reads as "nothing to do". Constraints, not mine to change: no edits to tools/fleet, tools/overseer,
gjd-remote, infra/hetzner or any systemd unit.

First, your own independent attack: ways this design loses work silently, repeats itself, wakes a model for nothing, or
is more machinery than the goal needs. Where you can write the fix, write it.

Severity: P0 loses or corrupts data or silently stops the checking; P1 a stated goal is not met in an ordinary case;
P2 worth fixing, not blocking; P3 taste. Give each finding an ID, the file and line that shows it, and the smallest change that settles it.
"No P0 or P1" is an acceptable verdict. End with a one-line verdict.

My own doubts, worth less than the above:
- hosting the needs script inside the watchdog and its liveness check inside box-health: is any single failure unseen?
- "told the Overseer in the last 12 hours" as the reason the sweep leaves a reply alone.
- holding an unchanged work list for 24 hours after a sweep that ended well.
- 40 minutes idle as "finished".
