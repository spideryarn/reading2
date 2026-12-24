---
reports: spya-s05wxp
ending: shipped
comment: Type "font", "bigger" or "smaller" in the command bar; Enter steps the size and the bar stays open for another. Same setting as Profile's Text size, so it stops at Default: say if you want smaller than that.
---
# Bigger and smaller text from the command bar

From Greg (admin, #753), 2026-12-20 21:29 UTC, on
`https://www.spideryarn.com/read/constitution?runs=spya-n2fvm3&conf=65&at=spya-ehnc9u`. Re-read with
`feedback-reporter.ts` before acting and before writing this: no addenda.

> A way to increase/decrease the font size in the reader app, accessible from command bar

**Ending: Shipped**, on `dev`. Plan
[261224c](../plans/261224c-text-size-commands-in-the-command-bar.md), with GPT Sol's plan and code
reviews.

The setting already existed on /profile
([261018_2348](261018_2348-dimmer-dark-mode-and-a-text-size-setting.md)); this makes it reachable
while reading.

- **Two command bar rows, *Bigger text* and *Smaller text***, found by typing `font`, `text size`,
  `zoom`, `bigger`, `smaller` and the like. Each press is one step through Default, Large, Larger
  and Largest, and the bar stays open for another.
- **The article keeps your paragraph.** A layout change used to put a reader who was partway down a
  section back at the section's start. Turning a phone or opening a band gets the same improvement.
- **Not done: a size below Default.** *Smaller text* at Default says it is the smallest size.
