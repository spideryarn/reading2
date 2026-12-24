---
reports: spya-tkxu4g
ending: shipped
comment: Structure has a Figures chip: every figure, table and video in the article, listed under its section. Press one to go there. It is there only when the article has some.
---
# A list of the figures and tables, inside Structure

Admin suggestion from Greg (`feedback-reporter.ts` exit 0, no addenda), `spya-tkxu4g` (#752), filed
2026-11-24 10:27 UTC from Structure on `working-with-ai-spya-bfakjj` (build `d381de87`; Sentry event
`1f378079d3884f65bc4e8f8f1fc84492`).

> Add a submode to the structure mode for media that just provides a list of all of the figures and
> tables.
>
> — Greg, 2026-11-24 (`spya-tkxu4g`)

**Ending: Shipped.** On `dev`, not deployed. Plan
[261224f](../plans/261224f-structure-figures-submode.md), with GPT Sol's plan and code reviews beside it.

- **A Figures chip** beside Fisheye and Expanded, with a count: one list, in reading order, under
  section headings, the section being read marked. Read off the article's own blocks, no model call.
- **Called *Figures*, not *Media***, to match Skim's chip over the same items; "media" finds it in the
  command bar. One word to change if he prefers *Media*.
- **An article with none** is not offered the chip; a link to the view says there are none.

Follow-up to [261010_0803](261010_0803-jump-to-figures-tables-and-media-in-skim-and-structure.md) and
[261015_2040](261015_2040-structure-figure-marks-louder-and-tables-drawn-as-pictures.md).
