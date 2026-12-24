# Review request: the eighth sweep's umbrella plan

Read-only. Review `docs/plans/261224h-eighth-codebase-sweep-umbrella.md` in this repo, before anything is built from it. The rules it answers to are `docs/reusable/improve-the-codebase.md`. Its evidence is the three `docs/investigations/261224h-eighth-sweep-*.md` reports; two of those are another run of your own family, so trust the code over them.

The scope exclusions, the choice of clusters and the deletions are the orchestrator's decisions, not Greg's. The rows under "For Greg" are the only things waiting on him.

Please answer, opening the code for each:
1. For each fix in S1, B1, O1, P1 and T1: is the proposed fix right, does something in the tree already do it, and what plausible wrong version would pass an obvious test? Name any caller or state the plan misses.
2. O1: does the transfer in `src/store/pg-article-transfer.ts` lock the article row, so that a re-check under `lockArticleRow` really closes the race? What must each of the twelve callers do when the owner no longer matches?
3. SP3: is there a simple way to include the year without marking every stored dossier out of date?
4. P1: how could either speed-up change output? Links removed while formulas are being replaced; media queries, inheritance and the cascade in the hidden check.
5. D1 and D2: is either worth its keep, or is there something smaller? Answer directly.
6. T1: is anything listed still read by something the plan does not name?
7. File collisions between clusters built side by side.

Severity: P0 (do not build), P1 (fix the plan first), P2 (worth doing), P3 (note). Give every finding an ID, the evidence, and the smallest change. You may run one vitest file at a time if it needs no database or network. End with: ready / ready with fixes / not ready. Under 1,500 words.
