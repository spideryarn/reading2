The clusters are reasonable. No P0 finding, but several contracts need tightening before construction. I opened the proposed sites and their callers. I changed no repository files.

- **SP1 — P2. Correct.** The seven constructors lack silent consoles. The existing pattern is [sourceDom](../../src/read-article.ts), currently private; no exported shared constructor already solves this. Passing an unattached `VirtualConsole` is sufficient. Preserve each URL option and lazy loading. **False-green test:** ordinary malformed CSS may produce no private text; exercise the malformed `@import` diagnostic at every constructor.

- **SP2 — P2. Correct.** [answerObject](../../src/citation-blurbs.ts) serves both writer and checker; the checker also serves web notes. Require `stop`, retaining `length → cut-off`. `readWebNote` already demonstrates this. **False-green:** testing only the writer, or only `length`, misses abnormal checker responses. Preserve stored-note validity as planned.

- **SP3 — P1. Specify compatibility before building.** A simple alternative is to leave `sourceHash` unchanged and record optional `checkedYear: number | null` on new dossiers. Compare it only when present. Existing dossiers remain current; newly generated ones detect year changes, including absent→present. Historical corrections cannot be reconstructed. Do **not** reuse `Situate.year`: [generation stores the planner’s year](../../src/situate.ts), not the validator’s. Update queue stamping, Metadata freshness, GET freshness, and the `situate` publication-date projections in [pg.ts](../../src/store/pg.ts). Testing generation alone misses those projections.

- **SP4 — P2. Correct.** Add the rejection at [the production caller](../../src/situate.ts), preserving the pure validator for evaluations. Existing siblings distinguish empty input from validation-empty output. **False-green:** testing only honestly empty answers, or changing the validator globally. Cover all-rejected, mixed-validity and genuinely empty responses.

- **SP5 — P2. Correct; choose the dependency direction.** [citersWithin](../../src/sources-digest.ts) already solves timeout, rejection and cancellation. Move it and its timeout into `situate.ts`, which Digest already imports. Importing Digest from Situate creates a cycle. **False-green:** testing only a successful lookup; cover cancellation while pending, timeout, rejection and listener cleanup.

- **SP6 — P1. Pass effective force.** [jobs.ts](../../src/jobs.ts) already defines `stillForced`; use that when constructing `StepContext`, rather than propagating raw historical `JobStep.force`. Keep `generateCitationBlurbs`’ existing force behavior. **False-green:** testing a current artefact only misses partial/stale forced reruns and force already spent during a resumed job.

- **BROW-01 — P2. Correct deletion.** Remove [the optimistic attachment](../../src/web/useBibliography.ts); authoritative attachment already validates row identity. **False-green:** a successful confirmation GET overwrites the mistake. Hold the stream, replace authors/year under the same ID, then fail that GET.

- **BROW-02 — P2. Correct.** Guard **both** `open` and `start` continuations in [checkCitedWork](../../src/web/reader/Reader.tsx) against the originating Reader’s lifetime. Target-bound handoffs provide precedent. **False-green:** covering only an already-created thread misses the late `start` branch.

- **BROW-03 — P1. `readOnly` is insufficient.** The shared textarea change covers BriefLine, NewBriefBox and the older default-purpose path. However, [Retry transcription](../../src/web/SkimPurpose.tsx) remains callable through `DictationStrip` while saving and can programmatically change the draft. Block that action during saving too. **False-green:** asserting `textarea.readOnly` without exercising a retained recording’s Retry.

- **BROW-04 — P2. Correct local latch.** [check](../../src/web/useSourcesClaimChecks.ts) needs synchronous admission, like Bibliography’s existing guard. Hold it through broken-stream reconciliation, not merely through POST/stream reading. Release only the invocation’s own token; handle slug changes. **False-green:** sequential clicks after rerender miss same-tick duplication and an older completion releasing newer work.

- **BROW-05 — P2. Correct.** Carry existing `error`/`retryRead` through [SourcesMode](../../src/web/modes/sources/SourcesMode.tsx). Render `ReadError` independently of whether works exist. **False-green:** testing only initial failure misses failed rereads over preserved works.

