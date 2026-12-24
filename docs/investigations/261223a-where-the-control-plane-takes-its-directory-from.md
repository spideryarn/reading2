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

## Converted: app

| Place | Was |
|---|---|
| `tools/fleet/routes-new.ts`, a prompt with no directory | the tool's checkout. The gjd-remote it runs is still the tool's |
| `tools/overseer/launchers.ts`, all three launchers | one `repoRoot` for the script and the cwd. Only tests compose these today |
| `tools/fleet/deploys-wiring.ts`, the deploy record and its git | the tool's checkout |
| `scripts/overseer.ts` § `makeReportDrain`, commits and paths a report points at | the tool's checkout |
| `scripts/claude-accounts.ts` § `trustedRepo`, the repo a Codex pool account trusts (slice 1b) | the tool's checkout. Now the app's primary, asked only by `add`; an unknown app refuses the seed |
| `tools/fleet/readiness-wiring.ts` and `admission-wiring.ts` (slice 1c) | the cwd, and imports. Now the app's own commands, run in its checkout with its own tsx; an unknown app is shown as "could not read" |
| `scripts/overseer-watchdog-checks.ts` § `checkDeployLag`: the fetch, the lag and the readiness streak (slice 1c) | the cwd. An unknown app is an alarm |

## What the app still imports from the tool

Slice 1c took the other direction to zero for readiness, admission and the changelog's file list. These
remain, for 1d and 1e:

| App file | Takes |
|---|---|
| `scripts/readiness-loop.ts` | `tools/fleet/health`; `tools/overseer/lock` |
| `tools/readiness/readiness-loop.ts` | `computeVerdict` from `tools/fleet/health.ts` |
| `tools/readiness/readiness-store.ts` | `writeAtomically` from `tools/overseer/jsonl.ts` |

`scripts/attention-eval.ts` and `scripts/feedback-unswept.ts` import `tools/overseer/` too, and need an
owner. Slice 1d's list, both directions with owners proposed, is
[261224a](261224a-what-crosses-between-the-app-and-the-control-plane.md). `scripts/claude-accounts.ts` and `tools/fleet/git-env.ts` hold small copies of
`tools/readiness/readiness-git.ts`, on purpose.

## Tool

| Place | Why |
|---|---|
| `tools/fleet/app-target.ts` `toolRoot()` | finds tsx and gjd-remote; also the target's default, only when its origin is the app's |
| `tools/fleet/server.ts:116`, `:166` | its own built client; its own start revision |
| `tools/overseer/daemon.ts:722` | its own start revision |
| `tools/fleet/probe-transcribe.ts:39`, `:48` | a clip beside the script; a path shortened for printing |
| `tools/overseer/attention-eval.ts:169` | its own test fixtures |
| `scripts/subagent-cli.ts` § `WRAPPER_ENV_FILE` | the wrappers' `.env.local`, whoever calls them (below) |
| `scripts/gjd-remote-account.ts` § `BOX_ACCOUNTS_CHECKOUT` | the box checkout every launch runs `claude-accounts` from. One constant since slice 1b, still `/home/greg/code/spideryarn2` |
| `scripts/gjd-remote.ts:252` `REPO` | Terraform state, `provision.sh`, smoke scripts, its own path. The file already separates this from the target |

## The caller's directory, correctly

`scripts/gjd-remote.ts:1002` and `:1792`, `scripts/run-claude.ts:236`, `scripts/run-codex.ts:396` and
`scripts/tmux-job.ts:164` use the cwd because it means "the repo you are standing in". They stay as they
are.

## The wrappers, called from another repo (slice 1b)

[`tests/wrappers-from-another-repo.test.ts`](../../tests/wrappers-from-another-repo.test.ts) runs them by
absolute path between two real git repos.

**Already held, now tested:** the child's working directory, relative prompt and output paths, codex's
`review` profile (the caller's `.codex/config.toml`), tmux-job's log directory and repo label, and the
wrappers' own modules. A missing or broken `tsconfig.json` in the caller's repo does not matter.

**Which `.env.local`: the tool's, never the caller's.** The wrapper finds `claude` or `codex` on PATH
after loading that file, so a repo that could supply it could choose the binary. At cutover, then, a
`CODEX_API_KEY` that lives only in Spideryarn's `.env.local` stops being found, and `run-codex`'s
fallback from a spent subscription goes with it: put the key in the new checkout's file. A checkout with
no `src/env.ts` now warns; one with the loader but no `.env.local` is still silent.

**`npx tsx <absolute path>` does not work from a repo without tsx**, and uses that repo's copy where there
is one. A forwarder must name the tool's `node_modules/.bin/tsx`.

### What needs a forwarding entry point at cutover

Not built: today these paths are the real files. **Run by relative path:**

| Caller | Runs |
|---|---|
| `scripts/changelog/release-notes.ts:231` | `run-claude.ts` |
| `scripts/changelog/prepare-prompt.md:27`, and the command `scripts/changelog/changelog.ts:916` prints | `run-codex.ts` |
| `evals/summaries/judge.ts:695` | `run-codex.ts` |
| `evals/thinking-effort/structure-panel.sh:10` | `tmux-job.ts` |
| `scripts/overseer-tools/feedback-sweep-once.sh:21` | `run-claude.ts` |
| `scripts/overseer-tools/prompt-feedback-sweep.md:6` | `gjd-remote.ts` |
| `scripts/overseer-tools/tick.sh`, `daemon-launch.sh` | `overseer.ts` |
| `scripts/overseer-tools/dashboard-refresh.sh:71`, and `package.json` § `fleet:restart` | `fleet-restart.ts` |
| `tools/fleet/actions.ts:186`, text sent to a session working in the app | `run-codex.ts` |
| Jobs already generated on the box | `claude-accounts.ts`, in `/home/greg/code/spideryarn2` |

`scripts/overseer-tools/` may move with the Overseer, in which case its rows need new paths, not
forwarders. The units in `infra/hetzner/systemd/` name box scripts the same way and are replaced at
cutover.

**Typed by people and agents from docs:** `AGENTS.md`, `.claude/settings.json` (a permission for
`npx tsx scripts/tmux-job.ts`), `infra/hetzner/README.md`, and about twenty files in `docs/project/` and
`docs/reusable/`. They use `run-claude.ts`, `run-codex.ts`, `tmux-job.ts`, `gjd-remote.ts` and
`overseer.ts`.

**Not commands, so a forwarder does not help:** `tests/helpers/scrub-secrets.ts` (used by every test
lane) and `tests/test-workers-hold-no-secrets.test.ts` import `isSecretName` from `subagent-cli.ts`;
`src/spend-declarations.ts:570` and `:577` list both wrappers by path; `scripts/check-cloud-init.ts:158`
reads `gjd-remote.ts` as text. Slice 1e's guard will meet the imports.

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
| `tools/fleet/artefact-ref.ts:56` | the app's GitHub address. A test now ties it to the target's slug |
| `scripts/fleet-restart.ts` | uses the unit's `WorkingDirectory` as the checkout that serves the client: **tool** |
