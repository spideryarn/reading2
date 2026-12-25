# Readiness: whether dev is green, and how we know

Up: [dev-and-deployment-overview.md](dev-and-deployment-overview.md).

> add a tab for "Readiness" that shows information about the latest tests and type-checking (on dev,
> when last run, able to trigger/refresh) and anything else you can think of. Ideally shows graphs of
> 24h history
>
> — Greg, 2026-09-08

The **Readiness** tab on the fleet dashboard ([fleet-dashboard-modes.md](fleet-dashboard-modes.md))
answers one question — *is the commit `origin/dev` is on known to pass its checks?* — and spends most
of its effort refusing to answer it wrongly.

The design and the five review rounds behind it are in
[260909b](../plans/260909b-readiness-tab-latest-tests-and-typecheck-on-dev-with-24h-graphs.md). This
page is the short version: what an agent has to do, and what the tab will and will not claim.

## The one command

    npx tsx scripts/tmux-job.ts npx tsx scripts/readiness-run.ts test

`scripts/readiness-run.ts` runs one check (`test`, `typecheck`, `check`, `lint`, `build`) and writes
a record to `~/.fleet-readiness/runs/` carrying the commit it ran on, the tree state at **both** ends
of the run, how it ended, what it counted and — for a failure — which test files failed. Wrapping it in `tmux-job.ts` is the usual reason —
the run survives a disconnect and its output is kept.

**How long a run took is already recorded and already drawn.** Every record carries `durationMs`
([`scripts/readiness-run.ts`](../../scripts/readiness-run.ts) writes it; parsed in
[`readiness.ts`](../../tools/readiness/readiness.ts) and
[`readiness-client.ts`](../../tools/fleet/web/src/readiness-client.ts)), and
[`ReadinessPanel.tsx`](../../tools/fleet/web/src/ReadinessPanel.tsx) shows it on each check's row
beside its latest reading (` · 6.2m`, from `describeDuration`) and in each mark's hover title — so a change to *how* it is shown is a panel edit, not a new datum.

**A plain `npm test` leaves no record.** It will still appear in the tab's 24-hour history,
reconstructed from its tmux log, drawn faded — and it can never make the answer green, because
nothing writes the commit into a log and a run about no commit cannot be evidence about `dev`.

## What "green" is allowed to mean

Every clause is required, and each one is a way the tab could otherwise have lied:

1. a **wrapper** record — not a log reconstruction;
2. **full scope** — `npm test -- one-file.test.ts` is not "the tests passed";
3. the same commit at the **start and end** of the run, clean at both — including untracked files,
   because a source file imported but never committed makes the working tree compile and the commit
   not;
4. **every required check** (`test`, `typecheck`) on that same commit, or one passing `npm run check`;
5. **no later unfinished attempt** on it — though a known failure is sticky and a rerun does not
   erase it.

Short of all five the answer is **`unknown`, with the failing clause named** — not "not ready".
*Unknown because typecheck has no reading on this commit* is useful; *not ready* for the same
evidence is wrong. On this box, unknown is the common and correct answer.

And "on dev" means **this box's cached `origin/dev`**. When that was last checked against the remote
is not knowable from the ref — `git pack-refs` touches it without fetching, and a fetch that changes
nothing does not touch it — so a green verdict is never a claim about what is on GitHub now.

## A full run happens when somebody asks

    npm run readiness:request -- --by <who> --why "<what landed>"

Since 2026-12-25 the readiness loop runs the whole suite **once per batch of commits, when asked**,
and no longer on every new `dev` commit. Greg wanted runs when the engineering manager asks for one,
or at the end of its workflow (relayed, 2026-12-25). Ask once the work is pushed: the run is of
`origin/dev`. The loop looks every twenty minutes, and requests made while a run is going share the
next one. Plan: [261225a](../plans/261225a-full-test-runs-on-request-one-per-batch.md).

- **A request is spent when its run is launched**, so the loop never retries. A run that crashes, or
  ends with no verdict, stays that way until somebody asks again.
- **A request is spent without a run** when the commit already has a full pass a deploy could reuse,
  or failed after the request was made. Asking again after a failure does run it again.
- **A gate that is only temporary keeps the request waiting**: memory, box health, the database, or a
  check still running in the runner's checkout.
- **A run has no time limit.** The loop's log says `NO OUTPUT` once if a run's log stands still for 45
  minutes, `OUTPUT RESUMED` when it grows again, and `STILL GOING` hourly from the second hour. None stops it. A person decides whether it
  is stuck, because the two-hour limit it replaced threw away over 110 runs in a row
  ([261223a](../postmortems/261223a-a-fixed-timeout-over-a-duration-nobody-was-watching-grow.md)).
