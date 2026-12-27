Review the code of docs/plans/261227a-quiet-background-checks-scripts-check-models-act.md, and fix what you find inside its scope.

Subject: commit b679f5291 in this worktree (`git show b679f5291`); HEAD adds only a merge of origin/dev. The plan review was
docs/plans/261227a-plan-review-sol.md and the plan says how each finding was settled. The implementation is what counts; do not take the plan's word for it.

Start with: scripts/overseer-needs.ts, scripts/overseer-feedback-gate.ts, scripts/overseer-questions.ts,
scripts/overseer-tools/feedback-sweep-once.sh, scripts/overseer-watchdog.ts, scripts/overseer-watchdog-checks.ts, scripts/box-health.ts,
scripts/feedback-questions.ts (--json), scripts/readiness-report.ts (last-runs), and their tests. That list does not limit scope.

What it must do: a quiet box makes no model call and sends no message; each kind of action gives one message, not repeated every
run; a broken check is loud and never reads as "nothing to do"; new feedback still starts a sweep within six hours; only the
systemd run may type into the live Overseer session.

First your own independent attack on the code: run it, write probes, look for a state where work is lost without a sound, where
it wakes a model for nothing, or where it types twice. Then the rest.

You may edit files inside this change (not tools/fleet, tools/overseer, gjd-remote, infra/hetzner or any systemd unit: frozen).
Fix with a test that fails first. Report anything wider instead of changing it. Do not commit, push, send a message to the live
Overseer, or write under ~/.overseer: use a temporary OVERSEER_STORE_DIR. Do not run full suites; run
`npx vitest run --config vitest.control-plane.config.ts <files>` for these tests, `npx vitest run <files>` for the app's.

Severity: P0 loses work or stops the checking silently; P1 a stated goal is not met in an ordinary case; P2 worth fixing; P3 taste.
Give each finding an ID, file and line, what you ran to show it, and whether you fixed it. "No P0 or P1" is an acceptable verdict.
End with a one-line verdict and the list of files you changed.

My own doubts, worth less than the above:
- readNeeds and the unattended() rules against what /api/state really returns (http://127.0.0.1:8787/api/state is readable).
- overseerTurnSince when the transcript's tail is large tool output.
- the order: marks saved, message written down, posted, heartbeat written last.
- isTheTimersRun() reading /proc/self/cgroup.
