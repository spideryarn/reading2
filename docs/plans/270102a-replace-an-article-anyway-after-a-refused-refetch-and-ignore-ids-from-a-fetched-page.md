# Replace an article anyway after a refused re-fetch, and ignore our ids in a fetched page

*Status as of 2027-01-02: built, on `dev`, waiting for a deploy.*

Greg's reply `spya-karu69` to [q-ecprm5](../user-feedback/questions/q-ecprm5.md), 2027-01-01, from an
admin (read from production with `feedback-questions.ts --answers`):

> 1B
>
> 2 use your judgment

Queue item `qi-rjxz9z73`. The report behind it is `spya-reusv7`
([261228d](261228d-fetch-a-changed-page-again-from-metadata-and-the-command-bar.md)). Both changes are
to defences ([block-ids.md](../project/block-ids.md)). His yes covers these two and no more.

## 1. "Replace it anyway"

**Today.** `assertIdsCarried` (src/blocks.ts) refuses a run in which no paragraph keeps its id. The
reader sees a general failure and a Retry. A page rewritten from end to end can never be fetched again.

**What is built.**

1. **The refusal says what it was.** `jobs.refused`, a new nullable column, written only when the
   refused job really fetched and extracted again in that job (both forced and done), is not a reset or
   an upload, and produced some text. Two halves: `shown` (the new title, both word counts, an opening
   of at most 400 characters, all plain text) and `copy`, which `publicJob` removes: the manifest
   naming the fetched bytes, a hash of the article's text they were compared with, and a hash of the
   new text.
2. **The offer** is in Metadata › AI processing › *Fetch from the web again*, only under that failure.
   It shows the title, length and opening, says it may be a paywall or an error page, and says every
   comment loses its place and moves to the end of Comments. A stranger's words: React text inside a
   labelled quotation, never HTML or a link, never logged, and taken out of MCP answers.
3. **The press** is `POST /api/jobs/:id/replace`, naming the refused job and nothing else. The server
   reads that job as its owner's (404 otherwise, 409 if it holds no refusal) and queues a job with
   `jobs.replacing: { jobId, copy }` copied from the row. The insert re-checks the refused job under
   the article lock, so a dismissed or already used one cannot be used again.
4. **The new job does not fetch.** Its `fetch` step prices the recorded page count exactly as a
   re-fetch does, then returns the recorded manifest.
5. **The check still runs.** It lets the run through only if the article is still the text the reader
   was asked about (`hashBlocks`, words and ids) and the new title and text are the ones shown. A PDF's
   front matter and a page's title can be read differently twice. Otherwise it refuses, with a fresh
   offer of what it found this time.

**Why it is not a standing flag.** It names one job's bytes, one reading of them and one version of the
article. `retryJob` does not copy it, so a Retry fetches and checks as usual. `parseJobRequest` does
not accept it, so neither `POST /api/jobs`, the shelf, the CLI nor MCP can ask. It survives a lease
hand-back of the same job, which is one press continuing. `assertSomethingWasProduced` still applies.
Nothing is deleted. It is in the work key and `sameWork`, and `retireMadeGoodIn` also retires the
refused job it names, or its red card would outlive the replacement.

**Columns, not the steps JSON** (Sol F6): the `jobs_record_import` trigger copies `steps` into
`import_records`, which is kept for good, and a stranger's page has no business there. The migration
adds two nullable columns and nothing else.

**Passed over.** *Fetch again, and accept only text with the same hash*: fewer parts, but a page that
changes on each load could never be accepted, a PDF's front matter is not read identically twice, and
a flaky site could fail the second time. *A `force`-like flag on `POST /api/jobs`*: reachable from
everywhere, and approves text nobody has seen. *Keeping the failed draft*: drafts are swept after six
hours, and retries were deliberately cut loose from them (`forceForRetry`).

## 2. Ignore our ids in a fetched page

**Does anything rely on reading them?** Checked:

