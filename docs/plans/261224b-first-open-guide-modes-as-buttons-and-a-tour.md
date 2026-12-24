# 261224b — The first open: modes as buttons, a short tour, and a Back that works

Owned by [plans.md](../project/plans.md). Report `spya-byavx3` (#748), Greg's, 2026-11-22.

> I keep noting that new users are completely bewildered when they first open an article. I think we
> open on the guide chat, which is fine in principle. I think it suggests three buttons for potential
> messages - they're fine, I suppose, but maybe we only need one or two.
>
> Perhaps it can also offer nice big clickable buttons (with icons and tooltips) that point to a few
> of the main modes, e.g. Structure, Summary.
>
> And maybe it should also offer a button for help me understand how Spideryarn works that would give
> two-line descriptions of the modes - or better still, little sketches of what they'll look like.
>
> And it should also mention that it can find the modes at the bottom bar and that you can just click
> back to go back. […]
>
> Remember that people won't like a wall of text, so we need to find ways to have it be lots of small
> snippets with visual elements. Make it easier for them to ask for more information. For some of the
> things they're going to ask, we can have pre-canned responses perhaps, i.e. sort of cached, if
> they're going to be the same every time, so that they're instant.
>
> — Greg, 2026-11-22, `spya-byavx3`

What naive readers said, round by round, is in
[261224a](../investigations/261224a-naive-readers-shown-the-opening-guide.md). **Built 2026-12-24.**
The stages below are the plan as reviewed; § What changed on the way says where the build differs.

## What we know before building

- Naive readers of today's screen (round 0) press *What is this piece about?* first, cannot read the
  bar's unlabelled icons, and cannot say what the site offers.
- **Back does not work today.** Measured in Chromium at 1440 and 390: open an article on the guide,
  press Structure, press Back (or Chat): a blank chat, not the guide. An unsent guide lives only in
  the tab and goes with the band; the arrival rule in `ConversationModes.tsx` begins it again only
  if it held typed words, and otherwise starts an ordinary chat. A greeting that says "Back brings
  you here" would be false.

## Stages

**1. Back, and the Chat button, return to an unsent guide.** `ChatDrafts.unsentGuide()`: the guide
this tab began, unless something was submitted to it. The arrival rule: the reader was last in it
(`destination`), nothing is stored in its place, and the address names no conversation we hold, so
begin it again under the same id. Tests red first. A reload still loses it, as today.

**2. The greeting.**

```
(compass) Hi, I'm your guide to <title>. Why are you reading it? A few words is plenty. …
          [What is this piece about?]  [Where should I start?]
          OR LOOK AT IT ANOTHER WAY
          [sketch Structure ] [sketch Summary ]
          [sketch Glossary  ] [sketch Learn   ]
          They're all in the bar at the bottom. Back brings you back here.
          [ How Spideryarn works ⌄ ]
```

- Two starts rather than three: *Help me work out what I want* repeats the greeting's own question.
- A mode button is pressed through the guide's existing door: `chipFor`, asked at the draw and at
  the press, then `runProposal`. So a hidden mode draws nothing, and *generates* is marked as on
  every chip. No new way to open a mode, and no model call or write from drawing any of it.
- Tooltip: `ControlTip` with the catalogue's own `description` and `how`.

**3. *How Spideryarn works*.** A disclosure in the greeting, all ours, no model call: a card for each
mode the reader's own bar offers now (sketch, name, *When …*), then a few questions with
ready-written answers, and a link to Help.

## One source of truth for the ready-written words

- A mode's line is `MODE_WHEN` (Help's *Which mode when*), its tooltip `MODE_CATALOG`, its icon
  `MODE_ICON`, its name `MODE_LABEL`. Nothing is written a second time.
- The sketches are a `Record<Mode, …>`, so a new mode does not compile without one.
- The answers **are** Help's question pages (`src/web/help/pages/questions/`), drawn by Help's own
  renderer. Help stays out of the first download: the tour is a lazily loaded chunk, fetched when
  the greeting is drawn so the press is instant.

## Options passed over

- **A model-written tour**: slower, costs, and can be wrong about the app.
- **Help's screenshots as the pictures**: real, but illegible at 180px, dark-only, and heavy.
- **A modal or a step-by-step tour**: people dismiss them, and it covers the article.
- **Labels on every bar icon**: no room; `dock-fit` already gives what fits.
- **Saving canned answers into the conversation**: they would be in the transcript as if a model
  said them, and would go stale there.

## What changed on the way

From [Sol's plan review](261224b-plan-review-sol.md), *build with changes*, all five taken:

- **F1, F4.** The answers are their own chunk (`GuideAnswers.tsx`), fetched when the tour is opened,
  not when the greeting is drawn. It fails inside the tour: the modes stay and a line points at Help.
- **F2.** `MODE_WHEN.learn` said *you have finished*; Recall works before reading. Corrected at the
  source, so Help changed too.
- **F3.** Stage 1's promise is narrower than its title: from Learn, the Chat button still shows the
  list, on purpose; and a stored guide is opened as it always was.
- **F5.** The tour lists `visibleModes`, the reader's own bar. The guide's door also has Referee.

From the readers: a plain headline on each mode (`MODE_DOES`), *can take a minute* for *generates*,
no sentence on the four cards, *Just read it* as a button, the tour's modes shut inside one of its
questions, and a new Help question, *Who sees what I type here?*

From [Sol's code review](261224b-code-review-sol.md), no P0 or P1: a guide's submitted mark follows a
corrected id, the tour says when its answers are loading and offers a retry, a failed press says so.
Its one-column grid for narrow bands was replaced: at 820 it pushed the hints off the screen.

## Not in this plan

The phone. Below 700px a first open shows the article alone (261007p), so a phone reader never sees
the greeting unless they open Chat. Checked at 390 anyway, since it is drawn there. Whether a phone's first
open should offer it is a question for Greg, `q-twxy86`.

## Done looks like

Tests for each stage, typecheck, two or more rounds of naive readers recorded, a browser check at
1440, 820 and 390 including Back, Help pages updated, Sol's code review.
