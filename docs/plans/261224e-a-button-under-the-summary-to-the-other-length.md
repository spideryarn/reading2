# A button under the summary, to the other length

Report `spya-aga3yj` (#751), Greg, 2026-11-24. Planned 2026-12-24.
Up: [summaries.md](../project/summaries.md).

> In the summary, when we're in brief mode, have a button somewhere that suggests to ask for a longer
> one, and when we're in fuller mode, perhaps one that asks for a shorter one. Maybe put it towards
> the bottom […] if someone reads the briefer one, which is usually the default, and then they get to
> the bottom and they want more information, then that would be a natural place to say, would you like
> a more detailed version?

## What was found first

- No earlier report asked for this, and no plan or commit has it.
- **The press can never start a model call.** The `simple` step stores Brief and Fuller together or
  neither (`isSimpleLevels` in `src/types.ts` refuses a row missing either). So wherever a stored
  Brief is on screen, its Fuller is already there. There is no "not written yet" case to warn about.
- The one time Brief is on screen without Fuller is while the first write is under way or has failed
  (`EarlyBrief`). The job's progress, or its failure and Retry, already sits under the paragraphs.

## What to build

One small outline button directly under the last paragraph, above the ask box:

```
 …the last paragraph.
 [spya-…]                              (chat)

 [ Want more detail? Read Fuller ]        on Brief
 [ Want it shorter? Read Brief ]          on Fuller

 [ Ask about this summary…        Ask ]
```

- **It names the top control's own words**, Brief and Fuller, so it also teaches that control.
- **Same press as the top control**: one function, `chooseSummaryView` in `SummaryMode.tsx`, lifted
  out of `SummaryControls` and called by both. It arms and writes `?summary=` exactly as a segment
  does.
- **Then the new length starts at its top.** Brief and Fuller share a scroller, so without this a
  press at the foot of Brief leaves the reader in the middle or at the foot of Fuller. Once
  the new length is drawn, the panel scrolls to the top and moves focus to the paragraphs, without a
  focus ring, so the next Tab is the first link. The top control keeps its present behaviour.
- **Drawn only under stored paragraphs**, for the owner and a visitor alike: both have both lengths.
  Not under `EarlyBrief`, not in an empty state, not on Thread.
- shadcn `Button`, outline / sm, which is already 40px tall for a finger.

## Passed over

- **Moving or enlarging the top control**: it does not answer "when I get to the bottom".
- **A second Brief | Fuller | Thread row at the foot**: more to read, and says nothing about why.
- **Showing it while Fuller is being written**: it would lead to "Fuller is still being written".

## Done means

Tests, red first, in `tests/simple-panel.test.tsx`: the wording per length, for owner and visitor; the
press on the real band changes the length, returns to the top, moves focus, posts no job; absent on
the early Brief, after a failed *first* write, and with nothing stored; still there when a rewrite
of a stored summary fails. Typecheck; in a real browser, both directions: scroll to the
foot, Enter on the button, the new length is at its top and Tab goes to its first link, at a wide
window and a phone width; `summaries.md` updated.

## Reviews

- **Plan, GPT Sol, 2026-12-24: READY.** It traced the no-paid-call claim: the shared press does arm
  `simple`, and `useAutoRun` consumes that and returns unless nothing is stored. So the button must
  stay inside the stored branch. Its three findings (say *first* write; check Tab and scroll in a real
  browser and move them after the new length is drawn; *Planned*, not *Built*) are all taken above.
- **Code, GPT Sol, 2026-12-24, on `1af1c25d9`: APPROVE**, no findings, no edits. It turned the scroll
  reset off and saw both tests go red.

## What landed

As planned, in one stage. In a real Chrome on the local stack, 1400px wide, 732 to 960px and a 390px
phone: the button fits the narrowest band (287px); Enter on it shows the other length at its top,
in both directions; the next Tab is the first link; Back returns; no job was posted. The visitor's
view was tested in jsdom only, and Safari and a real phone not at all.

One test, *Brief, before Fuller is written › draws Brief's paragraphs*, failed once in a loaded
19-file run and in none of the runs since, three of them under load. The cause was not found. The new tests
now wait for their address writes to land, as a precaution, not a proven fix.
