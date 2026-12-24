Second and last look at docs/plans/261224d-the-add-box-groups-its-jobs-by-article.md: only what changed since your clean review of 2d59a3bc7.
Read-only. Run `git diff 2d59a3bc7 -- src/web/AddArticle.tsx src/web/job-groups.ts src/web/Library.tsx tests/job-groups.test.tsx` (uncommitted).

1. A shelf title on a group row takes its voice (docs/project/fonts.md; articleTitleVoice); any other name is the app's.
2. JobCard's header wraps, its buttons in one container: a browser check at 390px found the time printed over Retry in a failed card inside a group.
3. A step's error breaks anywhere: a long address in one scrolled the page sideways at 390px.

JobCard is also drawn ungrouped on the add page and StillBeingAdded: does the header still behave there, with a
long title and at narrow widths? Also check the note docs/user-feedback/261124_1019-the-list-of-work-by-article.md
says only what is true. Findings: ID, P0-P3 (P0 data/security/charging; P1 user-visible wrong; P2 design; P3 prose),
the failing input, smallest change. End with: ready or not ready.
