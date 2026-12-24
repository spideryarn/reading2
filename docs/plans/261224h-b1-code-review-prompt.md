# Code review: cluster B1 of the eighth sweep

Candidate: commit `ec471443f` (`git show ec471443f`). Plan: `docs/plans/261224h-eighth-codebase-sweep-umbrella.md` § B1 and § What the review changed; the original findings are in `docs/investigations/261224h-eighth-sweep-browser-sol.md`.

You may write. Fix what is inside this cluster, narrowly, with a test seen red first; report anything wider and do not fix it. Other builders are editing this tree now: touch only files in that commit, leave every other change alone, and do not commit.

Attack each of the six: is the defect really closed on every path, under React StrictMode, across a slug change and an unmount? Could a latch or a "saving" lock be left on for ever? Does awaiting the refresh in useBibliography hold a row in "searching" when that read never lands? Does the error clearing on a slug change hide an error that should show? Which test would pass a wrong fix?
Nothing mounts SourcesMode to prove that the bibliography's error reaches Where it sits. Say whether that wants a test, and add it if it is small.

You can run one vitest file at a time if it needs no database or network. Severity P0 to P3, an ID per finding, evidence for each. End with: ship / ship with fixes / do not ship. Under 900 words.
