# Code review: three rename follow-ups

Commit eac28edf7. Paths: `git show --name-only eac28edf7`. Plan:
`docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md` § The follow-ups.
Almost all comments, prose, identifiers and CSS class names. Rule: `docs/reusable/rename-or-move.md`.

Independent pass first. In order: (1) anything non-comment that changed behaviour, especially a CSS class, data
attribute or dataset key renamed on one side only; (2) comments where "debate" became Reception but the code is
about Claims or both, or dated history made false, or a quote of Greg altered; (3) a leftover `outln`, `OutlinePanel`
or present-tense "Outline" for the current list. Fix inside this commit's scope; report anything wider. Don't
commit, don't run a git command that discards work, and don't add a postmortem. No network, so Postgres suites
are mine. IDs F1…; P0 data loss / unusable, P1 user-visible wrong, P2 design risk, P3 prose.

End with LAND, LAND AFTER FIXES or DO NOT LAND.
