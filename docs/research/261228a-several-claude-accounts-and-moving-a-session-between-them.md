# Several Claude accounts on one machine, and moving a session between them

Owned by [research.md](../project/research.md). Queue item `qi-ke3qxfrv`. Written 2026-12-28 from
five parallel Sonnet web-research passes (official docs and changelog first, then GitHub issues);
the lines marked **checked** were then read again at the source. The box runs Claude Code 2.1.358.
It feeds [261228b](../plans/261228b-gjd-remote-good-at-several-claude-accounts.md).

**What this is for.** Greg runs several Claude subscriptions on one box, one config directory each,
and wanted a command that moves a running session from one to another.

## What we take from it, in short

1. **A session no longer crosses accounts silently.** Since 2.1.339 the terminal stops at *"This
   session belongs to another account"* with three choices: exit, change login, or copy to the
   signed-in account and continue. The copy has a **new id**. **Checked**, and seen on the box the
   same day.
2. **`--fork-session` is the flag for the same copy**, and with it `--session-id` lets the caller
   choose the new id. The original transcript is left alone, which is a ready-made way back.
3. **The default retention is 30 days, applied by each session to its own `projects/`.** A config
   directory that shares history by symlink and has no `cleanupPeriodDays` can delete the shared
   history.
4. **`claude auth status` exits 1 when logged out, by design.** The JSON is the answer.
5. **Config directories are the only first-party way** to be signed in to several accounts. There is
   no switcher, and no first-party move.

## Resuming under another account

- 2.1.339 added the prompt, a "don't ask again" choice, and `CLAUDE_CODE_DISABLE_ACCOUNT_DIALOG=1`.
  2.1.341 made `claude -p` stop too, unless given that variable or `--allow-account-switch` (`-p`
  only). 2.1.347 extended the prompt to VS Code and background sessions.
  ([changelog](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md); **checked**)
