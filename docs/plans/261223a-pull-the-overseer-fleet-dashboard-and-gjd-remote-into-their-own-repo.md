# Pull the Overseer, the fleet dashboard and gjd-remote into their own repo

**Status:** Stage 1 in progress since 2026-12-23, on branch `worktree-coordinator-stage1`; Greg: *"Yes, start
stage one"*. The private repo exists and holds only a README. Reviewed as a plan by
[GPT Astra](261223a-plan-review-astra.md) ([prompt](261223a-plan-review-astra-prompt.md)): go with changes.
Nothing on the box has changed.

## Goal

> If we're going to do one Overseer, then I think we should probably pull out the Overseer and
> gjd-remote stuff out of the Spideryarn repo and into its own repo, which we should publish to
> GitHub. For now, let's keep it private (though perhaps one day we might want to open source it).
>
> — Greg, 2026-12-23

One Overseer on the Hetzner box is to serve several apps, HealthySelf next after Spideryarn. Today the
Overseer lives inside one of the apps it would oversee. Afterwards there is a **control-plane repo**
(`gregdetre/coordinator`) that knows about apps, and app repos that do not contain it.

Extraction was already the stated end state:
[260902h](260902h-gjd-remote-works-from-whichever-repo-you-are-in.md) deferred it "until the repo
seam is stable".

**Not in this plan:** onboarding HealthySelf, which another session is planning. This plan only has to
leave the place where a second app plugs in.

## What was measured

Against `origin/dev` at `926b5f4fe` (2026-11-22, also its tip after a fetch on 2026-12-23). Static
relative imports only: a script run by path, or a file read at runtime, does not show up here.

| Piece | Size |
|---|---|
| `tools/fleet/` | 190 files, ~103,000 lines of code and CSS |
| `tools/overseer/` | 72 files, ~47,000 lines |
| `scripts/gjd-remote*`, `scripts/overseer*`, `scripts/fleet-*` | ~25,000 lines |
| `infra/` (Terraform, provisioning, systemd units) | 27 files |
| Tests importing only the above, or only it and test helpers | 245 files; 29 more are mixed |

**Imports understate the coupling.** The moving code imports only 16 files from outside itself, and 18
scripts outside it import the moving code. The first draft took that as the seam. Astra's review showed
that what matters more is which checkout a command runs in, who owns a file, and what counts as
evidence for a deploy. Checked in the code:

- **The dashboard starts sessions in its own checkout by default** (`tools/fleet/routes-new.ts`,
  `defaultDir`). After a naive move, a job typed into Greg's phone would start in the Overseer repo and
  report success. **The likeliest silent failure in this plan.**
- **Spideryarn's deploy gate builds the dashboard** (`GATE_TOOLING_BUILDS` in
  `scripts/deploy-checks.ts`), and so do worktree setup and `npm run check`.
- **Admission is run, not only read, by the dashboard and the readiness loop.**
- **Release notes spawn `scripts/run-claude.ts` by path** (`scripts/changelog/release-notes.ts`). If
  `src/env.ts` is missing, `loadRepoEnv` in `subagent-cli.ts` returns without a word.
- **Every launch runs the account chooser from the Spideryarn checkout on the box**
  (`scripts/gjd-remote-account.ts`), so the laptop cannot be switched before the box.
- **Starting a disarmed second daemon deletes the arming record** before it discovers the lock is held
  (`reconcileArming` in `scripts/overseer.ts`). There is no harmless rehearsal on live state.
- **`dashboard-refresh.sh` is also what keeps the box's Spideryarn checkout up to date.**
- **An unknown key in `.gjd-remote/config.toml` is an error**, so a new field breaks older clients.

**Paths:** seven of the eight box services run from `~/code/spideryarn2` by absolute path
(`box-tidy` runs from `/usr/local/lib`). The laptop's `~/bin/gjd-remote` names this checkout.
`gjd-remote` reads the box address from the gitignored `infra/hetzner/terraform.tfstate`. That file is
in no commit, so a clone will not bring it. Neither are the `*.tfvars`.

## The seam

| Owner | Owns |
|---|---|
| **Spideryarn** | vitest admission policy, readiness (producing and judging it), deploy and its lock, worktree setup and removal, changelog, feedback database, its own runbook |
| **Coordinator repo** | session launch and recovery, accounts and agent wrappers, scheduling, the dashboard, box health, notifications, provisioning, the list of trusted apps |
| **Between them** | a few app commands that return structured results, tested against old and new versions |

