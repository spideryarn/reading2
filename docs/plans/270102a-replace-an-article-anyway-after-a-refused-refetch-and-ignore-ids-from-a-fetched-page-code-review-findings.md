# Code review of b4f45862c against bf5b8a1fa

2027-01-02. Line numbers refer to the candidate. I read the code and ran the Stage 3 probes before consulting the plan.

## Findings before edits

- **F1 · P1 · src/blocks.ts:2085 and src/pipeline.ts:3705 · open, in scope.** The ordinary shared-ID return precedes the comparison. Start with paragraphs A and B, refuse C, then read A and D from the same manifest. A carries and the job accepts D without checking the agreed reading. The same happens if the baseline changes to A and C before the queued replacement starts. A changed title also drops the agreement altogether. Require the exact pair and title on every replacement, even with overlap. Keep the ordinary partial carry rule for ordinary jobs.
- **F2 · P1 · src/blocks.ts:1272 · open, in scope.** Splitting `<p>Text <template><span id=spya-abcdef name=spya-abcdef>t</span></template></p>` left both attributes in the serialized document and block. The template is inert, but the stated removal invariant fails. Walk template fragments as in src/reserved.ts:174. The corresponding SVG `g` lost its ID correctly.
- **F3 · P1 · src/web/useStepJob.ts:736 · open, in scope.** A panel that watched an older refusal always takes its watched ID, even when the list includes a later successful fetch. A panel opened after that success uses the latest fetch instead. Apply the same ordering to watched offers, including a newer refusal, and keep the ordinary failure rules.
- **F4 · P1 · src/blocks.ts:831 · open, wider.** `<p>Text</p><p><br></p>` re-minted one ID on stamped replay and the freshness check returned false. The same happened with an SVG-only figure. This is the existing matcher limitation explicitly left out in settled plan F5. The old HTML-reuse shortcut masked it on stamped replay. The ordinary text, linked paragraphs, nested lists, image with a source and populated table probes all passed both checks. A separate change would need a stable structural key for textless blocks, preserving the distinct-diagram rule in tests/empty-blocks-keep-their-ids.test.ts:289.
- **F5 · P1 · bf5b8a1fa src/store/pg-jobs.ts:189 and src/pipeline.ts:3074 · open, wider.** The old mapper explicitly builds a Job without either new field. It keeps the forced steps, so a replacement read by that worker goes through the normal network fetch. The old public projection therefore also lacks the private fields. The two nullable columns allow old code to read the table, but the old worker cannot honor the new job. Drain old workers before enabling replacement and drain replacements before rollback, or gate claims by worker capability. New code needs the migration first because src/store/pg-jobs.ts:1140 selects all mapped columns.
- **F6 · P2 · src/pipeline.ts:3091 · open, wider.** The cast from object gives no runtime shape check. The only writer takes the manifest from the store, whose reconstruction includes storage keys, parts and page count (src/store/artifacts-pg.ts:375). No request path supplies this object. A shared manifest type and validation at the persistence boundary would make incompatible future rows fail closed.
- **F7 · P2 · src/blocks.ts:1386 · open, in scope.** The comment still says stamped IDs never enter the anchor map. Update it to describe the self-target check.

## Other checks

The owner lookup and lock recheck use the owner and undismissed row. Work keys include the refusal ID. Retry copies the forced steps without the replacement. The replacement uses the stored manifest and calls the normal page pricing path. The claim transitions retain the row and draft across hand-backs. Successful publication and dismissal run in the same transaction. The new refusal can itself carry a fresh offer.

The job routes project through publicJob, including advance and mode preparation. MCP strips the preview on list and detail. The job log omits step details and the new error sends fixed prose to Sentry. Feedback uses a small state projection. The admin queries inspected do not select the new fields. The import trigger copies steps, not the new columns. The pre-existing extract detail still carries the title into steps and thus import records. The opening is separate. React renders the preview as text. The preview helper strips bidi controls and limits code points.

The private Postgres run was blocked by EPERM on local port 54362 and Docker discovery. Database findings here are from reading the code.

## Disposition

- **F1 fixed** in src/blocks.ts:2110 and src/pipeline.ts:3707. The replacement comparison now applies even with overlap. A changed title stays a replacement mismatch. A mismatch with overlap gets a retryable explanation, without an offer to orphan all comments. A mismatch with zero overlap still takes the fresh refusal path. The unit tests first showed that a changed baseline, changed reading and changed title all succeeded.
- **F2 fixed** in src/blocks.ts:1291. The nested-template test first showed both forged attributes in the serialized output.
- **F3 fixed** in src/web/useStepJob.ts:736. The watched-tab test first showed the stale button after a later success.
- **F4 fixed for stamped replay** in src/blocks.ts:1166. Running the base splitter and the candidate on the same fixtures confirmed the regression. Both originally failed freshness on unstamped textless markup, but only the candidate failed on stamped input. The replay test first failed on both the break and the SVG. A fully labelled sequence now recovers otherwise unkeyed blocks only if all other IDs align with the baseline and the unkeyed markup matches exactly after removing the stored root ID. The labels' values never supply an ID. The existing unchanged, unstamped SVG test initially caught a wider change to ordinary extraction. Restricting the fallback to fully labelled documents kept that test and the reordered-diagram test green. The wider matcher limitation remains as settled in the plan.
- **F5 open, P1.** I ran the base mapper against a replacement-shaped row with an ordinary URL and forced fetch. It returned the forced fetch and URL with no replacement. The base fetch step then calls fetchByAddress unconditionally for this non-upload shape. This is a mixed-version compatibility failure, independent of whether the page subsequently changes. The smallest operational fix is to keep old workers from claiming these rows. I left deployment and queue compatibility changes outside this review.
- **F6 open, P2.** No malformed manifest was demonstrated.
- **F7 fixed** in src/blocks.ts:1408.

## Verification

Six regression tests failed before their respective fixes and passed afterwards. The final unit runs passed 1,060 tests across 17 files, including page IDs, Metadata, MCP, block identity, notes, route contracts and messages. Typechecking passed with `node --import tsx scripts/typecheck.ts`. Biome lint exited successfully with advisory diagnostics. `git diff --check HEAD` passed.

The private Postgres setup blocked `replace-anyway`, `jobs`, `blocks-baseline` and `job-failure` before any tests ran. The sandbox also denied the tsx IPC socket for `stop-details` and the npm wrappers. The suite selector hit EPERM while spawning Git, so I ran the relevant unit suites directly. The verdict rests on F5, independently of these test limitations.

do not ship
