# Text size commands in the command bar

Up: [plans.md](../project/plans.md)

Report `spya-s05wxp` (#753), from an admin, so trusted input. Greg, 2026-12-20, while reading an
article:

> A way to increase/decrease the font size in the reader app, accessible from command bar

## What is already there

`/profile` → Settings → **Text size** (Default, Large, Larger, Largest: 100 / 112.5 / 125 / 137.5%
of the root font size) shipped on 2026-10-19
([261019g](261019g-reading-comfort-on-profile-brightness-and-text-size.md)). It is kept on the
device. Nothing in the command bar reaches it. The bar's *Appearance* rows
([261005d](261005d-theme-commands-in-the-command-bar.md)) are the precedent: a second door to a
/profile setting, never a second setting.

## What a reader gets

Two rows, found only by typing (`font`, `text size`, `bigger`, `zoom`, …):

```
> font size
  Bigger text    Make all the text one step bigger on this device.    now Default
  Smaller text   Make all the text one step smaller on this device.   now Default
```

Enter moves one step through the setting's four sizes, at once. **The bar stays open** and says
*Text size: Large.*, so Enter again takes the next step; Escape closes it. At either end it says so
(*That is the largest size.*). If the device refuses to save, it says /profile's own sentence.

- Both rows are always there, as all three Appearance rows are: a reader at Largest who types
  `bigger` gets an answer rather than *No command matches.*
- `now Large` is the row's `marker`, not its description, because the description is what the
  sentence-picking model is shown and is held once in a checked-in catalogue.
- No sign-in, no article and no model needed. `opensOnly: false`, so a row the model picks waits
  for Enter.

## Keeping the reader's place

Until now the size could only change on another page. Pressed here, the article rewraps under the
reader. `useReadingPosition` already re-anchors, because `layoutKey` carries `rootFontPx`, but to
`?at=`, which is the **start of the section**: somebody halfway down a long section would be thrown
back several screens by each press. The spy already works out the paragraph at the reading line for
last-view.ts (`notePlace`, 261019a). So the re-anchor uses that paragraph when there is one noted for
the current `?at=`, and `?at=` otherwise. A turned phone and an opened band get the same finer
return, as they share the code.

## Passed over

- **Four rows, one per size**, like Appearance. Greg asked to increase and decrease, and `bigger`
  could not name one of four without knowing the current size.
- **Close the bar after each step**, as Appearance does. Two steps would mean opening the bar and
  typing twice.
- **A size below Default.** A new stored value, a style, a feedback field and layouts to check at a
  14px root. Default is the size the app is designed at, and a desktop browser has its own zoom. *Smaller* at Default says it is the smallest size.
  Said in the note to Greg, so he can ask for it.
- **A keyboard shortcut**: <kbd>⌘+</kbd> is the browser's own zoom.

## Stage 1 (the only one)

1. `src/web/text-size-commands.ts`: the two rows, beside `appearance-commands.ts`; size names move
   from `ReadingComfortSettings.tsx` to `reading-comfort.ts` so both doors share them.
2. `CommandBar.tsx` spreads them after the Appearance rows. Regenerate the pick catalogue.
3. `useReadingPosition.ts`: re-anchor to the paragraph.
4. Tests, red first: rows found, stepping, both ends, refused save, storage key and `data-text-size`;
   collision matrix, alias and catalogue tests take the rows; the paragraph held across a reflow.
5. Docs: `reading-view-overview.md`, `typography.md`, help pages `keyboard` and `reader-profile`.
6. A real browser, desktop and iPad portrait: the bar at each size, and the paragraph kept.

## What landed, and what changed from the plan

- **The rows are *Bigger text* and *Smaller text***, not *Text size: Bigger*: the alias test caught
  that a label starting with *Text* takes `text` from Plain, whose nickname it is.
- **Sol's plan review** ([review](261224c-plan-review-sol.md)): approve, no P0 or P1. Taken: F1, the
  bar subscribes with `useComfort` and a mounted test presses Enter repeatedly in one opening; F2,
  `?at=` is only *usually* a section's start; F3, the noted paragraph is used only under the `?at=`
  it was made for, with no glide in flight, and while its row is drawn and not folded, with a test
  for each.
- **Measured in Chrome** on `/read/fowler-phrenology` at 820×1180, partway through a section, up
  three steps and back down. Before: the first step went from paragraph `spya-jnn7tj` back to the
  section's start, `spya-ggxrg6`, 731px earlier. After: `spya-jnn7tj` at the top at every step.
- **Code review F4, P1, fixed:** a return chip can move instantly without changing `?at=`.
  A reflow before the next spy frame then restored the old paragraph and undid that return.
  The new regression failed at 680px instead of 480px; discarding the note after a successful
  return makes it pass. Root cause and the missing counterexample:
  [unchanged address, changed position](../postmortems/261224h-an-unchanged-address-does-not-mean-an-unchanged-position.md).
- **Precision is the paragraph's top**, including for a paragraph taller than the window.
  A reader deep inside one moves up within it; this stage does not preserve the sentence or line.
- **The same invalidation on `jumpTo`** (after the review, same class as F4): with reduced motion a
  jump is instant too. Its test failed at 680px instead of 480px before the line went in.
- **Browser check**, Chrome at 1440×900 (Plain and Summary), 820×1180 and 390×844 with touch: rows,
  steps, both ends, marker, persistence across a reload, no overflow, no console errors, `text`
  still puts Plain first. It found one bug, fixed: a click or tap on a row took focus out of the
  box, so in a bar that stays open Enter then did nothing. Not checked on a real phone or iPad.