- **Nobody asking leaves the loop idle**: the log says `idle`; the tab still shows any existing evidence.

`readiness-loop.ts --once` considers pending requests once and exits; it does not request a run.
Startup leaves an existing runner untouched until a requested tick establishes that it is idle.
Live checks remain visible regardless of age; completed results still have the same freshness limit.

## The deploy reads it too

Since 2026-10-07 `npm run deploy` takes its `test` gate from this store when a record proves the
exact commit, and `--ready` deploys the newest commit that has one —
[deployment.md § Deploying a commit already known green](deployment.md#deploying-a-commit-already-known-green),
design in [261007k](../plans/261007k-deploy-a-commit-the-readiness-loop-already-saw-green.md). That
is a stricter reader than the tab, and it changed three things here:

- **The runner's `.env.local` is a symlink to the primary's**, checked before each requested run. It was a copy
  from 2026-09-09 and had fallen two keys behind the file the deploy links.
- **`data/` and `output/` are deleted and copied fresh from the commit's corpus immediately before
  each check**, as the deploy's empty worktree has them. They were copied once, when the runner was
  created.
- **A loop run carries a preparation stamp** (`preparation` in the record: `by`, `version`, `sha`,
  and the sha256 of the `.env.local` it read), handed to the wrapper in
  `SPIDERYARN_READINESS_PREPARATION`. The wrapper keeps it only when it names the commit the run is
  on and the `.env.local` hash still matches, checks both again at the end, and only then marks the
  finished record `envLocalVerified`; it never passes the variable on to its own children. A
  hand-run wrapper has none, and neither does any record from before the change; the deploy reuses
  only stamped runs, at the current `PREPARATION_VERSION` in
  [`tools/readiness/readiness.ts`](../../tools/readiness/readiness.ts). **Bump that number** whenever what
  the loop does before a run changes in a way a reader of the result would care about. The tab
  ignores the stamp.

**The loop has to be restarted to pick this up**: it loads its code once, at start, from the runner
checkout. Restart it between checks, when the runner's log says it is idle.

**On a quiet box the check takes half the machine** (8 workers) rather than the crowded-box 2, since
2026-12-23: no deploy running, and `load1 + 8` within the cores, by
`quietBoxWorkers` in [`tools/readiness/readiness-loop.ts`](../../tools/readiness/readiness-loop.ts). The loop's log has a `workers:` line for each run.

Since 2026-10-08 a `test` or `check` record also carries **`testOutcome`**: vitest's own verdict on
the suite inside the run — green, red only in the files it names, or no use, and why — written by
[`scripts/vitest-outcome-reporter.ts`](../../scripts/vitest-outcome-reporter.ts), which the wrapper
switches on with `SPIDERYARN_TEST_OUTCOME_FILE`. A later deploy reruns only those files
([deployment.md § The test gate reruns only what failed](deployment.md#the-test-gate-reruns-only-what-failed)).
Unlike `failedTestFiles` it does not come from matching text. The tab's verdict does not believe a
test pass that it contradicts (`testPassDoubt` in `tools/readiness/readiness-verdict.ts`). The
wrapper is spawned from the runner checkout at the commit under test, so this needed no restart.

**Since 2026-12-24 the suite is the app's alone**
([testing.md § Two suites](testing.md#two-suites)), so readiness says nothing about the fleet dashboard,
the Overseer or gjd-remote, and the loop no longer builds the dashboard's client. A record from before
says what it always did, about its own commit, whose suite had both halves. A loop still running the
older code does an unneeded build and its records are sound; restart it before `build:fleet` is deleted.

## Which test files failed

A failed run's record names the test files that failed, and the tab has a **Failing test files**
card: each file, how many failed runs with recorded names listed it, and when it was first and last listed. That
is the difference between a test that has been red since this morning and one that failed once.
The wrapper also prints the names as its last line, and the loop puts them on its `outcome:` line.
The design is [261006m](../plans/261006m-seventh-sweep-readiness-records-name-the-failing-test-files.md).

Three things it will not say:

- **That no file failed.** The field is a non-empty list or it is absent. Absent means *not known* —
  a record from before 2026-10-06, a failure that was not a test's (typecheck, a killed run), or a
  failure summary the scanner would not vouch for. The card counts those runs rather than dropping
  them.
- **That it is about dev.** The card pools every failed wrapper run in the window, on any commit.
  The headline's five clauses do not apply to it, and it never feeds the headline.
- **More than it kept.** A record lists at most twenty files, sorted, with the true total beside
  them; when a list was cut, the card's counts read "at least".

The names come from vitest's own failure summary — the ` FAIL  <project>  tests/x.test.ts > …`
lines under its `Failed Suites` / `Failed Tests` headings — read as the output streams past, because
in a full `npm run check` that summary is in the middle of a 14 MB log and in neither end the
wrapper keeps. The scanner requires a completed summary and agreement with the streamed file tally,
counting a path run under two projects as two executions. Ambiguous summaries, including a
`FAIL` line quoted inside diagnostic text, leave the names unknown. A run reconstructed from a tmux log never has names: it holds two ends of the log
and could not tell how many failures it had missed.

## What the graphs show

A mark per run, at the instant it finished. **Not spans**: extending a pass rightwards to the next
run would paint hours nobody observed. Full-height ringed marks are runs that count; half-height ones
are history. Marks closer together than their own width merge, and the **worst** state in the group
is the one drawn — a failure is never hidden behind a pass.

## The dashboard asks by running a command

Since 2026-12-23 the dashboard and the Overseer's watchdog import none of this. They run
`scripts/readiness-report.ts` in the app's checkout and read the document it prints, because they are
to move to their own repo and readiness stays here
([the plan](../plans/261223a-pull-the-overseer-fleet-dashboard-and-gjd-remote-into-their-own-repo.md), D5).
`scripts/admission-report.ts` answers the same way for the Admission view.

- **No answer is shown as no answer.** A timeout, a non-zero exit, bad JSON, an unknown schema number, an
  answer that contradicts itself (a store it could not read beside a verdict from it, or an answer about
  another commit than the one asked about) or an app that cannot be found each make the tab say "could not read …, because …". The last good
  snapshot is dropped, not left up looking current. The watchdog reports `unknown` and exits 1.
- **The app is the only judge of ready.** `readinessVerdict` decides, the document carries its answer
  (schema 2: `ready`, `not-ready` or `unknown`, with the reason), and the control plane checks that the
  document holds together and nothing about what counts as a pass. A rule about evidence goes in
  `tools/readiness/readiness-verdict.ts`. One worth knowing: a test pass that vitest's own reporter
  contradicts (never finished, narrowed, all skipped, red in some file) is unknown, and a
  request for a full run runs it again. A record with nothing from the reporter is believed. Another: a pass
  dated after the reader's own clock proves nothing, so every reader takes the time after reading the store.
- **Changing the document?** If an older reader could misread it, bump `READINESS_REPORT_SCHEMA` in the
  command and in `readiness-wire.ts`. [`tests/app-commands.test.ts`](../../tests/app-commands.test.ts)
  runs the real commands through the dashboard's readers.
- `store` says whether anything has ever been recorded (`absent`) or the store could not be read
  (`refused`).

**The loop asks the other way round**, since 2026-12-24: whether the box is well enough to run a check is
the control plane's judgement, so the loop runs its `scripts/box-health-report.ts`. **No answer counts as
`unknown`**, which skips the tick like any verdict but `ok`, and the log says why. Everything the app runs
over there goes through [`scripts/control-plane.ts`](../../scripts/control-plane.ts), which finds it in
this checkout, or in the one `COORDINATOR_DIR` names.

## Where it lives

| | |
|---|---|
| `scripts/readiness-run.ts` | the wrapper: records before it spawns, so its own death is visible |
| `tools/readiness/readiness.ts` | the record's shape and its parser |
| `tools/readiness/readiness-store.ts` | one atomic file per run; no lock, no rotation |
| `tools/readiness/loop-lock.ts` | one loop at a time. A copy of the Overseer's lock: **its path and record must stay as they are**, because an older loop may be holding one |
| `tools/readiness/box-health.ts` | what the loop asks the control plane before a check |
| `tools/readiness/readiness-git.ts` | the tree stamps and the dev snapshot, each git call bounded |
| `tools/readiness/readiness-parse.ts` | reading a check's own output back, and the two things caught as it streams past: an admission refusal and the failing test files |
| `tools/readiness/readiness-backfill.ts` | the tmux-log scan, recomputed per collection and never stored |
| `tools/readiness/readiness-verdict.ts` | the conjunction above, as one pure function |
| `tools/readiness/readiness-collect.ts` | one collection: the store, the log scan, tmux and git, made into the snapshot |
| `tools/readiness/readiness-streak.ts` | how long dev has been undeployable, for the watchdog |
| `scripts/readiness-report.ts` | **the command**: `snapshot`, or `streak --dev-sha <sha>`. One JSON document on stdout, no writes |
| `tools/fleet/app-command.ts`, `app-reports.ts` | the dashboard's side: runs the command in the app's checkout, with a timeout and an output cap |
| `tools/fleet/readiness-wire.ts` | the shapes the dashboard reads, and the reader that refuses anything else |
| `tools/fleet/readiness-wiring.ts` | the composition: one run at a time, its outcome kept, failures included |
| `tools/fleet/routes-readiness.ts` | `GET /api/readiness`, which serves a snapshot and computes nothing |
| `tools/fleet/web/src/readiness-client.ts` | the browser's parser of `/api/readiness`, and its types (the `durationMs` the panel draws) |
| `scripts/deploy-evidence.ts` | the deploy's reader: whether a run proves a commit's `test` gate, which files a later commit must rerun, and which green commit `--ready` picks |
| `tools/readiness/test-outcome.ts` | the judgement on what the outcome reporter wrote, shared by the record and the deploy |
| `tools/fleet/web/src/ReadinessPanel.tsx` | the dashboard tab: `useReadinessView` fetches on mount and on Refresh, then polls in a second effect at the server's own `refreshMs` (clamped 15s–10min) |

Tests, in `tests/`: [`fleet-readiness.test.ts`](../../tests/fleet-readiness.test.ts) (records, verdict,
parsing), [`fleet-readiness-route.test.ts`](../../tests/fleet-readiness-route.test.ts),
[`fleet-readiness-async.test.ts`](../../tests/fleet-readiness-async.test.ts),
[`app-commands.test.ts`](../../tests/app-commands.test.ts) (the command, from the dashboard and the watchdog),
[`fleet-readiness-panel.test.ts`](../../tests/fleet-readiness-panel.test.ts),
[`fleet-readiness-poll.test.tsx`](../../tests/fleet-readiness-poll.test.tsx),
[`fleet-readiness-failing-files.test.tsx`](../../tests/fleet-readiness-failing-files.test.tsx),
[`readiness-failed-files-review.test.ts`](../../tests/readiness-failed-files-review.test.ts) and
[`readiness-loop.test.ts`](../../tests/readiness-loop.test.ts) (the periodic runner,
[`scripts/readiness-loop.ts`](../../scripts/readiness-loop.ts)),
[`readiness-preparation.test.ts`](../../tests/readiness-preparation.test.ts) (the link, the corpus
refresh and the stamp) and [`deploy-ready.test.ts`](../../tests/deploy-ready.test.ts) (the deploy's
reading of all this).

## Three ways it nearly lied, caught in review

The periodic runner (`scripts/readiness-loop.ts`, which originally kept dev's checks fresh without anyone
asking) was reviewed three times on 2026-09-09 before it ran, and each review found it could
report a state it had not established. Each is a class worth recognising in anything that keeps
derived state up to date:

- **Recovery keyed to a change, not to the state.** Reinstalling only when a merge touched the
  lockfile meant a failed `npm ci` was never retried, because the next tick saw no new diff.
  [260909a](../postmortems/260909a-a-recovery-loop-remembered-the-transition-not-the-state.md).
- **A printed sentence treated as proof.** Output beginning `NO TESTS RAN…` was taken to mean "the
  suite refused to start" and overrode the exit code, but any test or log could print those words.
  [260909b](../postmortems/260909b-an-unauthenticated-diagnostic-sentence-became-control-flow.md).
- **Exit 0 treated as "the artefact is fresh".** An inherited `npm_config_dry_run=true` made `npm ci`
  succeed without installing, and a stale `dist/index.html` was accepted because it existed.
  [260909c](../postmortems/260909c-artifact-provenance-after-successful-commands.md).

A fourth review, of the fix for that last one, found the fix had the same shape, and the answer was
to stop guessing (2026-10-06,
[261006h](../plans/261006h-readiness-runner-round-3-fleet-bundle-provenance-and-npm-ignore-scripts.md)):

- **A list of inputs stood in for the artefact.** The fleet client was rebuilt only when a diff
  touched a hand-kept list of paths, and the list had already missed one. The runner now builds it
  once per commit itself, remembers that build's manifest, never reuses a bundle it found on disk,
  and checks the result against `build-files.json` — every file the build wrote, with its hash —
  and the stamp's sha. (Gone from the runner since 2026-12-24, with the tests that needed the build. `scripts/fleet-restart.ts` makes the same check before it stops the dashboard.)
- **One environment variable pinned at a time.** `--dry-run=false` answered one inherited npm
  setting; `ignore_scripts` and `script_shell` did the same damage. The runner's children now start
  with every `npm_config_*` variable removed. A setting in a user-level npmrc is still not covered,
  beyond `dry-run` and `ignore-scripts`.

## Not built

**Triggering a run from the page.** Greg asked for it; it needs a catalogue entry on the dashboard's
action path (`claude-agents-dashboard` owns that) and Greg's go, because starting a suite from a
phone tap is a box-load decision. Whatever builds it should request a run through
`readiness-request.ts`, so it shares the queue and admission gates. The loop launches
`readiness-run.ts`, which records the attempt before starting the check.
