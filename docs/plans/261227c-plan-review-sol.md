The central approach is small and sound, but one established gap still lets loops pass.

- **F1 — P1, established: loops outside Biome’s allowlist pass.** [biome.jsonc:20](/var/tmp/spideryarn-worktrees/typecheck-cycles/biome.jsonc:20) omits `extension/`. In a scratch tree using the repository configuration, TypeScript covered an `extension/one.ts` ↔ `two.ts` loop and typecheck exited **0**, reporting no loops. This is an existing detector gap inherited by the plan. **Smallest fix:** include the extension’s source files and add an outside-`src/` regression case.

- **F2 — P2, reasoned: readiness’s completion marker becomes premature.** The coverage tick prints before the awaited loop result, while `parseTypecheck` treats that tick as proof of completion. An interruption whose outer wrapper reports success can therefore satisfy readiness before loop checking finishes. **Smallest fix:** print the unchanged coverage footer after consuming both results.

- **F3 — P2, established: deploy can hide the compiler failure.** A scratch run containing one type error and one two-file loop printed both, but Biome’s report pushed the compiler error outside [deploy’s last 20 lines](/var/tmp/spideryarn-worktrees/typecheck-cycles/scripts/deploy.ts:1158). **Smallest fix:** finish with a compact summary containing both check results.

- **F4 — P3, established: the plan omits a necessary diagnostics-limit change.** At its stated baseline, `cycles` caps diagnostics: my probe found 26 errors but printed 20 diagnostics. The working-tree `--max-diagnostics=none` change addresses this; name it in the plan and test more than 20 findings.

The caller inventory otherwise holds: deploy uses the exit status and combined-output tail; committed checking runs the extract’s checker; deploy-evidence explicitly requires the named rows; hooks do not invoke it. Explicitly name `scripts/check.ts` and `scripts/readiness-run.ts` in the table. Readiness counts are supplementary, but “new lines contain neither…” is too strong: raw Biome snippets can contain `error TS` text.

**Verdict: refuse pending F1.** Keep the proposed architecture. No repository files changed by me.