| source | relies on them? |
|---|---|
| a page from the web, the Chrome extension, an uploaded file | no: a first import mints, a re-fetch matches by words |
| a Spideryarn export uploaded again | no: it is a new article, and ids are per article. Its in-page links do name them, so they are followed like any author's |
| *Start again*, over the stored page | no: it reads the page as fetched |
| stage 3 re-run over stored stage-2 HTML | **five production articles** from the filesystem days carry our ids there. Read-only trial, 2027-01-02: with the ids removed, matching by words gives all 554 paragraphs the same id in the same place, none minted |
| PDFs | only `spya-note-…` ids, which we write and which are not block ids |

So no source needs an exception, and the rule goes in stage 3, not stage 2. Stage 2 writes HTML that
stage 3 parses again, and a page can be built so that an id appears only on the second parse.

**What is built**, in `splitIntoBlocks`: an id in our format found in the document is treated as the
author's own anchor name. It is recorded, links to it are pointed at the block it was on, and then
it is removed from every element, including ones that are not blocks (a stray `<span>` with a real
paragraph's id would catch links meant for the paragraph). Every id comes from `carryOverIds` or is
minted. `stats.reused` goes, since it can only be zero.

**Left alone:** pages that copy a paragraph's *words* still get its id. That is the contract.

## Stage 1 (the only one)

- [x] Red first. Blocks: a forged id takes nothing, on a block, on a span, as `<a name>`; in-page
      links still work; a stored document with our ids keeps them through the baseline. Guard: the
      matching acceptance passes, a different baseline refuses, an empty run refuses.
- [x] Red first, against Postgres through the real claim: refusal records what it saw; `replace`
      publishes those bytes without fetching; comments and the old revision survive; another owner
      gets 404; an unrefused job 409; Retry, reset and upload never offer or accept; a baseline that
      moved refuses, a changed reading refuses; the wire never carries `copy`.
- [x] Red first, the row: offered only after this refusal, hostile text stays text, posts once.
- [x] Build; block-ids.md, security-map.md, ingest-queue.md, library.md, the help page, q-ecprm5,
      the `spya-reusv7` note.
- [x] Browser check (Sonnet), Sol code review, push.

## Plan review (GPT Sol, 2027-01-02: do not build as written)

[The review](270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page-plan-review-sol.md).

| | settled |
|---|---|
| F1 PDF pricing skipped | taken: the recorded page count is priced as any re-fetch is |
| F2 preview of other bytes | taken: `fetch` and `extract` must have run in this job |
| F3 same bytes read differently | taken: title and text are hashed and compared |
| F4 a stale tab over a later edit | taken: the baseline is `hashBlocks`, not the ids |
| F5 an empty block with markup inside re-mints on the freshness replay | **not taken.** True of any page's `<p><br></p>` today. Only a stored document with our ids in it gets worse, there are five, and the trial over all five minted nothing |
| F6 preview copied to `import_records` and MCP | taken: own columns, and stripped from MCP |
| F7 re-check under the lock | taken |

## Code review (GPT Sol, round one: do not ship, on F5)

[Findings](270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page-code-review-findings.md) · [verdict](270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page-code-review-sol.md).

| | settled |
|---|---|
| F1 an agreed replacement went unchecked if one paragraph happened to carry | fixed by Sol |
| F2 forged ids inside a `<template>` | fixed by Sol |
| F3 a tab that watched the refusal kept the offer after a later success | fixed by Sol. Beside it: *Keep the old text* now dismisses every refusal of the article, or the one before came back |
| F4 a stamped document with textless blocks re-mints on replay | Sol's fix taken out: a second matching path for old documents, when the trial over all five in production minted nothing (plan review F5) |
| F5 a server from before this change would claim a replacement job and not know it | left. It sees an ordinary re-fetch and runs one, with every check on: at worst a second refusal, in the minutes around a deploy or after a rollback. It can never install text unchecked |
| F6 the stored manifest is cast, not validated | left: we wrote it, from the store's own type |

**Round two** ([verdict](270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page-code-review-2-sol.md)):
F1 to F3 confirmed, and no harm found in F4 or F5 as left. One new finding, F8 (P1): a success retired
only the refusal it answered, so after two refusals the earlier card stayed on the shelf. Fixed: any
re-fetch that goes in retires every refusal of that article (`retireMadeGoodIn`), with its own
[re-check](270102a-replace-an-article-anyway-after-a-refused-refetch-and-ignore-ids-from-a-fetched-page-code-review-3-sol.md).
