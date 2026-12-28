# gjd-remote: look, files both ways, and a tell that explains itself

Dispatched by the Overseer, 2026-12-28, on top of
[261228b](261228b-gjd-remote-good-at-several-claude-accounts.md) and on its branch,
`worktree-gjd-remote-several-accounts`. **Nothing here lands on `dev` until the server move is
finished.** Status: built on its branch.

> if there's anything we need to do to improve gjd-remote to make this easier in future, let's
> continue to invest in that CLI. With lots of Sonnet web research and input/reviews from GPT Astra.
>
> — Greg, 2026-12-28

The list came from Faerest's main session, which ran into each of these the same day and says Greg
asked for minor improvements.

## 1. `tell` after a move

**What happened.** `faerest-server` was moved by hand. Its tmux variable `CLAUDE_SESSION_ID` holds
the new conversation id and its process's command line still holds the old one, so `verifyTarget`
(`tools/fleet/steer.ts`) refuses, correctly. The sentence it gives is no help: it looks for a Claude
by searching command lines for the id it *expects*, finds nothing, and says no Claude is there.

- **Prove** `gjd-remote move` does not do this: after a move, and after `--back`, the real
  `verifyTarget` accepts the session, on the private tmux server the move tests already use.
- **Say what is there.** On that refusal only, read the command line of everything under the pane
  (the process table is already in hand) and name the live Claude found, its pid and its id, and the
  two ways to put it right. This replaces the clause that could only see a Claude whose command line
  happened to quote our id.
- After a proper move the dashboard's list is up to a minute behind, and the refusal for that says so.
- **Unchanged:** the refusal code, and every check that decides whether a key is sent.

## 2. `gjd-remote look <session> [-n N]`

Prints the last N lines (default 40) of a session's active pane, with `tmux capture-pane -p -S -N`: no
client attaches, so nothing resizes, and nothing is sent. Trailing blank lines are dropped, control
characters escaped. On tmux's alternate screen it asks for no history, because what tmux has there is
the shell's, from before the program started.

## 3. Files both ways

- `upload <file> --to PATH`. Relative is under the checkout and may not climb out of it; absolute or
  `~/` is that path on the box, and needs no repo because the path is the address. Relative stays
  inside the checkout once links are followed, checked on the box before a folder is made. A trailing `/`
  means "in this folder". A flag and not a second argument: `upload a.png b.png` must stay a refusal.
- `download <path> [--to LOCAL]`, the same path rules on the box side; into the current folder.
- **Streaming:** the file itself becomes ssh's stdin (or stdout), so it is never held in memory.
- **Checksum:** `remoteWriteScript` compares a sha256 where it compared a byte count, for every
  caller, before it publishes. `download` asks the box for the sha256, streams into a 0600 staging
  file beside the destination, hashes that, and only then links it into place. ✓ prints after that.
- Neither replaces a file without `--force`. `upload` also asks first, so that 50 MB is not sent
  only to be refused; the `ln` that decides is unchanged.
- The one rule `upload` has about secrets is kept for every relative path: the repo is verified. An
  absolute path is the exception, and is printed.

**Why not rsync or scp.** We already have the staging, the 0600 and the atomic no-overwrite publish,
tested. scp has no checksum and no "do not overwrite"; rsync skips an existing file silently.

**Folders: passed over.** The refusal prints the `tar` line to paste. Packing a folder for somebody
sends whatever is in it, `.env.local` included, and unpacking one needs its own no-overwrite rule.

## 4. `tell` with several lines

`--join` sends them as one line, joined with spaces. Without it the refusal names `--join`, and the
other way, `upload` the text and `tell` the session where it is. A file sent automatically was the
other candidate: more parts, a folder to clean up, and those two commands already do it.

## 5. A receipt: passed over

The plan was to look for the message in the dashboard's `/api/messages` after sending. Astra's plan
review showed that cannot be honest: with two identical messages, an earlier one that was still queued
can arrive after this send and be taken for it, and nothing the endpoint returns tells them apart. The
text is also cut at 2,000 characters while a message may be 4,000. A receipt needs a mark carried in
the message, which every reader would then see. `look` answers the question for a person.

## 6. The brief, after a move

Added by the Overseer the same day. `scripts/overseer-needs.ts` watches only conversations with a brief
in `~/gjd-remote/prompts/<name>-<uuid>.md`, so a moved session dropped out of it. `move` and `--back`
now copy the brief to the id about to run. What else is keyed on the launch uuid:

| | Matters after a move? |
|---|---|
| the brief's file name | yes; fixed |
| `reservations.ndjson` | already handled: `move` writes the new id's row |
| messages queued on the dashboard | known: held, not sent to the copy |
| the Overseer's register, and the holds | no: keyed on the tmux session |
| the laptop's launch log | cosmetic: the original reads "ran", not "running" |
| the job file | no: only read while a `--wait` is sleeping, by its folder |

## 7. An extra account stops at its own saved output

Also from the Overseer. Investigated; no setting changed, by agreement with the Overseer:
[261228d](../investigations/261228d-extra-account-stops-at-its-own-saved-output.md).

## Astra's plan review

Verdict: ship with fixes. All five taken: the receipt dropped (P-F1, P-F2), relative paths checked on
the box with links followed (P-F3), history in `look` (P-F4), and the rule for absolute paths written
as one rule (P-F5). It leaned towards packing a folder into an archive for the sender; not taken, for
the reason in 3. The review is [261228c-plan-review-astra.md](261228c-plan-review-astra.md).

## Astra's code review

Verdict: ship with fixes, and it made them, each with a test that was red first. The brief's copy could
overwrite another brief (C-F1, C-F2). A checkout that vanished mid-command turned the inside-the-checkout
check into "anywhere" (C-F3). A background helper could be named instead of the live Claude (C-F4). An
empty pane read as one line (C-F5). Accepted and written in the doc: that check is made once, so a
folder swapped for a link in the same moment gets past it (C-F6). The experiment's script and output
are now kept beside the investigation (C-F7). The review is
[261228c-code-review-astra.md](261228c-code-review-astra.md); the class is in
[the postmortem](../postmortems/261228b-a-checked-identity-must-survive-the-write.md).

Its [second round](261228c-code-review-2-astra.md) confirmed the fixes and found nothing new in the
code. It asked for three claims in the investigation and the doc to say no more than was measured
(C-F8 to C-F10); done.

## Not tested

The laptop side on macOS, a real ssh connection, `look` and `tell` against a live session, and the bind
mount.
