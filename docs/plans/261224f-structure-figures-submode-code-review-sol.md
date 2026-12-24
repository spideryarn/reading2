No serious defects remain; Skim’s extraction preserves its behaviour.

1. Provisional notices could crush Figures’ chips — [structure-mode.css:718](/var/tmp/spideryarn-worktrees/structure-media-submode/src/web/styles/structure-mode.css:718) — **fixed**, regression test added.
2. Resizing could leave the current group offscreen — [StructureFigures.tsx:94](/var/tmp/spideryarn-worktrees/structure-media-submode/src/web/StructureFigures.tsx:94) — **fixed**, regression test added.
3. Stale view counts and descriptions — [structure.md:144](/var/tmp/spideryarn-worktrees/structure-media-submode/docs/project/structure.md:144) and related comments — **fixed**.
4. Existing claim that subsections require Expanded — [structure.md:217](/var/tmp/spideryarn-worktrees/structure-media-submode/docs/project/structure.md:217) — **not fixed**, outside this commit.

197 focused tests and targeted lint passed. Typecheck passed through Node’s loader; the npm wrapper hit sandbox IPC restrictions. Changes remain uncommitted.