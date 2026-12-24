# Eighth sweep: the new server code, read by GPT Sol

Up: [Investigations](../project/investigations.md). Part of the [eighth sweep](../plans/261224h-eighth-codebase-sweep-umbrella.md). The reader's report as it came back; checked claims are in the plan.

Six findings. All were reproduced with synthetic inputs; no production occurrence was established. No repo files changed by me. Ease/value are 1–5, with 5 highest.

1. **SP1 — A new HTML reader reintroduces page text in server logs.**  
   **Tier 0 · Ease 5 · Value 4**  
   Location: `src/author-page.ts:116`, `"new JSDOM(html).window.document"`.

   An author’s page containing `<style>@import "http://[PRIVATE-TEXT";</style>` makes JSDOM print that text through `console.error`, bypassing application redaction. Reproduction captured one leaking line from `pageText`; `readArticle` emitted none for the same HTML.

   **Census:** this grep found **7 default-console, whole-page HTML constructors**:
   ```sh
   rg -n '^\s*(const|let) .*new JSDOM\((html\)|html, \{ url \}|doc\.text|new TextDecoder.*\)\.window)' src
   ```
   Matches: `author-page:116`, `blocks:1399`, `chat-tools:1561`, `link-previews:296`, `paper-text:461,530`, `source-guess-run:205`. Only `author-page` is newly nominated: blame dates its introduction to `2bea294f4`, October 24; the six older siblings are census context.

   **Smallest fix:** pass an unattached `VirtualConsole`, as `read-article.ts:549` and `saved-from.ts` already do. This deletes implicit stderr forwarding; no new abstraction is needed. **Who might be hurt:** developers lose dependency CSS diagnostics from this reader.

2. **SP2 — Citation-note validation accepts answers that did not finish normally.**  
   **Tier 0 · Ease 5 · Value 4**  
   Location: `src/citation-blurbs.ts:394`, `"choice.finish === \"length\""`.

   `answerObject` rejects `length`, but otherwise accepts parseable content without requiring `stop`. Reproduction passed the same positive verdict with `content_filter`, `tool_calls`, and a null finish reason: `readCheckAnswer` returned `supported` for all three.

   **Census:**  
   `rg -n 'answerObject\(' src/citation-blurbs.ts` → **1 definition, 2 consumers**: writer and checker.  
   `rg -n 'readCheckAnswer\(' src/citation-blurbs.ts src/citation-web-note.ts` → **1 definition, 2 production callers**, so the gap also reaches web-note checks.

   **Smallest fix:** retain the special `length` result, then require `stop`. The web-note writer (`citation-web-note.ts:458`) and Matter already enforce this; no response framework is necessary. Delete the permissive fall-through. Follow the existing validation-version policy when deciding whether old notes remain showable. **Who might be hurt:** readers whose previously accepted abnormal answers now require another call; invalidating stored notes also costs regeneration.

3. **SP3 — Situate’s freshness ignores the publication year its validator uses.**  
   **Tier 0 · Ease 4 · Value 4**  
   Location: `src/situate.ts:272`, `"situate-input/1"`.

   Changing only `publishedYear` from 2000 to 2020 leaves `inputFingerprint` identical, although `pieceFacts` changes the year used to reject earlier sources for `since` findings. A metadata correction can therefore leave findings marked current that today’s checks would reject.

   **Evidence:** reproduced equal hashes with different effective years; followed generation, queue freshness, metadata freshness and GET staleness through their callers.

   **Census:** `rg -n 'situate-input/1' src` → **1 hash definition**. Its production consumers share that omission.

   **Smallest fix:** hash the effective year and supply its metadata at both Postgres freshness reads. Sources Digest already does this through `pieceFacts(...).year` and `sourcesDigestMetaFingerprintOf`; commit `6f7135008` contains that sibling fix. Reuse that metadata projection rather than inventing another definition of year. No module deletion; this removes false-current results. **Who might be hurt:** existing dossiers become stale and may incur a reader-requested rerun.

