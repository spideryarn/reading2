No P0/P1 found. Fixed these P2 findings:

- [chat-draft.ts:203](/var/tmp/spideryarn-worktrees/feedback-748-first-open/src/web/chat-draft.ts:203): server ID correction lost the submission mark, allowing a previously submitted guide to reopen empty. The mark now follows the corrected ID.
- [GuideTour.tsx:33](/var/tmp/spideryarn-worktrees/feedback-748-first-open/src/web/GuideTour.tsx:33): loading was silent and failure lacked a visible retry. Added announced states and local retry.
- [GuideModes.tsx:83](/var/tmp/spideryarn-worktrees/feedback-748-first-open/src/web/GuideModes.tsx:83): runner failures escaped; asynchronous presses could overlap. Added error handling, a pending guard and status.
- [mode-band.css:801](/var/tmp/spideryarn-worktrees/feedback-748-first-open/src/web/styles/mode-band.css:801): the grid forced two columns in narrow bands. It now adapts to available width.
- [help-mode-when.tsx:67](/var/tmp/spideryarn-worktrees/feedback-748-first-open/src/web/help/help-mode-when.tsx:67): Timeline promised date ordering despite its documented behavior. Changed to “Follow its events.”

Updated `chat-draft`, `guide-in-chat-band`, `guide-modes` and `eager-client-graph` tests; added three postmortems (`261224e–g`). The warning fixture now uses real mode targets, including Glossary’s generation warning.

Validation: **70 affected tests pass**, `npx tsc --noEmit -p .` passes, scoped lint passes, and `git diff --check` passes. Key regressions were observed failing before fixes.

Not checked: browser Back from Learn, visual/accessibility behavior across widths and themes, live visitor/shared-article behavior, or the full suite. No commit made; port 5273 left untouched.

Verdict: approve with fixes applied, subject to browser verification.