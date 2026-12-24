# A failure nothing ever takes back

Up: [postmortems.md](../project/postmortems.md).

Greg's shelf told him on 2026-11-24 that writing an arc "did not finish". The arc had been written four
days earlier, nine hours after the failure, by another job. The card was still there
(`spya-bnembp`). It cost his time and some trust, and nothing else.

## What happened

`spya-g6gmf9` failed on 2026-11-20. Nine hours later `spya-vxzcxs` wrote the arc. The
article page asks for a missing arc when it is opened (`src/web/useArc.ts`), which is very likely
where that job came from; the row does not say. Both rows carry the same `work_key`, the queue's own name for "the same
piece of work". Nothing compared them. Until retention trimmed it, a failed job left the list only
when somebody pressed Dismiss or Retry on it.

## The class: an event shown as if it were a state

"This run failed" is an event and stays true for ever. "This is not done" is a state and can stop
being true. The shelf shows the event and the reader reads the state.

## Where it came from

`248d57750` (2026-10-02) made Dismiss keep the row and hide the card. That was the right mechanism,
offered only to the reader. I did not find one commit that decided a later success should not count;
it looks like a case nobody had.

## Why nothing went red

- Every job's own record was correct, and tests check one job at a time.
- Retry does the right thing, so anyone checking by hand with Retry sees the card go.
- Work the app starts for itself is the case with two jobs, and nobody watches it.

## What would have caught it, ranked by ease against value

1. **Retire the earlier failure when the same work ends `done`**, in that job's own transaction. Done:
   `retireMadeGoodIn` in [pg-jobs.ts](../../src/store/pg-jobs.ts). It compares `work_key`. My first
   design compared step names, and GPT Sol showed it would hide failures nobody had made good.
2. **For anything shown to a reader as unfinished, ask what makes it stop being shown.** A habit.
3. **Work it out when the list is read.** Rejected: successes are trimmed from the table, so the
   failure would come back when its success went.

## The fix that is right for the long term

What shipped. Existing successes are not scanned: an old failure stays until Dismiss, Retry,
retention, or a future matching success removes it.

## The thing I would tell myself

Ask of every red card: who takes this down when it stops being true?