An app never imports the control plane, and the control plane runs an app's commands instead of
copying its formats. **The first version knows one app.** It has one explicit Spideryarn target
(checkout, expected git origin, branch) and refuses if that is missing or does not match. Generalising
waits for HealthySelf to show what it needs.

Which apps exist, which jobs are armed and who may deploy live in the Coordinator repo, so an agent
editing an app cannot give itself a standing job.

Fields the session planning HealthySelf asked for, for Stage 6: a cheap poll command that needs no model
("work waiting", "nothing", "could not read"); the names of the secrets an app needs, never values;
limits, and the process names admission should count; release as two commands, start and "did it
succeed"; and who owns the app's queue now.

## Decisions

**D1. History: start with a fresh import, not `git filter-repo`.** One commit naming the source commit.
`reading2` is public and keeps the full history, so nothing is lost and `git log` there still answers
*why*. Filtering would keep `blame` in place, and `git-filter-repo` is installed, but commits that
touched both halves come out as confusing fragments. Greg can overrule this cheaply before Stage 2,
and not after.

**D2. Private is not secret.** The code and the box runbooks have been public in `reading2`, and
deleting them there does not remove them from its history. Private protects only what is written from
now on. Before any later open-sourcing, scan the new repo's whole history, not only its tip.

**D3. Copy the dictation code; do not make a package.** A shared package means publishing and versions
for one text box. The copies will drift, and that is accepted. `tests/fleet-imports.test.ts` already
marks the boundary; keep that guard and the browser tests with the copy.

**D4. Drop gjd-remote's own model call for env keys; let the agent doing the setup suggest them.** Greg,
2026-12-23: *"I'm willing to drop it. Maybe we have a prompt so the LLM can try and guess which ones
will be needed to make this process more efficient for the human? Up to you"*. So no gateway code moves
and no command crosses the repos. The setup instructions tell the agent to propose ticks from key **names
only, never values**, and the person still confirms them. Spideryarn's own fixed list is unchanged.

**D5. Readiness, admission policy and worktree tooling stay whole in Spideryarn.** The dashboard and
watchdog ask it through a small read-only command. This replaces the first draft's shared file formats.
The fleet tests and the `build:fleet` prerequisite leave Spideryarn's suite together, in one change,
along with the deploy evidence that names them.

**D6. State stays put, but going back is more than repointing units.** `~/.overseer`,
`~/.fleet-readiness`, `~/.fleet-holds`, `~/.fleet-health`, `~/.fleet-admission`, `~/.claude-accounts`
and `~/gjd-remote` keep their paths and formats. Going back also needs the old checkout with its
installed dependencies, the old unit files, timer settings, environment files and scheduled prompts.
Never restore an old snapshot of state: it could lose queued work or repeat it.

**D7. No behaviour change until after the move.** Tempting fixes found on the way go on a list.

**D8. An alarm must reach Greg without the Overseer.** Today `box-notify` tells the Overseer, so an
Overseer that is down is also the reason nobody hears about it. This is the one exception to D7: the
new repo needs a route that depends on neither the Overseer nor a Claude login. Which route is open.

**D9. The name is Coordinator, for the role and the repo.** Greg dislikes `overseer` as a name and left
the choice to the agent (2026-12-23: *"Use your judgment"*). `Operator` usually means the human;
`Factory` is a company that makes coding agents; `shared` invites anything two projects have in common.
**The repo has the name from the start; the role is renamed in its own step after cutover**, because the
old name is in about 930 files outside the plans and in live state (`~/.overseer`, unit names, the
claim). Until then this plan says Overseer for what is running now.

**D10. Code routes; a model judges.** Greg, 2026-12-23: *"it feels like a bit of a waste to use an LLM
for that because most of that seems like it could be done algorithmically, but I don't have a strong
view. Maybe there's a benefit to the LLM Coordinator having awareness that things are being kicked
off."* So, agent's design, for Stage 6:
- **Code** polls each app, prevents double claims, applies the limits, starts the session in the app's
  own checkout, and alerts Greg directly (D8). It works with the model session down or logged out.
- **The app's session** reads the feedback. It has that app's rules, and a stranger's words never reach
  the Coordinator, which holds the widest powers.
- **The model Coordinator** takes what rules cannot: competing priorities, stuck or clashing sessions,
  talking to Greg. It learns of launches from the log and is woken only for exceptions.
- **Each session is told** that the scheduler started it, not Greg; which item it is for; what it may do
  unasked; and how to reply: work reports for routine news, `gjd-remote tell` when it needs an answer.
