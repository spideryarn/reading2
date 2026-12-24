# A reference answer in the margin's quiz box

Report #754 (`spya-z9qkzq`, Greg, admin, 2026-12-20):

> When showing quiz questions in the Marginalia mode, provide an option to display a reference
> answer inline in Marginalia mode without having to open Quiz mode

Owner docs: [quiz.md § Answered in the margin](../project/quiz.md#answered-in-the-margin-and-a-quiet-green),
[marginalia.md § Quiz's questions](../project/marginalia.md#quizs-questions-since-2026-10-29).

## What is there now

Every question already carries `referenceAnswer` and one to three `evidence` passages
([`src/types.ts`](../../src/types.ts), required by the validator in `src/quiz.ts`). The band shows
them behind `ReferenceAnswer` in [`QuizPanel.tsx`](../../src/web/QuizPanel.tsx): *Show a reference
answer*, shut until pressed. The margin already holds the same question objects. The original margin
plan ([261029i](261029i-quiz-answered-in-the-margin-with-voice-and-a-quiet-green.md)) left the
reference answer to the band on purpose; this reverses that one choice.

## The change

- Export `ReferenceAnswer` and draw it last in the margin's open answer box
  ([`MarginQuiz.tsx`](../../src/web/marginalia/MarginQuiz.tsx)), under the mark: the band's order,
  words, look and chips. No model call, no schema, no new stored field.
- **Shut whenever a box opens.** `show()` sets it shut on every change of question, as `move` does
  in the band, so revealing one never reveals the next.
- **It leaves the draft, the mark and a running dictation alone**: it is only a disclosure.
- CSS: the margin's spacing, and a 40px target under a finger, as *Open in Quiz* has.
- Docs: quiz.md, marginalia.md, and the header of `MarginQuiz.tsx`, which all say the reference
  answer is one press away in the band.

## Passed over

- **A control on the question line, without opening the box.** One press fewer, but a third
  control on every question in a narrow column, and it invites reading the answer before trying.
  The box is one press away and does not require typing anything.
- **Only after an answer.** The band does not require it, and a reader who has given up wants it.

## Tests

In `tests/marginalia-quiz-answer.test.tsx`, red first: hidden when the box opens; shown and hidden
by the press, with nothing sent for marking and the draft kept; shut again for the next question and
for the same one reopened; the evidence chip jumps the prose. Then a browser check
with the margin at its normal width and at its 200px minimum, there also with a coarse pointer (a
phone never shows the margin: Sol's F1), looking at the wrapped words, the evidence chips and the
notes below the grown box.

## What happened

Built as planned. Sol's code review
([review](261224g-a-reference-answer-in-the-margin-s-quiz-box-code-review-sol.md)) found that Escape
and the arrow keys were handled only in the textarea, so both now belong to the whole box, and that
the margin's paragraph reset ate the evidence line's gap
([261224i](../postmortems/261224i-a-reused-subtree-misses-its-host-boundaries.md)).

Browser check, on a real local quiz: hidden before and after the box opens, draft kept, shut again
on reopening, the chip jumps the prose, the notes below move down without overlap, 40px under a
finger, readable in both themes, no console errors. Marking in the browser, and a chip to a
different block, were not tried; the tests cover marking.

Seen, not fixed: with classic (always-visible) scrollbars, between about 620 and 1000px wide, the
whole margin column runs 5 to 7px past the page's right edge and clips. It affects question text and
the column's header as well, so it is not this control's; that it predates this change was not
proved against an older build. **Fixed the same day**, and narrower than
this says: that check's Chrome had hidden scrollbars, not classic ones. Beside classic scrollbars
only an article too short to scroll was clipped
([261224j](../postmortems/261224j-an-empty-scrollbar-gutter-counted-as-page.md)).
