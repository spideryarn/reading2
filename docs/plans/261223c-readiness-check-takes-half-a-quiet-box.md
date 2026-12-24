# The readiness check takes half a quiet box

The readiness loop's full check has produced no verdict since 2026-11-17: every run hits the loop's
two-hour timeout. This asks for more workers on a quiet box, so that the check finishes again, and
says what is left. Measured below: 69 minutes.

## What happened, and how we know

**The box got slower during 2026-11-17 and has stayed slower.** The onset looks like 09:38, from the
clock warning and the hourly cost of other jobs; the suite itself only brackets it to that day.

- Loop durations: 77–79 min in mid-October, 88–97 min from 29 October to 16 November, then every
  run from the evening of 17 November cut off at 120 min. The same commit, `eabe44fd`, is on both sides.
- Kernel log, 09:38:53 that day: `Marking clocksource 'tsc' as unstable`, the TSC having fallen
  502 ms behind `kvm-clock` in 643 ms. A guest sees that when its host pauses it.
- Jobs that never touch the suite step up from the same hour (systemd's own "Consumed … CPU time"):
  `overseer-watchdog` 1.05 → 1.28 s; `feedback-sweep` 10.7 → about 17 s over the following days;
  `box-health` runs costing over 1 s went from 0–1 a day to 23, then about 40.
- Per file, 1,983 files present in both the deploy run of 3 November (8 workers) and a killed loop
  run of 23 December (2 workers): 87 → 121 file-minutes, median 1.37× for files over 2 s. Broad, not
  one file. Different days, worker counts and commits, so this shows the slowdown is broad; it does not
  measure its size.
- Two slow unit files run nearly alone used 4–5 minutes of *user* CPU each: work, not waiting.

**Inferred, not proved:** Hetzner live-migrated the VM to a slower or busier host. No steal time is
reported. Arithmetic, branch prediction and clock reads test normal. L3-sized random reads took
120 ns, but a deploy was running, so that number is only suggestive.

**Looked at and not the cause:** one slow file (the files that finished are slower across the board); leftover databases (one live test database, the current run's); `/tmp`
and the tsx cache (start-up is the same with an empty one); disk; the deploy lock's one-worker yield
(no lock, no message); quotas; a package or config change beside that hour.

**Why it had no room.** `CHECK_TIMEOUT_MS` was "four times the longest observed full check" when a
check took 26 minutes. The suite grew to about 92 and nothing re-read the number. And the check runs
at **2 workers**, the cap written for a box shared by ten suites, on a box that now rests at load 4–6.5 of 16.

## The change

When the loop launches a check and the box is quiet, it asks for half the machine (8 workers), as the
deploy's own suite already does. "Quiet" is: no live process holds the release lock, and
`load1 + 8 <= cores`, with the load read at the start of the tick, before the loop's own install and
builds. In the 25 launches from 15 to 23 December the reading before launch was 4.0–6.7, so the
limit of 8 passes. Otherwise nothing is passed and today's rules apply: 2 workers, or 1 while a
deploy runs. An explicit `VITEST_MAX_WORKERS` on the loop is left alone. The private-postgres lane
stays serial whatever this says, and memory admission can still reduce or refuse.

The timeout stays at two hours. Its comment stops claiming "four times".

**Costs.** A deploy that starts mid-check shares the box with 8 workers rather than 2, until the
parallel phase ends. The choice is made at launch, some minutes before
vitest starts, so a deploy beginning in between meets a new 8-worker suite that does not yield.

## Passed over

- **Raise the timeout.** Hides the slowness, and a three-hour check answers for a commit too late.
- **Raise the box's cap file.** That speeds every agent's suite, which is what the cap exists to stop.
- **Per-worker private databases**, to shorten the serial lane. Real, larger, and not needed yet.

## Not ours to do

Moving the VM to another host, or rebooting it, ends every session on the box: a question for Greg.
The loop reads this code only when restarted: the Overseer's.

## Done when

A full check in a worktree, launched with what the loop would pass, finishes with a verdict well
inside two hours, timed against the killed runs.

## Plan review

GPT Sol, 2026-12-23, READY ([answer](261223c-plan-review-sol.md)). F1 (over-certain wording) and F3
(the overlap window) are corrected above. F2, that the loop's own preparation could make a quiet box
look busy, was right in principle, and is why the load is now read first.

## Code review

GPT Sol, 2026-12-24, READY, no P0 or P1 ([answer](261223c-code-review-sol.md)); six earlier attempts
ended at a model-capacity error with no verdict. It ran the real wrapper with stubbed commands: 8
reached vitest's config, and the private lane stayed at 1.

- F4, the load can be minutes old at launch: accepted. A second reading would mostly see the loop's own
  builds. The box-health gate and memory admission still run after preparation.
- F5, the timing is unproved: the run below.
- F6, the wiring test reads source: accepted. The loop logs a `workers:` line for every run.

## Measured

| | commit | workers | result |
|---|---|---|---|
| the loop, 02:16 on 24 December | `8e7540c3` | 2 | stopped at 120m 10s, no verdict |
| this change by hand, 00:39 on 24 December | `56e701ef` | 8 | **finished in 69m 2s**, all 2,179 test files |
| the loop, 06:17 on 24 December | `226e1b73` | 2 | stopped at 120m 10s, no verdict |

The 69 minutes includes typecheck and builds; vitest alone was 64. The worker count came from
`checkWorkersEnv` reading the box (load 2.4), not from a typed number. No deploy overlapped it. Not yet
seen: the loop itself launching a check this way, which needs its restart.

**The run finished red**, on `admin-store`, `brand-assets` and `rewrite-hold`; all three have since been
fixed on dev by others. One run each side, and the box is still slow: on 3 November the deploy's suite
took 47 minutes at 8 workers, and on the night of 23 December 62.
