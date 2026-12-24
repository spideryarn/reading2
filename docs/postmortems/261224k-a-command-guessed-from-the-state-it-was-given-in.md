# A command guessed from the state it was given in

Up: [postmortems.md](../project/postmortems.md). Found by the
[eighth sweep](../plans/261224h-eighth-codebase-sweep-umbrella.md) (SP6), reproduced with made-up
rows, fixed in `8c11e3b4f`. It was live from October; no reader is known to have met it.

## What happened

The step that writes a note on each cited work keeps the notes that are still good. *Run again*
forces it to ask about every work afresh. The queue knew the run was forced, and the step was not
told, so it worked it out:

> it runs only when its stamp is not current or it was forced, so a stored artefact that IS current
> means somebody forced it.

That holds only over a finished result. If one work's registry was busy, the result is stamped
`:partial` and is not current. A forced run then looked like an ordinary repair: it kept every
stored note and asked only about the missing works. A reader who pressed *Run again* over a wrong
note got the same note back while any other work kept failing.

## The class: a command guessed from the state it was given in

*Somebody asked for this* is a fact about the caller. *The stored result is current* is a fact about
the data. One implies the other only in the states the author had in mind, and in every other state
the command disappears without an error.

## Which commit

`d8933fe53` (2026-10-18) brought in the guess and the `:partial` stamp that breaks it, together.
`JobStep.force` had existed since August; `StepContext`, what a step is handed, did not carry it.

## Why nothing went red

- The unit test for a forced run passed `force: true` straight to the function below the guess.
- The Postgres test covered a partial result, with an unforced job. Nothing tried both together.
- The code-review prompt quoted the guess and asked about it. The report does not mention it.
- The run ended `done` and said how many notes there were, which was true.

## What would have caught it, ranked by ease against value

1. **When a comment says "it is not told, so it infers", pass the fact instead.** One optional field
   here. A habit, but the comment is easy to spot in review.
2. **Test the command from the button's end, over each state the store can hold**: finished, partial,
   none. Done for this step in `tests/citation-blurbs-pg.test.ts`.
3. **Make `forced` required on `StepContext`, so every caller must say.** Not done. It would touch
   every test that builds a context, for the one step that reads it. Worth it at a second reader.
4. A lint for this: rejected. A guess has no fixed spelling. The sweep's search found no second one
   in `pipeline.ts`.

## The fix that is right for the long term

What shipped: `ctx.forced`, set by the queue from `stillForced(step)`, and the guess deleted. It is
not the raw flag, because a force this job has already spent must stay spent.

## The thing I would tell myself

I wrote three lines proving the guess was safe. The proof was the sign that a field was missing.
