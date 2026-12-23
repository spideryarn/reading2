**The separate private repo is the right destination. I would change the seam and the cutover order before starting Stage 1.** The plan treats this primarily as moving code. Several of the most consequential dependencies are agreements about which checkout a command runs in, which process owns a file, and what constitutes evidence that a deploy is safe.

I reviewed the draft against local HEAD `926b5f4fe`, matching its baseline. I made no edits, ran no tests or `gjd-remote` commands, and did not contact Hetzner. The code references below are verified locally. Predictions about what would happen on the live box are inference.

## P1 — Resolve before extraction

### 1. The dashboard can successfully launch work in the wrong repository

**Verified.** The browser sends only `{ prompt }`. The server defaults the target directory to its own repository, then launches `gjd-remote` with that directory as its working directory. The launcher identifies the target repository from its Git origin.

- `tools/fleet/web/src/new-session-client.ts:215–224`
- `tools/fleet/routes-new.ts:352–359, 807–811, 858–869`
- `scripts/gjd-remote.ts:2795–2809`

**Inference.** After extraction, a session started from Greg's phone could successfully begin editing the Overseer repository. The dashboard would report success, and the requested and actual directories would agree.

**Change.** Bring the minimum of Stage 5 forward to Stage 1. Introduce an explicit, trusted Spideryarn target with a primary checkout, expected Git origin and branch. Separate the tool executable's location from the target working directory everywhere. Refuse an absent or mismatched target.

**This is the likeliest silent cutover failure.** Test a prompt-only request against two real, differently named temporary Git repositories, intercept the child launch, and assert both the executable path and the working directory. At cutover, verify the resulting session's repository metadata independently.

### 2. D5 misses a prerequisite of Spideryarn's production deploy

**Verified.** The fleet client build is part of Spideryarn's suite preparation and deploy contract.

| Consumer | Evidence |
|---|---|
| Build prerequisite list | `scripts/deploy-checks.ts:813–828` |
| Deploy gate | `scripts/deploy.ts:1092–1093` |
| Deploy evidence reuse | `scripts/deploy-evidence.ts:169–180` |
| `npm run check` | `scripts/check.ts:107–116` |
| Fresh worktree setup | `scripts/worktree-builds.ts:47–58` |
| Readiness preparation | `scripts/readiness-loop.ts:615–653, 760` |
| Tests insisting on that prerequisite | `tests/deploy-ready.test.ts:263–264`, `tests/worktree-builds.test.ts:17` |

Removing the imports does not resolve this. Removing `build:fleet` independently breaks the gate or changes which historical evidence it accepts.

There is also a running-process problem. The readiness loop fast-forwards its runner and invokes the runner's scripts, while retaining its own previously loaded preparation logic (`scripts/readiness-loop.ts:829, 893–918`).

**Change.** Give the suite split its own Stage 1 acceptance criterion. Move the fleet tests and their build prerequisite together. Update deploy evidence, preparation stamps and their tests together. Exercise both old and new records, then restart the readiness loop deliberately and require a fresh successful app-only run before deletion.

### 3. D5 proposes a journal boundary where the dashboard actually runs the policy

**Verified.** Admission has three distinct consumers.

- Vitest makes the admission decision and records refusals (`vitest.config.ts:115–152`).
- The dashboard computes a **live forecast** using the same policy, memory snapshot, reserve and worker settings (`tools/fleet/admission-wiring.ts:60–70`).
- The readiness loop independently checks admission and fleet health (`scripts/readiness-loop.ts:927–950`, `tools/fleet/readiness-loop.ts:307–320`).

The proposed journal reader also deletes records during reads (`admission-journal.ts:278–282, 305–322`). The journal lives at `~/.fleet-admission`, omitted from D6.

Readiness has the same problem. Its dashboard combines recorded runs, reconstructed tmux logs, each checkout's npm scripts and a Git snapshot (`tools/fleet/readiness-wiring.ts:191–227`). The watchdog replays verdicts against an exact runner directory (`scripts/overseer-watchdog-checks.ts:367–399, 447–455`).

**Change.** Keep the readiness engine, record parser, verdict, test outcome and deploy evidence together in Spideryarn. Expose a small read-only command returning the current verdict, supporting evidence and history needed by the dashboard and watchdog. Expose admission forecasting through the same app-side interface. Let the app own journal retention.

This eliminates most of the proposed duplicated formats. Readiness records already have schema 1, preparation version 2, and test outcomes version 3 (`tools/fleet/readiness.ts:347, 429, 857`, `tools/fleet/test-outcome.ts:13`).

