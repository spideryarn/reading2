# A press in Chat was kept, and sent later

Up: [postmortems.md](../project/postmortems.md). Fixed in `1baf7ed85`
([plan 261227d](../plans/261227d-new-here-line-and-question-mark-asks-in-chat.md)); raised as
[q-v24m4h](../user-feedback/questions/q-v24m4h.md).

With Chat or Learn open, pressing "?" beside a paragraph did nothing on screen. If the reader then
left by the browser's Back, the question was sent: a paid model call for something they had stopped
asking. This was live from 5 September to 27 December. We do not know whether it happened to anyone.

## What happened

"?" put the question in `chatDraft` in `Reader.tsx`. Only the floating chat reads that, and the
floating chat is not drawn in Chat or Learn (`overlay` is `null` there). So the question waited. In any
other mode the floating chat mounts and sends a "?" at once.

Run again on the commit before the fix, with the network stubbed:

| Leaving Chat after one "?" | Sent at the press | Sent after leaving |
|---|---|---|
| Browser's Back | 0 | **1** |
| The bar's Plain | 0 | 0 |

The chat button beside the "?" had the same fault, but its draft waits for the reader to type, so it
spent nothing.

## The class: a press left for a screen that is not there

**A press is stored for a component that may not be mounted, and nothing withdraws it, so whatever
mounts that component later carries it out.** The press fails silently when it is made and succeeds
when nobody wants it.

It has happened here before.
[261003f](261003f-activation-targets-read-from-delayed-urls-can-outlive-their-presses.md) is the same
shape: a Diagram press left a token that nothing on screen could claim, and Back bought a Sketch.

## Which commits

- `22c733d03` (26 August) made the floating chat and turned it off in Chat. The paragraph's chat
  button could already leave a hidden draft, which cost nothing. `2dd631197` (28 August) turned it off
  in what is now Learn.
- **`a22e7e37d` (5 September) introduced this bug.** It added the "?" that sends itself when the
  floating chat mounts, so a hidden draft could now spend.
- `2c75820ae` (6 October) fixed it for a comment's questions only. GPT Sol's review had described this
  exact failure, and the fix, `askPassageInChat`, came with a comment about a hidden draft that would
  "wait and spend on some later visit". Its code even had a branch for a "?". The "?" was never sent
  through it.
- `34e4ee1d5` (24 October) made a switch of mode from the bar clear the draft. That closed the
  commonest way out and left Back.

## Why nothing went red

- The tests that count what a "?" sends drew the dialog alone, or opened the app in Summary or with no
  mode in the address. None set out to press it with Chat open.
- The October finding was about "a follow-up", and was fixed as that. Nobody listed the other places
  that set the same draft.
- On 24 December a "?" test did fail for this reason, because a first open had begun to land in Chat.
  `b595115dc` moved the test to Plain and noted that in Chat "?" "opens no dialog". The fault was then
  raised as a question to Greg, which is how it came to be fixed.

## Where else it is

**One more, reproduced on `1baf7ed85` and since fixed.** If Chat's band has crashed, its error message
stands in its place while the mode is still Chat. A "?" or a comment's question pressed then went into
`chatHandoff`, which is cleared when the mode stops being Chat. Nothing was sent and nothing said so,
and pressing *Try Chat again* sent it: 0 requests before, 1 after. *Try again* now drops it
(`onRetry`, `FeatureBoundary.tsx`), so the reader presses "?" again. `FeatureBoundary.tsx` already
retired a mode's own waiting press for this reason, and did not know about the handoff.

Checked and not live:

- `find-more-handoff.ts` and `glossary-ask-handoff.ts` expire after ten seconds.
- `activation.ts` ties a press to the mount that was on screen. It does not expire an unclaimed one,
  so it relies on arming only what is about to mount.
- `quizArrival` in `Reader.tsx` has the handoff's shape, but opens a question and spends nothing.

This was a search of the reading view's stored presses by name and shape, not a proof there are no more.

## What would have caught it, ranked by ease against value

1. **When a review finds a stored press nobody reads, list every place that stores it.** Free. A search
   for `setChatDraft` in October would have found the "?" and the chat button.
2. **Press each paid control in a mode where its usual screen is off, then leave by Back, and count
   requests.** Done for "?" in `tests/question-press-answer-does-not-loop.test.tsx`, in Chat and Learn.
   Leaving by the bar would have passed on the old code.
3. **Refuse to store a self-sending draft while the floating chat is off.** Not done. One setter that
   checks the mode would cover the next caller too, where today each caller must remember
   `askPassageInChat`. The best next step.
4. Clear the draft on every change of mode, Back included: rejected as the fix. It stops the late
   charge and leaves the press doing nothing.
5. An expiry on every stored press: rejected as the fix, for the same reason. It would suit a
   crashed band, where nothing on screen can take the press; dropping it on the retry was simpler.

## The fix that is right for the long term

What shipped: in Chat and Learn both buttons go through Chat's own handoff, so the press is carried out
where the reader is looking, and no draft is stored. The first plan for it still allowed a second
purchase: type a question from the chat button, send it, then press "?" before the answer lands. GPT
Sol's plan review found that (F1), and the paragraph is now remembered from the press until the list of
conversations has it.

Still open is that `chatDraft` can be set while nothing reads it. Item 3 closes that.

## The lesson

The October fix wrote down exactly what a hidden draft would do, beside the code that stopped it for one
sender. Understanding a fault is not the same as having looked for its other senders.