- What it looks like on the box, 2.1.358, after the transcript is drawn (the Overseer, 09:27Z):

  ```
  This session belongs to another account
  Started as    another account
  Logged in as  <this account>
  ❯ Exit Claude Code
    Change login
    Copy to <this account> and continue
  ```

  The cursor starts on Exit, so a stray Enter ends the session. *Change login* would replace the
  login in that config directory. Unattended fleets have sat on this dialog for hours
  ([#115914](https://github.com/anthropics/claude-code/issues/115914), **checked**).
- There is no "continue this same session" choice
  ([#119315](https://github.com/anthropics/claude-code/issues/119315), open, **checked**). A commenter
  there says the environment variable keeps the same id. It is in the changelog and not in the
  environment-variable docs.
- The binary's own message is *"To continue in a copy on the current sign-in, add --fork-session"*
  (strings in 2.1.358; **checked**).
- **A 403 is possible.** *"Continuing a conversation from another organization can cause a 403 error
  on any model"*; the cure is a credential from the original organisation
  ([preserved thinking](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking#another-organization-403),
  **checked**). Nobody we found says how often. So a move needs a way back.
- **Earlier thinking is dropped**, without an error, for current models in another organisation (same
  page). Claude Code shows a notice
  ([#116006](https://github.com/anthropics/claude-code/issues/116006), **checked**).
- **The first turn is dear.** Prompt caches are per organisation
  ([prompt caching](https://code.claude.com/docs/en/prompt-caching)), so the whole history is read
  again on the new account. (Inference: a long conversation can take a real slice of its five-hour
  window.)
- `/login` in a running session is not a move: it replaces the credential for every session sharing
  that directory ([#113656](https://github.com/anthropics/claude-code/issues/113656)).
- Two processes on one id both write one transcript; there is no lock
  ([sessions](https://code.claude.com/docs/en/sessions)). So end the old one first.

## What survives an exit and a resume elsewhere

| | |
|---|---|
| conversation, model, permission mode | restored ([sessions](https://code.claude.com/docs/en/sessions)); `auto` only if the new account qualifies |
| "allow for this session" grants | lost in a copy (same page) |
| background shells, monitors | stopped at exit ([interactive mode](https://code.claude.com/docs/en/interactive-mode)) |
| queued, unsent messages | lost ([#100003](https://github.com/anthropics/claude-code/issues/100003)) |
| CronCreate and fixed `/loop` | restored unless expired; a self-paced `/loop` is lost ([scheduled tasks](https://code.claude.com/docs/en/scheduled-tasks)). Not established for a copy |
| Remote Control | stops when the account changes (changelog 2.1.340); turn it on again |
| claude.ai connectors, MCP sign-ins | belong to the account or its directory; sign in again with `/mcp` (inference) |
| rewind of files | snapshots are in `<config dir>/file-history/`, which is not shared, so probably lost (inference) |
| input history, task lists | per directory, so not carried (inference) |

## Retention

- `cleanupPeriodDays`: **default 30**, minimum 1, and 0 is a validation error
  ([settings reference](https://code.claude.com/docs/en/settings-reference)).
- A background sweep after a session starts, at most once per session. It deletes transcripts,
  subagent transcripts, tool results, file history, plans, tasks and more; it keeps `history.jsonl`
  and memory files ([claude directory](https://code.claude.com/docs/en/claude-directory)).
- If a settings file cannot be read or parsed, the sweep pauses. A **dangling symlinked**
  `settings.json` counts as absent, so 30 days applies: one reporter lost about 1,400 transcripts from
  history shared between logins, through a symlinked `projects/`
  ([#116529](https://github.com/anthropics/claude-code/issues/116529), an issue report).
- Other keys that decide what is written to shared history: `autoMemoryEnabled` (default true) and
  `autoMemoryDirectory` (default inside `projects/`).

## Asking who is signed in, and what a session is doing

- `claude auth status`: JSON by default, *"Exits with code 0 if logged in, 1 if not"*
  ([CLI reference](https://code.claude.com/docs/en/cli-reference)). We found no changelog entry that
  changed the exit code.
- `claude auth login` works over SSH: open the printed URL elsewhere and paste the code back
  ([authentication](https://code.claude.com/docs/en/authentication)).
- `claude agents --json` is *"the supported way to read session state from outside Claude Code"*:
  `busy`, `waiting` or `idle`, and `waitingFor`
  ([agent view](https://code.claude.com/docs/en/agent-view)). It has no field for background work, but
  an idle session with a background shell is listed as `busy` (seen on the box: its
  `sessions/<pid>.json` says `shell`).
- Ending one: `/exit`. We found no promise that SIGTERM saves an interactive
  transcript; in our spike it did (below).

## How other tools do it

- **claude-swap** ([readme](https://github.com/realiti4/claude-swap)), **clauth**
  ([readme](https://github.com/uwuclxdy/clauth)), **aisw** and **cc-account-switcher** swap the stored
  credential. For a fleet that changes every session at once, and since 2.1.353 running sessions may
  refuse to go on ([fork PR](https://github.com/dabirideji/claude-swap/pull/8)).
- **CCS** ([docs](https://docs.ccs.kaitran.ca/providers/concepts/claude-accounts.md)) uses one config
  directory per account, with sharing `projects/` as an opt-in: the shape we have. It tells you to
  resume under the owning account.
- We found **no tool that checks for idleness or background work** before moving a session.
- Terms: separate directories are documented for several accounts. The consumer terms say nothing
  explicit about holding or rotating several
  ([terms](https://www.anthropic.com/legal/consumer-terms)).

## What we could not find

A docs page for the account dialog; how often the 403 happens; whether two accounts in one
organisation trigger the dialog; any official word on sharing `projects/` by symlink.

## What we saw ourselves, 2026-12-28, on 2.1.358

A move done by hand on the box, and a spike with made-up accounts and a mock API, are written up in
[the plan § What we measured first](../plans/261228b-gjd-remote-good-at-several-claude-accounts.md#what-we-measured-first).
In one line: the explicit fork keeps the id you choose and the name you give, the original keeps every
message, and SIGTERM ends an idle Claude cleanly.

The hand move was between two real accounts. Anthropic accepted the copied history, and the
conversation was still working on the new account half an hour later. So the 403 above is possible, not
usual, on a sample of one.
