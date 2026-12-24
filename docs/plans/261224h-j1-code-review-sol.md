Six established **P1** findings fixed. Some were existing gaps that J1 left unresolved:

- **J1-R1 — Abstract variants.** `<trans-abstract>` disappeared; a graphical caption could become the blurb and suppress the only prose teaser. Repeated abstracts could select French for an English article. Fixed rendering and prose selection, including language variants. Translated abstracts are a [valid JATS shape](https://jats.nlm.nih.gov/archiving/tag-library/1.4/element/trans-abstract.html).
- **J1-R2 — Duplicate abstract labels.** `<label>A</label>` appeared in both the heading and a separate paragraph, contaminating the description. Fixed by consuming the label once.
- **J1-R3 — Incomplete table-note handling.** Grouped notes lost printed labels, direct notes lacked link targets, footer titles disappeared, and picture tables lost their notes entirely. Fixed through one table-foot renderer that preserves labels, targets and continuations. JATS explicitly permits [grouped table footnotes](https://jats.nlm.nih.gov/archiving/tag-library/1.3/element/table-wrap-foot.html).
- **J1-R4 — Collaboration affiliations.** A group became `Wall Consortium1Direct Institute`, while its own affiliations were omitted. Fixed ownership boundaries without attributing members’ affiliations to the group.
- **J1-R5 — Description contamination.** A TeX-only formula produced `Compute \frac{x}{y}…`; escaped inline tags also survived. Descriptions now retain presentation text, use `[formula]` when necessary, and remove inline markup. Article maths remains intact.
- **J1-R6 — Incorrect sentence cuts.** `We consulted Dr. Smith…` became `We consulted Dr.`; `Fig.` also failed. Fixed abbreviation handling and bounded sentence segmentation before processing hostile long text.

**J1-R7 — P1, wider and unchanged:** back-matter `fn-group` still discards custom labels. Reproduction: `<fn id="n"><label>†</label><p>A labelled endnote.</p></fn>` becomes a numbered list item without †. This predates J1 and falls outside its table-note fix.

The inline-footnote control preserved every word through extraction. No confirmed date regression: the sole production caller supplies UTC `fetchedAt`; historical dates and the UTC+14 boundary pass.

Changed only [src/jats.ts](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/src/jats.ts) and [tests/jats.test.ts](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/tests/jats.test.ts:308). Fixes were tested red first. Final focused run: **97 passed**; six network tests excluded because this sandbox forbids listening. All TypeScript projects pass via the direct runner. Lint reports two complexity advisories. Full `npm test` is blocked by unavailable database access. No commit made.

**ship with fixes**