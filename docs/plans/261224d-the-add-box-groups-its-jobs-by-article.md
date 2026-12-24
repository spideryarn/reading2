# The add box groups its jobs by article, one line each, under the article's title

Report `spya-cxn87p` (#749), Greg, admin, 2026-11-24 10:19 UTC, from the homepage:

> In the homepage, when it lists all the work being done, firstly, I think perhaps maybe there's a
> default collapsed view that just shows a summary of this. And secondly, can you include something
> like the URL or the article title or something better than that weird identifier? Because otherwise
> it's hard to tell which article is being worked on. And if we're doing a bunch of things for the
> same article, maybe we could group them together.

Status: **built**. GPT Sol's plan review: ready, no P0 or P1, four P2s, all taken: the shut row has its
own clock (F1); archived titles only when loaded (F2); the slow and late-Stop sentences show under a
shut row (F3); an upload's file name stays at group level (F4). It also offered a simpler version
that leaves the cards untouched inside the group. Not taken: the title and address would then be
repeated on every one of twelve cards, which is half of what was reported.

## What he was looking at

[261224a](261224a-failed-jobs-on-the-shelf-what-each-was-and-three-fixes.md) read production: twelve
jobs for one article between 09:25 and 10:19, all of which ended well. An import queues one job per
main mode, so one article is a dozen cards. Each card's heading is `job.title ?? job.slug`
(`JobCard`, [`AddArticle.tsx`](../../src/web/AddArticle.tsx)). `title` is written only by the step
that extracts one, so a mode job on an article already there never has it and shows the slug: the
"weird identifier".

## What changes

```
 before                                      after
 working-with-ai-spya-k3m9qt        Stop     > Working with AI
   (spinner) Writing the glossary              Writing the glossary · 14s · 10 waiting · 1 failed
 working-with-ai-spya-k3m9qt        Stop     > example.org/another-essay
   o Finding the quotes                        Fetching the page · 2s
 … ten more cards
```

One stage, all in the browser. No schema, route or prompt change.

1. **A pure module, `src/web/job-groups.ts`.**
   - `articleName(job, shelfTitle?)`: the shelf's title, else `job.title`, else the address without
     its scheme, else the upload's file name, else the slug. Blank strings count as absent.
   - `groupJobs(jobs, titles)`: groups by `slug`, in the order the server's list first reaches each
     one. The name is the shelf's, else the first title any of the group's jobs has, else the
     address or file name of any of them.
   - `summarise(jobs, now)`: from `displayJob`, so there is still one account of a job's state.
     The running step's label and how long; how many others are running; how many wait; `Stopping…`;
     how many failed (interrupted included), in the danger colour; how many stopped; `Done` only when nothing else is
     left to say. No "3 of 12": finished jobs leave after eight seconds, so the total is not known.
2. **`JobList` draws one shut row per article**: a chevron button with the name and the summary.
   Open, it shows the address once and then the same `JobCard`s. The same for one job or twelve,
   and for this sitting's list and the earlier one.
3. **`JobCard` takes `inGroup`**: the time stands where the title was and the address line goes,
   since the group has said both. The add page and *Still being added* do not pass it, and use
   `articleName`, so they stop showing the slug while there is an address.
4. **`Library` passes the titles** it already holds as a map: the live shelf's, and the archive's if
   that has been loaded. An archived article otherwise falls back to its address, file name or slug.
5. The chevron over the older list said "12 earlier imports", which most of those are not. It
   becomes `Earlier work on 3 articles`, keeping `· 2 failed`.

**What a shut row must not hide.** The failure count, in red, as the earlier list has done since
2026-08-27. The slow-step and late-Stop sentences and `DRIVER_STALLED` (the tab cannot move the job) are drawn under the shut row; when open,
the cards say them. `KEEP_A_TAB_OPEN` stays under the list, once.

**The open state** is kept per slug in `AddArticle`, so a poll that briefly empties a group between
two jobs does not shut it.

## Passed over

- One summary line for the whole box ("Working on 2 articles"), opening to the groups. It is one
  more click and does not say which article, which is his second point.
- Writing the title onto each mode job when it is queued. It changes the server for a name the shelf
  already has, and leaves every existing job unnamed.
- Opening a group by itself when one of its jobs fails. It would throw twelve cards back at him.
- Dismiss or Stop for a whole group: not asked for.

## Done when

Tests for the module and the drawn box, red first; the job-card suites and typecheck green; seen in
a browser at desktop and 390px, light and dark; GPT Sol on the plan and the code; the ingest-queue
doc and the note.

## What happened

GPT Sol's code review of 2d59a3bc7 had no findings. The browser check, with invented jobs, had two,
both at 390px and both fixed: in a group a failed card's three buttons left the time 21px, so it
printed over Retry (the header now wraps, buttons together); and a long address in an error scrolled
the page sideways (older than this change). Also added after the review: the shelf's title takes its
voice ([fonts.md](../project/fonts.md)). Sol looked at those three and had no findings.

Left alone: the *Earlier work* toggle is 28px high, as every small control on the shelf is. An
article can be in both lists, when some of its work ended before the tab was opened.
