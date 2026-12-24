# One unlucky answer was the end of the job

Up: [postmortems.md](../project/postmortems.md).

The Arc step asks a model for one sentence per part. When the count is wrong it refuses to guess
which sentence belongs where, which is right. It then failed the whole job, which was not. Greg's
24 November report (`spya-bnembp`) included a failed arc job from 20 November (`spya-g6gmf9`).
The plan identifies two likely instances among about 85 production arc runs; their expired logs
mean a count mismatch is inferred rather than established for either.

## What happened

The production log line had expired, so the cause is inferred, not read. The job's call is recorded as
`ok` with 344 output tokens, so the answer arrived and the step rejected it. Rerun on the same article,
1 call in 12 returned 10 sentences for 9 parts:

    Model returned 10 arc sentences for 9 parts. Refusing to guess which part each belongs to.

The reader's card said only that writing the arc did not finish.

## The class: a check on a random answer, with no second draw

A model's answer is a sample. A strict check on it is a rate of failure, and somebody has to decide
what happens at that rate. Here nobody had: the check read as a guard against a bug, when it was a
one-in-twelve event on some articles. [261031b](261031b-a-validator-floor-the-prompt-never-states.md)
is a neighbour, where the prompt never stated the rule. This prompt does state it, and the model
still misses.

## Where it came from

`5012d3b50` (2026-08-25), with the first arc. `structure` has since learned to ask once more; the arc
never did.

## Why nothing went red

- `tests/arc.test.ts` asserts that a wrong count *throws*. It does. No test asked what the step does next.
- The error was a plain `Error`, so its text was withheld from Sentry and lived in a log kept for one day.
- Opening an article can request a missing arc again, masking the earlier failure. This report's
  later successful job is one example; the row does not establish what started it.

## What would have caught it, ranked by ease against value

1. **Ask once more, and only once.** Done, with the claim's deadline respected. If draws are
   independent, 1 in 12 becomes about 1 in 144. That is assumed, not measured.
2. **Give the failure a code and its two numbers.** Done: `[ai-arc-unusable]` reaches Sentry with the
   counts, so the next one can be read weeks later. Code review found that a TypeScript return type
   did not prove those were numbers: `{ "arc": { "length": "private text" } }` put model text in the
   count diagnostic and certified it as authored. Runtime validation now requires an array of
   strings before reading its length. The class was a type assertion mistaken for runtime
   validation at an untrusted JSON boundary. The regression test drives `sanitise`, not just the error.
3. **When adding a strict check on a model's answer, say in the same change what happens when it
   fails.** A habit; costs nothing.
4. **A schema with one required field per part**, which makes a miscount impossible. Passed over for
   now: it changes the prompt, so every stored arc would be rewritten at our cost.

## The fix that is right for the long term

Item 4, if item 2 shows misses continuing after the second ask.

## The thing I would tell myself

"Refusing to guess" is half a decision. The other half is what to do instead.
