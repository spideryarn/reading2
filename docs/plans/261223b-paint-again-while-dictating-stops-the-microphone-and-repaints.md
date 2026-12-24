# Paint again, pressed while dictating, stops the microphone and repaints

Queue item `qi-n3edc73j`, the box left out of
[261103b](261103b-send-while-dictating-stops-and-sends-in-every-box.md). Greg answered
[`q-eqajp0`](../user-feedback/questions/q-eqajp0.md) with "A" on 2026-12-20 (`spya-yvysnu`). Option
A: a press on Paint again while talking stops the microphone, waits for the words, then starts the
repaint with them. **A double press on Stop still does nothing there. If the words do not come
through, nothing is repainted.** A repaint is paid, so that last one has its own tests.

Claimed 2026-12-23 by session `paint-again-while-dictating`. One stage.

## The change

1. **`useDictationField` takes `doubleStop?: boolean`, default true.** Today "has a done action" and
   "takes the double press" are one switch (`done.current` in `toggle`). With `false`, Stop stops at
   once, with no 300 ms hold, as on a box with no `onDone`; the result's `doubleStop` is false, so
   the button's card does not offer the trick. `submit` and `finishThenDone` do not read it.
2. **`useSteerNote` gets an `onDone`** that calls `view.regenerate(note)`, the verb the button
   already calls, and returns `false` (so the strip says nothing happened) when: the words that
   landed make the note too long; a paint is in hand, meaning whatever greys the button now
   (another tab's run counts while it is running, but not in the moment between its end and our read
   of it); or there is no picture any more. `doneKey` is the slug.
3. **Paint again calls `dictate.submit()`** and is no longer disabled for the microphone. Too long
   and a paint in hand still disable it.
4. **A fourth `DoneAction`, `paint`**: *"Turning that into text, then painting again…"* and
   *"Nothing was painted."*. "Nothing was sent" would be wrong here. `DICTATION_DOUBLE_STOP` has no
   sentence for it, because no box that paints takes the double press.
5. Its `NO_DONE` line goes from `tests/dictation-boxes-send-through-submit.test.ts`.

**Not changed: the empty state's first-paint buttons and Retry** (*Paint the argument*, *Draw the
Sketch, then paint*). They stay disabled while dictating. The question and the answer were about
Paint again; these are different verbs on the same note, and no wish can be made from them.

## Passed over

- **Paint again calling `finishThenDone` itself, without `onDone`**: there is nothing for the wish to
  run without `onDone`, so it would be a second way of doing what the field already does.
- **Not showing the double press but still taking it**: a paid run from a gesture Greg kept off.
- **`doneKey` including the painting's identity**, so a picture arriving mid-dictation withdraws the
  press. Withdrawal is silent, the words are still the reader's, and a paint in hand already refuses.

## Tests, red first

- Field (`tests/dictation-finish-then-done.test.tsx`, real hook): with `doubleStop: false`, one Stop
  stops at once with no hold and runs no done action; `submit` while listening still runs it.
- `tests/illustrated-paint-again-dictation.test.tsx`, the real view, field and dictation hook, with
  a fake recorder, a stubbed transcriber and every `POST /api/jobs` recorded: repaints once, forced,
  with the words; two presses, one job; Stop then Paint again; **a failed upload, an empty
  transcript and a later Try again post nothing**; words over the cap post nothing; a double press
  on Stop posts nothing; the empty state's button stays disabled while dictating.

## After GPT Sol's plan review

READY, no P0 or P1. **F1 (P2)**: the plan claimed a refusal until any painting was read, but only
this tab's own paint is held that long; another tab's counts only while it is running. Taken by
narrowing the claim in § The change. An ordinary press on Paint again has the same gap today, and
the press was still the reader's own.

## After GPT Sol's code review

READY, no P0 or P1. It removed each guard in turn (missing words, a note too long, another painting,
the paid double Stop, waiting for the transcript, other boxes' double Stop) and a test went red each
time. One P3, fixed by the reviewer: a field test's title claimed two Stop presses and made one.

Not done: a browser check, and the full suite (very slow at the time). The view test runs the real
view, field and dictation hook in jsdom with a stand-in recorder.