- Anything the code does not recognise goes to the Coordinator or Greg. It is never skipped silently.

**D11. The shared `docs/reusable/` notes get their one home in the same private repo, as a later job.**
Greg, 2026-12-23, is happy to open source this eventually "so long as there's nothing specific to my
repos in it", but wants *"the new stuff, which could include the docs/reusable files as a private repo
for now"*. This replaces an earlier idea of using `gjdutils`, which is public and is left alone. Repos
get synced copies, not links, so existing links keep working and each repo stands on its own.
**Syncing a doc into a public repo publishes it**, `reading2` included, so the sync copies only docs
marked as safe to publish, and unmarked means private. Merging the drifted copies is separate work,
after cutover, with Greg approving the wording in batches.

**D12. A new server from the scripts should come out much like this one.** Greg, 2026-12-23: *"whatever the
provisioning setup instructions and scripts are, we want them to be idempotent, and we want to update
them too, such that if we were to create a new server from scratch, it would sort of work more or less
the same as this."* So:
- **Nothing is changed on the box by hand.** Each cutover step is a change to the provisioning code or a
  script in the repo, then that is run. Running it twice changes nothing the second time, and that is
  tested.
- **The app's setup stays the app's** (`.gjd-remote/config.toml`); machine and control plane are ours.
- **What a person must do stays a short written list**: logins, tokens, Tailscale. `doctor` names any
  step not done. Secrets are named, never stored in the repo.
- **A read-only drift check** compares the box with what the repo would install.
- **Where it stands, checked 2026-12-23:** 13 of the 14 installed units match the repo, and the other
  (`fleet-dashboard.service`) differs only in a comment. But `provision.sh` last completed on the box on
  2026-09-03 and has had 43 commits since, applied piecemeal or not at all. So the first full re-run is
  a change in itself: read it against the box before Stage 3, never during it.
- **The proof is a real new server.** Until one has been built from the scripts, this is a claim. It costs
  money, so it is asked for separately.

## Agreed with Greg, 2026-12-23

**Overnight, 23 to 24 December: Stages 1 and 2 only.** No cutover and no change to the box while he is
asleep, although the cutover itself is approved. The Overseer may deploy as normal, so `dev` will move.

