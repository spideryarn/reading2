# Code review of 4ed39b215 against its parent

## Findings before edits

No P0 found.

- **P1 F1** [useStepJob.ts:411](../../src/web/useStepJob.ts#L411) matches every job listing fetch except reset. A first import can already be visible while its job runs. An ordinary import can skip fetch and an upload reads local bytes. A forced fetch alone can also finish without rebuilding the article. The row can report “Fetched again” or offer Retry for unrelated work. Match the forced web rebuild, including the shelf request, and test both progress and completion.
- **P1 F2** [RefetchArticle.tsx:48](../../src/web/RefetchArticle.tsx#L48) hides a pending confirmation while another tab runs a job. It reappears when the job ends. A pending Retry can then target a different failure. A completion arriving between polls can leave the question open throughout. Invalidate the question when the job or failure changes, including a direct completion. Clear the earlier success when another run starts. Restore focus on Cancel.
- **P1 F3** [RefetchArticle.tsx:114](../../src/web/RefetchArticle.tsx#L114) and [Adding an article](../../src/web/help/pages/adding-articles.md) line 50 promise a particular outcome for every rewritten or unchanged paragraph. The matcher can preserve a changed paragraph’s ID, and a paragraph can disappear during extraction. The drawer sorts by surviving IDs. Explain the effect of losing the link. Limit the help to web imports and correct the unconditional Retry advice at line 64.
- **P2 F4** [metadata-refetch-section.test.tsx:199](../../tests/metadata-refetch-section.test.tsx#L199) answers Retry with a reset and only checks that a tooltip lacks a word. The fixture also includes labels in the default import. Use a real-shaped forced retry and check its outcome. The URL test proves preference on real rows, while the callback test only proves forwarding.
- **P3 F5** [ingest-queue.md](../project/ingest-queue.md) line 1302 puts the new row below Start again. [library.md](../project/library.md) line 210 lists bare refresh, while the alias is “refresh article”.

## Checks and boundaries

The preference only breaks ties among matching final URLs from the current reader’s published revisions. The asked URL and saved source fallbacks, ordinary paste and library lookup retain their order. A retry without a matching published address still reserves its name. The command needs both a shelf row and a web original. Enter opens AI processing. Reset keeps its stored-copy aliases.

The owner’s title override, comments, notes, chat, reading time and sharing settings belong to the article. Extraction can change the imported title. Publication moves the revision pointer, so visitors see the replacement on their next read. A failed fetch leaves the published revision in place. There is no reader control for switching back. Some mode results can go stale, disappear or update automatically.

The shared Structure Retry can repeat the whole failed job without reopening this row’s confirmation. The plan explicitly accepts this. The zero-overlap refusal and page-supplied IDs are separate decisions for Greg.

## Changes and verification

- **F1** The row now watches a forced web fetch with extraction, blocks and Structure. It excludes uploads, resets and first imports with a provisional outline. The initial request still omits steps. Retry uses the job endpoint and repeats the forced stages.
- **F2** A new job or completion retires the question. Starting another run clears the old success. Cancel returns focus to the button. The tests exercise double clicks on both confirmations, direct completion, failure and cancellation.
- **F3** The confirmation and help now describe links that can be lost, imported titles, stale results and the effect on visitors. Regenerated the help corpus.
- **F4** Corrected the job fixtures and checked the exact Retry tooltip, the job ID and the successful retry. The tests drive Metadata and the real queue client with HTTP responses supplied by the test. They do not establish that the server publishes the new revision or that a reload shows it.
- **F5** The experimental reset was first in [Metadata.tsx:1862](../../src/web/Metadata.tsx#L1862). Moved the fetch row first as specified in the plan, tested the order and corrected the docs and command comments.

The regression tests failed before the fixes. Across 20 unit suites, 940 tests passed and 22 were skipped. One documentation link check failed on line anchors in this review. After correcting those links, all 31 tests in the documentation and refetch suites passed. The sandbox denied the tsx IPC socket for `npm run typecheck`. The same script passed with `node --import tsx scripts/typecheck.ts`, including coverage and import cycles.

The sandbox denied local Postgres on port 54362. The jobs, find-article, one-article-for-one-address, owner-jobs and retry-is-only-for-a-failed-job suites could not start. No browser or live fetch was run.

**Wider case** — the preferred slug only wins when its published final URL still matches. If another publication changes that URL before Retry, the old address can resolve to a different article. The lookup already had this fallback. The general retry policy for that case is outside this stage.

VERDICT: land with the fixes made
