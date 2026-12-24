# Eighth codebase sweep: the umbrella plan

**Status: built and reviewed, 2026-12-24, in one landing. [§ What landed](#what-landed) says what, and
[§ Tier 3](#tier-3-named-not-started) what is left.**

A whole-tree sweep, the way [improve-the-codebase.md](../reusable/improve-the-codebase.md) says,
eleven weeks and 1,701 commits after the [sixth](261006j-sixth-codebase-sweep-umbrella.md) and
[seventh](261006m-seventh-codebase-sweep-depth-umbrella.md).

What it is for, in Greg's words (2026-10-27, relayed by the Overseer, `qi-3y24sb9z`):

> at some point, maybe in a few hours or whenever you've finished all this other stuff we've been
> talking about, run @docs/reusable/improve-the-codebase.md

The Overseer added a question from the night of 2026-12-23: tests with stale hand-written doubles
failed on `dev`, and their authors had not thought to run them. *What would have told them which
suites to run?*

## The short version

- **Twelve live defects, all small**, in code written since October. They have one shape: a
  safeguard one sibling has and the next does not. None loses stored data. The worst for a reader:
  words typed into a Skim brief while it saves are lost, and a slow answer for one article can put
  its chat into the address of the next.
- **The Overseer's question has a cheap answer.** A static reading of the imports takes one second
  over 4,188 files and names every suite that was missed that night. `vitest related` ran 100 seconds
  and had not started a test. Cluster D1.
- **Two slow spots in import are product code, not tests.** On RFC 9110, 11 of 27 seconds go on one
  check for hidden text. Cluster P1.
- **About 2,300 lines can be deleted**, nearly all one closed record in the tests. Cluster T1.
- **Unlanded work was found in an abandoned worktree**: the second half of the Sources rename. It
  must not be swept away. For Greg, question 1.

## Scope line

- **Read properly:** the server and browser code new since `4e0d0ff24`, by GPT Sol, one zone each
  (reports below); the 92 postmortems since 2026-10-08, the leftovers of sweeps six and seven, and
  the schema's added lines, by Opus; test doubles, slow tests and the extraction path, by the
  orchestrator, with measurements; the import path, by Opus.
- **Tools:** typecheck clean; import cycles none; biome 125 errors, 193 warnings; knip 13 unused
  files, all dated spikes under `scripts/spikes/`; jscpd 1.33% duplicated lines.
- **Excluded:** `tools/fleet`, `tools/overseer`, `scripts/gjd-remote`
  ([261223a](261223a-pull-the-overseer-fleet-dashboard-and-gjd-remote-into-their-own-repo.md) moves
  them); Marginalia and Quiz (session `fbz9qkzq` is in them); the readiness loop and its timeout
  (`fix-readiness-slow`); names covered by `q-gfxrj3` and `q-vs5rct`.
- **Not read:** `evals/`; most prompt wording; code older than 2026-10-08 except where a finding led
  there; enum values nothing produces.
- **What the method cannot see:** races between two servers, deployed frequency, anything visual.
  No browser pass, no paid call, no production read.

## Evidence states

**R** reproduced by running it, **C** proved from the code, **H** hypothesis. Full reader reports:
[server](../investigations/261224h-eighth-sweep-server-sol.md),
[browser](../investigations/261224h-eighth-sweep-browser-sol.md),
[history and leftovers](../investigations/261224h-eighth-sweep-history-opus.md).

## The clusters

Built in two waves in one worktree: **S1, B1 and D1+D2** first, then **O1, P1, T1 and J1**, because S1
shares `pg.ts` with O1 and `pipeline.ts` with T1. Ease and value are 1–5.

| # | Cluster | Tier | Ease | Value | Risk |
|---|---|---|---:|---:|---|
| **S1** | Server: six missing safeguards | 0 | 4 | 4 | low |
| **B1** | Browser: six state defects | 0 | 4 | 4 | low |
| **O1** | A write waiting behind an ownership transfer re-checks the owner | 0 | 3 | 3 | med |
| **D1** | `npm run test:which`: the suites a change touches | 1 | 4 | 4 | low |
| **D2** | One typed dictation double | 1 | 4 | 3 | low |
| **P1** | Import: two slow spots | 1 | 3 | 4 | med |
| **T1** | Deletions and false comments | 1 | 5 | 3 | low |
| **J1** | Europe PMC papers and declared dates | 0 | 5 | 4 | low |

### S1 — server safeguards

- **SP1 (R).** `src/author-page.ts` builds a JSDOM with the default console, so a page with a broken
  stylesheet prints its text to the server log. `src/read-article.ts` passes a silent one. Seven
  constructors parse a whole page this way: `author-page`, `blocks`, `chat-tools`, `link-previews`,
  `paper-text` (twice), `source-guess-run`. All seven, since the rule is one rule (never log article
  prose); one shared silent-console helper only if nothing exists.
- **SP2 (R).** `src/citation-blurbs.ts` § `answerObject` refuses a `length` finish and accepts
  `content_filter`, `tool_calls` and none at all. Require `stop`, as `citation-web-note.ts` does.
  **Stored notes are not invalidated.**
- **SP3 (R).** A comment in `sources-digest.ts` says "unlike Situate" and gives no reason. Situate checks findings against the article's publication year and leaves the year out
  of its fingerprint. `src/sources-digest.ts` has the fix. The hash must stay byte-identical when
  the metadata has no year, and **adding it must not mark every stored dossier out of date**: if
  that cannot be done simply, stop and report. A false "out of date" on every dossier is worse than
  the defect.
- **SP4 (R).** Situate stores success when every proposed finding was rejected. Fail when the model
  proposed some and none survived; an honestly empty answer stays a success.
- **SP5 (R).** Situate's wait for citing works hears no cancel and has no clock. Share the digest's
  `citersWithin`.
- **SP6 (R).** The citation-notes step guesses "forced" by comparing stamps, so a forced re-run over
  a partial result reuses the old rows. Pass the job step's own `force`.

### B1 — browser state

- **BROW-01 (R).** `useBibliography.ts` attaches a finished web note by work id alone, so it can land
  on a different work. Delete the block; the refresh after it is the authority.
- **BROW-02 (C).** `Reader.tsx` § `checkCitedWork`: a wait that ends after the reader has left puts
  the old chat into the new article's address.
- **BROW-03 (C).** `SkimPurpose.tsx`: the box stays editable while saving, and success clears it.
- **BROW-04 (R).** `useSourcesClaimChecks.ts`: two presses in one tick send two checks, and the
  second's refusal clears the first's busy state.
- **BROW-05 (R).** `WhereItSitsPanel.tsx` says the works "have not been listed yet" when reading them
  failed. Show the failure and *Try again*.
- **BROW-06 (C).** `ReceptionAndClaimsPanel.tsx` hides a failed re-read of the claim checks.

### O1 — the owner, under the lock

`src/store/pg.ts` § `lockArticleRow` locks by article id. Its callers look up ownership *before* the
transaction, so a write waiting behind a transfer lands the old owner's words on the new owner's
article (**C**; the same shape as
[261027b](../postmortems/261027b-authorisation-by-a-parent-lookup-expires-before-a-child-row-read-or-write.md),
which fixed one store). Twelve call sites: ten in `pg-chat.ts`, one each in `pg-searches.ts` and
`pg-referee-criteria.ts`. Make the owner a required argument, so the compiler lists the callers, and
answer as an article that is not theirs. This is the locked half of `qi-3recafqm`; reads and
unlocked writes stay queued.

### D1 — which suites a change touches

`npm run test:which` prints, for the files changed against `origin/dev` or for files named, three
lists: suites that import, mock or name the file; suites within two imports of it; and guards that
read its folder as text. `-- --run` runs all three. Code review removed the builder's exclusion of
the third list: that list includes known affected guards, including one of the night's misses.
Measured on the night's misses:

| Commit | Missed suite | Found as |
|---|---|---|
| `9e031cb45` | `rewrite-hold` | mocks the changed file |
| `e3ccfd3ea` | three chat suites | two imports away |
| `e3ccfd3ea` | `reading-comfort` | reads the folder as text |

Why not the simpler things: `vitest related` is too slow and cannot see a guard that reads text;
`vitest list --changed` was measured in October at 1,051 of 1,866 files
([261008h](261008h-deploy-reruns-only-the-tests-that-failed-and-ready-deploys-the-first-commit-carrying-its-notes.md)).
The distance limit is what keeps the list short, and it is a **choice of what to run first, not a
proof**: the printed text says so. Pointed to from `worktrees.md` § The workflow and `testing.md`.

### D2 — one typed dictation double

Of 1,162 `vi.mock` calls, 691 replace the module by hand and almost none is typed against it. The one that
bit is `useDictationField`: 30 hand-written copies, several without `submit`, `unsent` or
`doubleStop`. One helper, typed as returning `UseDictationField`, turns the next new member into a
compile error in one place, and typecheck is the gate everybody runs. Convert the copies that are
plain stand-ins; leave the ones that act out a scenario; leave Marginalia's and Quiz's.

Not proposed: the same for all 691. `supabase` (159) and `useJobs` (46) are the next candidates, and
neither has a recorded failure.

### P1 — import speed

- `src/maths-import.ts` § `isLinkTarget` rebuilds the set of every link target in the page for every
  formula: 4.5 of 14.7 s on Wikipedia's Transformer page, 1.1 of 7.4 s on an ar5iv paper (**R**).
- `src/front-matter-authors.ts` § `elementsHiddenByStyleRules` asks for the computed style of every
  candidate: 11.1 of 27.3 s on RFC 9110 (**R**).

Output must be byte-identical over the 43 pages of the extraction corpus; anything else is not
built. The corpus is also most of the slowest test (`extract-protect`, 273 s in the last deploy).

### T1 — deletions and false comments

- `STORE_MIGRATION` in `tests/store-migration-registry.ts`, about 2,190 lines: a closed record of a
  finished migration, checked only for its own tidiness. `STORE_CONVERSIONS`, the lane map and the
  owner audit stay.
- The 501 branch and `FEEDBACK_NOT_AVAILABLE`; `writeRawFiles` in `src/fetch.ts`; the
  `schema === undefined` checks in `src/vercel-health.ts`; `--depth-0`; a false comment in
  `search.css`.
- `useBilling.ts` § `checkedSummary` accepts a plan kind it does not know (**C**; no server sends one).

### J1 — Europe PMC papers and declared dates

Found after the plan's review, by the [import read](../investigations/261224h-eighth-sweep-import-opus.md),
which ran 27 live open-access papers through the reader. So these fixes get their only cross-family
check at code review.

- **IMP-1 (R, 27 of 27).** With no description in the page we write from the paper, the stored blurb
  is the author list. Write one from the abstract.
- **IMP-2 (R, 7 of 27).** Registry numbers are glued to affiliations: *https://ror.org/01jmxt844Department
  of Anatomy*. Drop them; also stop a group's members running into the group's name.
- **IMP-3 (R, 6 and 4 of 27).** A table's footnotes run together, and a DOI runs into the PubMed id
  after it.
- **IMP-4 (R; frequency H).** A page that declares the year 1, or a day that has not come, is
  believed, and that blocks better sources. Refuse both.
- **IMP-6 (C).** Two misplaced doc comments in `extract.ts`, two old names in `ai-call.ts`, and a year
  written for nobody.

**Not built: IMP-5 (R, synthetic).** Three thousand nested `<div>`s hold the server for 27 seconds,
nearly all of it inside Readability. The Europe PMC reader refuses past a depth of 512. Measure how
deep stored pages go before refusing anything.

## What the review changed

[GPT Sol, read-only](261224h-eighth-codebase-sweep-umbrella-review-sol.md): **ready with fixes**.
All taken. These win over the clusters' text above; the review also names, for every item, the test
that would pass a wrong fix.

- **SP3.** Leave `sourceHash` alone. New dossiers record an optional `checkedYear`, compared only when
  present, so no stored dossier becomes out of date. `Situate.year` is the planner's and will not do.
  Every place that judges freshness hears of it: the queue, Metadata, the GET, and the projections in
  `pg.ts`.
- **SP5.** `citersWithin` moves into `situate.ts`; the other direction is an import cycle.
- **SP6.** Pass `stillForced(step)` (`src/jobs.ts`), not the raw flag: a force already spent must
  stay spent.
- **BROW-02.** Guard both ends of the wait, `open` and `start`.
- **BROW-03.** *Retry transcription* can also change the draft while it saves. Block both.
- **BROW-04.** Hold the latch until a broken stream has been reconciled, and release only one's own.
- **BROW-06.** The message also sits inside a form that a stale or failed list hides. Move it out.
- **O1.** The premise holds: the transfer locks the row until it commits, and `pg-skim-briefs.ts`
  § `lockOwnedArticle` is the pattern. All twelve callers answer the existing 404. The test needs two
  real transactions.
- **P1, maths.** A set computed once **changes output**: replacing a formula can remove a link to a
  later one. The count of links has to follow the replacements.
- **P1, hidden text.** Keep the computed style as the judge; add a fast path only where it is provably
  the same, and compare the opening records as well as the final page.
- **D1.** Must cover staged, untracked, deleted and renamed files, and the changed tests themselves.
- **D2.** Each call gets fresh state, and an idle `submit` runs `onDone`.
- **T1.** `fb-store` leaves `CODE_KINDS` too; `--depth-0` is also named in `SearchPanel.tsx`;
  `writeRawFiles` goes with its test and three comments; a missing plan is refused as well as an
  unknown one.

## What landed

All seven clusters, each built by Opus, reviewed by GPT Sol, and Sol's fixes read and tested here.

| | What changed | What review found |
|---|---|---|
| **S1** | The six safeguards. SP6 was worse than written: a forced re-run over a partial result could ask for nothing. | [Nothing](261224h-s1-code-review-sol.md) |
| **B1** | The six browser fixes. | [Two](261224h-b1-code-review-sol.md): one of our fixes held a search open while a re-read stalled; leaving an article and coming back let an abandoned check write |
| **D1, D2** | `npm run test:which`; one typed dictation double for 22 suites. | [Six](261224h-d-code-review-sol.md): above all, `--run` left out the list that held one of the night's misses |
| **T1** | About 2,770 lines gone. The health endpoint's schema-error 503 had no test that could fail; it has one. | [Two stale comments](261224h-t1-code-review-sol.md) |
| **J1** | Blurbs from the abstract, clean affiliations, separate footnotes, dates checked. | [Six](261224h-j1-code-review-sol.md): translated abstracts and some table notes were dropped; [a second look](261224h-p1-code-review-sol.md) found three more, small |
| **P1** | A page's links are counted once: the Transformer page imports in 8.6 s rather than 18.7, an ar5iv paper in 4.9 rather than 6.2, on a busy box. The hidden-text half was built and taken out: 5 of 28 s on RFC 9110 alone, by a trick that leaned on jsdom's internals. | [Nothing wrong](261224h-p1-code-review-sol.md); it advised taking the trick out |
| **Found on the way** | A page with an `@page :first` print rule had every later rule in that style sheet ignored when we looked for hidden text. Fixed; of the 43 corpus pages, one element on RFC 9110 changes. | |
| **O1** | Thirteen locked writes ask for the owner in the lock itself, in one shared function; twelve do it with one query fewer. | [Two](261224h-o1-code-review-sol.md): the thirteenth, and a read after a failed write that no longer held the lock |

**Papers already on a shelf keep what they have.** Stage 1 stores the converted page, so J1's fixes
reach new imports and refreshed ones. Refreshing the stored ones would change readers' articles and is
not proposed.

**Postmortems:** one new class,
[a command guessed from the state it was given in](../postmortems/261224k-a-command-guessed-from-the-state-it-was-given-in.md);
the other bugs are dated lines on the classes they belong to.

**One review finding not taken:** J1-R10, a quarter of a second on a hostile 2 MB paper. Nesting is
already refused past 512, and the fix was harder to read than the loop it replaced.

**For the next sweep.** The read of the newest import path came last and found a defect on every paper
it opened, so point one reader at whatever format or source arrived most recently. And the code
reviews found faults in four of seven clusters whose own tests were green.

## Tier 3: named, not started

- **Ownership in every child read and unlocked write**: the rest of `qi-3recafqm`.
- **IMP-5:** a page of thousands of nested `<div>`s holds the server for 27 seconds, inside Readability.
- **J1-R7:** a paper's endnotes lose a custom mark such as †, because they become a numbered list.
- **B1-W1:** a claim check whose answer never arrives, and a Skim save that never returns, keep their
  buttons busy until the page is reloaded.
- **`extract-protect` still takes about four minutes.** Its two readings of the corpus run one after the
  other because the switch between them is module state; two processes would roughly halve it. And
  `structure-step-slices` (253 s in the last deploy) was not looked into beyond its fixtures.
- **`db:reown` cannot move an owner with linked rows.** Four composite foreign keys, none
  deferrable, so no table order works. Decide first whether the script is still wanted.

## For Greg

1. **Finish the Sources rename?** Its last step is written and stranded; it drops three production
   columns. *Recommend:* yes, regenerated against today's schema.
2. **Should typecheck also refuse import cycles?** Six seconds more on each run; cycles have turned
   `dev` red once since October. *Recommend:* yes.

Dig deeper's leftover server half, and two retired words that still bias dictation, are already
with him in `q-vs5rct`.

## Considered and rejected

- Typing every hand-written double, or a guard that compares each with its module: 691 sites, and
  the guard would be one more suite nobody runs. Typecheck is the gate people do run.
- Making `test:which` a gate, or giving it to the deploy: October's measurement stands.
- Deleting the 13 unused spikes: each is the evidence behind an investigation.
- A generic exclusive-action hook, or a shared response reader for model answers: both readers
  looked, and each defect is one missing line beside a sibling that has it.
- One console policy enforced by lint: seven sites, one commit.

## One level up

**The approach is sound**, and both Sol readers said so of their zones unprompted. What eleven weeks
added is neighbours: Situate, Sources digest, claim checks and citation notes were each grown from
the one before. The copy carries what is written down and drops what is not. The sixth and seventh
sweeps said the same, so it will be true next time. The cheap habit is to read the newest sibling's
last three fixes before copying it.
