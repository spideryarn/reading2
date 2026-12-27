# `npm run typecheck` refuses import loops

**Status:** built 2026-12-27, from `ba93b98a5`. One stage.

**Why.** Greg, 2026-12-27 (`spya-gpyezs`), to part 2 of
[q-a7muuw](../user-feedback/questions/q-a7muuw.md): *"2A"*. The check every session runs before it
finishes should also refuse import loops, which today only `npm run check` sees, after they have
reached everybody
([postmortem](../postmortems/261024m-import-cycles-closed-by-a-new-caller.md)).

## What changes

- **`scripts/typecheck.ts`** starts `npm run --silent cycles` before the first project and reads its
  answer before the coverage footer. It goes through the npm script, so there is one definition of the
  rule. Measured on the box: the compiler takes 45 s, the loop check 8 s alone.
- **Both results are always printed.** Neither stops the other, and either one fails the command.
  Biome's long report goes to stdout; the compiler's errors and one line naming every file in a loop
  go to stderr, because the deploy gate shows the last 20 lines of stdout then stderr.
- **`npm run cycles` prints every finding** (`--max-diagnostics=none`). Biome stops at 20 otherwise,
  and the files after that would not be named.
- **`biome.jsonc` now covers `extension/` and every root `.ts`.** They were compiled and never
  linted, so a loop there would have passed. No new gate findings.
- **Not running is not passing.** A pass needs exit 0 *and* Biome's `Checked N files`. A non-zero
  exit that names no file is reported as "did not finish", not as a loop.
- **`scripts/check.ts`** loses its `cycles` step: its first step now does it. `npm run cycles` stays
  as the quick command on its own.
- **Docs:** typechecking, static-analysis, code-quality-overview, setup-dev, linting, and the
  postmortem's "proposed, not done". `AGENTS.md` is not touched.

## Who calls typecheck, and what each sees

| Caller | Effect |
|---|---|
| `scripts/deploy.ts` | exit code, plus the last 20 lines of stdout then stderr. A loop now stops a deploy, and the names are in those lines |
| Readiness (`parseTypecheck`) | needs the `✓ all N source files…` line, unchanged, and the exit code. The coverage line is printed last, after both checks have answered. The counts are for show; a loop reads as a failed run with 0 type errors |
| `scripts/check.ts`, `scripts/readiness-run.ts` | exit code and output passed through |
| `scripts/deploy-evidence.ts` | reads the `typecheck`, build and `test` rows of `check`; never read `cycles` |
| `typecheck:committed` | runs the extract's own copy, so it now checks `HEAD` for loops too. Biome works there without `.git` (tried). Not a repeat: it is a different tree |
| hooks | none call it |

## Passed over

- **`&&` in package.json.** Simpler, but serial, and a compile error would hide a loop.
- **A line in `AGENTS.md`.** A sentence is a weaker guard than a step, and it needs Greg.
- **Keeping the `cycles` row in `check`.** A clearer table, for the same scan twice.

## Done when

`tests/typecheck-refuses-import-loops.test.ts` runs the real script over a small scratch repo, seen
red first: a loop fails and names both files, a type error and a loop are both reported, a loop check
that did not run fails, a clean tree passes. Then a real loop put into this tree, seen to fail, and
removed; and `typecheck:committed` and readiness's parser tried on the real output.

## Plan review

GPT Sol, [review](261227c-plan-review-sol.md): refused until F1. All four taken: F1 the unlinted
`extension/`, F2 the coverage line printed before the loops had answered, F3 Biome's report pushing a
type error out of the deploy gate's 20 lines, F4 the limit of 20.

## Shown failing on a real loop

`src/read-article.ts` was made to re-export `runExtract` from `extract.ts`, October's loop again.
`npm run typecheck` and `npm run typecheck:committed -- …` both exited 1 with `✗ import loop:
src/extract.ts, src/read-article.ts, src/read-parts.ts`. The line was then removed. `parseTypecheck`
read that output as a finished run: 5 projects, 0 type errors.

## Code review

GPT Sol, [review](261227c-code-review-sol.md): approved, no P0 or P1. It fixed two things, both kept:
the test now captures output through files, so it also runs in the reviewer's sandbox
([postmortem](../postmortems/261227a-a-new-process-test-repeats-a-known-capture-failure.md)), and two
wrong sentences in the docs.