- **BROW-06 — P1. Move the error as well.** Removing the status predicate fixes ordinary revalidation, but [the error block](../../src/web/ReceptionAndClaimsPanel.tsx) remains inside `picking`, which disappears for a stale list; absent/failed lists hide it too. Place history failure/retry outside that form and its list-availability conditions. **False-green:** testing only a current, successfully loaded claim list.

- **O1 — P2. The locking premise holds.** [transferArticle](../../src/store/pg-article-transfer.ts) takes `FOR UPDATE` before cleanup and owner replacement, retaining it through commit. Under `READ_COMMITTED`, an owner predicate in the locking SELECT is rechecked after waiting. Existing `pg-skim-briefs.ts::lockOwnedArticle` demonstrates the solution.

  All twelve callers must stop before any child read/write and throw the existing article-not-found **404**: chat `begin`, `appendSpoken`, `finish`, `retry`, `edit`, `deleteFrom`, `rename`, `setGist`, `remove`, `markHintOpened`; searches `begin`; referee-criteria `begin`. Even boolean-returning methods should preserve their existing unauthorized-article contract, rather than return `false`, empty lists or message-level refusals. **False-green:** checking ownership before acquiring the lock again. Require a real two-transaction transfer/wait test during implementation.

- **P1-MATH — P1. Frozen targets change output.** A local probe confirmed that replacing one KaTeX wrapper removes its fallback link to a later formula; today both formulas convert. A cached target set protects the second unnecessarily. [fragmentTargets](../../src/maths-import.ts) already exists. Smallest preserving cache: target reference counts updated when successful replacements remove links. Cover duplicate links, encoded fragments and document order; static-link fixtures pass the wrong implementation.

- **P1-HIDDEN — P1. Keep computed-style semantics.** [The existing candidate filter](../../src/front-matter-authors.ts) already narrows work. Selector membership cannot replace its cascade check. Cover print/screen and conditional media, later visible overrides, specificity, inline declarations, `!important`, inheritance and ancestor stamping. Local probes confirmed visible overrides survive and inherited-hidden descendants are stamped. A single `.hidden {display:none}` fixture proves little. Use a provably safe fast path with computed-style fallback; compare intermediate opening records/stamps as well as final corpus output.

- **D1 — P2. Worth keeping, narrowly.** An advisory selector addresses the recorded misses. Reuse [the import parser](../../tests/helpers/import-graph.ts), adding mock/name edges explicitly; runtime imports alone omit mocks. Avoid a general interpreter for filesystem guards: show heuristic candidates honestly. Include changed tests themselves, untracked files, deleted/renamed paths and staged changes. Replaying only the two known commits could pass while these common cases select nothing.

- **D2 — P2. Worth keeping.** A small typed factory is justified across these copies. Preserve scenario-specific behavior, especially idle `submit → onDone`. The claim “none is typed” is false: [chat-live-dictation](../../tests/chat-live-dictation.test.tsx) already is. Fresh nested state per instance matters; typechecking alone accepts a shared mutable fake or inert submit.

- **T1-REGISTRY — P2. Delete.** Only its own tidiness tests read `STORE_MIGRATION`; remove those and obsolete types/comments. Keep conversions, lanes and owner audit: Vitest still consumes the registry module.

- **T1-FEEDBACK — P2. Delete.** Also remove `fb-store` from [CODE_KINDS](../../src/messages.ts); the orphan-code guard reads it.

- **T1-RAW — P2. Delete with its live caller:** [stage2c-raw-bytes.test.ts](../../tests/stage2c-raw-bytes.test.ts). Update `fetch.ts`, `pipeline.ts` and fetching-doc comments.

- **T1-HEALTH — P2. Delete both undefined guards.** `cachedSchemaCheck` returns `SchemaCheck`; preserve schema-error→503 handling.

- **T1-CSS — P2. Delete `--depth-0`.** No runtime reader found. Correct both `search.css` and `SearchPanel.tsx` references.

- **T1-BILLING — P2. Correct.** No plan validator already exists. Reject absent/unknown kinds in `checkedSummary`, preserving the previous summary and existing read-error path. Test missing/null plans too.

- **COLLISION-01 — P1. File sets are not disjoint.** S1/O1 share `src/store/pg.ts`; S1/T1 share `src/pipeline.ts`. D2 may share B1 regression suites. T1 also overlaps the stranded Sources work’s registry edits. Assign owners and sequence these files; shared documentation and umbrella updates need one writer.

ready with fixes