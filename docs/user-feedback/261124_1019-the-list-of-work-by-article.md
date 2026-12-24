---
reports: spya-cxn87p
ending: shipped
comment: The list of work is now one shut row per article: its title (or its address until it has one), what is running, waiting or failed, and the individual jobs behind a chevron.
---
# The list of work, by article

`spya-cxn87p` (#749, suggestion), from Greg (admin; `feedback-reporter.ts` exit 0 on the production
row). Filed 2026-11-24 10:19 UTC from the homepage. Addenda: none.

> In the homepage, when it lists all the work being done, firstly, I think perhaps maybe there's a
> default collapsed view that just shows a summary of this. And secondly, can you include something
> like the URL or the article title or something better than that weird identifier? Because otherwise
> it's hard to tell which article is being worked on. And if we're doing a bunch of things for the
> same article, maybe we could group them together.

All three. The identifier was the article's slug: only an import's job learns the title, and the
dozen jobs queued after it do not have one, so the row takes the shelf's. A shut row still shows a
failure count in red, and says when a tab has stalled. Older work is folded the same way, as
"Earlier work on n articles".

The slug still shows in one case: an article that is on neither the loaded shelf nor its loaded
archive, whose jobs carry no title, address or file name.

Plan: [261224d](../plans/261224d-the-add-box-groups-its-jobs-by-article.md). The failures in the same
list were `spya-bnembp`: [261124_1020](261124_1020-what-are-all-these-failures.md).
