# gjd-remote, good at several Claude accounts

Queue item `qi-ke3qxfrv`, dispatched by the Overseer, 2026-12-28. Branch
`worktree-gjd-remote-several-accounts`. **Nothing here lands on `dev` until the server move is
finished and the freeze is lifted.** Status: built on its branch, not on `dev` (the freeze).

> If there's any way in which you can do this for me, that would be great. Maybe we need a command
> for it in gjd-remote if we don't already have one.
>
> — Greg, 2026-12-28

> And if there's anything we need to do to improve gjd-remote to make this easier in future, let's
> continue to invest in that CLI. With lots of Sonnet web research and input/reviews from GPT Astra.
>
> — Greg, 2026-12-28

## What this is for

Greg has more than one Claude subscription on the box. Each has its own *config directory* (its
login and settings); the conversation history in `projects/` is one shared directory. Today adding an
account hit a bug, the new account could have deleted shared history after 30 days, every new session
went to the new account, and moving a session was a list of steps by hand. The research is
[261228a](../research/261228a-several-claude-accounts-and-moving-a-session-between-them.md).

## What we measured first

**The hand move, on the box, 09:27-09:45Z** (the Overseer moved `faerest-server`, with Greg's yes, on
2.1.358). Resuming under the other account stopped at *"This session belongs to another account"*;
choosing *Copy to … and continue* led to a second question, and then:

- the conversation got a **new id**, while the process's command line still named the **old** one, so
  everything that reads the id off the command line was wrong;
- `--name` was lost (the copy was named after an old message, plus "(Branch)");
- the status line went from `wk 78%` to `wk 0%`, so it was reading the new account;
- the tmux variables had to be corrected by hand.

**A spike with two made-up identities**, scratch config directories, a mock API on loopback and no
route out, 2.1.358:

| Question | Answer |
|---|---|
| Does `--resume A --fork-session --session-id B --name n` work interactively? | Yes. The process, `claude agents` and the transcript all say B; the name is kept; A's bytes do not change |
| When is B's transcript written? | At the **first turn**, not at start. Until then B cannot be resumed |
| Does a signal end an idle Claude cleanly? | Yes. SIGINT and SIGTERM both exit in about 60 ms, print the resume line and leave the pane's shell usable |
| What does a 403 look like? | An `assistant` line in B with `isApiErrorMessage: true` and `apiErrorStatus: 403`; the session then reads `idle` |

**Not established:** the account dialog did not appear in the spike, so we have not seen that the
explicit fork goes past it. The binary's own advice (*"To continue in a copy on the current sign-in,
add --fork-session"*) says it does. The command therefore has to cope with a dialog, not assume none.

## The design

### A1. The login bug

`runAuthStatus` reads the JSON whatever the exit code, because exit 1 is documented as "not logged
in". Accepted: exit 0 with `loggedIn: true`, and exit 0 or 1 with `loggedIn: false`. Anything else,
`loggedIn: true` with exit 1 included, stays "unknown" and refuses the login as before.

### A2. The seed, and retention

- The seed also carries `cleanupPeriodDays`, `autoMemoryEnabled`, `autoMemoryDirectory` and
  `statusLine`. Still a list: `env`, `hooks` and `apiKeyHelper` can change who pays. Display
  preferences are left out.
- Retention is the one value an existing setting does not win on: it is **raised** to the shared
  directory's owner's when shorter. Unset counts as the documented 30; a value Claude Code would
  reject counts as wrong, never as unset.
- Settings are written **before** `projects/` is linked, so no moment exists with shared history and
  the default retention.
- One helper decides, used by the seed, by `check`, and by the check before every launch.

### B. `gjd-remote move <session> --account <name|ambient>`

One program on the box, `scripts/claude-session-move.ts`, run over ssh with a terminal, so that the
question, the checks and the keystrokes happen beside the tmux server.

1. **Look.** The session listing `gjd-remote ls` uses, plus `claude agents --json`. Refuse: not
   `idle` (a background shell reads as `busy`), a dialog open, no conversation id or folder, more than
   one pane, the Overseer, a process that is not in this session's pane, the account it is already on.
2. **Check the target** with the launcher's own `resolve` and `verify`. For `ambient`, its live
   profile must answer.