### 4. Moving the wrappers breaks existing commands, including release preparation

**Verified.** There are dependencies that no static import inventory of the original moving set could find.

- `scripts/changelog/release-notes.ts:228–236` spawns `scripts/run-claude.ts` from the app checkout.
- `scripts/changelog/prepare-prompt.md:27` instructs that agent to invoke `scripts/run-codex.ts`.
- `scripts/run-claude.ts:733` and `scripts/run-codex.ts:797` dynamically load `launch-dir`.
- `scripts/subagent-cli.ts:480–482` conditionally imports the environment loader. If absent, it silently returns.
- `scripts/claude-accounts.ts:46, 144, 935` imports `worktree-port` and derives the repository trusted by a pool account from its own checkout.
- `scripts/run-codex.ts:820` requires a project-local review permissions profile, defined in `.codex/config.toml:30–34`.

**Change.** Recompute the dependency closure after expanding the moving set. Install stable wrapper commands on both machines, preserving the caller's working directory. Retain forwarding entry points during the transition. Test release preparation with a stubbed model process, including the nested review invocation, environment selection and output locations.

### 5. The laptop-first cutover has an undeclared box-side prerequisite

**Verified.** Every new Claude launch resolves its account using a command executed in `/home/greg/code/spideryarn2`. Generated job scripts also verify the account and record its start and eventual outcome there.

- `scripts/gjd-remote-account.ts:9, 108–118, 147–173`
- `scripts/gjd-remote.ts:2820–2827, 2841–2847, 2891–2901, 2935–2936`
- `scripts/claude-accounts.ts:1257–1275, 1356–1374`

This includes deferred jobs that have not started yet. It goes beyond the stale paths in prompts already mentioned by the plan.

**Change.** Install and verify the new box-side account command before switching the laptop. Keep the old path forwarding to that command until every outstanding job using it has finished. Preserve the single registry and `launch.lock` under `~/.claude-accounts`. Test an old generated job against the new installation and the reverse combination.

### 6. D6 understates the consequences of changing supervisors

**Verified.** A second daemon can alter state *before discovering that another daemon holds the lock*. The CLI reconciles arming at `scripts/overseer.ts:1821`, before `runOverseer` at line 1837 opens the store (`tools/overseer/daemon.ts:730`, `tools/overseer/store.ts:4119`). A disarmed start removes `armed.json` (`tools/overseer/arming.ts:72–90`).

The dashboard is also a writer. It opens health retention, holds and action receipts, and can still serve requests after falling back to memory (`tools/fleet/server.ts:228–238, 249–271`).

The permanent Overseer session has its own three expiring scheduled prompts (`scripts/overseer-tools/standing-jobs.md:3–18`). The shipped daemon explicitly has no session-launch capability (`scripts/overseer.ts:693–699`), despite the older description in `docs/project/overseer.md:339–345`.

**Change.** Prohibit rehearsals against live state, even with a disarmed daemon or a second dashboard port. Use the isolation pattern in `tests/helpers/fleet-child-server.ts:19–33`. At cutover, verify the old writer has stopped before starting its replacement, preserve the actual arming settings, check durable stores, and separately verify the claimed session, scheduled prompts and a newly advancing pacer heartbeat.

## P2 — Resolve in the plan

