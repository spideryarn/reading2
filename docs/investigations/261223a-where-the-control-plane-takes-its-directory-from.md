# Where the control plane takes its directory from

Slice 1a of
[the extraction plan](../plans/261223a-pull-the-overseer-fleet-dashboard-and-gjd-remote-into-their-own-repo.md),
2026-12-23. The Overseer, the fleet dashboard and gjd-remote live inside the app they work on, so "this
repo" means two things. This lists every place that works out a directory from its own location or from
the cwd, and says which it means:

- **tool**: must follow the code when it moves.
- **app**: must stay with Spideryarn.
- **mixed / unclear**: does both, or needs a decision.

**Method.** A grep for `import.meta.url`, `import.meta.dirname`, `process.cwd()`, `repoRoot()` and
`REPO_ROOT` over `tools/fleet`, `tools/overseer` and
`scripts/{gjd-remote*,overseer*,fleet-*,box-*,run-c*,claude-accounts,tmux-job}.ts`, each hit read by
hand. Left out: "am I the entry point?" checks, and functions that only take a `repoRoot` argument
(their callers are listed). **The grep cannot see** a relative path run in an inherited cwd, or a path
written out in full; the last table has the ones met along the way and is not complete.

The app is named in [`tools/fleet/app-target.ts`](../../tools/fleet/app-target.ts).

## Converted in this slice: app

| Place | Was |
|---|---|
| `tools/fleet/routes-new.ts`, a prompt with no directory | the tool's checkout. The gjd-remote it runs is still the tool's |
| `tools/overseer/launchers.ts`, all three launchers | one `repoRoot` for the script and the cwd. Only tests compose these today |
| `tools/fleet/deploys-wiring.ts`, the deploy record and its git | the tool's checkout |
| `scripts/overseer.ts` § `makeReportDrain`, commits and paths a report points at | the tool's checkout |

## App, left for later

| Place | Why it is the app | Slice |
|---|---|---|
| `tools/fleet/server.ts:286` readiness `primary` | the app's test runs, from the cwd | 1c |
| `scripts/overseer-watchdog-checks.ts:453` readiness streak | the app's readiness runner, from the cwd | 1c |
| `scripts/overseer-watchdog-checks.ts:272` `readTrunk` | fetches and compares the app's `dev` and `main`, from the cwd. In the tool's repo it would report that repo's lag | 1c |
| `scripts/claude-accounts.ts:144` `repoRoot` | the checkout a pool account is told to trust; sessions work in the app | 1b |

## Tool

| Place | Why |
|---|---|
| `tools/fleet/app-target.ts` `toolRoot()` | finds tsx and gjd-remote; also the target's default, only when its origin is the app's |
| `tools/fleet/server.ts:116`, `:166` | its own built client; its own start revision |
| `tools/overseer/daemon.ts:722` | its own start revision |
| `tools/fleet/probe-transcribe.ts:39`, `:48` | a clip beside the script; a path shortened for printing |
| `tools/overseer/attention-eval.ts:169` | its own test fixtures |
| `scripts/gjd-remote.ts:252` `REPO` | Terraform state, `provision.sh`, smoke scripts, its own path. The file already separates this from the target |

## The caller's directory, correctly

`scripts/gjd-remote.ts:1002` and `:1792`, `scripts/run-claude.ts:236`, `scripts/run-codex.ts:396` and
`scripts/tmux-job.ts:164` use the cwd because it means "the repo you are standing in". They stay as they
are; 1b makes the wrappers runnable from outside their own checkout.

## Mixed or unclear

| Place | What has to be decided |
|---|---|
| `tools/fleet/routes-actions.ts:1351`, used as `primaryDir` at `:1593` | **Both.** Worktree removal checks and runs the app's scripts; killing a session runs the tool's `scripts/gjd-remote.ts`. Needs two directories |
| `scripts/overseer.ts:676` and `:1662`, `scripts/overseer-pins.ts:33`, `scripts/overseer-activate.ts:354`–`355` | **Both.** The pinned documents are the app's runbooks (`get-ready-to-deploy.md`, `feedback-reports.md`) and the tool's own source and fixture (`rules.ts`, `schedule-fixture.md`). Each pin needs an owner |
| `tools/overseer/diagnose.ts:908`, given `repoRoot()` at `scripts/overseer.ts:1670` | **Both.** The tool's revision, and the same job list as above |
| `scripts/overseer-activate.ts:382` | Reads `infra/hetzner/systemd/overseer.service`. Tool if `infra/` moves; the plan moves Terraform separately, later |
| `tools/fleet/transcribe.ts:144` | Reads `OPENROUTER_API_KEY` from its own checkout's `.env.local`, which is the app's today. The [plan review](../plans/261223a-plan-review-astra.md) says to give the dashboard its own key |
| `scripts/overseer-launch-mode-specimen.ts:85` | Runs the tool's gjd-remote and records the same directory as the specimen session's. Either works for a specimen |

## Seen on the way, not found by the grep

| Place | What it is |
|---|---|
| `scripts/gjd-remote-account.ts:9` | the box's `/home/greg/code/spideryarn2` in full, to run `claude-accounts`: **tool**, slice 1b |
| `tools/fleet/artefact-ref.ts:56` | the app's GitHub address. A test now ties it to the target's slug |
| `scripts/fleet-restart.ts` | uses the unit's `WorkingDirectory` as the checkout that serves the client: **tool** |
