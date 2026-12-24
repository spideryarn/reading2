# What crosses between the app and the control plane

For slices 1d and 1e of
[the extraction plan](../plans/261223a-pull-the-overseer-fleet-dashboard-and-gjd-remote-into-their-own-repo.md),
2026-12-24. Which files import across the line, and who I think should own each thing once there are two
repos. The owners are proposals.

**Method.** Every tracked `.ts`, `.tsx`, `.mts` and `.mjs` file outside `tests/` and `docs/`, parsed, with
type-only imports counted. "Control plane" is `tools/fleet`, `tools/overseer`, `infra/`,
`vite.fleet.config.ts` and, under `scripts/`, `gjd-remote*`, `overseer*`, `fleet-*`, `box-*`,
`remote-smoke-*`, `run-claude`, `run-codex`, `subagent-cli`, `claude-accounts`, `tmux-job`, `launch-dir`,
`check-cloud-init` and `attention-eval`. **It cannot see** a script run by path or a file read at runtime;
[the directory list](261223a-where-the-control-plane-takes-its-directory-from.md) has those met so far.

## The app imports the control plane

| App file | Takes | Proposed owner |
|---|---|---|
| `scripts/readiness-loop.ts`, `tools/readiness/readiness-loop.ts` | `collectHealth`, `computeVerdict`, `HealthReport` from `tools/fleet/health.ts` | **Control plane**, which owns box health. The loop asks by command, as the dashboard now asks it |
| `scripts/readiness-loop.ts` | the lock in `tools/overseer/lock.ts` | **Copy.** Or the app's own `scripts/lockfile.ts`, if it does enough; not checked |
| `tools/readiness/readiness-store.ts` | `writeAtomically` from `tools/overseer/jsonl.ts` | **Copy** |
| `scripts/worktree-sweep-daily.ts` | the envelope and retries in `scripts/box-notify.ts` | **Control plane.** The sweep runs its command, or prints what it has to say for the timer to send |
| `scripts/feedback-unswept.ts` | `readQueue` from `tools/overseer/idea-queue.ts` | **Undecided.** It joins the app's feedback database to the Overseer's queue |

`readiness-loop.ts` no longer imports `build-files.ts` or `build-stamp.ts`. That leaves
`fleetBundleProblem` in `tools/fleet/build-files.ts` with no caller but its tests: delete it, or have the
dashboard use it.

## The control plane imports the app

| Imported | By | Proposed owner |
|---|---|---|
| `src/web/useDictation.ts`, `useDictationField.ts`, `mic-recording.ts`, `transcriber.ts`, `src/dictation-limits.ts`, `dictation-fillers.ts`, `src/vocabulary.ts` and what they import | the dashboard's dictation | **Copy** (D3). `tests/fleet-imports.test.ts` has the full closure |
| `scripts/worktree-roots.ts` | `tools/fleet/actions.ts`, `collect.ts`, `routes-actions.ts`, `tools/overseer/recovery-view.ts` | **App**, which owns worktrees. A small leaf, so a copy with a test against the app's is simplest |
| `src/ai-call.ts`, `src/models.ts`, `src/cli-ledger.ts` | `scripts/gjd-remote-envpolicy.ts`, `gjd-remote.ts` | **Gone** with D4 |
| `src/env.ts` | `scripts/gjd-remote.ts`, `subagent-cli.ts` | **Copy** |
| `src/db/ssl.ts` § `isLocalDatabaseUrl` | `scripts/gjd-remote-env.ts` | **Copy** |
| `src/is-main.ts` | `scripts/run-claude.ts`, `run-codex.ts`, `claude-accounts.ts` | **Copy** |

## The tests

`CROSSINGS` in [`tests/test-suites.test.ts`](../../tests/test-suites.test.ts) is the list, both directions,
with a reason each, and fails when it stops being true. Only one entry is felt by every app test:
`tests/helpers/scrub-secrets.ts` takes `isSecretName` from `scripts/subagent-cli.ts`, and the app should have
its own copy.

**Shared by both suites**, so each repo needs one at Stage 2: `tests/setup/no-provider-calls.ts`,
`provider-guard.ts`, `unit-no-database.ts` and `run-temp-root.ts`; `tests/helpers/scrub-secrets.ts`,
`unit-lane-poison.ts`, `account-neutral-env.ts`, `ts-ast.ts` and `import-graph.ts`. The control plane's suite
also takes its memory admission, worker cap and refusal journal from the app by importing
`vitest.config.ts`. Stage 2 has to replace that, or two repos will start runs without seeing each other.
