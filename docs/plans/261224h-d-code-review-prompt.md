# Code review: clusters D1 and D2 of the eighth sweep

Candidate: commit `0e07aaddc` (`git show 0e07aaddc`). Plan:
`docs/plans/261224h-eighth-codebase-sweep-umbrella.md` § D1, § D2 and § What the review changed. Start
with `scripts/test-which.ts`, `tests/test-which.test.ts`, `tests/helpers/dictation-field-fake.ts` and
the converted tests.

You may write. Fix what is inside these two clusters, narrowly, with a test seen red first; report
anything wider and do not fix it. Other builders are editing this tree now: touch only files in that
commit, leave every other change alone, and do not commit.

Look for: an ordinary changed file for which the finder names nothing or crashes; output that claims
more than it did; an exit code that reads as success when nothing ran; a converted suite whose double
used to do something the new one does not, so a test now passes for the wrong reason; a place where
the new double differs from the real hook. The tool is 191 lines: say what could go. Leaving the third
list out of `--run`, because it is long and slow, was my decision, not the user's; say if it is wrong.

You can run one vitest file at a time if it needs no database or network. Severity P0 to P3, an ID per
finding, evidence for each. End with: ship / ship with fixes / do not ship. Under 900 words.
