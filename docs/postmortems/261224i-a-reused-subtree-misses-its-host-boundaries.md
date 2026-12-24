# A reused subtree misses its host boundaries

Up: [postmortems.md](../project/postmortems.md)

Review of `6f4985dcec89dc6393dc32792232936ebf25f1e4`, which put Quiz's existing
`ReferenceAnswer` in the margin's answer box. Two defects were reproduced before fixing them:
Escape from its disclosure or evidence link did not close the box, and arrows reached the
window's article navigation; the reference evidence also lost its gap above the provenance line.

## Root cause and class

**A reused subtree misses its host boundaries.** The disclosure carried its own rendering, but
the margin's keyboard boundary covered only its textarea. The new buttons and links therefore
missed Escape and propagation handling. `keynav.ts` listens on the window and `isTyping` does not
exclude buttons or links. The textarea-only boundary predates this commit (`01cf93e0ce`); this
commit extended the gap to the new reference controls. Other surfaces remain outside this fix.

The host also supplies CSS: `.marg-note p` has greater specificity than `.quiz-evidence`, so
its paragraph reset erased the evidence's `0.45rem` top margin. The original component tests
mounted `QuizNote` without that real ancestor. Reusing the shared component did not test either
of these host interactions. A read-only root-cause subagent independently traced both.

## Fix

Move the existing Escape and propagation handling to `.marg-quiz-answer`, keeping the
textarea's submission shortcut and the existing refusal to close while dictating or marking.
Override the evidence margin within that answer box, where it outweighs the note's reset.
These are also the long-term fixes: interaction ownership belongs to the box, and the margin's
CSS adaptation belongs to the margin.

## What would have caught it, ranked by ease against value

1. **Exercise new focus targets through the host boundary.** Added regressions for Escape from
   the disclosure and evidence, focus return, and arrows travelling to a window listener (with
   an unclaimed-arrow positive control). All three failed before the keyboard fix. Additional
   passing cases check the dictation and marking refusals.
2. **Include the real host in cascade tests.** Added a test loading Quiz and margin styles in
   entry-point order with `.marg-note` present; it measured `0px` rather than the band's
   `0.45rem` before the CSS fix. Browser checks still own geometry and pointer sizing.
3. **A new generic disclosure or keyboard framework** was rejected: the shared disclosure was
   already sufficient, and the missing interaction boundary was a local integration issue.
