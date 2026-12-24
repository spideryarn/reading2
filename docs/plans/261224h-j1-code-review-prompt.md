# Code review: cluster J1 of the eighth sweep

Candidate: commit `c62422006` (`git show c62422006`). Plan: `docs/plans/261224h-eighth-codebase-sweep-umbrella.md` § J1; the findings are in `docs/investigations/261224h-eighth-sweep-import-opus.md`. This cluster was added after the plan's review, so question the fixes themselves as well as the code. The papers are untrusted input.

You may write. Fix what is inside this cluster, narrowly, with a test seen red first; report anything wider and do not fix it. Other builders are editing this tree now (store, maths-import, front-matter-authors): touch only files in that commit, leave every other change alone, and do not commit.

Look for: valid JATS shapes the new code drops, duplicates or runs together (structured abstracts, translated or graphical abstracts, `fn-group` in a table foot, labels, `collab` with a nested group and its affiliations); text lost where a paragraph holds an inline footnote; a sentence cut that is wrong or slow on hostile input; a description that carries markup or maths source; and, for the date, a real page whose correct date is now refused, or a caller or time zone where `fetchedAt` is wrong or missing.

My decisions, not the user's: stored papers are not converted again; deep nesting (IMP-5) is not handled.

Severity P0 to P3, an ID per finding, evidence for each. End with: ship / ship with fixes / do not ship. Under 900 words.
