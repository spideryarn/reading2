# Fetch a changed page again, from Metadata and the command bar

*Status as of 2026-12-29: built and reviewed; not deployed.*

Report #755, `spya-reusv7`, Greg (admin), 2026-12-28:

> https://www.spideryarn.com/read/constitution
>
> It looks like this has changed since the version of the article I created. I'm trying to figure out
> what to do with that. Should, I guess I want a way to kind of reload it. Maybe it would create a
> backup and then create a new version. Or to be honest, I'm less fussed about the version, so I would
> just like the new version to be the one I see in Spideryarn.

## What is there already

- **The shelf does this.** *Re-fetch and rebuild* on each card sends `POST /api/jobs { slug, force:
  ["fetch"] }` ([library.md](../project/library.md#what-you-can-do-to-a-card)). He did not find it.
  Nothing inside the article offers it.
- **The command bar misleads.** *reload article* and *refresh article* go to *Start this article
  again*, which re-reads **our stored copy** ([260928a](260928a-reset-and-regenerate-article.md),
  assumption 2). On a page that has changed it brings back the old text. It is also behind the
  experimental switch.

## Measured on his article (2026-12-28, production read inside `begin read only`; nothing written)

`/read/constitution` has a web address, `https://www.anthropic.com/constitution`, and was last
fetched on 2026-08-25. It has 17 published revisions, 0 comments, and is **public**. Its current
revision has **no stored source** (`raw_source_kind` null: older than our keeping one). The free
stages (fetch, extract, blocks) were run in memory over today's page with his 360 blocks as baseline:

| | |
|---|---|
| words, then and now | 22,518 → 16,417 (a December 2026 rewrite) |
| today's page, words our extractor keeps | 16,417 of 17,303; missing are the preface, the acknowledgements and site furniture |
| old paragraph ids that survive | **6 of 360** |
| `runBlocks` | accepted |

So the shelf button should work for him, up to the paid Structure stage, which was not run. **It was
close**: `assertIdsCarried` (src/blocks.ts) refuses a run in which *no* id survives, with no
exemption, so a page rewritten from end to end cannot be fetched again at all.

## The design

**One new row, first in Metadata › AI processing › the card, for every reader**: *Fetch from the web
again*, drawn only when the article has a web address (`webSource(meta)`). One sentence says what
it does and names the site. Pressing opens a short inline confirm, as *Start again* below it has,
because the press can detach comments and cannot be undone on screen. It says:

- **Kept**: comments, highlights, bookmarks, notes, chat, reading time, title, shelf and sharing
  settings.
- **Changed**: the text becomes what the page says today. A rewritten paragraph is a new one, so a
  comment on the old one moves to the end of Comments as "no longer in this version". What the modes
  made from the old text stays until each is run again in the rows below. If shared, visitors get the
  new version too.
- If the page cannot be fetched, the article stays as it is.

No mention of a backup or of going back: the previous revision does stay in the database (a publish
moves a pointer and nothing deletes a published revision), but no screen can show it.

After it finishes: *"Fetched again. Reload the page to read the new version."* and a Reload button.

**The request is the shelf's own**, so no server change. It goes through `useStepJob(slug, "fetch",
…)` with one new `StepRun` field, `wholeImport: true`, which leaves `steps` out of the body so the
server's `DEFAULT_INGEST_STEPS` applies, as the shelf's request does. The hook brings progress, Stop,
Retry, the starting gap and cross-tab watching. `writesStep(job, "fetch")` stops matching a *reset*
job, which lists `fetch` and normally skips it, so *Start again* does not light this row up.

**The previous Retry could rebuild the wrong article** (Sol, F1), and this button would have
inherited it. Fixed at the root, in `slugForRetry`, so the shelf's Retry is fixed too.

**The command bar**: a new row, *Fetch this article again*, opens that section, for the owner of an
article with a web address, with no experimental switch. It takes *reload article* and *refresh
article* from *Start this article again*, and adds *refetch*, *re-fetch*, *new version*, *latest
version*, *update article*. *Start again* keeps *re-import*, *reset* and *start over* (Greg's words on
2026-10-29, for the stored copy). Its description says "our stored copy".

## Passed over

- **Only telling him about the shelf button.** Cheapest, but two reports (#738, this one) looked for
  this from inside the article, and the bar's aliases would go on sending people the wrong way.
- **Noticing by itself that the page changed.** He noticed; it needs a polling or a visit-time fetch.
- **Version history or a way back.** He said he is less fussed.
- **Making the modes again after it.** *Start again*'s tick box does that over the stored copy; the
  modes carry their own out-of-date banners. After a fetch, *Start again* does the rest.

## Defences: written up, not touched

*Both built on 2027-01-02, after Greg's answer: [270102a](270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page.md).*

1. **A page can ship an id in our own format and be believed**
   ([block-ids.md](../project/block-ids.md#an-id-in-our-format-that-a-page-shipped-is-not-ours)).
   Re-fetch has been on the shelf since August, so the gap is already reachable; this makes a re-fetch
   easier to find, so somewhat more common, and changes nothing in how ids are read. Only the
   article's owner's own anchors on that article are at stake. Today's constitution page ships no such
   id. Likely fix: strip `spya-` ids from a *fetched* page in stage 2, since carry-over matches on
   text and does not need them.
2. **`assertIdsCarried` refuses a page rewritten from end to end.** The article is left as it was; the
   reader sees a general failure. A press that says "the page has changed, take the new one" may be
   the exemption its comment asks somebody to add on purpose. Greg's call.

## GPT Sol's plan review (gpt-6.2-sol): build with changes

`gpt-5.6-sol`, named in the brief, is refused on the ChatGPT account, so this ran as `--model sol`.

- **F1** (Retry can rebuild another article with the same address): right, and true of every job on
  an article, not only this one. Fixed in `slugForRetry` rather than, as suggested, in this button.
- **F2** (Retry says it skips finished stages; the Structure row can retry the same job): the words
  are fixed for any forced fetch (`StepFailure.startsOver`), and this row's Retry asks first. The
  Structure row's Retry of the same failed job still does not ask: it repeats what the reader already
  agreed to, on an article the failure left as it was.
- **F3, F4, F6** (the confirm promised too much): reworded. **F5**: `steps` is optional on `run`.

## Stage 1 (the only one)

- [x] Tests red first: the row's presence and absence, the exact body posted, the confirm, the job is
      driven, a reset does not light it up, the reload line; the bar's words and gating.
- [x] `StepRun.wholeImport`, `writesStep`; `src/web/RefetchArticle.tsx`; the row in `RerunSection`;
      `REFETCH_SECTION_ROW`; regenerate the command-pick catalogue.
- [x] Docs: library.md, ingest-queue.md, block-ids.md; the Adding an article help page.
- [ ] Browser check (Sonnet), Sol code review, push, note.

## GPT Sol's code review (gpt-6.2-sol): land with the fixes made

Its findings are in the `-code-review-findings.md` beside this. It fixed them and all were kept: the
row no longer answers for a first import, an upload or a bare fetch; a confirm no longer comes back
over a later job; the confirm's and the help page's words about comments; and the row is first even
with the experimental switch on. Its sandbox could not reach Postgres, so those suites were run here.

Not fixed, and older than this: if the article's address changes between a failed job and its Retry,
the lookup by the old address can still land on another article.