He said yes to all of these, so they need no further question: switching the box over once checks pass and
going back has been rehearsed, with short gaps in the Overseer and dashboard; copying the few existing keys
the new setup needs, on the box only; deleting the old copy from `reading2` on Stage 4's evidence; updating
the pointers, not the rules, in `CLAUDE.md`; emailing his usual address when something breaks (this settles
D8's route). Still to ask: anything that risks readers' data, costs new money, makes something public or
cannot be undone, and before starting Stages 5 and 6.

## Stages

Each stage ends with typecheck, tests, and a GPT Astra review, as Greg asked on 2026-12-23.

1. **Separate ownership inside `reading2`.**
   - The explicit Spideryarn target, with "where the tool lives" separated from "where the work
     happens" everywhere. Test a prompt-only launch against two real git repos.
   - The app-side commands for readiness and admission, and the suite split of D5.
   - Agent wrappers callable from any directory, with the old paths forwarding to them.
   - A test that fails if either side imports the other again, seen to fail.
2. **Import into the private repo and rehearse.** The repo was created early, on 2026-12-23.
   - One mechanical import commit with the source SHA and a check that files match, then the
     extraction edits separately.
   - Tests green from a clean clone on both machines. Rehearse start, refusal and going back in an
     isolated directory, never against live state.
   - Until cutover `reading2` stays the source of truth and the moving paths are frozen.
3. **Switch over.** The box must be running normally first, so there is a working "before".
   - Box first, laptop last: account command, dashboard, daemon, watchdog and timers, then laptop.
     Confirm each old writer has stopped before its replacement starts.
   - Old paths keep forwarding until every job launched through them has finished.
   - **The Overseer's session is replaced, not moved.** Its runbook is first split into a generic one
     and one per app. The old session stops dispatching, writes a handover note, releases the claim and
     exits. Once nobody holds the claim, a fresh one starts in the new repo, takes it, recreates the
     scheduled prompts (they die with the session), and checks the note against `gjd-remote ls`. A
     short gap with no Overseer is safer than two.
   - Terraform moves separately, later, once a plan from its present home is understood.
4. **Retire the old copy on evidence, not on a date:** a fresh readiness run, a scheduled dashboard
   refresh, a worktree sweep, a feedback sweep, a renewal of the scheduled prompts and an ordinary
   deploy, all from the new setup. Then delete it from `reading2`, leaving a signpost. The `CLAUDE.md`
   wording needs Greg's approval.
5. **Rename the role to Coordinator**, code, docs and live state together, with the old state directory
   and claim still readable until nothing uses them.
6. **HealthySelf, as the second app.** `repo` on queue items and passed to dispatch; links, deploys and
   worktree removal per app. Planned separately.

### Risks that would be silent

- A unit still pointing at `spideryarn2` after Stage 4 fails at its next restart, not at the deletion.
  Check the *installed* units on the box, not the templates in `infra/`.
- Standing jobs and rule jobs pin documents by hash and resolve them against their own checkout. After
  the move, "own checkout" is the wrong repo for Spideryarn's runbooks.
- `repoRoot()` appears in many places and means "this repo" in some and "the app" in others. Each must
  be sorted by hand. A wrong one gives a plausible answer about the wrong tree.
- Sessions running at cutover hold absolute paths to old scripts in their prompts.
- Terraform applied from two directories. There must be one authoritative copy of the state.
- The dashboard without its API key still loads; dictation and descriptions just stop. Check each.

## Simpler options passed over

- **Leave it in `reading2` and add other apps from there.** Least work, and it would serve HealthySelf
  sooner. It keeps every other app's agents dependent on Spideryarn's checkout, tests and branch.
- **A workspace package inside `reading2`.** Gives the clean seam without a second repo, but not
  separate access, history or issue tracking. Stage 1 gets most of its benefit anyway.
- **Move only gjd-remote.** Smaller, but the Overseer and dashboard import it, so it creates a
  cross-repo dependency that moving all three avoids.

## Stage 1, in slices

Each is committed on its own, with a test seen to fail first where behaviour changes.

- **1a. The explicit Spideryarn target.** Dashboard and Overseer launches stop inferring where the work
  goes from where the tool lives. *Built 2026-12-23*: [`tools/fleet/app-target.ts`](../../tools/fleet/app-target.ts),
  and [every place that works out a directory](../investigations/261223a-where-the-control-plane-takes-its-directory-from.md),
  sorted into tool, app and undecided. The app is the tool's own checkout only if its origin says so, or
  the one `SPIDERYARN_APP_DIR` names; otherwise launches are refused.
- **1b. Agent wrappers and accounts callable from any directory.** *Built 2026-12-23.* Most already
  held. Changed: `loadRepoEnv` warns when it finds no environment loader; a Codex pool account trusts the
  app, not the tool's checkout; the box path for account commands is one constant. The forwarders wait
  for cutover, and
  [the callers that need one](../investigations/261223a-where-the-control-plane-takes-its-directory-from.md#what-needs-a-forwarding-entry-point-at-cutover)
  are listed.
- **1c. App-side commands for readiness and admission**, used by the dashboard and the watchdog.
  *Built 2026-12-23*: `scripts/readiness-report.ts` and `scripts/admission-report.ts`, each printing one
  versioned document (the readiness streak is at schema 2); the app's readiness code is in `tools/readiness/`
  ([readiness.md](../project/readiness.md#the-dashboard-asks-by-running-a-command)). The dashboard and
  watchdog import none of it, and show a command that fails as "could not read". Two changes a reader can
  see: a failed refresh now replaces the last snapshot, and the admission forecast is up to 30 seconds old
  rather than made per request. Refusals are pruned by whoever records one, not by whoever reads.
  [What the app still imports from the tool](../investigations/261223a-where-the-control-plane-takes-its-directory-from.md#what-the-app-still-imports-from-the-tool)
  is for 1d and 1e.
- **1d. The suite split** of D5: fleet tests and `build:fleet` leave the app's gate in one change.
  *Built 2026-12-24*: `npm run test:control-plane` runs the files in `tests/control-plane-tests.json`, and
  `npm test` the rest ([testing.md](../project/testing.md)). **Nothing runs the control plane's suite by
  itself**: until cutover, whoever changes that code runs it, and the new repo must run it on every change.
- **1e. The import guard**, both directions, then Astra's review of the whole stage. *Built 2026-12-24.*
  The app reaches nothing of the control plane's; what still crosses the other way, and what Stage 2 does
  about each, is [written down](../investigations/261224a-what-crosses-between-the-app-and-the-control-plane.md)
  and held by `tests/test-suites.test.ts`.

**What Astra's three reviews of Stage 1 changed.** The first design had the control plane check the app's
readiness evidence for itself, and each review found another way for the two sets of rules to disagree. Now
**the app's own verdict is the only judge**, and the control plane checks only that an answer is readable and
about the commit it asked about. Launches need the app's primary checkout on `dev`; git commands no longer
inherit settings that could point them at another repo; and the dashboard's new build is checked before the
old dashboard is stopped.

## Before Stage 2

Nothing is outstanding. Greg added `gregdetre/coordinator` to the box's token on 2026-12-23; reading and a
dry-run push from the box both work.

## Taken over from the session that was planning HealthySelf, 2026-12-23

- **For `provision.sh`:** the box's default Claude model was set by hand and should be provisioned as
  `opus`, which follows new releases, rather than a pinned version.
- **Readiness has reached no verdict since 17 November**, as the Overseer reports it: full runs hit their
  120-minute limit. Stage 3 needs a working "before" and Stage 4 needs a fresh passing run, so this has
  to be fixed before cutover.
- **The alarm of D8** comes early in Stage 3 rather than last, since its absence hid an outage for weeks.
- **HealthySelf** has its own plan, in its repo: `docs/plans/261223b-feedback-loop-on-the-server.md`.
  The watcher on Greg's Mac stops before the server takes over that queue. Hello Zenno comes after it.

## What the night of 2026-12-23 settled about the server

- **A rebuild works again**, rehearsed on throwaway servers: empty volume, a second run, and a new server on
  a used volume. Before that it could not have:
  [the postmortem](../postmortems/261224a-a-rebuild-path-nobody-had-run-since-it-changed.md) and
  [the audit](../investigations/261223b-hetzner-box-versus-provisioning-audit.md). On `dev` as `956e08b24`.
- **Not rehearsed:** a run on the live, older box, where Docker and Node jump versions and restart things.
  It belongs in Stage 3, in a quiet moment, along with the reboot pending since 11 December.
- **The control plane's tests pass on Linux**, including the ones that start the real dashboard and the five
  `gjd-remote-resume-overseer` tests that fail on macOS.
- **The Hetzner account's shared-core limit** does not allow a second cx53 beside the box, so a cutover by
  building a twin would need the limit raised first.
- **To do on the box at Stage 3:** default model to `opus`; start `unattended-upgrades`; delete `/tmp/.x`;
  clear the Hello Zenno memory files once
  [its pull request](https://github.com/spideryarn/hellozenno/pull/1) is merged.
- **Landing Stage 1 on `dev` reaches the box by itself:** its dashboard refresh merges `dev` every two hours
  and restarts. So push it when somebody is awake to see the first restart, not overnight.
- **Follow-up, older than this work:** a readiness record that starts in the future but finishes in the past
  still counts as evidence.
- **Stage 2 is built** on `stage-2-import` in the private repo, from `77f097939`: one exact copy, which
  `scripts/check-import.sh` proves, then the edits. Its tests ask the app how much memory they may use.
  **On that repo's `main` since 2026-12-24, at `e387312`**: GPT Astra said SHIP on its fourth review, and on
  Linux 9,519 tests passed and none failed. Nothing runs from it yet.
- **The cutover has been rehearsed** with `scripts/rehearse-cutover.sh` there, on a throwaway server: old, new,
  old, new on one live state, with about two seconds each without a dashboard and a daemon. Astra then found
  that several of its checks could pass wrongly, on the Overseer's claim and the scheduled jobs above all, and
  that the switch could carry on past a failed step. **Do not cut over until those are fixed and it has passed again.**
- **Before cutover, choose and fill the branch the box follows** in the private repo. The units follow `dev`,
  which still holds the commit from before the import.
- **Before Stage 4 deletes anything here:** the readiness streak, `collectReadiness` and part of the admission
  report are tested only in files that leave with the control plane. Move those tests into the app's suite first.
- **Check at Stage 3:** that a session launched the real way, through the box's existing tmux server, can
  still push to GitHub, since launches now drop inherited git settings; that the primary is on `dev` before
  the first dashboard refresh; and that the readiness loop is restarted, between checks, onto the new code.
- **Asked of Greg:** the old `gregmindstone` login, whether Tailscale's auto-update was their choice, and a
  warning when the setup files have changed since a server was last built from them.

**Order, settled unless Greg says otherwise: extraction first, HealthySelf after it.** Greg, 2026-12-23,
as relayed by the session planning HealthySelf: *"I'm not in a huge rush re HealthySelf on the server -
so go with whatever's going to be easy/robust/long-term-good, even if it's slower & steadier"*. The
order is that session's reading of his words. It means the per-app timer, lock and alarm are built
once, in the new repo.