| Finding and verified evidence | Concrete change |
|---|---|
| **Dashboard refresh updates the app itself.** `scripts/overseer-tools/dashboard-refresh.sh:13–17, 25–34, 44–65` changes into Spideryarn, merges `origin/dev`, compares a stored SHA and installs dependencies. With a fresh one-commit import, its fallback `HEAD~1` does not exist. | Separate app refresh from dashboard refresh. Preserve an explicit owner for keeping Spideryarn current. Give the dashboard its own last-served SHA and handle a root commit. Require the new repo's `dev` branch to exist. |
| **Deploy history and report evidence can refer to different repositories.** `tools/fleet/deploys-wiring.ts:30–56` reads an app changelog relative to the server module. `scripts/overseer.ts:1318` checks reported artefacts against the tool checkout, while `tools/fleet/artefact-ref.ts:56, 258–259` links to Spideryarn. The watchdog fetches from its cwd (`scripts/overseer-watchdog-checks.ts:272–290`). | Resolve the changelog, Git probes, report verification and links from the same app identity. Test with distinct SHAs and the same filename in both repos. Keep release-path classification app-owned. |
| **Worktree removal is already a command boundary.** `tools/fleet/actions.ts:810–830` checks Git registration and branch, then executes the primary's checker and remover. `scripts/worktree-roots.ts:103–108` accepts an external directory by shape alone. `.claude/hooks/worktree-create.sh:30, 115–125` and `.claude/hooks/worktree-remove.sh:62–69` implement the other end. | Keep the hooks, setup, checks and guarded removal in the app. Share configured roots for display. Require Git registration against the selected app before acting. Preserve the negative test for a foreign worktree under the same external root. |
| **The sweep straddles both repos.** `scripts/worktree-sweep-daily.ts:51–53, 168–175, 201–218` imports the notification protocol, persists pending deliveries and removes worktrees relative to cwd. Its unit and dashboard refresh share a `flock` (`infra/hetzner/systemd/worktree-sweep.service:41`, `dashboard-refresh.service:33`). | Keep removal policy app-side and give the controller a structured sweep result. Keep notification retries and receipts together. Preserve mutual exclusion for jobs mutating the same checkout. Exercise the existing dry-run against the intended app. |
| **Feedback has a second contract.** `scripts/feedback-unswept.ts:212–233, 678–680` requires queue coverage including settled items, and refuses partial reads. `scripts/overseer-tools/feedback-sweep-once.sh:12–22` mixes an app cwd, a relative wrapper and a controller prompt. That prompt invokes `scripts/gjd-remote.ts` at `prompt-feedback-sweep.md:6`. | Expose a queue-coverage command that preserves missing, unreadable and incomplete states. Test duplicate suppression. Keep the sweep in the app cwd with explicit controller executables and preserve its existing account selection. |
| **Dictation can disappear without taking down the dashboard.** `tools/fleet/transcribe.ts:133–146, 219–223` reads the environment or the module checkout's `.env.local`. `tools/fleet/server.ts:662–663` quietly skips descriptions without a key. Only the daemon unit explicitly receives `/etc/overseer-secrets.env` (`infra/hetzner/systemd/overseer.service:94`). | Provision the dashboard's required key explicitly. Keep production credentials in the app. Verify key availability without printing it, and test transcription and descriptions independently of page health. |
| **Provisioning has multiple copies and additional entry points.** `infra/hetzner/provision.sh:1421, 1548–1654, 3143, 3164–3165, 3183` embeds units and verifies old paths. `scripts/gjd-remote.ts:4993–5000, 5266–5272` invokes two browser smoke scripts and `check-cloud-init.ts`. | Move those helpers and the provisioning tests. Update embedded units, templates and verification together. Compare installed, substituted units and effective systemd properties. Keep app-specific working directories where required. |
| **The proposed config extension breaks older clients.** `scripts/gjd-remote-config.ts:61, 245–259` rejects unknown keys. `.gjd-remote/config.toml:15–18` reserves `check` for a read-only doctor check. | Keep the existing config unchanged during extraction. Put the initial app registration in the private repo. Distinguish health inspection from running a full suite. Add new app config only after compatible readers are installed. |
| **The GitHub access assumption is unsupported.** `infra/hetzner/README.md:586–598` describes two owner-specific tokens restricted to selected repos. Neither documented list includes the new repo. | Replace the assertion at plan line 156 with a prerequisite to verify access to the exact private repository as the service user. Neither owner choice guarantees it. |

## P3 — Simplifications and corrections

**D3 — Accept a bounded dictation copy.** The current dependency guard already identifies the intended boundary (`tests/fleet-imports.test.ts:309–324, 394–399`). Preserve that guard, the associated browser tests and the source commit. Include the root Vite configuration, TypeScript base configuration and CSS package dependencies (`vite.fleet.config.ts:60–65`, `tools/fleet/web/tsconfig.json:40`, `tools/fleet/web/src/tailwind.css:47–52`). A shared package can wait until actual maintenance costs justify it.

**D4 — Separate this product decision from extraction.** Spideryarn uses its hard-coded allowance, bypassing the model checklist (`scripts/gjd-remote.ts:3126–3128, 3243–3258`). For other repos, the existing proposal already supports an advisory failure (`scripts/gjd-remote.ts:3540–3563`). Keep an optional, explicitly configured proposal command that receives key names only and uses the existing Spideryarn ledger. This preserves functionality without importing the gateway. Dropping it remains Greg's decision and conflicts with D7 as drafted.

