Three J1 defects found and fixed. P1’s optimizations produced no confirmed output difference.

For **`310f27848` (P1)**, 180 adversarial maths cases matched the old conversion counts and HTML, covering removed links, duplicate targets, nested formulas, previews, formula wrappers that are links, and refused conversions.

Another 435 CSS cases matched hidden stamps and opening records. I read the installed jsdom cascade, property-resolution and stylesheet code: stylesheet-level media/disabled flags are ignored, custom properties remain unresolved, and insert/delete invalidate the style cache. Shorthands and `currentColor` produced no hidden-text divergence. An injected exception during computation also confirmed that `finally` removes the temporary rule.

**I would remove the temporary colour rule.** Five seconds on RFC 9110, with little benefit elsewhere, does not justify this dependency on jsdom’s internal behavior. That is a maintenance recommendation, not an established correctness finding; I left it unchanged because I could not produce a failing correctness test.

For **`4d99083eb` (J1)**:

- **J1-R10 — P1, fixed: nested MathML repeatedly scans the same text.** An accepted abstract containing 480 nested maths around a 2 MB text leaf took median **807 ms versus 562 ms** before the commit, across six alternating runs. The new loop normalized every ancestor’s complete text. The regression test failed with **66 whole-text scans** for 64 nested maths. The fix removes annotations once and inspects text nodes once; the fixed benchmark measured about **503 ms**. Nested empty-formula behavior remains covered. [Fix and tests](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/src/jats.ts:1068).

- **J1-R8 — P1, fixed: a figure moves after the wrong abstract citation.** An earlier teaser and later graphical abstract both referencing figure `f` placed it after the later citation: the preliminary rendering pass consumed it first. Abstract sections themselves stayed ordered. The red-first test now confirms that the first visible citation receives the figure and its ID appears once. [Fix](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/src/jats.ts:1200).

- **J1-R9 — P1, fixed: a complete sentence at the description limit is truncated.** With 299 `A`s followed by `. Next sentence.`, the description replaced the full stop with an ellipsis. The bounded lookahead ended at the separating space and rejected the complete sentence. Tests seen red now pass with enough lookahead for the next complete code point, including an astral character. [Regression tests](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/tests/jats.test.ts:378).

No newly introduced throw, duplicate label, or duplicate ID from unique source IDs was established. Previously reported **J1-R7**, discarded custom endnote labels, remains outside scope and unchanged.

Validation: **101 P1 tests passed plus one expected failure; 78 J1 tests passed.** Six listener tests were excluded after sandbox `EPERM`; full `npm test` was blocked by unavailable Docker/Postgres. All TypeScript projects passed through the direct runner. Scoped lint had two complexity advisories. Independent Sol review found no issues in the fixes.

Only `src/jats.ts` and `tests/jats.test.ts` changed. No commit.

**P1 verdict: ship.**  
**J1 verdict: ship with fixes.**