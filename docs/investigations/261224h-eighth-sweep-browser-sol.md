# Eighth sweep: the new browser code, read by GPT Sol

Up: [Investigations](../project/investigations.md). Part of the [eighth sweep](../plans/261224h-eighth-codebase-sweep-umbrella.md). The reader's report as it came back; checked claims are in the plan.

Six findings. No repository files changed by this audit; reproductions were written under `/tmp`. Fixes below are proposals, not implemented.

**BROW-01 — Delete the optimistic web-note attachment.**  
[src/web/useBibliography.ts:716](../../src/web/useBibliography.ts), locate: `w.id === id && w.blurb === undefined`.

Start a web-note search, then let a bibliography rerun change that work’s authors/year while retaining its ID. The old stream attaches its note to the replacement row. A failed confirmation GET leaves it there indefinitely.

**Reproduced:** a scratch extension of `citation-web-note-client.test.tsx` held the stream, replaced the row, failed the confirmation GET, and received the old note where the assertion expected none.

Census: `rg -n 'w\.id === id && w\.blurb === undefined' src` → `src/web/useBibliography.ts:716` — **one attachment**.

**Smallest fix:** delete the optimistic `setBibliography` block; retain the existing `refresh()`. Checked the existing authority: `attachWebNotes`/`shownWebNote` already compare `rowIdentity`, including authors, year and link. This deletes a second, weaker attachment mechanism.

**Who pays:** successful readers wait for the already-requested GET before seeing the note. On GET failure, the existing read error remains their recovery path. **Tier 0; ease 5/5, value 4/5.**

**BROW-02 — A citation-check completion can navigate after its article has gone.**  
[src/web/reader/Reader.tsx:3293](../../src/web/reader/Reader.tsx), locate: `void decided.wait.then((after) => {`.

Let an automatic citation check start, press **Does it say that?** before its `begin` arrives, then navigate to another article. The surviving waiter calls `openThreadInChat → openClaimChat → setThread`, putting the old thread into the current URL.

**Proved from code:** article navigation unmounts Reader; `cite-check.ts` cancels these waiters only on reader identity changes. Nuqs’s retained updater still writes through its global URL queue after unmount, using the current location.

Census: `rg -n 'decided\.wait\.then' src` → `src/web/reader/Reader.tsx:3293` — **one callback**.

**Smallest fix:** guard the continuation with the originating Reader’s lifetime. Checked `find-more-handoff.ts`, which already demonstrates target-bound lifetime checks. This adds a small guard; no extraction or net code deletion is needed.

**Who pays:** somebody leaving and returning must press again to open the result. The background check and its stored answer should continue. **Tier 0; ease 4/5, value 3/5.**

**BROW-03 — New Skim brief editors discard words typed during saving.**  
[src/web/SkimPurpose.tsx:609](../../src/web/SkimPurpose.tsx), locate: `readOnly={dictate.readOnly}`.

In **BriefLine** or **NewBriefBox**, press Plan with text A, hold the save response, then type B. The field remains editable. Success clears the draft and closes or switches the editor, losing B.

**Proved from code:** the successful clears are at lines 350 and 429; closure/switch follows. These two forms arrived after the cutoff. The default purpose form has an older instance, which I am not proposing as a new discovery.

Census:

```text
rg -n '^    picking\.setDraft\(|readOnly=\{dictate.readOnly\}' src/web/SkimPurpose.tsx
350:    picking.setDraft(id, "edit", undefined);
429:    picking.setDraft(origin, "new", undefined);
609:        readOnly={dictate.readOnly}
```

**Two new save paths, one shared field.**

**Smallest fix:** `readOnly={saving || dictate.readOnly}`. The shared field already receives `saving` and uses it for Cancel. No helper is missing; this removes the editable-during-save state, with no net code deletion.

**Who pays:** readers briefly cannot type while saving. Preserving editability instead requires a larger draft-version check. **Tier 0; ease 5/5, value 3/5.**

