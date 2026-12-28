# A session on an extra account stops at its own saved output

2026-12-28, for the Overseer. `faerest-server` stood at a permission prompt for 70 minutes on a
read-only `sed` of its own `tool-results/<id>.txt`. **Status: the cause is shown, and no
setting changes for now.** Belongs to
[261228c](../plans/261228c-gjd-remote-look-files-both-ways-and-a-tell-that-explains-itself.md).

## The cause

Claude Code lets a session read its own saved output without asking. It checks two paths, the one
asked for and the one it resolves to
([docs](https://code.claude.com/docs/en/permissions#symlinks)). On an extra account `projects/` is a
link to `~/.claude/projects`, so the resolved path is outside that account's own folder and inside
`.claude`, which is protected. "`permissions.allow` rules in settings files do not pre-approve
protected-path writes" ([docs](https://code.claude.com/docs/en/permission-modes#protected-paths)), and
Claude Code counts a `sed` that could write as a write. Reported upstream and open:
[#98044](https://github.com/anthropics/claude-code/issues/98044).

## What was tried

The real Claude Code 2.1.358, a scratch home folder, an empty environment, a made-up key and a mock
API on loopback that asked for each command in turn. The table is auto mode, as our sessions run.
*Checked* means it goes to auto mode's own safety check, which could not run against the mock; live,
that check normally answers by itself. **Stops** means a person must answer.

| Command on the session's own saved output | one folder, not shared | shared by a link (today) | link, plus the entry below | both accounts linked to a folder outside `.claude` |
|---|---|---|---|---|
| Read tool | runs | runs | runs | runs |
| `cat`, `grep`, `head`, `sed -n '1,5p'` | runs | checked | runs | checked |
| `sed 's/a/b/'` | checked | **stops** | **stops** | checked |
| `sed -n '$p'` piped into `head` | checked | **stops** | **stops** | checked |

An `Edit(…)` entry and `additionalDirectories` did not clear the two that stop either. The script is
[`…-harness.mjs`](261228d-extra-account-stops-at-its-own-saved-output-harness.mjs) (copy it to a
scratch folder first: it makes its homes beside itself; arguments are layouts, modes, allow entries and
an additional directory) and the raw output
[`…-results.txt`](261228d-extra-account-stops-at-its-own-saved-output-results.txt). Its `bind` layout
never ran.

**On the live extra account**, by the Overseer the same day: `claude -p --model haiku
--permission-mode auto` on `faerest-server`'s own saved output. One run each, so single observations.

| Command | |
|---|---|
| `sed -n '1,2p' FILE` into `head`; `grep -n -A3 … FILE` into `head`; `awk '/X/{p=1} p' FILE` into `head` | ran |
| `sed -n '/NEXT RUN/,$p' FILE` into `head`, alone or with `f=FILE` first | refused, "requires approval" |
| the same, with `Read(//…/projects/<folder>/**)` allowed under both spellings, with or without `additionalDirectories` | refused |
| the same `sed` on a file in `~/faerest-jobs` | ran |

These commands were not in the script, and their output was not kept. They suggest that plain reads
pass auto mode's check, and that a `$` address is what does not.

## The choices

1. **One permission entry**, in the extra account's `settings.json`, under `permissions.allow`:

   ```
   "Read(~/.claude/projects/*/*/tool-results/**)"
   ```

   It covers saved output only, not conversations, though any session's and not just its own.
   **It would not have prevented a stop like today's.** What it buys is that the ordinary reads need
   no check at all.
2. **Share the history with a bind mount instead of a link.** The kernel makes one folder appear in
   two places, so Claude Code should see an ordinary folder, the first column. **Not tested**: it
   needs root, and the box does not allow it in a sandbox. Costs: a line in `/etc/fstab` and in
   `infra/hetzner`, a change to the seeding and to `check`, and one new failure: if the mount is
   missing after a reboot, the account quietly starts a separate history.
3. **Move the shared history out of `.claude`** and link both accounts to it. Tested, and
   the commands that stop today went to auto mode's check instead, which could not answer here; but it moves the live history, and the usual account's plain reads would then go
   through the check, which they do not today.
4. **Change no settings**: tell sessions to use the Read tool on saved output. Free, and works only
   when they remember.

**Recommended: 4 now, and 2 if it happens again**, tried first on the new server, where there is
nothing to lose. The Overseer agreed, 2026-12-28; 2 is not queued. 1 is harmless and does not fix this. The Overseer's check for stopped sessions limits
the damage meanwhile, and `move` now keeps a session inside it.