3. **Ask**, naming both accounts and what will not come along. `--yes` skips the question.
4. **Look again**, then end the old Claude with SIGTERM to that one process. A signal, not `/exit`:
   nothing is typed into Claude, so nothing can land in a half-written message or a dialog.
5. **Start the copy** from the pane's own shell prompt, by typing `bash <script>` with the guarded
   typing `resume-overseer` already has. The script clears `ANTHROPIC_*` and `CLAUDE_*`, sets the
   config directory (or none, for `ambient`), and runs
   `claude --resume <old> --fork-session --session-id <new> --name <session> -- <one short note>`.
   The note is a first turn on purpose: it writes the transcript, and it is the only thing that shows
   whether the copied history is accepted.
6. **Report what was seen**, in three separate claims: the process is running with that id under that
   config directory; that directory's live profile is the registered account; the first turn answered,
   or the error it got. It does not say "billed", which nothing here can see.
7. **Record** the new id and account in the tmux session, the old ones in `GJD_MOVED_FROM`, and both
   conversations in the account ledger.

If anything is uncertain it **stops and says where things stand**, with the way back.

**The way back: `gjd-remote move <session> --back`.** Ends the copy and resumes the *original*
conversation on its own account. It says first that turns made in the copy stay in the copy. Never
automatic: after an unclear failure, starting a second Claude is how two agents end up in one folder.

`tools/fleet/claude-argv.ts` learns `--resume A --fork-session --session-id B` as conversation B;
without that nobody could message a moved session.

### C. Choosing the account

- **`--account ambient`** names the usual login, for `new-claude` and `move`.
- **`reserved`**, an optional field on an account: `auto` never picks it, a name still does. Set with
  `claude-accounts add … --reserved yes`, and asked in the wizard. A field, not a new role: a new role
  makes older code refuse the whole registry, and the dashboard checks the two roles in five places.
- With every account reserved, `auto` uses the usual login, as it already does with no pool accounts.

**A question for Greg**, below.

### D. `gjd-remote add-account`

One laptop command: `claude-accounts add` on the box with a terminal, passing its flags through. The
sign-in link and the paste-back happen in that same window. It is safe to run again.

## Astra's ideas, and what we did with them

Asked before the plan was settled (`gpt-6-astra`, 2026-12-28).

**Taken:** `ambient` must be a cleaned and checked launch, not whatever the shell holds; the three
separate claims instead of "proof it bills the right account"; no automatic way back; the old id kept
as a record; the profile check may not count a 401 as proof; the ledger's old row closed and the new
one opened; retention validated in one helper; display preferences and `worktree` left out of the seed.

**Not taken:**
- *Make Greg type `/exit` first.* The refusals for busy, background work and dialogs are what the
  command is for, and a person at the keyboard is the one who would miss them. The signal removes the
  keystroke races that were the reason.
- *Refuse when every account is reserved.* Then reserving the only extra account would stop every
  ordinary launch, since the dispatcher and the dashboard always pass `auto`.
- *Refuse when messages are queued for the old id.* The send itself is now refused once the move
  begins (F1), and the queue then holds the message and says why.
- *Leave `statusLine` out.* Sessions work to stopping lines they read from it.

## Astra's plan review, and what changed

Verdict: ship with fixes. All five were right.

| Finding | What we did |
|---|---|
| F1: a queued message can land between the last check and the signal | The tmux session's conversation id is changed to the new one **before** the old Claude is ended, and `verifyTarget` in `tools/fleet/steer.ts` now reads that id before every send and refuses one that has changed. Then a pause, and a second look |
| F2: what `--back` needs was recorded too late | Recorded at that same moment. `--back` also works with the copy absent, or stopped at a dialog |
| F3: an idle session may have no saved conversation | `move` requires the saved file |
| F4: an account nobody used today has an expired login, and would be refused | `move` has Claude Code refresh it first, with one very small message, before anything is ended |
| F5: older code ignores or erases `reserved` | Merge order below, and in the owning doc |

## What was tested, and what was not

- `tests/claude-session-move.test.ts` drives the real program on a private tmux server with a stand-in
  Claude: there and back, every refusal, work arriving after the question, a Claude that will not
  stop, a dialog, a 403, an expired login. Three deliberate breakages were each caught.
