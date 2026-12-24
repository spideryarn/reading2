# Correcting an id must carry its submission mark

Up: [postmortems.md](../project/postmortems.md)

Code review of [261224b](../plans/261224b-first-open-guide-modes-as-buttons-and-a-tour.md)
found a submitted guide could be recovered as empty after its server id changed and its stored row
later disappeared. Reproduced in tests on 2026-12-24; no production-reader occurrence was established.

## The class: identity migration leaves a safety mark on the abandoned id

`ChatDrafts.moveThread` carried the words, origin and guide identity to the corrected id, but its
irreversible `spent` submission mark stayed under the old id. The new `unsentGuide()` trusted that
mark, so a first send folded into an existing server guide could become "unsent" again. If another
tab then deleted the stored guide, arrival began an empty one rather than respecting its submitted
history. Normal same-id submissions were guarded correctly.

Commit `e3ccfd3ea` introduced the new accessor and empty-guide recovery that exposed the omission;
`1d3b6e2d5` introduced the earlier guide-identity migration. The long-term fix is to migrate safety
bookkeeping with identity, retaining the old tombstone because revocation is irreversible. The fix
does that in `src/web/chat-draft.ts`; it also removes any fresh mark under the corrected id.

## Why nothing went red

The arrival test submitted directly to its final id. The migration test moved an unsent guide.
Neither combined submission with correction, although the store exposes both operations. The new
regression failed before the fix with:

> a corrected submitted guide was called unsent again: expected 'spya-dra002' to be undefined

`tests/chat-draft.test.ts` now checks both ids remain ineligible for recreation;
`tests/guide-in-chat-band.test.tsx` follows a real send's server correction, unmount and missing row.

## What would have caught the class, ranked by ease against value

1. **Compose identity migration with irreversible transitions** in the store's tests. Added here;
   cheap, and checks the safety decision rather than only the migrated visible fields.
2. **Exercise the resulting navigation** using the real controller. Added here; costs one band
   integration test and verifies the store's answer actually controls recovery.
3. **Replace parallel maps with a single identity record.** Rejected for this stage: substantially
   wider restructuring than the missing safety migration warrants.

I would check every identity-dependent mark when adding a new consumer of an existing migration,
even when the migration already has green tests. Testing each operation separately did not establish
that their composition preserved the promise.
