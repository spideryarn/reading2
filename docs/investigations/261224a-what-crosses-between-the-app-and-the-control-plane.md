# What crosses between the app and the control plane

For slices 1d and 1e of
[the extraction plan](../plans/261223a-pull-the-overseer-fleet-dashboard-and-gjd-remote-into-their-own-repo.md),
2026-12-24. Which files import across the line, and who I think should own each thing once there are two
repos. The owners are proposals.

**The list itself is code**: `CODE_CROSSINGS`, in
[`tests/test-suites.test.ts`](../../tests/test-suites.test.ts), with a reason and what Stage 2 does about
each. It fails when code reaches across without an entry, and when an entry stops being true. This page
holds what that list cannot say.

**What it reads.** Every `.ts`, `.tsx`, `.mts` and `.mjs` file outside `tests/` and `docs/`: static,
type-only and dynamic imports, and any string that is wholly the path of the other side's script. In `.sh`
and `.service` files, the scripts a line runs. **What it cannot see:** a path built at run time, one inside
a longer string (mostly printed advice), `cloud-init.yaml`, and `package.json`, which both sides share
(`build:fleet`, `fleet:restart`, `test:control-plane`). The control plane is the paths in that file's
`CONTROL_PLANE_CODE`.

## The app reaches nothing of the control plane's

Since 2026-12-24 (slice 1e), and the guard allows no exception. What it needs, it runs, through
[`scripts/control-plane.ts`](../../scripts/control-plane.ts), where one setting, `COORDINATOR_DIR`, says
where the control plane is. How each import went:

| Was | Now |
|---|---|
| the readiness loop's box health, from `tools/fleet/health.ts` | runs `scripts/box-health-report.ts`; no answer counts as `unknown`, which skips the tick |
| the loop's lock, from `tools/overseer/lock.ts` | copied to `tools/readiness/loop-lock.ts`, same path and format. `scripts/lockfile.ts` was not enough: it never clears a dead holder |
| `writeAtomically` | copied to `tools/readiness/write-atomically.ts` |
| the worktree sweep's envelope and retries | runs `scripts/box-notify.ts` |
| the feedback list's join with the Overseer's queue | moved to `scripts/overseer-feedback.ts`, which asks `scripts/feedback-unswept.ts --json` |
| `isSecretName`, in the tests' secret scrubbing | copied; `tests/secret-names-agree.test.ts` holds the two lists together until Stage 2 |

## The control plane reaches the app

Four groups, all in `CODE_CROSSINGS`:

- **Dictation** (D3): five dashboard files. `tests/fleet-imports.test.ts` has the full closure to copy.
- **`scripts/worktree-roots.ts`**: four files. The app owns worktrees, and this is a small leaf, so a copy
  with a test against the app's is simplest. The dashboard also runs the app's `worktree-check.ts` and
  `worktree-remove.ts`. Until Stage 1's review it ran them from its own checkout, which was the app's only by
  coincidence; now it asks `app-target.ts` for the app's primary.
  `tests/fleet-remove-worktree-two-repos.test.ts` proves it with two repositories.
- **The box's units**: `worktree-sweep.service`, and `provision.sh`, which writes it, run the app's
  `scripts/worktree-sweep-daily.ts`.
- **Small copies**: `src/is-main.ts` (three wrappers), `src/env.ts` (`subagent-cli.ts`), and
  `isLocalDatabaseUrl` from `src/db/ssl.ts` (`gjd-remote-env.ts`).

They are not copied yet, so that two copies do not drift in one repo. gjd-remote's model call, and its
imports of `src/ai-call.ts`, `models.ts` and `cli-ledger.ts`, are gone (D4).

## The tests

`CROSSINGS`, in the same file, is the tests' own list, both directions, with a reason each.

**Shared by both suites**, so each repo needs one at Stage 2: `tests/setup/no-provider-calls.ts`,
`provider-guard.ts`, `unit-no-database.ts` and `run-temp-root.ts`; `tests/helpers/scrub-secrets.ts`,
`unit-lane-poison.ts`, `account-neutral-env.ts`, `ts-ast.ts` and `import-graph.ts`. The control plane's suite
also takes its memory admission, worker cap and refusal journal from the app by importing
`vitest.config.ts`, which `CODE_CROSSINGS` lists. Stage 2 has to replace that, or two repos will start runs without seeing each other.
