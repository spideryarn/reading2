---
id: q-ecprm5
report: spya-reusv7
status: answered
acted: spya-karu69
asked: 2026-12-29
title: Two safety checks around fetching a changed page again: leave them or change them?
refs: qi-wc7qaqwk · docs/plans/261228d-fetch-a-changed-page-again-from-metadata-and-the-command-bar.md · docs/project/block-ids.md
---
You can now fetch a changed page again from inside an article. Two of our safety checks affect that, and I do not change a safety check without your yes. Answer like "1A 2A".

1. If a page has been rewritten so completely that not one paragraph matches the old version, the fetch is refused with an error and you keep the old text. Should you be able to say "replace it anyway"?
  A. Leave it. Such a page is rare. When it happens, you add it again as a new article and archive the old one. Your comments stay on the old one.
  B. Add a "replace it anyway" step, shown only after that refusal. All your comments on the article would lose their places and move to the end of Comments. It is more to build, and it opens a hole in the check that stops a broken fetch from replacing a good article.
  Recommendation: A, until it happens to somebody.

2. Each paragraph has a hidden label, and your comments are attached to that label. If a fetched page contains a label in our format, we believe it. So a site could, on purpose, move your comments on its article to the wrong paragraph. Should we ignore labels that come from a fetched page?
  A. Yes, ignore them. We match paragraphs by their words anyway, so an ordinary page loses nothing. It is a small change.
  B. Leave it. The harm is limited to your own comments on that one article, and I know of no page that does it.
  Recommendation: A.

Details

On 28 December you said the Claude constitution page had changed since you added it, and you wanted the new version to be the one you see. The shelf card could already do that, with "Re-fetch and rebuild". Now the article's own Metadata page can too, and so can the command bar.

1: the check asks whether at least one paragraph kept its label. It exists because a paywall, an error page or a bug in our code could otherwise replace a good article and leave every comment on it without a place. Your constitution page passes, but not by much: in a trial that saved nothing, 6 of its 360 paragraphs matched today's page. So a complete rewrite is possible, though that page was already close to one.

2: this gap has been written down since August. It matters a little more now, because fetching a page again is easier to find. Today's constitution page contains no such labels. Before building A I would check that nothing relies on reading labels from a page we fetched, for example a page exported from Spideryarn.

Greg, 2027-01-01 (`spya-karu69`):

> 1B
>
> 2 use your judgment

Both go ahead in one job (qi-rjxz9z73), after Saturday 2 January 18:00 UTC. For 2, the Overseer's judgement is A: ignore labels that come from a fetched page, after checking that nothing relies on reading them.

Built on 2027-01-02, both, on `dev` and waiting for the next deploy: [the plan](../../plans/270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page.md).
