# Worktrees

Parent: [dev-and-deployment-overview.md](dev-and-deployment-overview.md).

A dozen agents share one checkout of this repo, and almost every git rule in
[AGENTS.md § Working in a tree several agents share](../../AGENTS.md#working-in-a-tree-several-agents-share)
exists because of that one fact. The bans on throwing work away, and on switching branches, are there
not because those commands are dangerous in general but because **somebody else's uncommitted work is
in this tree and there is no second copy**. Worktrees are the fix: one tree per agent, so those
commands become ordinary again.

The design, the measurements and everything that was considered and rejected are in
[260828r-worktrees.md](../plans/260828r-worktrees.md). **This doc is the operational half**: what is
true today, what was decided, and the two runbooks — both now run.

## In this doc

- [§ Where this stands](#where-this-stands) — which script or hook does what; what is still unbuilt
- [§ Starting one](#starting-one) — the four commands; where the tree lands on the box; resuming a named tree; why a subagent loses its shell
- [§ Why a worktree branches from HEAD, then merges the remote](#why-a-worktree-branches-from-head-and-then-merges-the-remote) — what `worktree:setup` merges, and why not `baseRef: "fresh"`
- [§ What a worktree costs](#what-a-worktree-costs-measured-rather-than-assumed) — setup time, disk, and which test files are red on a fresh tree
- [§ What Greg decided, 2026-09-01](#what-greg-decided-2026-09-01) — push straight to `dev`, shared Supabase, design for more than ten
- [§ The workflow](#the-workflow) — merge `origin/dev`, push `HEAD:dev`, three-dot diffs
- [§ Removing one](#removing-one) — `npm run worktree:remove`, what it proves, what it cannot
- [§ Before you remove one](#before-you-remove-one) — `worktree:check`, each blocker, the `.gitignore` rule, `.env.local — DIFFERS`
- [§ `ExitWorktree` refuses](#exitworktree-refuses-for-two-reasons-that-are-not-about-your-work) — the two scary-looking refusals
- [§ Sweeping them up](#sweeping-them-up) — `worktree:sweep` from the primary; ghosts
- [§ The database: one stack, and a lease](#the-database-one-stack-and-a-lease) — the unbuilt lease; why not a stack or a schema per worktree; the `busy` job-cap trap
- [§ Ports and the ceiling](#ports-and-the-ceiling) — the 5273–5303 range, the port warning, "whose server is this?"
- [§ Runbook A](#runbook-a-flip-the-trunk-to-dev-done-2026-09-02) — flipping the trunk to `dev`, and what `deploy` refuses (history)
- [§ Runbook B](#runbook-b-the-mac-done-2026-09-01) — the Mac move out of Dropbox (history)
- [§ Traps](#traps) — empty `data/`, two-dot diffs, scanners walking into worktrees, timing numbers

## Where this stands

**`claude --worktree <name>` plus `npm run worktree:setup` works end to end**, including sign-in.
The trunk is `dev` as of 2026-09-02 ([Runbook A](#runbook-a-flip-the-trunk-to-dev-done-2026-09-02)).
What is built:

| | |
|---|---|
| [`scripts/lockfile.ts`](../../scripts/lockfile.ts) | Atomic file lock. **Never steals a stale lock** — so a `SIGKILL`ed holder leaves a file a human must `rm`, and the error message says which. Deliberate: never two writers. |
| [`scripts/worktree-admin.ts`](../../scripts/worktree-admin.ts) | Forced removal of a throwaway worktree, a `--porcelain -z` parser, and `ghosts()`, which the sweep now uses. |
| [`scripts/worktree-remove.ts`](../../scripts/worktree-remove.ts) | `npm run worktree:remove` — **the** way a worktree is removed. Re-runs every guard, proves the branch landed before deleting it, and refuses with a reason otherwise. See [Removing one](#removing-one). |
| [`scripts/worktree-inuse.ts`](../../scripts/worktree-inuse.ts) | Is anybody still in this tree, and is its **owner** the one asking? Reads the `(pid, start)` out of the worktree lock and looks for that pair in the caller's ancestor chain. See [Removing one](#removing-one). |
| [`scripts/worktree-sweep.ts`](../../scripts/worktree-sweep.ts) | `npm run worktree:sweep`, run in the **primary**: which trees have landed. Owns only what one tree cannot see — enumeration, ghosts, whether anybody else is in a tree — and asks `worktree:check` everything else. Its `remove` verb now forwards to `worktree:remove`. See [Sweeping them up](#sweeping-them-up). |
| [`scripts/deploy-checks.ts`](../../scripts/deploy-checks.ts) | `DEPLOY_SOURCE_BRANCHES` and `deployBranchProblem` — `npm run deploy` accepts **`dev` alone** since the flip, and refuses `main` and any `worktree-*` branch by name. Plus `trunkGap`, below. |
| the `level with origin/dev` gate | **Being on the trunk is not being level with it.** `preflight` only ever compared against `origin/main`, which proves the candidate contains current *production* and says nothing about current *trunk* — so a stale `dev` could promote code missing commits that had landed, and report success. The gate requires the captured sha to equal a freshly fetched `origin/dev`, and fails closed if the trunk cannot be read. Forcible as `--force-gate='level with origin/dev'`. |
| [`vercel.json`](../../vercel.json) | `git.deploymentEnabled` is default-deny — `{"**": false, "main": true}` — so only production builds. |
| [`.gitignore`](../../.gitignore) | `.claude/worktrees/` — where `claude --worktree <name>` puts a worktree. Ignored rather than merely untracked, because the primary would otherwise see every peer's whole checkout as untracked files and the commit recipe leans on `git status` being readable. |
| [`.worktreeinclude`](../../.worktreeinclude) | `.env.local` and `.env`, copied into each new worktree. `.env.prod` deliberately absent. **It is no longer true that this is what stops a worktree deploying** — `deployBranchProblem` refusing `worktree-*` by name is. The deploy lock used to fail earlier still, because a linked worktree's `.git` is a *file* and the lock could not be written inside it (`ENOTDIR`, measured 2026-09-03) — **fixed on 2026-09-04 in `4405df8e`**, which resolves the path with `git rev-parse --git-common-dir`, so every worktree now contends for the primary's one lock rather than each quietly taking its own. Since 2026-09-03 `readEnvProd` ([`src/env.ts`](../../src/env.ts)) reads the **primary's** `.env.prod` when this one has none, so `npm run stripe:setup -- --prod` does work from here; it prints which file it read, on purpose. The absence is now one barrier among two rather than the barrier. |
| [`scripts/typecheck.ts`](../../scripts/typecheck.ts) | `.claude/worktrees` in `SKIP_PATHS`. **The one scanner that actually walks in** — it recurses from the repository root, so a worktree's `tsconfig.json` became a project of the primary's. A **joined path, not a basename in `SKIP`**, because `.claude/` also holds the tracked hooks and settings, and skipping every directory of that name would hide a TypeScript hook added there later. biome, knip and jscpd need nothing: their globs are anchored allowlists. |
| [`vite.config.ts`](../../vite.config.ts) | `server.watch.ignored` gains `**/.claude/worktrees/**`, so a peer's keystrokes do not reload your page. Plus a startup warning when the port is not allow-listed — see [Ports and the ceiling](#ports-and-the-ceiling). |
| [`scripts/worktree-port.ts`](../../scripts/worktree-port.ts) | The range, `PRIMARY_PORT`, `portInRange`, `parseDevPortEnv` and `allowListedPorts`. **No allocator**: Greg redirected the design to dynamic allocation on 2026-09-01, and the reservation, its tests and an export added to `lockfile.ts` for it were deleted — see [Ports and the ceiling](#ports-and-the-ceiling). |
| [`supabase/config.toml`](../../supabase/config.toml) | `additional_redirect_urls` covers **5273–5303**, matching `DEV_PORT_RANGE` exactly, so sign-in works on whichever port a worktree lands on. GoTrue bakes the list in at start, so editing it needs a Supabase restart. |
| [`scripts/worktree-setup.ts`](../../scripts/worktree-setup.ts) | `npm run worktree:setup`, run **inside** a worktree. Merges `origin/dev`, installs dependencies, materialises the corpus, builds what the test suite reads ([`worktree-builds.ts`](../../scripts/worktree-builds.ts)), and says what is still missing. **Refuses in the primary**, because it runs `npm ci` — see below. |
| [`scripts/worktree-setup-bootstrap.mjs`](../../scripts/worktree-setup-bootstrap.mjs) | Where `npm run worktree:setup` actually starts, and **plain Node on purpose**: the script above needs `tsx` and a package, and a new tree on `/var/tmp` has no `node_modules` of its own nor an ancestor's to borrow, so until 2026-10-05 the command that installs dependencies failed with `tsx: not found` for want of them. With no finished install it runs `npm ci` first — **only in a linked worktree, never the primary** — then hands over, and [`worktree-deps.ts`](../../scripts/worktree-deps.ts) lets setup skip its own install when the merge did not move the lockfile. Do not import a package into it. |
| [`scripts/worktree-freshen.ts`](../../scripts/worktree-freshen.ts) | The merge, on its own: fetch `origin/dev` and merge it into the worktree's branch, refusing over modified tracked files and stopping on a conflict. Why the merge rather than a different `baseRef` is [below](#why-a-worktree-branches-from-head-and-then-merges-the-remote). |
| [`scripts/corpus-materialise.ts`](../../scripts/corpus-materialise.ts) | The corpus copy, extracted from `deploy.ts` so the gate and the setup script share one implementation rather than two that drift. |
| [`scripts/worktree-check.ts`](../../scripts/worktree-check.ts) | `npm run worktree:check`, run **inside** a worktree — or from the primary as `npm run worktree:check -- --root <tree>`, which refuses anything but the top of one of this repository's work trees: **is it safe to delete this directory?** Reads only. Fails closed on every unknown, and the part no other signal covers is the gitignored one — it compares `data/` and `output/` against the committed fixture corpus file by file, so a pipeline run nobody committed shows up as a blocker rather than as silence. See [Before you remove one](#before-you-remove-one). |
| [`.claude/hooks/primary-checkout-notice.sh`](../../.claude/hooks/primary-checkout-notice.sh) | `SessionStart` hook: in the primary it prints one line telling the agent to call `EnterWorktree` before editing code; in a worktree it says nothing. A nudge, not a refusal — Greg, 2026-09-02: a SessionStart print, "but not a hard refusal". |
| [`.claude/settings.json`](../../.claude/settings.json) | `worktree.baseRef: "head"` — worktrees branch from the primary's local `HEAD`, not from the remote, and `worktree:setup` then merges `origin/dev` on top. See [below](#why-a-worktree-branches-from-head-and-then-merges-the-remote). |

The tests for all of it are `tests/worktree-*.test.ts` (admin, builds, check, freshen, inuse, port,
remove, roots, setup-bootstrap, sweep).

Still to build: an identity endpoint —
[the plan's work list](../plans/260828r-worktrees.md#what-is-left-to-do). The auth allow-list is
done, and so is the sweep, which landed on 2026-09-02 in two pieces on the same day:
`worktree:check` answers for **one** tree and prints, and `worktree:sweep` reads across every tree
and is the only thing that removes one. The sweep asks `blockers(gather(path))` for its per-tree
verdict rather than deriving a weaker one from `git status` — one judgement, in one place, so the
two cannot quietly disagree.

**The "database lease" on that list is half built already, and not where the plan looks for it.**
`db:migrate` has taken a Postgres advisory lock since before worktrees —
`MIGRATION_LOCK_KEY` in [`scripts/migration-ledger.ts`](../../scripts/migration-ledger.ts), taken as
`pg_try_advisory_lock` in [`scripts/db-migrate.ts`](../../scripts/db-migrate.ts) and held across the
preflight as well as the migrate. So migrator-against-migrator is safe. What is not covered is
migrate against a running test suite, and `db:reset`, which takes nothing —
[260902c](../plans/260902c-concurrent-migrations-across-worktrees.md#6-locking-moves-to-its-own-plan)
hands that to a plan of its own and it is not written yet.

**What two worktrees do to `drizzle/meta/` is closed, as of 2026-09-02.** Both generating from one
trunk fork the snapshot chain, and the next `drizzle-kit generate` refuses on it and **exits 0
having written nothing**. Migrations now carry timestamp prefixes, `npm run check` gates
`drizzle-kit check`, `npm test` walks the chain, and `npm run db:generate` requires that success
produced output. The repair depends on whether the losing migration is published, hand-edited, or
merely generated —
[database.md § Two worktrees generated at once](database.md#two-worktrees-generated-at-once) is the
runbook.

**The limit no lock can lift**: a non-additive migration — a dropped column — applied by one
worktree breaks the running dev server of every other worktree at once. One shared database, one
schema; the advisory lock serialises the writers and cannot do anything about that.

## Starting one

```bash
claude --worktree my-thing      # creates the worktree (on the box: /var/tmp/spideryarn-worktrees/my-thing), branch worktree-my-thing
npm run worktree:setup         # inside it: merge origin/dev, dependencies, the article store, the builds the tests read
npm test                        # expect a handful red, about what the primary has at the same moment
npm run dev                     # walks up from 5273; warns if the port is not allow-listed
```

### Where a worktree's bytes live

**On the box a new worktree is at `/var/tmp/spideryarn-worktrees/<name>`, not under
`.claude/worktrees/`.** `EnterWorktree({name})` and `claude --worktree <name>` both put it there, with
no question asked. Nothing else about a worktree changes — the branch is still `worktree-<name>`, and
setup, check and remove are the same commands. On Greg's Mac, where that directory does not exist, a
worktree is in `.claude/worktrees/<name>` as it always was.

Why: `/home` on the box is a separate 49 GB disk and a worktree is about 1.2 GB, most of it
`node_modules`. It filled to 100% on 2026-10-05, which broke peers' commits, while `/` had 70 GB free.
A tree made by hand on `/` works, but `EnterWorktree({path})` then stops to ask about a
"model-supplied worktree outside .claude/worktrees/", and Claude Code's documentation says no
permission rule silences that. Greg, 2026-10-05:

> Yes, worktrees are allowed to enter outside .claude/worktrees/ - don't ask me, please allow that
> path for me.

How: two hooks in [`.claude/settings.json`](../../.claude/settings.json).

- **[`worktree-create.sh`](../../.claude/hooks/worktree-create.sh)**, on `WorktreeCreate`. A path
  that comes from this hook is not model-supplied, so Claude Code enters it without asking. The hook
  *replaces* Claude Code's own creation, so it does everything the default did: the branch from the
  primary's `HEAD`, the `.worktreeinclude` copy, and the `claude session <name> (pid … start …)` lock
  that `worktree-inuse.ts` reads (on the box; with no `/proc`, as on the Mac, there is no lock). A
  name that already has a tree — in `.claude/worktrees/` first,
  then on `/` — is resumed, not recreated, exactly as before.
- **[`worktree-remove.sh`](../../.claude/hooks/worktree-remove.sh)**, on `WorktreeRemove`. With a
  create hook in place Claude Code leaves removal to this one, and it hands the tree to
  `npm run worktree:remove`. So `ExitWorktree({action: "remove"})` now passes through every guard in
  [Removing one](#removing-one), `discard_changes: true` included; when the guards refuse, the tool
  says "could not remove it — kept at …" and the tree is intact. Claude Code cannot inspect a tree it
  did not make, so the first call always answers *"Could not verify worktree state … Re-invoke with
  discard_changes: true"*; the second call is the one that reaches the guards, and here that flag
  discards nothing they would keep. (On the Mac, where
  `worktree:remove` refuses every tree that exists for want of `/proc`, the hook falls back to git's
  own unforced remove.)

Four things worth knowing before you change any of it, each measured on 2026-10-05 against
Claude Code 2.1.289:

- **A symlink at `.claude/worktrees/<name>` pointing at the real tree does not work.** It was the
  first design. Claude Code refuses it by name: *"… is a symlink. A repository-committed symlink
  below the checkout root could redirect the worktree outside the repository. Remove the symlink (or
  emit a path outside the repository) and retry."* The bracket in that message is the design here.
- **`.worktreeinclude` is read by the hook now, not by Claude Code**, and the hook understands only
  plain root-level names — `.env.local`, `.env`. A pattern with a `/` or a glob makes every
  `EnterWorktree` fail with a message naming the line, rather than making trees with no environment.
- **`/var/tmp`, not `/tmp`.** `/tmp` is aged out after 7 days on the box and would delete the
  unread half of a live tree's `node_modules`; `/var/tmp` has no such rule.
- **It is the disposable disk.** A rebuilt server has an empty `/var/tmp`, and
  [`provision.sh`](../../infra/hetzner/provision.sh) makes the directory again. Unpushed work in a
  worktree does not survive a rebuild — which was already the rule for work that matters.

`EnterWorktree({path})` on a tree outside `.claude/worktrees/` still asks; use the name. The six
trees made by hand under `/var/tmp/spideryarn-worktrees/` that afternoon are reachable that way.
`SPIDERYARN_WORKTREE_ROOT` moves the directory, and exists for the hook's own tests.

**One list of where a worktree may be: [`scripts/worktree-roots.ts`](../../scripts/worktree-roots.ts).**
The move left six pieces of code each still recognising a worktree by `.claude/worktrees/` in its
path, and each wrong in its own quiet way about a tree on `/`: the fleet dashboard refused to remove
it, the recovery view called its directory "not recorded", its row showed no worktree name, the
readiness scan never read its logs, and `claude-accounts` took it for the primary. All were fixed on
2026-10-05 ([the plan](../plans/261005l-worktree-tooling-learns-the-var-tmp-root.md)). **Anything
new that asks "is this a worktree, and which?" asks that file** — or asks git, which is what tells
you *whose* worktree it is: a path under the external root has the right shape whatever repository
it belongs to. That is why the dashboard's removal plan now begins with `git worktree list`, and
why a third location is one edit there and one in the hook (a test holds the two defaults level).

**The dashboard's removal runs the primary's copy of both scripts.** Its third step was
`npm run worktree:check` inside the tree, which needs the tree's own dependencies; a tree on `/`
that was never set up has none and nothing to borrow, so the plan stopped there with
`tsx: not found`. It is now the primary's `tsx` running the primary's
`scripts/worktree-check.ts --root <tree>`, the shape the fourth step already had
([the plan](../plans/261005n-worktree-check-takes-a-root-and-the-readiness-runner-follows-the-var-tmp-root.md);
measured 2026-10-05 on a real tree under `/var/tmp` with no `node_modules`).

**Not followed: the readiness loop's runner.** `scripts/readiness-loop.ts` still makes its own
worktree under `.claude/worktrees/`, on `/home`. One tree, and nothing is wrong with it but the disk
it is on. **Changing the constant is not the fix**, and the plan above says why in full: the tree
that exists has the `readiness-checks` branch checked out, so a second one at a new path cannot be
added; the loop sets a new tree up with `npx tsx scripts/worktree-setup.ts`, which is the command
that fails in a tree with no `node_modules` above it; and the loop reuses whatever is at its path
without asking which branch it is on. Move it deliberately, with the loop stopped.

### Two things about `EnterWorktree` that have each cost an agent an hour

**A named worktree that already exists is *resumed*, not recreated.** `EnterWorktree({name})` and
`claude --worktree <name>` both drop you into whatever is on disk under that name, including a dead
session's uncommitted work. So a task briefed as unstarted may be most of the way done, and the
branch may already be several commits along. **Look before you begin**: `git log --oneline
origin/dev..HEAD` and `git status` in the tree, not `git log origin/dev`, which is where somebody
checks, sees nothing, and starts again from scratch on top of a half-finished job.
If there is work there, neither trust it nor throw it away: read it and check its claims
yourself, by breaking each fix and watching its test go red. On 2026-09-05 that took twenty
minutes for three inherited stages, and they were sound. And look before you enter, too: "I
grepped `dev` and it isn't done" does not mean nobody has done it, because uncommitted work in a
worktree is invisible to `origin/dev` and to the primary. With a dozen agents in their own trees,
check `git worktree list` for one on the topic before assuming a clean start.

**A subagent spawned before `EnterWorktree` loses its shell.** Bash inside a worktree-isolated
session refuses any command it cannot statically prove stays inside the tree — a pipeline whose
arguments are computed, a `sed` whose value could begin with `-` — and refuses it *by name*, which
an agent reads as "that command is not allowed" rather than "split it up". An agent that inherited
a pinned working directory from before the switch therefore quietly downgrades to reading files and
reports what it could see rather than what it could run. **Spawn delegates after you are in the
tree**, and keep their commands plain — separate calls, no computed options, no `$(...)` where a
flag could stand. It bears directly on
[engineering-manager.md § Delegate](../reusable/engineering-manager.md#delegate): a brief that
assumes a working shell is not one the agent can necessarily carry out.

The same check has three less obvious edges, all measured on the box between 2026-09-05 and
2026-09-09. It reads the command **text**, including data it will never run, so a heredoc whose
prose merely mentions git — a review prompt quoting `git diff`, a script editing a file whose
comments say "git" — is refused as *"names git in a form too complex to verify"*; the Edit and Write
tools are not subject to it, and a script saved to a file and run as `python3 <file>` is not
inspected. An agent **already running** when its parent calls `EnterWorktree` loses Bash mid-task,
even `pwd`. And a subagent that calls `EnterWorktree` itself loses Bash for the rest of its life,
with `cd` and `ExitWorktree` both refused; a sibling tree is reachable by running commands at its
absolute path, so the trap is the tool call, not the directory.

### The dev server used to be blind in here — fixed 2026-09-02

Worth knowing even though it is fixed, because for four days a worktree's `npm run dev` **could not
see its own edits** and nothing said so. `vite.config.ts` ignores `**/.claude/worktrees/**` so the
primary's page does not reload on a peer's every keystroke; chokidar matches that against absolute
paths, and a worktree's absolute path contains `.claude/worktrees/` — so inside one, the pattern
excluded the server's whole source tree. The app still loaded and still worked; it just served the
source it read at boot, for ever. An agent measuring its own change in a browser was shown the code
from before the change.

`devWatchIgnored` in [`scripts/worktree-admin.ts`](../../scripts/worktree-admin.ts) now drops the
glob inside a worktree, with the two cases tested. The reasoning, the three-way proof and the lesson
about path rules that name a directory you can also be standing in are in
[260902a-a-dev-server-that-ignored-its-own-source.md](../postmortems/260902a-a-dev-server-that-ignored-its-own-source.md).

**Until a command does it for you: restart the dev server before you measure anything in a browser.**
Any observation taken against a server started before your edits is worthless, and it does not look
worthless.

**`worktree:setup` refuses to run in the primary checkout**, and that guard is the most important line
in it: it runs `npm ci`, which deletes `node_modules` and reinstalls it, and a dozen agents work out of
the primary. It asks git rather than guessing from the path — in a worktree `--git-dir` is
`…/.git/worktrees/<name>` while `--git-common-dir` is the primary's `.git`; in the primary they are
identical. Verified by running it in the primary and checking `node_modules` came out with the same
inode and mtime.

### Why a worktree branches from `HEAD` and then merges the remote

`worktree.baseRef: "head"` in [`.claude/settings.json`](../../.claude/settings.json), rather than the
default `"fresh"`, which branches from the default branch **on the remote**. Measured on 2026-09-01:

```
  origin/main   ←  8 commits            these are the Mac's deploys
  local main    →  60 commits ahead     this box's work since the last deploy
```

`origin/main` only moves when somebody deploys, so a worktree branching from it starts *sixty commits
stale* and cannot see anything done here today. `"head"` gives it the primary's current committed
state; uncommitted peer edits do not travel, because a worktree is a fresh checkout of commits.

It also means GitHub's default branch does not matter here — it was the last part of [Runbook
A](#runbook-a-flip-the-trunk-to-dev-done-2026-09-02) to land, on 2026-09-02, and this setting is why
the wait cost nothing: `"fresh"` would resolve through `origin/HEAD`, and `"head"` never asks. A
worktree branches from this box's `dev` whatever GitHub says, and whatever a stale `origin/HEAD`
says.

**But `HEAD` is stale too, and since the flip to `dev` it is stale in the other direction.** The
argument above was written when the trunk was `main`, which only a deploy moves. `dev` moves every
time any agent finishes something, and the primary is only as current as the last time somebody
pulled into it. Measured on 2026-09-02, minutes after Runbook A landed:

```
  local dev   ←  7 commits behind origin/dev
```

So a worktree created that minute started seven commits stale, and nothing said so. Greg, 2026-09-02:

> When we start a new worktree, ideally it would initialise that worktree with the latest changes
> from dev remote, rather than the primary checkout (because that might be stale).

The fix is **not** to flip `baseRef` to `"fresh"`. Branching from the remote drops any commit the
primary has and has not pushed, and this box has had both at once. Branching from `HEAD` and then
**merging** `origin/dev` keeps both — and merge is what this repo does anyway
([version-control.md](version-control.md#always-merge-never-rebase)). That merge is the first thing
`worktree:setup` does, before `npm ci`, because the merge can move `package-lock.json` and installing
the old one first leaves `node_modules` describing a lockfile that is gone.

Three things it will not do, each because the alternative loses work:

- **It will not merge over modified tracked files.** In a fresh worktree there are none; in one you
  re-run setup in, there might be. It says so and carries on to the install.
- **It will not resolve a conflict.** The tree is left mid-merge and setup stops, because a conflict
  is a proposal before it is an edit —
  [git-resolve-merge-conflicts.md](../reusable/git-resolve-merge-conflicts.md).
- **It will not pretend a failed fetch means "current".** Offline, you get a `FAIL` line naming the
  command to run by hand, not a green tick.

[`tests/worktree-freshen.test.ts`](../../tests/worktree-freshen.test.ts) builds a real origin, a real
primary that is behind it and a real worktree of that primary, and asserts the *number of commits
recovered* rather than merely that a merge ran — a merge of a trunk you already contain passes the
weaker test and proves nothing.

### What a worktree costs, measured rather than assumed

```
  npm ci --prefer-offline      16.6 s      at load average 3.75, so not a load artefact
  node_modules                  681 MB     thirty worktrees is ~20 GB; /home has 43 GB
  npm test, bare                 95 of 477 files fail, most unable to collect at all
  npm test, after setup          14 of 477 files fail
```

**Re-measured 2026-09-07, the after-setup half only: 2 of 786 files fail**, and both are one cause —
`api-dist/vercel.js` is missing until `npm run build` runs, which `tests/cold-start-lazy-imports.test.ts`
and `tests/pdf-bundle-trace.test.ts` both say out loud rather than skipping. The bare-run half was not
re-measured, so the 95 above is still the 2026-09-01 figure and the two numbers are no longer a pair.
**And a second cause since** (seen 2026-09-29, not counted): the fleet tests that read the built
dashboard client — `fleet-composed-access`, `fleet-decisions-route`, `fleet-reports-route` — are red
until `npm run build:fleet` runs, and say so.
**Since 2026-10-06 `worktree:setup` runs both builds itself**, so successful builds remove the
missing-output failures from those five files. Every session had been reporting the same five, and
noise that size hides a real red. It costs
about 19 s and 16 MB (measured at load 17: `build` 16.5 s, `build:fleet` 2.7 s). The list is
`SUITE_BUILDS` (`scripts/deploy-checks.ts`): `build` followed by `GATE_TOOLING_BUILDS`, the extra
builds the deploy gate and `npm run check` also run. A build that fails is printed as `FAIL` and
setup carries on, so a broken trunk still gives you a tree
to fix it in. **The output is only as new as that build**: a bare `npm test` does not rebuild, and
`npm run check` does. The five files still fail with no build —
[the plan](../plans/261006g-fresh-worktree-builds-once-so-five-reds-stop.md) has the run that shows it.
The line vitest reports for the fleet ones is `process.exit unexpectedly called with "2"`, with a
stack into `tools/fleet/server.ts`, which reads as a wiring failure; the sentence naming the build
is on stderr above it (2026-09-09, in a docs-only diff). A third red in a loaded full run is no
missing build at all: `tests/fetch.test.ts` holds a wall-clock budget of 400 ms, measured at about
478 ms under load ~40 on 2026-09-08, and passes alone.
The suite has grown 477 → 786 files in six days, which is why a bare count ages badly; what did not
change is that `worktree:setup` is the difference between a suite that runs and one that cannot
collect.

The plan had 4–5 s and 564 MB, both from an earlier measurement, and both optimistic. The 95 → 14 is
what `worktree:setup` buys, and it is the number that made a worktree worth having: the bare run also
*collected* 1,137 fewer tests, so its lower raw failure count was hiding the problem rather than
showing it.

**And then measured again on the Mac, 2026-09-02, because those are the Linux box's numbers and
nobody had run this here.** It works end to end, and every figure is better:

```
  npm run worktree:setup        6.8 s      the npm cache was warm
  the whole worktree           637 MB      558 MB of it node_modules
  npm test, after setup          4 of 504 files fail
  npm test, in the primary       4 of 504 files fail    at the same moment, 254 s against 65 s
  npm run typecheck              clean, 989 files
  npm run dev                    landed on 5274 and correctly said nothing
```

Two things worth keeping from it. **The primary's own count is the only baseline worth comparing
to** — the failing files were not quite the same set in both, because peers are hitting the shared
Supabase throughout, so an absolute number would have read as a worktree defect. And the port warning
staying silent on 5274 is the *right* answer now rather than the old bug: the allow-list covers the
range, so there was nothing to warn about. It was checked against the running container when that
landed, not against the file.

## What Greg decided, 2026-09-01

1. **This Linux box first.** The plan was written on the Mac, where the repo lives inside Dropbox and
   that drives a lot of its cost. This box is at `/home/greg/code/spideryarn2`, outside Dropbox, so
   the Dropbox questions do not apply here at all. The Mac keeps sharing one tree for now —
   see [Runbook B](#runbook-b-the-mac-done-2026-09-01).
2. **A worktree pushes straight to `dev`.** Not a `worktree-*` branch on the remote; the local branch
   is a scratch label you delete afterwards. See [The workflow](#the-workflow). In his words
   ([260828r-worktrees.md](../plans/260828r-worktrees.md)):

   > I want each worktree to push directly to dev, and then we'll tidy up the local worktree branch
   > afterwards.
   >
   > — Greg, 2026-09-01
3. **One shared local Supabase, with a lease**, for v1 — and a stack per worktree later if it earns
   it. [Why](#the-database-one-stack-and-a-lease).
4. **Design for more than ten.** Twenty or thirty is a thing we might want, and the box would need
   scaling up to carry it. So nothing hardcodes ten — [Ports and the ceiling](#ports-and-the-ceiling).

## The workflow

```bash
# from a worktree, when a piece of work is done
git fetch origin dev
git merge origin/dev           # NOT rebase — see below. Commit your own edits first
npm test && npm run typecheck
git push origin HEAD:dev       # commits land on dev; no worktree-* ref on origin

# and to see just your own branch's changes — for a review, or a scoped diff:
git diff origin/dev...HEAD     # THREE dots. Two is a trap; see below.
```

**Merge `origin/dev` when you wake up as well, not only when the work is done.** A session resuming
from a cron, a long wait, a compaction or a `--resume` fetches and merges before it does anything
else.

> when you wake up, pull the latest changes to avoid a big merge conflict at the
> end
>
> — Greg, 2026-09-06

That day a change sat in a worktree for about two hours, and `dev` moved three times during the
push sequence itself: the merges brought in 64, then 11, then 84 files, each one after the tests
had run, and each forcing another run. Merged early, the same changes are an ordinary integration,
and a conflict arrives while there is still time to think about it. Run the affected tests again
after the merge.

In the shared primary, look first: if `git rev-list --left-right --count HEAD...origin/dev` shows
nothing local-only, `git merge --ff-only origin/dev` moves the branch without a merge commit and
without touching what other agents have uncommitted there.

**In your own worktree, commit before every merge.** A merge refused over modified tracked files
has once left them at `HEAD`. The shared primary is the exception just described: commit your own
files there, never a peer's unfinished ones, and take the fast-forward — [version-control.md § Always merge, never rebase](version-control.md#always-merge-never-rebase).

`npm run test:which` names the suites your change touches, the ones that mock a changed file
included — [testing.md § Which suites does my change touch](testing.md#which-suites-does-my-change-touch).

**Do not wait for a green full suite on a busy trunk.** Each merge of `dev` can bring a different
session's breakage: three merges in one afternoon on 2026-09-08 met three unrelated reds, each
fixed upstream within the hour by the session that caused it. Show that your own files are
disjoint from the failing ones, show that your own tests pass, and push.

**Type the three dots.** `git diff origin/dev..HEAD` — two — is a live comparison against wherever
`origin/dev` has got to, and it renders commits *other agents landed* as deletions your branch makes.
That is not a display problem: the workflow hands GPT Sol "the scoped diff" as review evidence, so a
two-dot diff spends a review on phantom findings, or gets an agent to "restore" the phantom deletions
and silently revert landed work. Three dots compares against the merge base — where you actually
forked — which is the question you meant. [Below](#traps) for why this bites here in particular.

Three things follow from `push origin HEAD:dev`, and they are all improvements:

- **No stray branches on the remote**, so no preview builds from them, so the `deploymentEnabled`
  question shrinks to the trunk itself.
- **The "did it land?" test becomes one command** — `git merge-base --is-ancestor HEAD origin/dev` —
  which is what makes a safe sweep possible at all.
- **Integrate by merging, never by rebasing.** That is now a repo-wide rule rather than a worktrees
  one, with its six reasons in
  [version-control.md § Always merge, never rebase](version-control.md#always-merge-never-rebase), and
  it applies **inside your own worktree** as much as in the shared primary. An earlier draft of this
  doc had it the other way round and claimed the workflow *required* rebase. It does not: it requires
  **integration** before a push to a moved `dev`, and merge is integration. Greg settled it on
  2026-09-01, and the settling deleted work — the ban in
  [AGENTS.md](../../AGENTS.md#working-in-a-tree-several-agents-share) stays whole rather than growing a
  carve-out.

`main` is still written **only** by a gated `npm run deploy`, which pushes one gated sha
(`git push origin <sha>:refs/heads/main`) rather than the branch you are standing on. That is why
moving the trunk to `dev` costs one line in [`scripts/deploy.ts`](../../scripts/deploy.ts) rather than
a rewrite, and why Vercel's git auto-deploy on `main` must stay **on** — the script polls for the
production build that the push causes.

## Removing one

```bash
npm run worktree:remove                        # inside the worktree — this one
npm run worktree:remove -- --branch <name>     # from the primary — that one
npm run worktree:remove -- --branch <name> --dry-run
```

**This is the only way to remove a worktree here, and typing the git out by hand is banned.**
`git branch -d` and `-D` are refused by [`.claude/hooks/protect-shared-tree.sh`](../../.claude/hooks/protect-shared-tree.sh),
the `PreToolUse` hook that already bans one git verb — and the ban is only fair because this command
does the job the hand-typed sequence was doing. It re-runs every guard below, unlocks, removes with
no `--force` so git's own refusal still stands, and **deletes the branch only on a proof that every
commit named by its tip and by the reflogs that still exist is on `origin/dev`** — including this
worktree's own HEAD reflog, which is read *before* the removal because the removal deletes it. The
deletion itself is `git update-ref -d <ref> <expected-oid>`, so a branch that moved under it is left
alone, and it refuses outright if a worktree has that branch checked out. The script deletes through
Node rather than through a shell, so it is out of the hook's reach without needing an exemption.

**"Every commit it ever pointed at" is what this would like to promise and cannot.** With
`core.logAllRefUpdates=false`, or after a reflog expires, the record of a branch's excursions is
simply gone, and no amount of care reconstructs it. What the command actually checks is the tip and
the reflogs it can read, and it says which — a failed read is a refusal, not an empty history.

**Finished trees are removed without asking, and the script does it.** Greg, 2026-10-09, standing
permission:

> Okay, if you're sure that the worktrees have been successfully finished and merged into dev, then
> you have my permission now and going forwards to remove them, and we should update the script to
> do that automatically.
>
> And if there are sessions either on this laptop or on remote that are still running and have
> finished and successfully finished and pushed and we definitely don't need them anymore and
> you're confident, then it's okay to kill them even if they still have a process running as long
> as you're pretty sure that it's not something valuable.

The first half is `npm run worktree:sweep -- --remove` ([Sweeping them up](#sweeping-them-up)). The
second is for an agent's judgement and **not for a script**: nothing here kills a process. A tree
held by a leftover process — an orphaned `npm run dev`, a weeks-old tsx job — is reported as *in
use*, with the pid and command; an agent that is confident the session finished and pushed may kill
it, and then remove the tree.

**A finished tree may be removed at once, by anybody.** Greg, 2026-09-12:

> Get rid of the 24h worktree-removal floor. If they are finished successfully and safe to remove,
> it's fine to do so immediately.

So the tree's own session and a third party need the same evidence, and none of it is a clock:
`worktree:check` says safe, every commit the tree names is on `origin/dev`, and **nobody is in it** —
no live session named in its lock, and no process of ours with its cwd inside. Anything that could
not be checked refuses. Until that day a third party also had to wait out a 24-hour age floor, a proxy
for "somebody is still using this" that the two liveness checks now answer directly — measured, a
session that entered its tree with `EnterWorktree` trips both, because its `claude` process's cwd is
the tree and the lock names it. What the floor's removal gives up, and the options passed over, are in
[260912a](../plans/260912a-drop-the-worktree-removal-age-floor.md).

**That evidence is only evidence from the host's `/proc`, so it is checked first.** GPT Sol found
the hole on 2026-09-12, from inside its own Codex sandbox: a private PID namespace sees a tidy subset
of the box, so the live pid in a peer's lock is simply absent — it read as *stale*, and the tree as
*idle*. With the floor gone nothing else stood behind that answer. So before either signal is read,
`/proc/self/ns/pid` must name the host's initial PID namespace, whose inode the kernel fixes at
`4026531836`; any other namespace, or a link that cannot be read, is an `unknown`, and an unknown
refuses. Run from a sandbox, `worktree:remove` now says so instead of agreeing.

**On the Mac, the same two questions are asked through `ps` and `lsof`** — since 2026-10-09; until
then every live tree there read `unknown` and was refused. `ps` lists the machine, `lsof -d cwd`
gives every cwd it can read, and a same-uid process lsof did not list is re-checked with `ps -p`:
gone or a zombie is an absence, still there is an `unknown`. lsof missing or failing is an
`unknown`. Containment is by spelling — case-insensitively, since the Mac's volume is — and then by
filesystem identity, walking the cwd's ancestors; a cwd that is not an absolute path is an `unknown`.
The lock check there is **pid-only**: the `/proc` start time has no Mac equivalent, so a live pid
not in the asker's ancestry refuses, which over-refuses on a recycled pid. Two exclusions apply on
both platforms: the asker's descendants still in its process group (tsx's esbuild service inherits
the cwd and group; a detached child still vetoes), and, for removal by name, a pipeline
filter (`tail`, `grep`, …) in the asker's process group. The bulk sweep disables that filter
exemption: an independent `tail -f` can share the group too, and the caller's tree is already kept.
A process group alone is not enough —
`npm run dev & npm run worktree:sweep` shares one (GPT Sol, 261009v). The design and its review:
[261009v](../plans/261009v-worktree-removal-on-macos-and-an-automatic-sweep.md).

**An `Agent` subagent's tree is protected by its parent session's lock.** It has no process of its
own between tool calls — measured on the Mac, nothing has its cwd there while the agent thinks — so
the cwd scan alone would call it idle. `.claude/hooks/worktree-create.sh` locks every tree it makes
with the nearest `claude` ancestor's pid, which for a subagent is the parent session, and on the Mac
too since 2026-10-09. A tree made on the Mac before that has no lock, and is protected only by the
cwd scan.

**And it is read twice, because one read is not a lease.** Sol's review of that fix found the next
hole: a peer resuming a clean, landed tree with a stale lock *after* the liveness read had its tree
unlocked and removed from under it. So the removal re-reads the registration before it unlocks — a
lock that changed since it was judged refuses untouched — and reads liveness again after the unlock,
just before `git worktree remove`. Git refuses a lock it sees before its own check, but **that check
is not a lease either**: Sol's third review, reproduced here too, had a peer's `git worktree lock`
succeed *after* the removal started, and the removal succeed as well, tree gone. So what remains is
any peer that enters after that last read — whether it locks and loses the race, or never locks.
Closing it needs an exclusion shared with `EnterWorktree`, which is not ours to build. The other gap,
older than any of this: a live tree whose directory was *renamed* reads as a ghost, and the ghost
path asks no liveness at all.

**The ownership proof is still here, and it grants nothing.** `claude --worktree` writes the owning
session's pid *and start time* into the worktree lock. A live pid in the lock refuses anybody else —
that is what keeps a peer's five-minute-old tree safe — and without the proof it would refuse the
owner too. So when that exact pair is in the ancestor chain of the process asking, the owner itself is
asking, its own live pid does not count against it, and it then needs exactly what anybody else needs.

It is **cooperative evidence, not an unforgeable capability**: another same-uid session could read a
common ancestor's pid out of `/proc` and write a lock reason naming it, and so hide a live owner from
the check. It raises the bar to *an agent must deliberately forge a lock*, which is the useful part.
And it can fail the other way — a supervisor that detached the session from this process tree leaves
a legitimate owner refused by its own live pid, until it leaves the tree and asks from outside.

**Run it from inside the tree, or from the primary once you have left — either works now.**

```
npm run worktree:remove          # inside the worktree. Its lock says you are the owner.
ExitWorktree({action: "keep"})   # and now get the session out
```

`ExitWorktree({action: "keep"})` releases the worktree lock and moves the session's cwd out of the
tree, so afterwards `npm run worktree:remove -- --branch <name>` from the primary finds nobody in it
and accepts it. Until 2026-09-12 that order cost you the tree for a day, because the lock was the only
thing that let you past the floor.

Removing the directory you are standing in leaves your shell in one that no longer exists; the
command says so and names the primary to `cd` to, and `ExitWorktree({action: "keep"})` afterwards
puts the session back where it belongs.

**An orphaned branch is a target too.** `--branch <name>` with no worktree on it runs the same proof
and the same compare-and-swap deletion, so a removal whose branch deletion failed is not a stuck
state the hook forbids anyone from clearing.

### What it does not guarantee

Four review rounds went into this, and the last one's remaining findings are races and forgeries that
a synchronous command run by cooperating agents cannot close. They are listed because a guard whose
limits are unwritten gets trusted past them.

- **Every check is a separate process from the act it guards.** The landed proof is taken, then
  retaken immediately before the removal, and the branch's checked-out test runs immediately before
  the deletion — but "immediately before" is a process spawn, not a lock. A peer using
  `git -C <tree>` from outside can commit into a tree our cwd scan will never see, and a peer can
  take a branch between the test and the delete. Closing either needs `update-ref --stdin`
  transactions and an index lock, which is a different design.
- **The ownership proof and the ambient-daemon allowlist are cooperative.** A same-uid process can
  read a common ancestor's pid out of `/proc` and forge a lock reason, and it can call
  `PR_SET_NAME` to call itself `sshd` and be treated as ambient — GPT Sol demonstrated the second.
  Both raise the bar from *anyone may delete anything* to *you must deliberately lie*, and neither is
  a boundary. Nothing readable in `/proc` is beyond the process's own control.
- **The hook is not a shell parser.** `git branch -\D x` and `git branch --de"lete" x` are real
  deletions that pass it. It catches the shapes people actually type.
- **The process reads are ordered observations, not a snapshot.** On the Mac, a process born after
  the `ps` listing and gone from `lsof`'s view, or one that `cd`s into the tree after lsof passes
  it, is not seen — the same last-observation race the Linux scan has.
- **`ExitWorktree` bypasses all of it**, as below.

None of these is a reason to type the git out by hand instead: the hand-typed sequence has every one
of these gaps and none of the guards.

## Before you remove one

```bash
npm run worktree:check          # inside the worktree — the same judgement, read-only
```

Everything below is what `worktree:remove` re-runs for you; this is how to ask it yourself, and what
each refusal means. (The heading is unchanged because six other docs link to it.)

One question — **would deleting this directory lose anything?** — and it fails closed on every part
of the answer it cannot get. Read-only: it never removes the tree, and it never will, because the
whole reason it can afford to be blunt is that nothing follows automatically from what it prints.

`git status` is not this check, and that is the point:

- **`data/`, `output/` and `.env.local` are gitignored**, so committing and pushing does not save
  them and a clean `git status` says nothing about them. The corpus halves are compared against
  [`tests/fixtures/data-root/`](../../tests/fixtures/data-root) **file by file, by content**, so a
  pipeline run somebody paid for shows up by name. Claude Code's own cleanup has this same blind
  spot — see [Traps](#traps) — and **so does git**: `git worktree remove` refuses over modified and
  untracked files but not over ignored ones, so for the case that matters most there is no second
  guard behind this one.
- **A copy elsewhere is checked, not assumed.** `.env.local` and `.claude/settings.local.json` are
  compared byte for byte against the primary's, because they arrive by being copied and an edit made
  only here exists nowhere else. They were plain "worth an eye" notes until a GPT Sol review pointed
  out that a worktree whose only uncommitted state was an edited `.env.local` printed SAFE.
- **Tracked files can be hidden from `git status`** by `assume-unchanged` or `skip-worktree`. That
  bit lives in this worktree's own index, so it goes with the directory and so does the edit.
- **"Nothing unpushed" is not "it landed."** The native sweep asks the first; this asks the second,
  with `git merge-base --is-ancestor HEAD origin/dev` after a **fresh fetch**. A fetch that fails is
  `unknown`, which blocks — a stale remote-tracking ref answers a question about an hour ago.
- A half-finished merge, cherry-pick, rebase or bisect lives in the git dir and can sit under a
  clean-looking tree.

**And one blocker that is not about losing anything.** Since 2026-09-08 the check also asks whether
a process is **listening on a port from inside this directory** — `ss -ltnpH`, then each listening
pid's `/proc/<pid>/cwd`. Nothing is lost by deleting a worktree a server runs from, which is exactly
why every other blocker here stayed silent while `fleet-dashboard-v01` — the tree holding the
fleet dashboard's entrypoint, its `node_modules` and its served bundle — read SAFE. The process does
not die with the directory, and **that is worse than if it did**: the fleet server's `serveStatic`
calls `readFileSync` per request, so it would hold its port and serve 404s, and anything watching the
port would report it up. Move the server, prove the new one answers, then remove the tree.

Two deliberate limits. It looks only at **listening** processes — a worktree with an agent's shell
sitting in it is the normal state of this box, and a check that fires always is the `/logs/` mistake
below told a second time. And when it cannot look at all it says so and **does not block**, the one
place this check does not fail closed: `ss` is Linux-only, so on the Mac that unknown would be
permanent and universal, and an alarm nobody can ever clear is what teaches people to delete the
alarm.

**And a second, since 2026-10-25: a Docker container mounted from this directory.** Any container,
running or stopped, of any project, with a bind source or a `com.supabase.cli.workdir` label inside
the tree blocks — because `supabase start` run here makes the shared stack depend on this
directory, and once it is gone Kong cannot restart and local auth stays down
([supabase-local.md](supabase-local.md#the-ways-this-goes-wrong-quietly) has the trap and the
repair). Unlike the port check, **an unknown blocks**: Docker runs on both machines, so "the daemon
would not answer" is clearable by starting it, and a stopped daemon is exactly when containers sit
waiting to restart. Only a machine with no `docker` command at all passes, with a note. The sweep
asks Docker once for every tree; the removal asks again, fresh.

Anything it does not recognise is a blocker rather than a shrug. What it does not check is printed
when it passes rather than left to be discovered: file modes under `data/`, a commit reachable only
through this worktree's HEAD reflog (which needs a branch-moving operation
[AGENTS.md](../../AGENTS.md) bans), and whatever is only in the session's context.

#### A new `.gitignore` entry needs a verdict here

Failing closed on the unrecognised is right, and it has a cost that took six days to show up.
`/logs/` was gitignored three hours after the check first landed, by a commit about something else,
and nobody classified it. From that afternoon **every worktree where a job had been run refused to be
removed** — 13 of the box's 19 trees on 2026-09-08 — at a directory holding nothing but the stdout of
a command you could run again.

Nothing was lost, and that is the point. What it cost was the standing of the refusal: an agent that
has argued its way past this printout four times will argue its way past the fifth, and the fifth is
the pipeline run in `data/`. So **a false alarm here is not the cheap direction after all**, and two
things follow.

- **Adding a *literal directory* to the root `.gitignore` means classifying it.**
  `tests/worktree-check.test.ts` reads the repo's own `.gitignore` and fails if one has no verdict in
  `classifyIgnored` and is not in that test's `BLOCKS_ON_PURPOSE` — `uploads/` is, because a file
  somebody handed the agent may be the only copy of it. **It catches the way `/logs/` actually
  arrived, not every way one could**: globs name no single path and are skipped, and
  `supabase/.gitignore` and `infra/hetzner/.gitignore` are not read, so a `.terraform/` left in a
  worktree would block for ever exactly as `logs/` did. The runtime default is unchanged either way —
  an unclassified path still blocks; the test only moves the noticing to the moment of adding it.
- **A blocker should name the action that clears it.** `logs/` is now walked rather than counted:
  `logs/tmux-jobs/` is captured stdout, and a loop's dated report under `logs/loops/` still blocks by
  name. The allowlisted name buys an **inspection**, not a pass — anything in `logs/tmux-jobs/` that
  is not a flat `<session>.log` is reported, so the only copy of something cannot be parked there.

**A blocker is resolved by an action, not by an argument.** Move the file, make the comparison,
re-run the check — and say in your report what you moved. If you find yourself explaining to yourself
why a refusal does not count, that is the moment to stop and read it properly.

#### `.env.local — DIFFERS`, and how to settle it without printing a secret

The check compares byte for byte and cannot tell which side moved: an edit made here and a key
rotated in the primary look identical from inside the worktree. Only the first loses anything.

**Do not run a plain `diff` on two `.env.local`s** — that writes both the old and the new secret to
stdout, and from there into a terminal transcript, a tmux job log, or a conversation. Compare key
names and value hashes instead, and decide from that:

```bash
# run inside the worktree; the primary is wherever the shared .git lives
P=$(dirname "$(git rev-parse --git-common-dir)")
# each line as its key name (or "#" for a comment, "-" for anything else) and a short hash
h() { while IFS= read -r l || [ -n "$l" ]; do
        k=$(printf '%s' "$l" | grep -oE '^[A-Za-z_][A-Za-z0-9_]*=' | tr -d =)
        case "$l" in \#*) k="#";; esac
        printf '%s %s\n' "${k:--}" "$(printf '%s' "$l" | shasum -a 256 | cut -c1-10)"
      done < "$1"; }
diff <(h "$P/.env.local") <(h .env.local)
```

It prints key names and hashes, never a value. Read it line by line:

- **`>` with a key nobody else has** — a key **only here**. That is the real version of this
  blocker: copy it out before removing anything.
- **`>` and `<` with the same key, different hashes** — the value differs. Either side may have
  moved, and only you can say which: if you know the primary's value was rotated since this tree
  was made, the worktree's is the stale one. If you cannot say, treat it as only here.
- **`<` alone** — a key or comment the primary has and this copy does not: either the primary gained
  it, or this tree *deleted* it. A deletion is a change made here.
- **`#` lines** — a comment that differs is somebody's note; read it in the file before deciding.

Nothing printed by `diff` and the check still says DIFFERS means whitespace or line endings. GPT Sol
(261009v F5) caught the version of this recipe that compared key names only and concluded "stale copy"
from silence: a changed value, a deleted key, a reordered duplicate and a comment all print nothing
there.

**Why the check does not conclude that for you.** A line-subset test — *if every line here is also in
the primary's copy, nothing here is only here* — was written, measured, and reverted on 2026-09-08.
It is wrong in three ways: a worktree that **deleted** a key is a subset too; two files with the same
lines in a different order differ under this repo's last-wins parser
([`src/env.ts`](../../src/env.ts)); and a comment only here is somebody's note. History cannot be read
off two current snapshots — it would need the hash taken when the copy was made. It also cleared none
of the box's nineteen trees, so it bought nothing and risked the one failure this whole file exists to
prevent.

It answers for the tree you are standing in and takes no arguments. For every tree at once, and for
the removal itself, see below — the sweep calls `blockers(gather(path))` here rather than keeping a
cheaper copy of the same judgement.

### `ExitWorktree` refuses for two reasons that are not about your work

Claude Code's own tool has its own two refusals, and neither is `worktree:check`. Both are worth
knowing because both read as alarming and neither means what it appears to.

- **"Worktree has N commits … Removing will discard this work permanently."** `N` counts every commit
  not on the *base* branch, and `worktree:setup` merges `origin/dev` on day one — so `N` includes all
  of the trunk's commits your merge brought in, and is large and frightening in a tree that has
  pushed everything. `worktree:check` asks the better question, against a freshly fetched trunk. **If
  it says SAFE, this count is the wrong question** and `discard_changes: true` throws nothing away.
  The one command that settles it on its own:

  ```bash
  git fetch origin dev && git merge-base --is-ancestor HEAD origin/dev && echo landed
  ```

  If HEAD is *not* an ancestor, stop — that is the real version of this warning.
- **"this session is not the owner of the worktree …"** — the standard case when you resumed somebody
  else's abandoned tree, which is how most overnight jobs start. Nothing is wrong and there is nothing
  to check. `npm run worktree:remove` from inside it, then `ExitWorktree({action: "keep"})`. (A tree
  you resumed was locked by the session that made it, so its lock names a pid that is gone: the lock
  reads as stale, and you need what anybody needs — which, since 2026-09-12, involves no waiting.)

And what `ExitWorktree` would not tell you, until 2026-10-05: it removed gitignored files without a prompt, and it counted
untracked ones in a single line ("Discarded 854 commits and 44 uncommitted files"). Those 44 were once
somebody's *paid* eval results.

**So `ExitWorktree` is for leaving a worktree, not for removing one** — `action: "keep"` to leave,
and `npm run worktree:remove` to remove, before or after.

Since 2026-10-05 `discard_changes: true` no longer bypasses the guards: a WorktreeRemove hook hands
the removal to `npm run worktree:remove`, which refuses as it always did. `npm run worktree:remove`
is still the one to run, because it prints its reasons where you will read them.

### Sweeping them up

```bash
npm run worktree:sweep                                    # read-only. Deletes nothing.
npm run worktree:sweep -- --remove --dry-run              # what the next line would do
npm run worktree:sweep -- --remove                        # remove every removable tree
```

**The removal itself is [`npm run worktree:remove`](#removing-one).** `worktree:sweep -- remove
--branch <name>` still works and forwards to it — there is one removal implementation, not two,
because a cheaper copy of a safety judgement is one whose disagreements with the real one are
invisible by construction.

**`--remove` is a loop over that removal, one tree at a time** — since 2026-10-09, on Greg's standing
permission in [Removing one](#removing-one). Until then the rule was "no bulk form", so that nobody
could cascade ten deletions off one stale classification. The loop keeps the point of that rule: the
classification only picks the candidates, and each removal re-fetches, re-checks, re-proves and
re-reads liveness for itself. What it prints is four groups — **removed**; **refused** by the removal
re-checking (something changed since the classification); **in use**, with the pid and command,
never killed; and **needs a look** — every other keep, `.env.local — DIFFERS` included (settle it
[as above](#envlocal-differs-and-how-to-settle-it-without-printing-a-secret)), and any tree with no
branch to name, because with no branch the removal means "the tree I am standing in". It exits 1
only if a removal was refused. And in bulk, **a tree whose lock names the session running the sweep
is in use**: that session's own subagents may still be working in it, so it removes its own trees by
name.

**`REMOVABLE` means the removal command would accept it**, so the sweep asks the removal's liveness
question for every tree rather than leaving the removal to refuse. A peer's fresh tree is clean and
landed by construction; it prints as `keep` with *its Claude session is still running* beside it, and
no paste-ready command is offered for it. (Until 2026-09-12 that tree printed as `young`, the word
the age floor needed.)

Three things the sweep owns that `worktree:check` deliberately does not, because they need the
primary's vantage point or would be wrong inside a single tree:

- **Ghosts** — a registration whose directory is gone. Unregistered, but its **branch is left alone**:
  the tree is gone, and its commits are not this command's to judge.

  **A ghost is an *absent* path, and only that** — since 2026-09-09. Both this file and `ghosts()` in
  `worktree-admin.ts` used to count `!present || prunable`, and git reports `prunable` for a path that
  still exists: move a worktree away, put anything back at its old path, and you get
  `prunable gitdir file points to non-existent location` over a directory full of somebody's files.
  It is now `UNKNOWN`, and names the fix, `git worktree repair <path>`.

  **And since 2026-09-09 a ghost gets the same landed proof a live tree gets.** The directory is gone;
  its `.git/worktrees/<name>` is not, and a detached commit made in there is named by that reflog and
  by nothing else. So `worktree:remove` reads it — `git --git-dir=<admin> reflog show HEAD` works fine
  for a worktree that no longer exists — proves those commits are on the trunk, and refuses if they
  are not. No earlier version did this, including the hand-typed sequence it replaces.

  **It clears the registration with a scoped `git worktree remove`, and this took three tries.**
  Dropping `--force` protected an *unrelated* replacement directory but not the original tree moved
  back. Switching to `git worktree prune` fixed that — prune asks whether the registration is *still*
  stale — and introduced something worse: **prune takes no path.** Clearing one ghost deletes every
  stale registration's `.git/worktrees/<name>`, and GPT Sol reproduced a second ghost's reflog going
  with it, taking the last name for a commit. A scoped removal touches no other registration's
  metadata; measured beside it, removing ghost A left ghost B's reflog intact where prune did not.
  The claim that prune "cannot delete a file" was simply wrong: it deletes git's own files, which is
  where the last name for a commit lives.

  Locked entries are unlocked first, because a removal refuses a locked one and a real Claude worktree
  is always locked; unlocking a registration whose directory is gone cannot lose anything, and the
  lock goes back if the removal then fails.
- **You are standing in it.**
- **Somebody else is in it** — its lock names a live session, or a process has its cwd inside. A tree
  like that is never removable, however landed. This is not caution, it is the bug that retired the
  sibling repo's sweep: a fresh tree whose tip equals the trunk passes the merged check trivially, and
  since `worktree:setup` merges `origin/dev` that is the *normal* state of every worktree here for its
  first day. `worktree:check` does not ask this and should not — asked inside a tree, the shell in it
  is your own.

Two things worth knowing about how it is wired:

**It fetches once, not once per tree.** `gather()` fetches the trunk for itself, which is right for
one tree and is one shared ref fetched thirty times across thirty. The sweep calls `fetchTrunkSha`
once and passes the **sha** down — a sha and not a ref name, because a ref can be moved under you by
any peer between the fetch and the test, which is the hazard `FETCH_HEAD` was chosen to dodge. A
failed central fetch makes every tree `UNKNOWN`, never removable.

**A tree it cannot read is `UNKNOWN`, kept, and still printed.** One tree's failure never costs you
the others' answers, and a tree that silently dropped out of the list would be the failure mode where
success is the absence of something.

## The database: one stack, and a lease

**The lease below is the design, and is not built** (see "half built" at the top: only the migrator's
advisory lock exists, and `db:reset` takes nothing). The lease would be one file lock, on
[`scripts/lockfile.ts`](../../scripts/lockfile.ts), around the three
things that write schema: `db:migrate`, `db:reset`, and any database-backed test run. Held for the
whole run, not per statement. It isolates nothing — it only means two of those never overlap, so one
agent's migration cannot land in the middle of another's suite.

**It is not a detour on the way to a stack per worktree.** If we go there later, the lease becomes
something each worktree holds alone, and you delete it once you trust that. The thing that varies is
one `DATABASE_URL` either way.

Two more pieces belong with it (there is no `test:db` script; the migration-prefix guard is built in `scripts/db-generate.ts`), and the plan is
emphatic that policy alone is too quiet here: a `test:db` that **fails when the database is absent** (the suite now refuses a missing database through its preflight and `pgReady`, rather than skipping silently), and an
automated refusal on duplicate migration numbers — a lease stops two migrations running at once and
does nothing about two branches independently minting `0044_`.

### Why not a stack per worktree yet (measured 2026-09-01)

One local Supabase stack, idle, on this box:

```
analytics (logflare)  263 MiB      pg_meta          54 MiB
postgres              212 MiB      auth (gotrue)    27 MiB
studio                161 MiB      vector           25 MiB
storage               140 MiB      inbucket         24 MiB
kong                  112 MiB      edge-runtime      6 MiB
rest (postgrest)       91 MiB      ──────────────────────────
realtime               65 MiB      total         ~1.16 GB
```

Box: 30 GiB total, ~19 GiB free — but 3 GiB of swap already in use, so it has been under pressure.
Docker images are shared (8.1 GB, one copy however many stacks); volumes are ~610 MB each. Ten full
stacks ≈ 11.6 GB, on top of a vite server and a vitest run per worktree.

**Postgres is only 212 MiB of that 1.16 GB.** Four of the containers above — logflare, studio,
inbucket, edge-runtime — are droppable per worktree with `supabase start -x`, which takes ~460 MiB off
and puts a trimmed stack near 0.7 GB. Ten of those is ~7 GB and fits; twenty or thirty does not,
without a bigger box.

**But RAM is not what blocks it — a *database* per worktree does not work at all.** Eleven foreign
keys across seven migrations point into `auth.users` — `drizzle/0001`, `0003`, `0011`, `0015`, `0021`,
`0040`, `0043`, each `REFERENCES "auth"."users" ("id") ON DELETE RESTRICT` — and that table belongs to
Supabase's GoTrue. Two consequences:

- A **fresh** database has no `auth` schema, so all seven migrations fail.
- A **template copy** does not rescue it. Postgres cannot enforce a foreign key across databases, so
  each copy needs its own `auth.users`, and that copy is frozen at creation while the shared stack's
  GoTrue keeps writing new users to the original. A freshly signed-up user then fails the key on
  insert.

### A schema per worktree is the cheap option, and it is not ruled out

An earlier version of this section concluded from the above that real isolation needs a whole Supabase
stack each. **That was too strong**, and GPT Sol was right to push back (finding 3 in
[the review](../plans/260828r-worktrees-step0-review-sol.md)). Both problems above come from crossing
a *database* boundary. A *schema* boundary inside one database has neither, because there is exactly
one `auth.users` and every worktree's foreign keys point at it:

```
one Supabase stack, one database, one shared auth.users
  worktree_a.<app tables>  ──┐
  worktree_b.<app tables>  ──┼──▶ auth.users
  worktree_c.<app tables>  ──┘
```

A new GoTrue user is visible to every worktree immediately. GoTrue needs no reconfiguring — its
`DB_NAMESPACE` prefixes its own table names and is not an app-schema selector, so it is not the knob
here and not a risk either.

It is not free. [`src/db/schema.ts`](../../src/db/schema.ts) hardcodes `pgSchema("spideryarn")`, and so
do the migration SQL, the migration ledger, the schema-drift checks, the grants, and a number of raw
SQL strings. Storage and Auth state stay shared whatever we do. But it costs a few MB per worktree
rather than 0.7–1.2 GB, and it is the option to evaluate **before** a stack each — which is the
opposite of what this section said before.

**Either way the honest next step is a measurement, not an argument**: for schemas, whether one
`WORKTREE_SCHEMA` indirection can reach every hardcoded `spideryarn`; for stacks, starting one trimmed
stack and watching it under load rather than reasoning from the idle numbers above.

#### The run lock does not reach far enough — measured 2026-09-03

**Read [testing.md § the run lock](testing.md) first; most of this ground is already covered there.**
Contention between concurrent test *files* was measured on 2026-08-30 (23–50 failures per run with
the lock neutralised, 0 with it taken), it produces exactly the `expected 'busy' to be 'claimed'`
shape, and `takeRunLock` is the fix. None of that is new here, and an earlier draft of this section
claimed it was.

What is new is a case the lock cannot cover, and testing.md predicts it in one line: *"a lock only
excludes the holders that agree to take it, and a dev server mid-ingest never will."*

On a box carrying eleven worktrees, `tests/store-jobs-parity.test.ts` failed with
`expected 'busy' to be 'claimed'` and **kept failing away from the full suite**. Counting the rows
explained it:

```
select status, count(*) from spideryarn.jobs group by status
  →  error 48 · done 4 · running 3 · cancelled 1 · queued 1
```

`running: 3`, and the job concurrency cap is three (`SPIDERYARN_JOB_CONCURRENCY`, read by
`jobConcurrency()` in [`src/jobs.ts`](../../src/jobs.ts)). None of the three belonged to the worktree running the test. The
cap is **deliberately global** — counted across every row, which is what makes the lease design
correct in production — so the store answered `busy` correctly about a machine that other worktrees
had filled.

**That suite takes the run lock** (`tests/store-jobs-parity.test.ts` § `takeRunLockAndSetUp`), so
this is not the 2026-08-30 case wearing a new hat. The lock serialises the holders that take it. It
cannot exclude a dev server mid-ingest, and it cannot remove rows an earlier crashed or killed run
left sitting at `running` — and either is enough to fill a **global** counter that every worktree
reads. So the residue, not the concurrency, is what got through.

Three things follow, and they are why this is a sharper argument than flakiness:

- **Re-running in isolation does not clear it.** Isolation clears a timeout. It clears this only if
  the other worktrees happen to be idle, which a test run can neither arrange nor detect.
- **The failure is plausible rather than obviously spurious.** `busy` is a real status with a real
  meaning, so it reads as a genuine cap violation. The cost is not a re-run; it is an agent debugging
  a concurrency bug that does not exist.
- **It scales the wrong way** with the number of agents, which is the direction this repo is going.

So the question to weigh is not "how much time do flaky suites cost" but **"how long before a shared
global counter makes somebody believe a false thing about the code"** — which it already has.

**And there is a cheaper thing to try first, which is why this is evidence and not yet a
recommendation:** if the residue is the problem rather than live concurrency, then sweeping orphaned
`running` rows at the start of a test run may buy most of what a schema per worktree would, for
almost nothing. Nobody has measured how often those rows are left, or by what. That measurement is
the honest next step — the same conclusion this section reaches above, arrived at from a different
direction.
Reproduced by [260903d](../plans/260903d-improve-the-codebase-second-sweep.md) § T1.3.

## Ports and the ceiling

**The design changed on 2026-09-01, after the reservation allocator was built and reviewed.** Greg
asked whether the init script should probe for a free port, mark it, and be able to change its mind if
something outside our control took it — and then answered his own question: *"maybe it's better to
just make the whole thing dynamic"*. He is right, and the reason is worth keeping:

**`bind()` is already an atomic port allocator, and the kernel is a better arbiter than any file we
can write.** A reservation file answers "does another worktree claim this port", which is only a proxy
for "can I listen on it" — and a weak proxy both ways, since a reserved port can be taken by something
outside this repo and an unreserved one can be free. Vite already walks upward from the configured
port when `strictPort` is false, so *dynamic is less machinery, not more*. And nothing actually needs a
stable port: the auth allow-list accepts any port in the range, which was the unexamined assumption
underneath the whole reservation idea.

The tell was his own "change its mind" requirement. A reservation needs a release path, a staleness
rule, a sweep step and a story for a `SIGKILL`ed holder. Dynamic allocation needs none of those,
because it re-decides on every start.

So the shape is: start at the bottom of the range, let Vite walk, and **check the resolved port after
`listening`**. `reservePort` and friends came out — `scripts/worktree-port.ts` went from 287 lines to
about 150, and the export it had needed from `scripts/lockfile.ts` went back to being private.

**And the check reads `supabase/config.toml`, not our own range constant** — which is the one part of
this that had to be found by running it rather than reasoning. A worktree's dev server walked to 5274,
landed inside `DEV_PORT_RANGE`, and said nothing, while sign-in on 5274 was in fact broken: the
allow-list names **only 5273**. The warning had rebuilt the silent failure it existed to prevent, one
level up. It now parses the file, so it tells you what is true today rather than what will be true
after somebody extends the list — and it says which of the two situations you are in.

The identity endpoint below becomes *more* important, not less: it is what stops a stale browser tab
reaching a peer's server, and a reservation never guaranteed your process was the listener either.


Half of this is worse than none, because each half hides the other's failure:

1. ~~`SPIDERYARN_DEV_PORT` in `vite.config.ts`, with `strictPort: true`~~ — **half done, and the half
   that was dropped is the interesting one.** The port is
   `parseDevPortEnv(process.env.SPIDERYARN_DEV_PORT) ?? PRIMARY_PORT`, so the primary is on 5273
   exactly as before, and a value that is *set but malformed* now **throws** rather than falling back —
   `Number(x) || 5273` on a typo turned a worktree into a second server on the primary's port.

   **`strictPort` was written, then deliberately removed.** The reasoning for it was good: an occupied
   5273 makes Vite drift to 5274, which is not on the auth allow-list, so a Google sign-in *succeeds*
   and drops the reader at the bare site URL with nothing saying why ([setup-dev.md](setup-dev.md)).
   GPT Sol pointed out what that trade actually costs in this tree, and it was right: a dozen agents
   share one checkout, so **a fallback server is genuinely useful** for everything except sign-in —
   especially for server work, because the API middleware is imported at server boot, so you cannot
   rely on a peer's existing 5273 process reflecting your own changes. `strictPort` would leave that
   agent stuck. And the evidence was immediate: at the time of writing, ports **5273 to 5277 were all
   listening**, so shipping it would have broken the next `npm run dev` for everybody.

   So the fallback stays and the *silence* goes: a `spideryarn-port-warning` plugin says so after
   `listening`, where the port is known rather than asked for. Verified both ways — loud on 5310,
   silent on 5290. `strictPort` belongs here once the whole port system is wired, not before.

   **The fallback has a second failure, and it costs hours: a port you were given can change hands
   under you.** A dev server killed by memory pressure — a full `npm test` on a loaded box will do
   it — leaves its port free, and the next peer's Vite walks up and takes it. Your browser automation
   goes on signing in, loading the article and answering, from *another worktree's code*. On
   2026-09-03 that read as a feature I had just built having vanished, and nothing about it looked
   like an environment problem. **Ask the server for the file, not the page:**

   ```bash
   curl -s http://localhost:5276/src/web/Dock.tsx | grep -c dock-experimental
   ```

   Vite serves your source transformed, so a string only your branch contains is a direct answer to
   *is this my tree*. `ss -ltnp | grep 527` names the owning pid, and `pgrep -af vite` shows which
   worktree's `node_modules` it was launched from. Worth doing at the start of any browser pass and
   again after anything heavy has run.
2. ~~An **atomic port lease**~~ — **built, then deleted on 2026-09-01 (see the redesign above: there is
   no allocator in `worktree-port.ts` now); what follows is the record of why it was not a lock.**
   It was **done as a persistent reservation, and nothing read it.**
   [`scripts/worktree-port.ts`](../../scripts/worktree-port.ts), 27 tests. Not a hash: at ten worktrees
   in a 30-wide range that collides ~99.96% of the time. Not a scan-then-pick, whose failure is subtler
   (two setups starting together both see 5274 free and both take it) — the claim *is* the test, via
   `publishExclusive` from [`scripts/lockfile.ts`](../../scripts/lockfile.ts).

   **And not a lock, which was a real bug caught in review.** The first version used `takeLockFile`,
   which registers `process.on("exit", release)` — right for a lock, fatal here, because
   `worktree:setup` claims a port and *exits*, so the reservation would evaporate on the way out and
   the next setup would hand out the same port. No test in the file could have caught it: they all hold
   their reservations inside one vitest process, which is exactly the case where a lock looks fine.
   There are now two tests that spawn a real `npx tsx`, claim, exit, and assert the file is still
   there — and they go red if you put the lock back.

   **The reservations live in the shared git directory** — `git rev-parse --git-common-dir`, so
   `spideryarn-worktree-ports/<port>.reserved` beside the repository rather than inside any one
   checkout. Two properties fall out of that rather than needing arranging: every worktree sees the
   same set, and they cannot be committed by accident. Each file names its holder, so a full range can
   tell you who to ask. `DEV_PORT_RANGE` is the only place the range is written down; 5273 is the
   primary's and is **never** handed to a worktree; and an out-of-range port is refused, not clamped —
   for every candidate, not just an explicitly requested one.
3. ~~The `additional_redirect_urls` range in [`supabase/config.toml`](../../supabase/config.toml)~~ —
   **done, 2026-09-01.** The list now covers 5273–5303, exactly `DEV_PORT_RANGE`, and the two agreeing
   is the point: while they disagreed, the startup warning sat silent on a port where sign-in was
   broken. Verified in the running container, not just the file — GoTrue bakes the list in at start
   and never re-reads it, so the file is never the answer
   ([setup-dev.md](setup-dev.md)).

   **The restart cost 48 seconds**, taken deliberately after checking that no agent was touching the
   database: all 17 connections were Supabase's own services. `supabase stop` keeps the data — it is
   not a reset — and it reported `backup: true`, "Starting database from backup", with 17 articles and
   4 users still there afterwards.

   **The wildcard was not used, and the reason is a warning about testing.**
   `http://localhost:52*/**` would have replaced 66 entries with two, and GoTrue does glob-match the
   list. But the glob-in-a-port question cannot be answered cheaply: `/auth/v1/authorize` returns an
   identical 302 to Google for an allow-listed port, an unlisted port **and**
   `http://evil.example/steal`. Validation happens at the callback, so observing it needs a real OAuth
   round trip. The probe was built to test the wildcard and instead proved it could not — which is why
   the verbose, known-good list is what shipped. An untested entry guarding a silent failure is worse
   than a long one.
4. An identity endpoint reporting worktree and commit, which browser checks assert against.

Why (4) is not optional: `strictPort` only makes the *second* server refuse to start. A browser
pointed at 5273 still reaches the *first* worktree's server and everything looks fine — so an agent
can screenshot another worktree's work and report success.

**The ceiling is a number, so make it one.** The `additional_redirect_urls` allow-list is a list of
exact ports, and its length is the maximum number of concurrent worktrees: a port that is not on the
list produces a sign-in that appears to work and silently drops the return path. So the port function
must **refuse** to produce a port outside the range rather than trusting it. Greg wants headroom for
twenty or thirty eventually, which needs a bigger box; generate the range from a single
`WORKTREE_PORT_RANGE` constant so raising the ceiling is one edit and a Supabase restart, not a
hand-maintained list.

## Runbook A: flip the trunk to `dev` (done, 2026-09-02)

**Ran on this box at 06:23 on 2026-09-02**, once the other agents had committed and pushed and the
tree was genuinely empty — `git status --porcelain=v1 --untracked-files=all` printed nothing, and
`main` was level with `origin/main` at `ba6882a`.

```bash
git switch -c dev                    # label move: HEAD sha unchanged, 0 files touched
git push -u origin dev               # e3ef75f..ba6882a  (fast-forward, no force)
git remote set-head origin dev       # NOT -a; see below
```

`git switch -c dev` is the command AGENTS.md tells you to ask about, and the reason it was safe here
is worth stating rather than assuming: it creates a branch at the current `HEAD`, so it is a label
move and not a checkout. That was **checked rather than trusted** — the sha before and after, and the
dirty-file count before and after, both compared. In a tree with uncommitted work it would still be
the wrong command to reach for without asking.

**No deployment fired.** All 20 most recent Vercel deployments carry `githubCommitRef: main`. The
newest is the same sha as the `dev` push, which on its own proves nothing — so the check that counts
is the timing: it was created at 06:18:21, and the `dev` push was at 06:23:05. The deployment
predates the push it might have been mistaken for.

### Two corrections to the runbook as it was written

1. **`git remote set-head origin -a` was wrong, and wrong in the direction that hides.** `-a` means
   *ask the remote*, and GitHub's default branch is a **separate setting** that had not been flipped
   yet — so `-a` would have queried GitHub, been told `main`, and quietly set `origin/HEAD` straight
   back to production. The explicit `git remote set-head origin dev` is what this step needs while
   the two disagree. `-a` reads like the careful option, which is exactly the problem.

   **This expired later the same day.** GitHub's default branch became `dev` on 2026-09-02, so the
   two settings now agree and `-a` is the right command again — it asks the remote and is told
   `dev`. The correction was true of a window, not of the command, and the general form is the one
   worth keeping: `-a` delegates the answer to a setting somewhere else, so it is only ever as
   correct as that setting.
2. **`origin/dev` already existed**, at `e3ef75f` from the previous day's spike, 57 commits behind.
   It was a strict ancestor, so the push fast-forwarded and no force was needed — but the runbook
   read as though it were creating the branch, and a diverged `origin/dev` would have needed a
   decision rather than a `push -u`.

### Both of these are now done — 2026-09-02, from the Mac

- **GitHub's default branch is `dev`.** It could not be done from the box, which has no
  authenticated `gh` (`gh auth status`: *"You are not logged into any GitHub hosts"*); the Mac has
  one, so `gh api -X PATCH repos/spideryarn/reading2 -f default_branch=dev`. **Vercel's production
  branch stays `main`** — a different setting in a different place, and it was read before and after
  rather than assumed: `link.productionBranch` on the project is explicitly `"main"`, so it does not
  fall back to the repo default and a push to `dev` cannot promote itself.

  **A clone that has not re-run `set-head` still answers `main`.** GitHub's setting does not reach
  anybody's `origin/HEAD`; each checkout has its own copy. So on every clone including the box:

  ```bash
  git fetch origin dev && git remote set-head origin -a
  git symbolic-ref refs/remotes/origin/HEAD     # must print refs/remotes/origin/dev
  ```

  `-a` rather than the explicit spelling, now that the two settings agree — see correction 1 above.
- **The Mac is on `dev`**, done the same day with the merge form rather than the switch form, since
  it had two local commits to bring along:

  ```bash
  git fetch origin dev && git switch dev && git merge main && git remote set-head origin -a
  ```

  The older recipe, for a Mac with nothing local to carry:

  ```bash
  git fetch origin dev && git switch -c dev origin/dev && git remote set-head origin -a
  ```

  It is on `main` today, and `npm run deploy` now refuses from `main` (below), so a deploy attempted
  there before this will stop with `on branch 'main', not dev`. That is a clear refusal rather than a
  surprise, which is why the flip did not wait for it.
- **Take `ANTHROPIC_API_KEY` and `OPENROUTER_API_KEY` off the Vercel *Preview* environment.** They are
  present there today; `DATABASE_URL` and the service-role key are production-only, so a preview
  cannot reach the production database and fails cleanly at the store — but a preview build from an
  unreviewed commit currently carries spendable model keys. Removing an env var needs its value to put
  back, so this is Greg's to run, not an agent's.

### `npm run deploy` no longer accepts `main`

`DEPLOY_SOURCE_BRANCHES` in [`scripts/deploy-checks.ts`](../../scripts/deploy-checks.ts) is `["dev"]`
alone; it held both names through the changeover. Narrowing it was the point of the flip rather than
tidying after it, because **`main` is the one deploy path with no trunk comparison**: `trunkGap` is
scoped to `TRUNK_BRANCH` by design, so a checkout still standing on `main` could promote main-only
work and leave `dev` silently behind production. The `origin/main` ancestry check would catch the
*next* deploy and demand a merge — which is the divergence being found one deploy late.

Deploying still writes `main`, by sha and by name. The trunk moving does not move production.

**The `deploymentEnabled` rule is already default-deny**, and it is worth knowing why that is safe
rather than reading it as a risk. Vercel documents the precedence: *"If a branch matches multiple
rules and at least one rule is `true`, a deployment will occur"*
([Git configuration](https://vercel.com/docs/project-configuration/git-configuration)). So the exact
`main: true` cannot be suppressed by the deny glob, and the production build the deploy script waits
for is safe. **`**`, not `*`** — minimatch's single star does not cross a slash, so `*: false` would
miss a branch named `agent/foo`; checked against the repo's installed minimatch, not assumed.

### The AGENTS.md wording (approved and landed, 2026-09-02)

Rule changes to AGENTS.md go one approved set at a time
([edit-important-docs.md](../reusable/edit-important-docs.md)); Greg approved both of these. The
bullet under **Working in a tree several agents share** said the primary *"is moving off `main` onto
`dev`"*, which had happened, and *"Pushing to `main` will still deploy"*, which was true but read as
permission. It now says: commit and push to `dev`, a push there builds nothing, and `main` is
production written only by `npm run deploy`.

The second was the convention Greg asked for: **"Commit when the work is done… and push it."**
Unpushed work is invisible to the other machine and to every check that asks whether it landed.

**And that is the only one**, because the workflow merges rather than rebases. An earlier draft wanted
a second change carving out a rebase exception for worktrees; choosing merge deletes it, and leaves the
"never run a git command that throws work away" rule whole. That is an argument for merge in itself —
[The workflow](#the-workflow) has the rest.

[version-control.md](version-control.md) was a **required** step of this runbook rather than an
afterthought, and is done: its `Branch` row said "`main`, and only `main`", which would have led an
agent following it to push to production or to mistake which branch is authoritative. A stale source
of truth is worse than none.

The push convention also belongs in
[engineering-manager.md](../reusable/engineering-manager.md), which does not have it yet.
Rebel has the postmortem that argues for it — a fix that had been implemented, reviewed at 96/100 and
committed sat on an unmerged branch with no remote ref for 31 hours while the bug it fixed stayed
live. It is what makes a sweep's "merged" guard mean anything, and it is the only way work reaches the
remote box, which can see nothing unpushed.

## Runbook B: the Mac (done, 2026-09-01)

**Nothing to do here.** While this work was going on, another agent moved the Mac's checkout out of
Dropbox to `~/dev/spideryarn/reading2` (`276aabe` and `6cb277e`, and its own plan under
`docs/plans/`). Verified from that commit: inode 574720701 before and after, which is the check that
separates a move from a copy, with artefact counts and Supabase row counts identical.

So **the whole Dropbox dimension of the worktrees plan is gone**, on both machines:

- No `.claude/worktrees/` inside a synced folder, so no xattrs to set and no question about whether
  ignoring a path deletes its cloud copy.
- The risk `git fsck` could never see — Dropbox restoring an older-but-valid ref into the shared
  `.git`, because every object in it is valid — no longer exists anywhere.
- `node_modules` at 681 MB per worktree costs disk and nothing else.

What still applies on any machine after a move like that, and is worth keeping because the next one
will need it: `git worktree repair` against the **recorded** paths from `git worktree list --porcelain`
rather than a shell glob, and then verifying status, branch, common git dir and registered path from
every worktree.

The Mac has since run the steps from
[Runbook A](#runbook-a-flip-the-trunk-to-dev-done-2026-09-02) — it is on `dev`, and its
`origin/HEAD` points there. This line spent a day insisting on **`git remote set-head origin dev`,
not `-a`**, which was right while GitHub's default was still `main` and stopped being right the
moment that flipped. Either spelling lands on `dev` today.

## Traps

- **A worktree with an empty `data/` makes `npm test` meaningless.** A clean checkout costs ~50 test
  failures, not the 13 recorded in `deploy.ts`. The fix is the committed fixture corpus —
  [260901b-committed-fixture-corpus.md](../plans/260901b-committed-fixture-corpus.md) — and it is a
  **prerequisite** for worktrees, not a side quest.
- **Claude Code's own worktree cleanup cannot see `data/` or `.env.local`.** Both are gitignored, so a
  clean `git status` reports "safe" and then deletes real work. Any removal path must check
  `git status --porcelain=v1 --untracked-files=all` **and** `--ignored`.
  [`npm run worktree:check`](#before-you-remove-one) is the one that does — nothing stops the native
  cleanup, so run it first.
- **Never `supabase start` in a worktree.** The shared stack bind-mounts the directory it was started
  from, so removing that worktree later leaves Kong unable to restart: local auth was down 13 days
  this way. `npm run db:start` refuses here, and `worktree:check` blocks removal of a tree a
  container is mounted from — [supabase-local.md](supabase-local.md#the-ways-this-goes-wrong-quietly).
- **Age of the last commit is the wrong clock** for deciding a worktree is abandoned: one created ten
  minutes ago from a month-old commit passes that test immediately, and so does one that merged the
  trunk by fast-forward, which writes no commit at all. The sweep read three activity signals to get
  round this until 2026-09-12, when the age floor went and with it any clock at all: whether a tree is
  abandoned is now asked of `/proc` — [Removing one](#removing-one).
- **`git diff origin/dev..HEAD` in a worktree shows other agents' landed commits as your deletions.**
  Two dots is a live comparison against wherever `origin/dev` has reached, so every commit it has that
  you do not reads as a deletion on your side. Use `git diff origin/dev...HEAD`, three dots, which
  compares against the merge base.

  **This is not caused by worktrees**, and believing it is will get you two-dotting confidently in the
  primary. Any checkout has it the moment it fetches. What the shared `.git` removes is your control
  over *when*: `refs/remotes/` lives in the common directory, so a **peer's** fetch moves `origin/dev`
  between two of your own commands while you sit still — and since 2026-09-02 every
  `npm run worktree:setup` fetches, so this now happens whenever anyone starts a worktree.
- **A diff from a remembered fork point stops being yours once you merge the trunk.**
  `git diff --name-only <fork-point> HEAD` then lists your changes plus everything the merge
  brought in. On 2026-09-08 a session ran it to show a failing `tools/fleet` test could not be its
  own and got fifty fleet files back, which reads as the opposite answer. Three dots against
  `origin/dev` still works after a merge; for one commit,
  `git show --name-only --format="" <commit>`. Whether a red is yours is whether the failing file,
  or anything it imports, is in your commits.
- **Every repo scanner walks into `.claude/worktrees/`** unless told not to — `SKIP_PATHS` in
  `scripts/typecheck.ts`, `watch.ignored` in `vite.config.ts`, then `check.ts`, knip, biome, jscpd.
  Without this the primary typechecks ten peers' half-finished trees.
- **A `git worktree lock` held by a running session is not proof of activity.** A `SIGKILL`ed session
  leaves it behind. Fail closed and make a human clear it.
- **Timing numbers taken in the shared tree are close to worthless** — load averages of 200–400 are
  normal, and that is how `npm ci` came to be recorded at 130 s when it is 4–5 s. Disk and memory
  numbers are fine.
- And the rule all of this keeps proving: **break it on purpose first**
  ([silent-success.md](../reusable/silent-success.md)). The isolation Claude Code's worktrees provide
  is a documented guarantee, not a check anyone here has watched work.
