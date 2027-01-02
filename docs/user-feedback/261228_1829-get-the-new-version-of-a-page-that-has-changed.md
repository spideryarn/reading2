---
reports: spya-reusv7
ending: shipped
comment: You can do it in Metadata › AI processing, on the shelf card, or with "reload article" in the command bar. After the next deploy, if the page has been completely rewritten, you can see what came back and press Replace it anyway.
---
# Get the new version of a page that has changed

Report #755, `spya-reusv7`, Greg (admin, `feedback-reporter.ts` exit 0), a suggestion, 2026-12-28
18:29 UTC. No addenda when re-read before acting and before this note. Queue item `qi-wc7qaqwk`,
session `fbreusv7-fetch-changed-page-again`.

> https://www.spideryarn.com/read/constitution
>
> It looks like this has changed since the version of the article I created. I'm trying to figure out
> what to do with that. Should, I guess I want a way to kind of reload it. Maybe it would create a
> backup and then create a new version. Or to be honest, I'm less fussed about the version, so I
> would just like the new version to be the one I see in Spideryarn.

**Ending: Shipped**, on `dev`, not deployed.

**The shelf card could already do it** (*Re-fetch and rebuild*), but nothing inside the article said
so, and *reload article* in the command bar led to *Start again*, which re-reads our stored copy and
so brings the old text back. Now Metadata's *AI processing* starts with *Fetch from the web again*,
which asks first, and *Fetch this article again* in the command bar opens it. A Retry that could have
rebuilt a different article from the same address, the shelf's included, is fixed too. The
reasoning is in
[261228d](../plans/261228d-fetch-a-changed-page-again-from-metadata-and-the-command-bar.md).

**On this article.** It has a web address (`https://www.anthropic.com/constitution`), and the page
fetched and went through the free stages in a trial on 2026-12-28 that saved nothing. The paid
Structure stage was not tried, and nothing was run on his production article. What he should expect:

- It is close to a new text: 360 blocks become 336, and 6 keep their ids. He has no comments on it,
  so none can lose their place.
- The article is public, so its visitors get the new text too.
- Structure is rebuilt. The other modes made from the old text mostly say they describe an older
  version, until he runs them again.

**No version history**, as he said he was less fussed. Published revisions are kept in the database,
but no screen shows or restores one, so the confirm says he can't switch back.

**Two safety checks are his to decide**, asked in q-ecprm5 and not touched: a page rewritten so
completely that no paragraph matches is refused, and a page that ships ids in our own format is
believed.
