# The last stage without a schema lost its format twice

Up: [postmortems.md](../project/postmortems.md) · plan
[270101b](../plans/270101b-labels-answer-in-a-strict-schema.md) · measurements
[270101a](../investigations/270101a-labels-answer-shape-pairs-or-schema.md)

**What happened.** The labels step ended in an error for a reader, twice: on 2026-12-08 (job
`spya-e22cdh`) and on 2027-01-01 (job `spya-swxjdn`). Both are Sentry SPIDERYARN-READING2-QR,
`LabelsFailed`, `malformed-pair+malformed-pair`. We ask for `[number, label]` pairs. In one batch the
model broke that format, was asked again, and broke it again. The first event was resolved as a
one-off. It was not one.

"Last stage" means the last pipeline step that runs by default, without web search, and still asked
for its JSON only in prose. `structure-expand.ts` has no schema either, but is off by default.

## What is known, and what is inferred

- **Known:** both failures were `malformed-pair` on both attempts. That code covers three faults: an
  entry that is not a pair, a number that is not an integer, a number given twice.
- **Known for December, by accident:** the second attempt had at least two paragraph numbers that
  were not integers. The message was withheld, but its last line leaked into Sentry as a stack
  frame's filename: *"were not integers. Nothing has been written."*
  ([270101a](270101a-a-multi-line-message-travels-in-the-stack.md)). Only that fault's plural wording
  ends that way. It does not say how many there were, what they were instead, or what the first
  attempt did.
- **Not known for January:** which fault it was. The leak had been closed by then.
- **Reproduced, on a fresh copy of January's paper, not the reader's article:** 3 of 102 answers were
  malformed. In each one, *every* number was written as a string, `"1"` for `1`. Two of the three were
  the same batch, which failed in 2 of its 6 draws.
- **Inferred:** that both production failures were this fault. December's leaked line fits it.

## Root cause

The format was a request in a prompt, and nothing enforced it. The model sometimes settles on a
slightly different format at the first entry and keeps to it to the end.

We already knew this. [261002b](261002b-an-unconstrained-json-answer-fails-the-step.md) named the
class in October, and the other stages moved to strict schemas. Labels was left out because a schema
cannot express a pair, so it needed a new answer shape and a quality check. The exception then gave a
second reason: *"it already re-asks on a malformed pair."* That retry is what made the deferral look
safe, and it was never measured. It sends the same request again with more room for output. A batch
that has just failed is, on this small sample, much likelier than average to fail again.

## The class: a known gap excused by an unmeasured fallback

A rule gets an exception. The exception cites something that softens the failure, such as a retry.
Nobody checks that it works on *this* failure, and nothing says when the exception ends. It then reads
as handled. The fault underneath is an instance of 261002b's class, *an unconstrained JSON answer*.

**The tell is a retry failing with the same code as the first attempt.** Independent slips would
rarely pair up. `x+x` suggests the cause is in the request, where asking again cannot reach it.

## Which commits introduced it

- `051bc0a01` (2026-08-26) created the labels stage, with pairs asked for in prose.
- `22c873fd7` (2026-09-24) added the retry, and the code that folds three faults into one.
- `8d8dbf20c` (2026-10-02) wrote the schema rule and recorded Labels as deferred.
- `6d22232d0` (2026-10-04) put that deferral in the census test's `EXCEPTIONS`, so the check passed
  over the gap from then on.

## Why the September fix did not cover it

[260924a](260924a-a-malformed-label-pair-kills-the-step-without-a-retry.md) fixed a real fault: a
malformed pair got no retry at all. But it took the fault for a sampling accident in **one pair of
fifty-eight**. The evidence was one failure that cleared when Greg pressed Retry. The fault we
reproduced is **every number in the answer**, and it clusters on particular batches. September made
the failure survivable when the second draw happens to be good. It did nothing to make the format
hold. Its tests scripted a good second answer, or checked that two bad ones are reported properly.

The schema adapter did not exist until 2 October (`3f09cf8bf`), so September could not have used it.
The missed chance was October's deferral.

## Why it looked like a one-off, and why Sentry could not say more

