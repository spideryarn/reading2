---
reports: spya-byavx3
ending: shipped
comment: The opening guide now has two questions, picture buttons for four modes, Just read it, and How Spideryarn works with instant answers. Back really does return to it. One question for you, about phones.
---
# The first open: modes as buttons, and how Spideryarn works

`spya-byavx3` (#748), suggestion, from Greg (admin; `feedback-reporter.ts` exit 0, re-read before this
note, no addenda), 2026-11-22 23:28 UTC, in the guide on an arXiv paper. Plan
[261224b](../plans/261224b-first-open-guide-modes-as-buttons-and-a-tour.md); his words are quoted
there.

**Ending: Shipped**, on `dev`.

What he asked for, and what there is:

- **"maybe we only need one or two"**: two questions, *What is this piece about?* first.
- **Big buttons for the main modes, with icons and tooltips**: Structure, Summary, Glossary, Learn,
  each with a sketch and a plain headline (*Get the gist*), and *Just read it* for Plain.
- **Help me understand how Spideryarn works, with two-line descriptions or sketches**: *How
  Spideryarn works* opens in place and lists the reader's own modes with both.
- **The bottom bar, and Back**: two short lines. Back did not in fact work: it gave a blank chat.
  Fixed, and so is the Chat button.
- **Instant ready-made answers**: four questions, which are Help's own pages, so there is one copy
  to keep true. One is new: *Who sees what I type here?*
- **Naive Haiku readers, a couple of rounds**: three rounds, eleven readers,
  [261224a](../investigations/261224a-naive-readers-shown-the-opening-guide.md). *Just read it* came
  out of the last round and has not itself been shown to one.

**Not covered then, and settled on 2026-12-27.** Below 700px a first open showed the article alone,
so a new reader on a phone did not meet the guide. Greg's answer to
[q-twxy86](questions/q-twxy86.md) (`spya-z0yatm`): *"B And actually that idea of just the small line
at the top for people who are new might even be better (and less confusing/intrusive) on the
desktop/larger screens as well."* So the guide no longer opens by itself at any width. A reader on
their first article gets one line under the title, *New here? See what you can do with this
article*, which opens it
([261227d](../plans/261227d-new-here-line-and-question-mark-asks-in-chat.md)). A reload before
anything is sent still gives a blank chat, as before.

Tests: `tests/guide-modes.test.tsx`, and additions to `guide-in-chat-band`, `chat-draft` and
`eager-client-graph`. Two GPT Sol reviews (plan, code), beside the plan. Checked in Chromium at 1440,
820 and 390, dark and light.
