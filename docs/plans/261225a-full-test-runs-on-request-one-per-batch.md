# Full test runs on request, one per batch of commits

2026-12-25. Overseer. Parent: [readiness.md](../project/readiness.md).

## Why

The readiness loop runs the whole suite (about 65 minutes, 8 workers) on every new `dev` commit it
notices. Since it was repaired on 24 December, seven full runs followed: one a set of features, the
others one question file, one provisioning line, two sets of test fixes, one script fix and one
changelog record. Before that, from 17 November to 24 December, it ran into its two-hour limit and
started again about three times a day, over 110 times, for no verdict
([261223a](../postmortems/261223a-a-fixed-timeout-over-a-duration-nobody-was-watching-grow.md)).

What Greg wants, 2026-12-25, relayed by the laptop coordinator session (its paraphrase, except the
quotation):

- Full runs when the engineering manager asks for one, or at the end of an engineering-manager
  workflow: once per batch of commits, not on every commit. A 12-hour minimum was too restrictive.
- No hard two-hour limit. A run that takes longer is left to finish; hitting a limit and starting
  again is especially dumb.
- *"deploys should require a pretty up-to-date full pass."* So the deploy's test gate does not change.

## The change

1. **The loop runs a full check only when one has been asked for.**
   `npm run readiness:request -- --by <who> [--why <text>]` writes one small file,
   `full-run-request.json`, in the readiness store's directory. It names the current `origin/dev`,
   after a fetch, so a request made before the push is visible as such. A second request replaces the
   first: three jobs that finish during one run get one run between them.
2. **A request is used up when its run starts**, not when it ends. So a run that ends without a
   verdict, a crash or a reboot is never retried by the loop: somebody asks again. A request made
   while a run is going stays for the next decision. If `dev` already has a verdict by then, the
   request is dropped and the log says so. A gate that is only temporary (memory, box health, the
   database) leaves it waiting for the next tick, twenty minutes later.
3. **No time limit on a run.** `CHECK_TIMEOUT_MS` and its kill go. While a run is going, the loop
   looks at the run's log every five minutes and prints one `STALLED?` line if it has not grown for
   45 minutes, and one more when it moves again. It stops nothing. The longest silence between
   timestamped lines in four recent runs was 14 minutes. The Overseer's hourly pacer already reads
   that log's last lines.
4. **What becomes dead code goes**: the void cooldown, the three-voids limit (both exist only to pace
   automatic retries), and the rest after a run (it bounded a loop that every commit could start).

Simpler options passed over: `--once` started by whoever finishes a job needs no request file, but
it takes the loop's lock, so the second job to finish would be refused rather than joined, and a
memory refusal would lose the run. A path filter on "every commit" still runs once per commit.

Not doing: the deploy gate; pull requests; anything under `tools/fleet`, `tools/overseer`,
`gjd-remote` or `infra/hetzner`, which are frozen until the server move.

## Who asks

Until Greg approves wording for the workflow docs, the Overseer asks: when it closes a job that landed app
code, and before a deploy that has no green commit. The proposed wording for `AGENTS.md` and
`engineering-manager.md` goes to him separately: run `npm run test:which -- --run` and the typecheck
at the end of a job, then ask for a full run once everything is pushed.

## After Astra's plan review

[The review](261225a-plan-review-astra.md) had seven findings; all were right, and all are taken.
Where this section and "The change" differ, this one is what was built.

- **One file per request**, in `full-run-requests/`, so the loop deletes exactly what it read and a
  later request cannot be lost. This needs no lock (finding 1).
- **Spent immediately before the spawn**, after everything that can fail (2).
- **An exact process (pid, host, start time) is believed for as long as it lives.** The six-hour
  horizon now covers only a bare pid, and the loop waits, before touching the runner's checkout, while
  any check is running there (3).
- **A request made after a failure runs again**; a failure after the request answers it (4).
- **"Already answered" means the deploy's own `testEvidenceFor`**, not the tab's verdict. That
  function is unchanged (5).
- **The store looks back 48 hours for a run's start**, not three (6).
- **The quiet-log line says what it is**, and an hourly line covers a stuck run that keeps printing (7).

## Risks

- **Nobody asks**, so `dev` goes unchecked and a deploy finds no green commit. The Readiness tab says
  unknown, and the deploy watchdog alarms when production lags by 24 hours. A plain deploy still runs
  the suite itself.
- **A red is found per batch, not per commit**, so the culprit is one of several commits.
- **A hung run holds the loop** until a person stops it. That is what was asked for; `STALLED?` is
  how it gets seen.

## Rollout

Land on `dev`, then restart the loop between checks, proving the relaunch shape first. Then: an idle
tick must skip saying nobody asked, a request must start a run, and the next tick must not repeat it.

## After Astra's code review

[The review](261225a-code-review-astra.md) fixed two serious faults in what I had built: a run longer than the store's look-back vanished
from it, and starting the loop could change a checkout under a surviving check
([postmortem](../postmortems/261225a-unbounded-readiness-runs-hidden-by-window.md)). Two of its
changes were altered on reading: one bad record no longer holds up every request (only an unreadable
store does), and a record that will not parse is still swept after a week.

`npm run test:which -- --run` failed outright on a change that touched both suites, which this one
does. It now runs each suite with its own command.