- There was one event, and a second did not come for 24 days.
- The one written record, in
  [261224a](../plans/261224a-failed-jobs-on-the-shelf-what-each-was-and-three-fixes.md), calls it
  *"one batch short twice"*, and *"not investigated here"*. Short is a different fault, with a
  different retry. The repo does not record the reasoning behind resolving it in Sentry.
- Sentry withholds the message, rightly, because messages can carry article text. The counts were only
  in the message. `code` was built to be safe to send, but it stopped at `malformed-pair`.
- The leaked line was read on 1 January as a privacy bug, hours before the second failure. Nobody
  read it as the diagnosis it also was.

## The fix that is right for the long term

1. **A strict schema.** The answer becomes `{"n": 1, "label": "…"}` rows, which the provider enforces.
   Measured: 3 broken answers in 169 as pairs, 0 in 169 with the schema, for about 12% more a call.
   None in 169 is not proof of none, so every check in `readPairs` stays.
2. **Sentry gets the fault and its count**, never a label.

Reading `"1"` as 1 would also have fixed what we reproduced. It is the patch, not the design: it mends
one way of breaking a format that is still not enforced.

## What would have caught it, ranked by ease against value

1. **Treat `x+x` as a cause to find, not a one-off.** Free, and it applies to any step with a retry. It
   would have kept this open on 8 December. Done: it is in
   [sentry-error-monitoring.md](../project/sentry-error-monitoring.md).
2. **A failure from a file in `EXCEPTIONS` ends its exception.** Also free: the excused risk has
   happened. Done: it is in the census test's header.
3. **Before citing a retry as a safety net, redraw the input that failed.** Six draws of one batch
   showed what September assumed. It costs cents to a few dollars.
4. **A code that names the fault, not the family.** In the plan. It shortens the diagnosis, but
   prevents nothing.
5. **Rejected: a third ask.** At 2 in 6 a draw, that batch still fails all three about 1 time in 27,
   and the cause stays.
6. **Rejected: no exceptions in the census.** Calls that use web search have a real, untested reason.

## The second bug: the shift check looked only next door

**What happened.** While measuring, one answer on another article skipped some stray note markers but
not their numbers. Its labels slid from one paragraph out to eight, and the last eight were missing.
`detectShift`, which exists to catch labels on the wrong paragraph, passed it. In production the
missing eight would have been asked for. With the other arm's labels standing in for a correct
re-ask, the whole set would have been published, with nothing red. This was seen
in an eval. Two more were then found already stored, as good labels, in the local database, both
starting part-way through a batch. Whether production holds any is not known.

**Root cause.** `detectShift` compares each label with its own paragraph and the one on either side.
It throws only if at least 60% of the votes point the same way and at most 30% favour home.
A label three paragraphs out matches none of
the three well, so it casts no vote or a stray one. The further the labels slide, the less the check
sees.

The comments show the assumption. *"A real ±1 displacement moves every vote at once"* is true, but it
describes only a slip of one. The function's own comment drops the ±1: *"A shift moves every vote the
same way at once; nothing else does."* That is false for a slide that grows.

**The class: a detector built to the size of the one example imagined.** Its tests shifted whole
batches by exactly one, in each direction, so test and code shared the assumption.

**Introduced by** `051bc0a01`, the same commit, answering a reviewer who had described pair *n*
landing on paragraph *n+1*. No drift had been observed then.

**The fix.** A second rule beside the first: refuse five labels in a row that each describe a later, or
each an earlier, paragraph than their own. The first version of this fix counted the share of
right labels across the whole batch, and so repeated the mistake: it was built to the size of the one
slide we had seen, and a slide that starts late passed it. GPT Sol's code review caught that. **Still
open:** a slide of about five or fewer, one among near-identical paragraphs, and labels already
published. The threshold rests on three
examples.

**What would have caught it:**

1. **Test a detector at sizes it was not designed around**: a shift of 1, 2, 5 and 8, and one that
   grows. Minutes of work, and red at once.
2. **Measure alignment in every labels eval.** That is how this was found.
3. **Rejected: a second model to check alignment.** It adds a paid call to every batch, for a fault
   seen once.

## The thing I would tell myself

"It already retries" answers a different question from "why does it fail?" I wrote it beside a gap I
knew about, and it let me stop. If a retry is the reason a gap is acceptable, go and watch that retry
work on the input that failed.