**D6 — Correct the state inventory.** The box's job directory is `~/gjd-remote`, without a leading dot (`scripts/gjd-remote.ts:260`). Local logs use XDG state (`scripts/gjd-remote-log.ts:184–187`), policies use XDG config (`scripts/gjd-remote-envpolicy.ts:696–706`), and box-health has systemd-managed state (`infra/hetzner/systemd/box-health.service:31–35`). The checked-in inventory contains **eight** service files, seven running from the checkout. The installed count needs independent verification.

**Terraform — Decouple it from the application cutover.** Host resolution already prefers an environment override and a box-local file before Terraform (`scripts/gjd-remote-host.ts:150–168`). The ignored inputs include `*.tfvars` as well as state (`infra/hetzner/.gitignore:4–10`). The runbook records historical uncertainty about both project credentials and replacement drift (`infra/hetzner/README.md:260–284`). Establish a correctly targeted baseline first, then require equivalent plans and one authoritative state location. A pre-existing difference must be explained separately.

## Where I would put the seam

| Owner | Responsibilities |
|---|---|
| **Spideryarn** | Vitest policy, deploy and release lock, readiness production and interpretation, worktree lifecycle, changelog, feedback database, app-specific runbooks and commands. |
| **Overseer** | Session launch and recovery, account reservations, tmux metadata, scheduling, dashboard, box health, notifications, durable steering records, machine provisioning and trusted app registration. |
| **Between them** | A few explicit commands returning structured results, with compatibility tests covering old and new versions. |

Copy small, pure utilities such as Git environment sanitisation (`tools/fleet/readiness-git.ts:59–94`). Avoid copying the whole readiness Git module, which also stamps trees and determines freshness. Keep the release lock in the app's Git common directory (`scripts/release-lock.ts:30–39`). A copy of admission running from the new checkout would otherwise look for a different lock (`vitest-admission.ts:454–456`).

The readiness-loop lock is a separate concern (`scripts/readiness-loop.ts:1010–1024`). Keep that loop and lock together. For the new repository's own test suite, explicitly preserve the machine's memory restrictions and decide how it yields during a Spideryarn deploy. Provisioning currently sets those limits under `~/.config/spideryarn/` (`infra/hetzner/provision.sh:1159, 1182`).

## Revised stage order and rollback

I would replace the five stages with four.

1. **Separate ownership inside `reading2`.** Establish the single Spideryarn target, app-side commands, wrapper entry points and suite split. Run a two-checkout integration test with the old moving paths absent. Keep existing jobs operational.
2. **Import and rehearse.** Create the private repo, install its dependencies and box-side commands without activating services. Verify isolated startup, build, tests, pins, admission, readiness, worktree refusal, old-client compatibility and rollback.
3. **Switch the live installation.** Inventory actual supervisors and timer enablement. Pause jobs that could mutate either checkout during the change. Switch the dashboard through its guarded restart (`scripts/fleet-restart.ts:395–463`), verify durable holds and history, switch the daemon with one confirmed writer, then verify the session schedules, watchdog and timers. Switch the laptop once its box-side dependencies are proven.
4. **Retire the old installation on evidence.** Require a fresh readiness run, a successful scheduled refresh, a checked sweep, a feedback cycle where already enabled, a verified pacer renewal and a successful ordinary release cycle. Retain compatibility entry points for outstanding jobs. Start generalising for HealthySelf separately.

**Rollback is more than repointing units.** Retain a known-good runnable old checkout and dependency installation, prior unit definitions, timer enablement, launcher paths, environment settings and scheduled prompts. Rehearse the reverse transition against representative state written by the new version. Preserve new receipts, holds and queued work during rollback. Restoring an old state snapshot could lose evidence or repeat work.

A week is a reasonable observation period, but elapsed time alone is a weak retirement gate.

## D1 — Fresh import

I agree with D1. In a local sample of the latest 50 non-merge commits touching the proposed moving paths, **45 also touched docs, 44 touched tests, 17 touched other scripts and 12 touched `src/`**. The categories overlap. Commit `b88905b3b`, for example, changes both products' dictation behaviour, tests and supporting evidence.

Filtered history would preserve useful blame, but many resulting commits would conceal the other half of their explanation. Keep the original repository as the historical record.

Make the import reproducible with the full source SHA, a path mapping for relocated files, a manifest of copied files, and a verification that unchanged files match their source blobs. Keep extraction edits separate from the mechanical import.

The materially simpler route is to **extract a controller that initially knows one app**, leave app-specific machinery intact, and introduce generalisation only as HealthySelf demonstrates what it needs. That achieves Greg's decision without first designing universal readiness records, worktree management or a new app configuration language.

**Verdict: go with changes.**