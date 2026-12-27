# Independent review: Bibliography's retired Dig deeper

Candidate: `3ae2f451fadeb64063b362f5962f7d5aec9d237b`, reviewed on merged
`c59694ddb74888e8761739cb2ae4b3368f4a04db`. Scope: [plan Part 2](261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md#part-2-bibliographys-old-dig-deeper-is-removed-2a-and-its-table-is-not-dropped).
Independent pass; the earlier review answer was not consulted. Fixes are left uncommitted.

## Findings

- **F1 — P2, fixed: the removed press left its find writer behind.**
  `CitationFindStore.save`, its Postgres upsert and `lookupColumns` no longer had a product caller.
  Only tests exercised them, including tests of overwriting finds that nobody can overwrite now.
  Removed the writer and encoder. Kept the owner-scoped `load`, strict decoder and table. The two
  Postgres readback suites now seed historical columns directly. Decoder tests use independent
  stored-column fixtures; the retired writer's timestamp tests are removed, while the other
  live action-table cases stay.
- **F2 — P3, fixed: transfer was described as preserving investigations.**
  The new schema comment said a transfer "moves them"; Bibliography's doc said a transfer
  "carry[ies] them". `pg-article-transfer.ts` still classes investigations as `reader-state`,
  counts them in the preview and deletes them on transfer, as it did before this commit.
  Corrected both descriptions and the stale schema comment pointing at the removed prose/quote
  caps. No transfer or schema behaviour changed.
- **F3 — P3, fixed: the removal was described as ending all cited-work lookup.**
  Bibliography's doc said "Nothing in the app looks a cited work up any more", although the live
  web-note press still does. Narrowed the claim to the retired quick check. Updated the retained
  tables' comments to describe their retired writers and web influence in the past tense.

No P0 or P1 regression found. No wider code change proposed.

## Audit, in the requested order

1. **Live consumers.** Web notes still use `FIND_TIMEOUT_MS`, `MAX_TOTAL_RESULTS`, the shared
   title identity rules, their own store and their existing SSE client. Upload source guessing
   still calls `findWorkPage` with its own call/job/model. The changes to that function preserve
   its request, deadlines and returned result. Chat's moved context builder preserves the
   reference fallback, three capped citing passages and match eligibility; only the unused
   matched title/quotes were dropped. The real registry/paper-reader wiring is tested in
   `read-cited-work.test.ts`. Glossary/Comments use their separate `dig-deeper.ts` paths.
   All influence consumers now share `influenceOf`: the list's finite 0–1 score or unknown.
   Existing panel tests still cover the bar, threshold, ordering and unknown-score fallback.
   Public DTO construction is unchanged and remains an allowlist.
2. **Stored data.** The investigation table's columns, constraints and migrations are unchanged.
   `article-rows`, rollback export, bundle, transfer classification, admin counts and article
   deletion cascade remain. The owner FK still restricts account deletion until its articles
   are removed; the article FK then cascades. No migration is required. Compared the parent
   and current bodies of `anchorOf`, `lookupContext`, `lookupContextHash`, `hash16` and
   `generationKey`: unchanged, as are the version and context caps. Executed both old and new
   hashes against the same fixture: `b03bec7d87b898ef` for historical Sonnet/Opus and
   `3cf6f84796b8b527` for a distinct override. Added those fixed old hashes to the unit suite,
   so future compatibility checks do not merely regenerate their own expected fingerprint.
3. **Deploy overlap.** The retired POST reaches the dispatcher's JSON 404. The old hook checks
   `res.ok` before opening SSE, catches `readJson`'s error and releases its local busy state.
   Existing investigation state belongs to the old JavaScript and uses optional attachments;
   a refreshed GET omitting one is safe. Added checks for the exact JSON refusal and for a
   legacy attachment reaching today's panel: it renders, ignores the old answer/paper and
   uses the list's own influence.
4. **Deleted tests.** Every deleted test file was compared with its surviving consumers; the
   disposition of the cases is below. Modified tests retain the live find/search/lookup read,
   public payload, influence fallback, chat, shared prompt fencing and layout coverage.
   F1 was the test-only production code found by this comparison.
5. **Comments/docs.** Searched current source, scripts, evals and project docs for the removed
   modules and symbols. The surviving identity helper has an actual eval caller; the old
   ledger names, stored rows, export names and historical descriptions are intentional.
   F2 corrects the false transfer claim.

## Deleted-file case comparison

All names in this table are under `tests/`.

| Deleted file | Cases and surviving coverage |
|---|---|
| `bibliography-find-late-reply.test.tsx` | All six cases exercise removed `applyFound`/POST patching. Live GET ordering remains in the ordered-read and always-mounted-read suites; the web-note client re-reads rather than patches rows. |
| `bibliography-investigate-client.test.tsx` | Drafts, terminal frames, stages, replacement lookup detachment, admission and band/article lifetime all belong to the removed investigation stream. The surviving web-note client and shared SSE suites retain their own lifecycle/terminal cases. |
| `citation-effective-influence.test.ts` | Web precedence/version/provenance cases retire. List fallback, unknown and invalid scores remain in `cited-work-influence`, panel and chat tests. |
| `citation-influence.test.ts` | Numbering pages, identity, request, parsing, quote verification and provider/deadline handling all serve the removed influence call. Shared title identity cases remain in `citation-lookup` and paper tests. |
| `citation-investigate-context.test.ts` | Context/reference cases moved to `cited-work-context`. Article/profile/match/paper-version fingerprints and attachment cases retire with investigation attachment. Match rejection cases remain in the new context suite. |
| `citation-investigate-route.test.ts` | SSE/storage/admission/owner cases retire with the route; its absence is tested. Historical table CHECKs remain declared, with schema drift/export coverage; no writer remains to exercise upserts. |
| `citation-investigate-wiring.test.ts` | Investigation/library composition retires. The shared paper-reader/registry/signal composition is covered by the added `read-cited-work` dependency test; live Dig deeper still has its own tests. |
| `citation-investigate.test.ts` | Request/cache, provenance, guard, allowance, lookup-first, reread, forced search, paper passages and web influence cases all exercise the retired orchestrator. Shared search/paper functionality retains separate suites. |
| `citation-investigation-row.test.ts` | Paper/influence codec roundtrips and clearing-on-upsert retire with the codec. Exports read raw columns; export field coverage tests remain. |
| `citation-investigation-view.test.ts` | Provenance, paragraph splitting, paper-state wording and passage captions retire with the view. Live quick-check wording and rendering remain in panel/hover-card tests. |
| `citation-paper-passages.test.ts` | Parsing, fencing, chunk-bound quote verification and provider/deadline handling retire with the passages call. Paper fetching, identity, selection and tool fencing remain in `paper-evidence` and `read-cited-work`. |
| `investigate-quote-guard.test.ts` | Every case serves the removed stream guard; its allowed-text and quotation-mark policy has no surviving consumer. Shared quote matching retains its own suite. |
| `helpers/paper-read-fixture.ts` | Fixture for the retired paper-passages/guard cases, with no remaining import. |

## Validation

Final focused run: **19 suites, 650 tests passed**, covering the retained search, hash/decoder,
context, influence, paper reader, panel/card, web note, upload source guess, Glossary/Comments
Dig deeper, eval, public DTO, old route and documentation links. The fixed-hash test was also
seen to fail at its literal comparison when an isolated Vite transform changed `/7` to `/8`,
then passed against the unchanged source. That mutation did not edit a repository file.

Typechecking passed for all projects and import loops. The normal `npm run typecheck` hit the
sandbox's `tsx` CLI socket restriction (`listen EPERM`); running the same script with
`node --import tsx scripts/typecheck.ts` completed successfully. Lint passed on all ten changed
TypeScript files. The client build, site-page generation and API build passed in sequence.
`git diff --check` passed. A comparison of the schema to the pre-removal commit found only
comment changes.

The broad `npm test -- --project unit` run was interrupted after it reported unrelated readiness
failures; it is **not a full-suite pass**. An isolated run of `tests/fleet-readiness.test.ts`
reproduced four failures out of 154: `spawnSync mkfifo EPERM` in the FIFO case, and three wrapper
cases with missing `store/runs` directories. That test and its readiness implementation are outside
the reviewed commit and were not edited.

Postgres suites are left to Greg, as requested. The changed Postgres fixtures to run are
`citation-finds-read-back-pg`, `citation-blurbs-read-pg` and `created-at-on-action-tables`;
the existing export-coverage, transfer, account/shelf deletion and schema-drift suites remain
relevant to the retained tables. No migration or database operation was run, no postmortem was
added, and nothing was committed.

**LAND AFTER FIXES** — F1–F3 are applied in the working tree; include them when landing, with
Postgres validation still to run.
