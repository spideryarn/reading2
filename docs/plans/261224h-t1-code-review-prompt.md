# Code review: cluster T1 of the eighth sweep

Candidate: commit `f4470b3b2` (`git show f4470b3b2 -- . ':!tests/store-migration-registry.ts'`, then the registry on its own). Plan: `docs/plans/261224h-eighth-codebase-sweep-umbrella.md` § T1 and § What the review changed.

You may write. Fix what is inside this cluster, narrowly, with a test seen red first where behaviour changes; report anything wider and do not fix it. Other builders are editing this tree now (store, jats, extract, maths-import, front-matter-authors): touch only files in that commit, leave every other change alone, and do not commit. Tests that need Postgres cannot run in your sandbox; the builder ran them.

It is mostly deletion, so look for: something deleted that still has a caller, a reader or a doc relying on it, through a string or a dynamic import included; a rule about test lanes, conversions or owners that nothing enforces now; a comment or doc that still speaks of the removed record as current; a plan kind the server can send that the new check refuses, or an old open page meeting a new server; and whether the new health test really isolates the schema error.

Severity P0 to P3, an ID per finding, evidence for each. End with: ship / ship with fixes / do not ship. Under 700 words.
