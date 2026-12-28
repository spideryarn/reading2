Review the code built from a plan, and fix what is wrong inside this stage.

Repo: this worktree, branch worktree-gjd-remote-several-accounts. The candidate is the newest commit,
HEAD: `git show --stat HEAD`, then `git show HEAD -- <path>`. Its parent is 439a6c5e1.
Plan: docs/plans/261228c-gjd-remote-look-files-both-ways-and-a-tell-that-explains-itself.md. Your own
plan review (P-F1 to P-F5): docs/plans/261228c-plan-review-astra.md; what was taken is in the plan.
Start with (this does not limit scope): scripts/gjd-remote-upload.ts, writeRemote / cmdUpload /
cmdDownload / cmdLook in scripts/gjd-remote.ts, lookCommand and lastLines in
scripts/gjd-remote-tmux.ts, noUsableClaude and claudeUnderPane in tools/fleet/steer.ts, carryBrief in
scripts/claude-session-move.ts, and their tests. Two items arrived after your plan review: the brief
(section 6), and docs/investigations/261228d-extra-account-stops-at-its-own-saved-output.md, whose
conclusions are part of the candidate: read it as a reviewer of the conclusions.

Setting: one user's CLI on a Mac laptop (Node, BSD tools) talking over ssh to one Ubuntu box (GNU
tools, tmux 3.4). "Simplest version first" is a house rule.

Rules: never run ssh, claude, or tmux against the default server; never touch ~/.claude*,
~/.claude-accounts, ~/gjd-remote or a live session. Do not commit. Do not edit scripts/overseer-needs.ts.
Tests run as `npm run test:control-plane -- tests/<one>.test.ts`; some spawn processes and may fail
only because of your sandbox, so say so when that is the likelier reason.
Fix what is inside this stage, narrowly, each with a test that was red first. Report, do not fix,
anything wider. Do not write any sentence that attributes a decision to Greg.

First attack it independently: how can ✓ be printed for a file that is not there and intact, how can
a file be replaced or written outside the checkout without being asked for, can `look` change or
type anything, can the new refusal text let a key out or name the wrong thing, can carryBrief lose or
overwrite a brief, and does any existing writeRemote caller behave differently? Then my own
suspicions, worth less:
- the inherited file descriptor's offset after hashing, on Node and macOS;
- `within` checks the folder before the bytes are sent: is what remains of the race worth saying?
- the "Ctrl-C" handling in cmdDownload.

Severity: P0 data loss, exploitable security, or service broadly unusable; P1 user-visible wrong
behaviour or a contract violated; P2 design or maintainability risk with no wrong behaviour today; P3
prose. IDs C-F1, C-F2, ... For each: the input that fails, what you changed, and the test. End with a
verdict: ship, ship with fixes, or rethink.
