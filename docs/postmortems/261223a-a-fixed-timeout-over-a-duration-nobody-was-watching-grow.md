# A fixed timeout over a duration nobody was watching grow

2026-12-24. The readiness loop gave no verdict on `dev` from 2026-11-17 to 2026-12-24. Every full
check was stopped at two hours. Work and evidence:
[261223c](../plans/261223c-readiness-check-takes-half-a-quiet-box.md).

## Root cause

Two things, and either alone would have been survivable.

1. **The margin had already gone.** `CHECK_TIMEOUT_MS` was set to two hours as "four times the longest
   observed full check", when a check took 26 minutes. The suite grew to 78 minutes by mid-October
   and 92 by November. The comment went on saying four; it was 1.3. The check also ran at two
   workers, a cap written for a box shared by ten suites, long after the box went quiet.
2. **Then the box slowed in one step**, on 17 November, it seems at 09:38, when the kernel logged the CPU's
   timestamp counter jumping 502 ms against the hypervisor's clock. Unrelated system jobs cost 20–60%
   more CPU from that hour. The likely reason is that Hetzner moved the VM to another host; that is
   inferred from the clock jump, not confirmed.

**Why it lasted five weeks:** the loop records a timed-out run as `void`, meaning "no verdict, not a
red". That is right for one run. Nothing counted them, so 113 in a row looked the same as one,
and the tab said "unknown", which is also what a new commit shows.

**What the voids were hiding.** The killed runs were not green runs cut short. Of the 20 logs kept
from 17 to 23 December, `brand-assets.test.ts` was red in 16 and `table-selectors-are-scoped.test.ts` in 13,
each pushed over its 30-second limit by the slower box. Had any run finished, it would have said so.
A void keeps no list of what had already failed. The second was not short of time at all: it
recounted a stylesheet's lines from the top for every selector, 28 seconds of work that takes half a
second done once. A longer limit would have kept that.

## The class

**A limit derived from a measurement, kept after the measurement moved.** The number is right on the
day, the reason is in the comment, and nothing re-reads the reason. It fails on whatever nudges the
measurement last, which then gets the blame. Its companion here: **a neutral outcome that nobody
counts**, so a permanent failure looks like bad luck repeating.

## Which commit

`672dcc622`, 2026-09-09, added the timeout to bound a hung check, and it was a good bound then. No
commit caused the failure: the suite grew over hundreds of them, and the last step was not a commit.

## The fix

Implemented: on a quiet box the loop asks for half the machine, as the deploy's own suite has since
2026-10-10. The timeout is unchanged, and its comment now says what to do when runs come near it.
Timed by hand at 69 minutes, against runs stopped at 120. The loop takes it up when it is restarted.

Right for the long term: the box back at its old speed, which is Greg's to decide, and per-worker
databases for the serial lane, which is the part more workers cannot shorten.

## What would have caught it, ranked by ease against value

1. **Say what repeated voids mean, where the reader looks.** Done, in
   [readiness.md](../project/readiness.md).
2. **Tell the Overseer when several checks in a row end void**, across commits and days. Cheap, since
   the loop already counts voids per commit in a 24-hour window, and it would have caught this on 18
   November. **Not built**: it is a new alarm, outside this job, and proposed to the Overseer.
3. **Name the failed files in a void too.** They are in the log when the run is stopped. Proposed with 2.
4. **Warn when a passing check uses over three quarters of its timeout.** It would have fired in late
   October. Same alarm, same place, so it belongs with 2.
5. Compute the timeout from recent runs: rejected. It would have grown in silence with the suite and
   hidden the slowdown.
6. Raise the timeout: rejected for the same reason, and because a verdict three hours late is about
   a commit nobody is on.
