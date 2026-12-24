# Code review: cluster P1, and a second look at J1's fixes

Two commits. Plan: `docs/plans/261224h-eighth-codebase-sweep-umbrella.md` § P1, § J1.

You may write. Fix what is inside them, narrowly, with a test seen red first; report anything wider and do not fix it. Another builder is editing `src/store/` and `tests/article-transfer.test.ts` now: touch only files in these two commits, and do not commit.

**1. `git show 310f27848`, import speed.** The rule is that output does not change. The builder compared all 43 corpus pages before and after, byte for byte. Try to construct a page where the new code differs from the old: link counts (links inside a replaced formula, nested formulas, a MathJax preview removed after its script, a link whose own element is the formula, an early return after the count was changed), and the temporary colour rule in `elementsHiddenByStyleRules` (which style sheet is first, one that is disabled, conditional or for print, shorthand properties, custom properties, `currentColor`, an exception between insert and delete, the installed jsdom version's own cascade code). Read jsdom's source rather than reasoning from the standard. Then judge whether that rule is worth keeping: it saves about 5 of 28 seconds on RFC 9110 and nothing noticeable on most pages. Say plainly if you would remove it.

**2. `git show 4d99083eb`, the fixes your last review wrote for J1.** Nobody has reviewed them yet. I compared 33 real papers before and after: no text and no id lost. Look for what that would not show: untrusted input that makes it slow or throw where it did not before, ids given twice, a label printed twice, and abstracts put in a different order.

Severity P0 to P3, an ID per finding, evidence for each. End with a verdict for each part: ship / ship with fixes / do not ship. Under 800 words.