**BROW-04 — A second claim-check submission releases the first check’s busy state.**  
[src/web/useSourcesClaimChecks.ts:231](../../src/web/useSourcesClaimChecks.ts), locate: `setSending(true)` and `setSending(false)`.

Check and Dig further rely on render-time `busy`. Two activations before React commits send two POSTs. If the second is refused while the first stream remains open, its `finally` clears `sending`.

**Reproduced:** the scratch hook regression returned:

```text
Expected: { posts: 1, sendingWhileFirstUnfinished: true }
Received: { posts: 2, sendingWhileFirstUnfinished: false }
```

Census: `rg -n 'checks\.check\(' src/web` → `ReceptionAndClaimsPanel.tsx:2752,2761` — **two callers of one admission implementation**.

**Smallest fix:** acquire a synchronous ref latch inside `check()` and release it in that invocation’s `finally`. Checked the existing `webNoteLive` guard in `useBibliography` and postmortem 261024c; no generic exclusive-action hook is warranted. Adds a guard, without net deletion.

**Who pays:** overlapping calls from one mounted hook are refused, matching its documented contract. The server already prevents duplicate pending paid checks; duplicate billing was not established. **Tier 0; ease 5/5, value 3/5.**

**BROW-05 — “Where it sits” turns a failed bibliography read into a false absence claim.**  
[src/web/WhereItSitsPanel.tsx:437](../../src/web/WhereItSitsPanel.tsx), locate: `if (before.works === null)`.

When the opening bibliography GET fails, `status === "error"` falls through to **“The works this piece cites have not been listed yet.”** `SourcesMode` strips the available error and retry callback before passing this state onward.

**Reproduced:** a scratch panel test supplied `{status: "error", works: null, listing: false}` and received that exact absence claim.

Census: `rg -n 'before\.works === null|: WHERE_BEFORE_NONE' src/web/WhereItSitsPanel.tsx` → lines **437,442**, the **one renderer**.

**Smallest fix:** pass bibliography’s existing `error`/`retryRead` through `WhereBefore` and render the existing `ReadError` beside any preserved works. Delete the error-to-empty fallback. Checked BibliographyPanel’s sibling handling; the required component and callback already exist.

**Who pays:** readers see an actionable failure instead of an inaccurate empty state; no stored data changes. **Tier 0; ease 5/5, value 3/5.**

**BROW-06 — Claim-history revalidation failures lose both their message and retry.**  
[src/web/ReceptionAndClaimsPanel.tsx:2848](../../src/web/ReceptionAndClaimsPanel.tsx), locate: `checks?.status === "error" && checks.error`.

After history loads successfully, fail a later focus or pending-poll GET. The hook correctly preserves `status === "ready"` and the history while setting `error`. This renderer requires `"error"`, so it hides the failure and Try again.

**Proved from code:** the hook’s catch predicate and this rendering predicate are incompatible after a successful read.

Census: `rg -n 'checks\?\.status === "error" && checks\.error' src` → `ReceptionAndClaimsPanel.tsx:2848` — **one renderer**.

**Smallest fix:** delete the status predicate; show the existing failure/retry block whenever `checks.error` exists. Checked the list’s adjacent `ReadError`, which already treats error independently of status.

**Who pays:** readers see a transient error over preserved history; successful rereads already clear it. **Tier 0; ease 5/5, value 2/5.**

Read: the assigned browser files’ runtime and lifecycle paths, their principal hooks, relevant Reader changes, shared-client guidance, prior rejection sections, and pertinent postmortems. Dictation and Skim received full hook/controller reads. Older ProseHoverCard rendering sections, older pure row-formatting helpers, some transitive hooks and some named postmortems received lighter coverage or were skipped. All stated exclusions were respected; no browser session or production requests.

Existing Where-it-sits and web-note client tests passed **27 tests**. Three scratch regressions exposed BROW-01, BROW-04 and BROW-05.

The overall approach looks sound: ordered reads, forced-rerun holds, completion landing, visitor capability boundaries, dictation session fencing and Skim’s route-specific ownership already provide the right mechanisms. These findings need local repairs and one useful deletion, not another framework.