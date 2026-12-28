Review a short plan before it is built. Change no files.

Repo: this worktree, branch worktree-gjd-remote-several-accounts, base commit 439a6c5e1.
Plan: docs/plans/261228c-gjd-remote-look-files-both-ways-and-a-tell-that-explains-itself.md (untracked).
Start with (this does not limit scope): scripts/gjd-remote.ts (writeRemote, cmdUpload, cmdTell, the
argument switch), scripts/gjd-remote-upload.ts, scripts/gjd-remote-tell.ts, tools/fleet/steer.ts
(verifyTarget, noUsableClaude), tools/fleet/transcript.ts and the /api/messages handler in
tools/fleet/server.ts, scripts/claude-session-move.ts, tests/claude-session-move.test.ts.

Setting: one user's CLI on a Mac laptop talking over ssh to one Ubuntu box. "Simplest version first"
is a house rule. The person asked for five SMALL things, to be weighed: tell me if any item is not
worth its code, or if a smaller version does most of it. Do not run tmux, ssh, claude, or anything
that touches ~/.claude*, ~/.claude-accounts or a live session. You may run one test file with
`npx vitest run tests/<one>.test.ts`.

First attack the plan independently: what will be wrong, silently successful, or unsafe if it is
built as written? Trace claims through the code rather than the comments. Then these, which are only
my own suspicions and worth less:
- Is "seen in the conversation" an honest claim from /api/messages: truncated text, 12-turn limit,
  plainText scrubbing, queued messages, clock differences, two identical messages?
- Does replacing the byte count with sha256 in remoteWriteScript weaken or break any caller?
- Passing over folders (my decision, not the user's; one of the two real transfers was a folder).
- An absolute --to needing no repo identity (also my decision).

Severity: P0 data loss, exploitable security, or service broadly unusable; P1 user-visible wrong
behaviour or a contract violated; P2 design or maintainability risk with no wrong behaviour today;
P3 prose. Refuse only on an established P0 or P1. Give each finding an ID (P-F1, P-F2, ...), the input
under which the plan fails, and the smallest change that closes it. End with a verdict: ship, ship
with fixes, or rethink.