- The same program moved the **real** Claude Code 2.1.358 there and back, with made-up accounts and a
  mock API.
- **Seen between two real accounts, in the move done by hand** (reported by the Overseer): Anthropic
  accepted the copied history. The conversation answered on the new account at once and was still
  working half an hour later; its `wk` went from 78% on the old account to 0%, then 1%. A plain resume
  did bring up the account dialog, in two steps.
- **Not tested: `gjd-remote move` itself between two real accounts.** It asks for the copy outright,
  so whether the dialog still appears there will be seen on its first real run. `add-account` and the ssh half
  of `move` have not been run from the laptop, because the box runs them from its primary checkout,
  which does not have them yet.

## Astra's code review, and what changed

Its verdict was *rethink*, on R1 and R7. It fixed most of what it found; these are the outcomes.

| Finding | Outcome |
|---|---|
| R1: the dashboard did **not** re-read the conversation id before a send. We had believed a comment | Fixed, in `steer.ts`, with a test. A send already past that check has three seconds to land. One slower than that could still be cut off: accepted |
| R2: `--back` could end a copy that was working, if its first message had failed | Fixed. Only a copy stopped at a dialog before it was ever saved may be ended without being idle |
| R3: two moves at once could put back each other's record | Fixed with a lock. We replaced Astra's, which a dropped connection would have left behind for ever, with the one the account ledger uses |
| R4: the pane or the process could have been replaced meanwhile | Fixed by checking the pane and the process's start time. Astra signalled through a Python helper; we took that out, because it guarded only the microseconds after the check |
| R5: several messages after the signal claimed more than was known | Fixed. If the old Claude never stops, `--back` sets the record straight |
| R6, R8, R9: reused ids, names with apostrophes, retention when the owner uses the default | Fixed |
| R7: somebody could start the same conversation by hand in the moment between the check and the launch | Accepted. The new id is minted for that move, so only `--back` is exposed, and only to a person typing that exact resume in the same second |

A second round said *ship with fixes*. All three are in: a move checks it still holds its lock before
it changes or ends anything; `--back` on a session that never left keeps the record, since that Claude
may stop later; and it refuses an account it cannot name instead of calling it `ambient`. A third, narrow look at
those three found two places where a move that had lost its lock could still write its metadata. Both
now ask the lock first.

## Merging it

1. Merge the branch to `dev` once the freeze lifts, and pull it in the box's primary checkout.
2. Restart the fleet dashboard, which holds its own copy of the account code.
3. `claude-accounts check`. It should pass; it now also fails on short retention.
4. Only then, if Greg chooses it:
   `claude-accounts add --name faerest --reserved yes` with the account's usual flags.
5. First real `move` on a session nobody would miss.

## Not worth building

- **A map from project to account.** `reserved` plus a name does it, until there are several.
- **Moving the Overseer, several sessions at once, or automatically when an account runs low.** Each
  needs a policy nobody has asked for.
- **Turning the account dialog off** (`CLAUDE_CODE_DISABLE_ACCOUNT_DIALOG`). It would keep the id, and
  skip a question that is Greg's to answer.
- **Sharing `file-history/`, prompts or plugins across accounts.** Losing rewind on a move is small.
- **Checking that work is pushed.** The folder does not move; nothing in it is at risk.

## Question for Greg

*Background.* An unnamed new session goes to `auto`, which spreads sessions over the extra accounts
and never uses the usual one (your choice of 2026-09-09, when there were several extras). Today there
is one extra, `faerest`, so **every** new session went to it.

- **Reserve it** *(recommended)*: new sessions use your usual account, and `faerest` is used only when
  somebody names it. Its week is kept for Faerest's work. Costs: when the usual account runs low,
  somebody has to say `--account faerest`.
- **Leave it in the pool**: every unnamed session goes to `faerest` until it is used up, and the usual
  account is used only when named.

What would decide it: whether that subscription is meant for one project, or is spare capacity.

## Stages

1. **Accounts** (A1, A2, C) in `scripts/claude-accounts.ts` and `tools/overseer/accounts.ts`. A1 is a
   commit of its own, so it can be taken before the rest. Red tests first.
2. **Move** (B): the argv reader, the program, the way back; driven for real against the mock.
3. **`add-account`, docs**, and Astra's code review.
