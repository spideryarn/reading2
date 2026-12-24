- **P2 — fixed:** Reference controls bypassed the box’s keyboard handling. Escape did nothing; arrows reached article navigation. Moved handling to the box boundary, preserving dictation and marking guards.
- **P3 — fixed:** `.marg-note p` overrode the evidence spacing. Added a scoped CSS correction.
- **P3 — corrected:** Stale plan wording and placement attribution; expanded lifecycle coverage.

Both behavioural fixes had failing tests first. All 165 scoped tests and typechecking pass. Lint reports only an existing advisory.

Browser verification at 200px with coarse pointers remains outstanding. One ancillary stylesheet check hit sandbox `EPERM`.

**Verdict: acceptable after fixes, pending browser layout verification.** Changes are uncommitted.