4. **SP4 — Situate stores success after rejecting every proposed finding.**  
   **Tier 0 · Ease 5 · Value 4**  
   Location: `src/situate.ts:1814`, `"const findings = checkFindings"`.

   A nonempty answer whose findings all name nonexistent blocks passes the array check, loses every finding, and returns `outcome: "read"` with the unchecked overview intact. A stubbed end-to-end run returned:
   ```text
   outcome=read; written=1; kept=0; unknownBlock=1
   overview="The literature supports this claim."
   ```

   **Census:** `rg -n 'checkFindings\(' src scripts evals` → **3 matches**: definition, **1 production caller**, 1 evaluation caller.

   **Smallest fix:** at the production caller, fail when the original array was nonempty but validation keeps nothing. Preserve a genuinely empty model answer. Sources Claims and first-pass Explanations already distinguish these cases; Digest also rejects a result emptied by validation. Delete the invalid-success path, keeping the pure validator useful for evaluations. **Who might be hurt:** readers now receive a retryable failure instead of an apparently completed dossier.

5. **SP5 — Situate misses the digest’s cancellation fix around citing works.**  
   **Tier 0 · Ease 4 · Value 3**  
   Location: `src/situate.ts:1648`, `"deps.citers(identity)"`.

   Situate waits in `Promise.all` for a citer lookup that receives no signal. Cancelling the job cannot reach the subsequent abort check until that lookup settles. Reproduction held the citer promise pending, aborted, and observed the run still waiting; releasing the promise finally allowed cancellation.

   **Census:**  
   `rg -n 'deps.citers\(identity\)|citersWithin\(' src/situate.ts src/sources-digest.ts` → **1 unbounded call**, **1 bounded wrapper definition**, **1 bounded digest caller**.

   **Smallest fix:** share the existing `citersWithin` behavior from a dependency-safe home. Its clock and abort listener already solve this, including cleanup; the digest has a cancellation regression test. Delete Situate’s direct wait and avoid adding another wrapper copy. **Who might be hurt:** a sufficiently slow optional lookup is omitted after its deadline; cancellation appropriately stops waiting.

6. **SP6 — “Force” is guessed from freshness, so it disappears on partial results.**  
   **Tier 0 · Ease 3 · Value 4**  
   Location: `src/pipeline.ts:6859`, `"const forced ="`.

   The step infers force only when the previous artefact already matches today’s expected stamp. After one row succeeds and another is transient, the artefact carries `:partial`; an explicit forced rerun is indistinguishable from an ordinary repair and reuses the successful row. A wrong existing note cannot reliably be rewritten while another row keeps failing.

   **Evidence:** reproduced through `citationBlurbsStep`: previous entries `[a]`, partial result; rerun looked up only `b`. The queue’s forced path is proved from code: it bypasses skipping but invokes the same step without passing the force flag.

   **Census:** `rg -n 'const forced =|force: forced' src/pipeline.ts` → **1 inference and 1 use**.

   **Smallest fix:** pass the existing `JobStep.force` value through the run context. `generateCitationBlurbs` already implements explicit force correctly, and its test verifies it. Delete the stamp-comparison inference; retain reuse for unforced repairs. **Who might be hurt:** explicitly forced partial runs purchase all rows again—the documented behavior.

I read the named modules’ execution and validation paths, their route families, relevant pipeline/store integration, tests, history, rejection sections and available named postmortems. No `261101*` postmortem files were present. I skipped the excluded zones, exhaustive review of Matter/Reception heuristics and prompt wording, database execution, live providers and browser work.

The two permitted test files passed individually: **28 citation-blurbs tests and 80 Situate tests**. Synthetic reproductions expose cases those tests miss.

The overall design looks sound. Owner-scoped reads, explicit transient outcomes, metered calls, gift-send replay fencing, notes conflict stamps and transfer reader-state classification are strong. These findings call for carrying existing safeguards to missed callers and deleting one inference, rather than rearchitecture.