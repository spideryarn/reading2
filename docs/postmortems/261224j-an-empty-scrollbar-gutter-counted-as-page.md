# An empty scrollbar gutter, counted as page

Up: [postmortems.md](../project/postmortems.md)

**The class: a reported width standing in for the laid-out one.** `clientWidth` usually equals the
width the browser lays the page out at, so the two were treated as one number. It is the third of
these, after
[260912b](260912b-a-layout-read-from-a-number-that-means-a-different-viewport-on-ios.md) and
[261002a](261002a-the-reading-view-laid-out-for-the-width-under-the-scrollbar.md).

## What was wrong

`html { scrollbar-gutter: stable }` (shell.css) keeps a classic scrollbar's 15px whether or not the
page scrolls. When nothing fills it, Chrome 152 still lays the page out without those 15px, but the
root's `clientWidth` counts them. On a 900px window:

| | laid out at | `clientWidth` |
|---|---|---|
| classic scrollbars, page scrolls | 885 | 885 |
| classic, page too short to scroll, or scrolling locked | **885** | **900** |
| overlay scrollbars | 900 | 900 |
| Playwright's default, `--hide-scrollbars`, any page | **885** | **900** |

`pageWidth()` believed `clientWidth`, so the reading view handed out 15px it did not have, and
`.reader`'s clip cut them off the right edge. Measured in the app with classic scrollbars, in a
window taller than the article: the page was 885px wide and Marginalia's notes ended at 900. A note
has 8px of padding there, which leaves up to 7px of words lost.

**Who could see it:** a reader with classic scrollbars and an article shorter than the window, or
anyone with them while a dialog locks scrolling. Ordinary articles scroll, and were right in every
layout measured (two articles, 390–1440px).

## What the report said, and why it was nearly dismissed

The report ([261224g](../plans/261224g-a-reference-answer-in-the-margin-s-quiz-box.md)) said classic
scrollbars at 620–1000px. Its Chrome had been launched by `signedInBrowser()` and a bare `launch()`,
both with `--hide-scrollbars`, so it was the last row, labelled as the first.

This investigation then made the opposite mistake: a sweep in real classic scrollbars was clean, and
the first draft of this file said no reader was affected. The sweep used one long article. A
browser-check subagent noticed `clientWidth` reading full width on a page that had not filled yet,
and GPT Sol found the short page and the locked one on its own.

## Where it came from

Commit `aec8ff52f` (261002a), 2026-10-02, which added the gutter and moved the layout to
`clientWidth` together.

## The fix

- `pageWidth()` in [`measure.ts`](../../src/web/reader/measure.ts) takes the smaller of the root's
  `clientWidth` and `offsetWidth`. Every column, band and bar takes its width from there.
- `launchChrome()` in [`scripts/browser-sign-in.ts`](../../scripts/browser-sign-in.ts), which
  `signedInBrowser()` now uses, drops the flag, so a check has scrollbars a reader could have.

## What would have caught it

- [`tests/browser-scrollbars-in-chrome.test.ts`](../../tests/browser-scrollbars-in-chrome.test.ts):
  the real `pageWidth` in Chrome, on a tall, a short and a locked page, under each kind of
  scrollbar. Red on the classic and hidden-scrollbar rows before the fix.
- **Reading the instrument back.** `innerWidth - clientWidth` was 0 in a run called "classic".

## Not checked

A real iPad or iPhone, page zoom, printing, Safari and Firefox with classic scrollbars, and which of
the app's dialogs lock scrolling. The change can only make the width smaller, and only where the
root is laid out narrower than it reports.
