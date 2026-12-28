# Type-checking

Up: [code-quality-overview.md](code-quality-overview.md)

## In this doc

- [§ Why this file exists](#why-this-file-exists) — the typecheck that exited 0 over zero files
- [§ The layout: one base of options, four projects](#the-layout-one-base-of-options-four-projects) — which tsconfig owns which directory, and why `tsc -p tsconfig.json` is not "the typecheck"
- [§ A guard you rely on, that only this gate can enforce](#a-guard-you-rely-on-that-only-this-gate-can-enforce) — type-level guards, `@ts-expect-error`, and why `npm test` cannot see them
- [§ The `@/` alias, and where it may live](#the-alias-and-where-it-may-live) — adding an alias or a shadcn component
- [§ The flags, and why](#the-flags-and-why) — what each strict flag is for, and the one left off
- [§ The two guards in `npm run typecheck`](#the-two-guards-in-npm-run-typecheck) — empty-project and unowned-file checks
- [§ Import loops](#import-loops) — the third thing the command refuses, and why it lives here
- [§ Four ways to report it clean while it is red](#four-ways-to-report-it-clean-while-it-is-red) — piped output, edits after the run, other agents' files, a narrower `tsc`
- [§ Where this fits](#where-this-fits) — neighbouring docs

```bash
npm run typecheck             # every project, that the checking happened, and no import loops
npm run typecheck:committed   # ...but against what is in git, which is what the build reads
```

Run the first before you commit, alongside `npm run test:which -- --run` — see [testing.md](testing.md). It takes under
a minute (45 s on the box, 2026-12-27) and needs nothing running.

**Run the second before you commit anything another file depends on.** It answers a different
question, and the difference is the subject of
[§ four ways to report it clean while it is red](#four-ways-to-report-it-clean-while-it-is-red): the first
reads your working tree, the build reads the repository, and they differ by exactly the files you
have not committed.

## Why this file exists

A typecheck is a thing we quote as evidence. "The client typechecks" is meant to end an argument. So
it matters, more than for most tools, that it is doing what it claims — and for several weeks it was
not:

> `npx tsc --noEmit -p src/web/tsconfig.json` has been exiting 0 without checking a single file. It
> extends the root config, which carries `"exclude": ["src/web", ...]` so that the node-side build
> skips the client — and `exclude` is inherited through `extends`. So this config excluded exactly
> what it included: 0 files, no errors possible, exit 0.
>
> — commit `fde38bb`, 2026-08-25

That is [silent-success](../reusable/silent-success.md) aimed squarely at the tool we use to decide
whether the code is right. Everything below is built so it cannot happen again quietly.

## The layout: one base of options, four projects

| File | What it is |
|---|---|
| [`tsconfig.base.json`](../../tsconfig.base.json) | compiler options, and **nothing else** |
| [`tsconfig.json`](../../tsconfig.json) | the node side: `src/` minus `src/web`, plus `scripts/`, `api/`, `evals/`, `tools/` (minus the fleet client) and the vite configs |
| [`src/web/tsconfig.json`](../../src/web/tsconfig.json) | the browser client — see [web-client.md](web-client.md) |
| [`tools/fleet/web/tsconfig.json`](../../tools/fleet/web/tsconfig.json) | the fleet dashboard's browser client — the same shape as the one above, split out because the node project rejected it on sight |
| [`tests/tsconfig.json`](../../tests/tsconfig.json) | the tests, which reach into the others |

The base carries no `include`, `exclude` or `files`, and must never grow one. That is the whole
lesson of `fde38bb`: those three keys are inherited through `extends`, so a file list written for
one project silently becomes a rule for every project that extends it. Options are safe to share;
file lists are not.

Each project states its own file list. `src/web` and `tests` also state `"exclude": []` explicitly,
which is belt-and-braces — it neutralises an inherited exclusion if one ever reappears.

**So `npx tsc --noEmit -p tsconfig.json` is not "the typecheck", and reaching for it is a trap with
no error message.** That project is the node side only: a test file is not in it, and neither is
`src/web`. Run `npm run typecheck`, which runs every project and then checks that every `.ts`/`.tsx` in
the repo was resolved by one of them. The way this bites is a **type-level assertion in a test** —
a `Record<Derived, …>` written to make a missing case fail the build. Mutate the code it guards,
run the wrong project, get a clean exit, and conclude the assertion does not work. It does; you did
not run it. 2026-08-30, on `tests/messages.test.ts`.

### Why several, and not one

(The fleet client is the browser client's twin, so the three differences are the whole story.) They genuinely differ, and the differences are the kind that catch bugs:

- **The node side uses `nodenext` module resolution**, because that is literally how those files run
  — `tsx`, node ESM. Under the `Bundler` resolution it had before, `import { x } from "./ids"` with
  the `.js` left off typechecked perfectly and then died the first time anyone ran the stage.
- **The client uses `Bundler` and the DOM libs**, because vite builds it and a browser runs it.
- **The tests need both at once**: a single test file imports `../src/arc.js` and
  `../src/web/keynav.js` in the same breath.

Before `tests/tsconfig.json` existed, the tests were checked by nothing at all. `npm test` runs them
through vitest, which strips the types without looking at them — so a test could assert against a
function signature that had not existed for weeks and stay green.

**So "the tests pass" and "the tests compile" are two claims, and only one of them is usually
checked.** `npm run typecheck` is the wrapper that makes the second one; `npm test` never does, and
neither does `tsc -p tsconfig.json` on its own, because that project does not include `tests/`. Two
ways this bites, both met on 2026-09-04:

- **A type error inside a guard.** `tests/owner-isolation.test.ts` had a dead `=== undefined` arm
  against a `string | null`, and its `includes(null)` was reaching the right answer by accident.
  Every run was green; only `npm run typecheck` said anything.
- **A correct annotation that narrows too far.** An `as const` on a shared fixture froze `blocks`
  into a `readonly` tuple, which the function under test will not take. Not a missing type — a
  *right* one, applied a step too tightly, and invisible to every test that used it.

The habit that follows: after editing a test file, run `npm run typecheck` and not only the file.

### A guard you rely on, that only this gate can enforce

The two cases above are accidents — a type error nobody wanted. There is a third, deliberate one, and
it is the more dangerous because it looks like extra safety rather than a gap: **a test written so
that the type system, not the assertions, is what catches the mistake.**

The live example is `tests/gjd-remote-tmux.test.ts`, where the fixture of unknown causes is annotated
as an exhaustive `Record` over `SessionUnknownCause`. Add a cause to the union and the file stops
compiling until somebody accounts for it — which is exactly the intent, and it fired for real on
2026-09-08 when a seventh cause arrived. But **`npm test` reports 126 passed while that guard is
broken**, because vitest strips the annotation without reading it.

So the rule, which is the one above stated the other way round: **a type-level guard is a lint, not a
test.** Two things follow.

- **Write it where its gate runs**, and say in the file that `npm test` cannot see it — otherwise the
  next reader adds a case, sees green, and believes the guard held.
- **"All tests pass" from any agent says nothing about a type-level guarantee.** When the thing you
  are relying on is exhaustiveness, a `never` check, or a branded type, the evidence is
  `npm run typecheck` and only that.

This is worth more care than an ordinary type error, because the whole point of such a guard is that
somebody *stops thinking* about the class it covers.

**And the companion rule, learned the same night by the agent who asked for the paragraph above.** In
one batch they added four refusal codes — the exhaustive `Record` fired exactly as designed and
refused to compile — and, in the same batch, added a field to a returned object literal. That second
one is **not a type error anywhere**: `typecheck` was clean, it was pushed, and a test that spelled
out the whole object went red on `dev`.

> a type-level guard catches a changed **shape** and cannot catch a changed **value** — and adding a
> field is a value change to every assertion that spells out an object.

So the two gates fail in opposite directions and neither covers the other: `npm test` cannot see a
broken exhaustiveness guard, and `npm run typecheck` cannot see a widened literal that every
`toEqual` in the tree disagrees with. The habit that follows is not "run both" — everyone already
knows that — it is **run the file that CONSUMES what you changed, not only the file you were editing
in**. Their words: *"I'd run the file I was editing and not the file that consumed it."*

**And the third one, which is what those two imply about how you check the guard itself.** If a
type-level guard cannot go red under `npm test`, then **mutating it cannot go red under `npm test`
either** — so the usual way of proving a guard works does not work on this kind of guard. Measured on
2026-09-08, on the Overseer's branded-snapshot types: three mutations were applied and run through
`tsc` rather than vitest — reverting an opaque wrapper to a branded intersection, aliasing one
permission type to another, and making a `readonly` field mutable again. **All three are invisible to
the test runner and all three are caught by the compiler**, two of them as
`TS2578: Unused '@ts-expect-error' directive`, which is a real red rather than a silent pass.

> A mutation the test runner cannot see is exactly the kind that lives.

So when [silent-success.md](../reusable/silent-success.md) says to mutate what you added and check the
suite notices, **"the suite" means whichever gate owns the guarantee** — and for anything resting on
exhaustiveness, a `never` check, a branded or opaque type, or a `readonly`, that gate is
`npm run typecheck`. Reaching for vitest by reflex will show every one of those mutations green.

The mechanical part worth copying: put the mutation's counterpart in a test file as a
`@ts-expect-error`, so **removing the guard makes the directive unused and the compile fails**. That
turns "this should not compile" from a comment into something the gate enforces.

**But reach for it only when the claim really is negative, and this is the trap** — found within the
hour by the agent who took the paragraph above and applied it, whose first attempt did not work and
who only discovered that by mutating it. Their guard declared **its own** `Record<RefusalCode, number>`
in the test file and put `@ts-expect-error` on an incomplete literal. So the annotation under test was
the one in the test. Widening the real export to `Partial<Record<…>>` left the guard **green**.

> An assertion that constructs its own premise cannot detect the premise changing.

So the rule is duller than the trick, and it is the rule rather than the trick that matters:

- The claim is **"this shape cannot be constructed"** → `@ts-expect-error`. Negative claims need
  something that fails when they stop being true.
- The claim is **"this export already has this type"** → a **plain assignment of the real export**:
  `const total: Record<RefusalCode, number> = REFUSAL_STATUS;`. Nothing clever, and it reads the thing
  it is guarding.

**And an unexpected use of it: a return type can guard a *timing* property.** In `tools/fleet/`,
`answerQuestion` compares a freshly parsed dialog against the one the caller saw, then sends a
keystroke. `steer.ts`'s KNOWN GAPS already recorded that a window remains between the last check and
the send, because tmux offers no compare-and-send. What it did not say is the thing the safety
actually rests on: **that window is microseconds only because nothing suspends inside it.** Make the
function `async` and put a single `await` between the comparison and the send, and the window becomes
arbitrarily long — the pane gets answered from a terminal meanwhile, and the digit lands in whatever
replaced the dialog. **No test would go red**, because every test drives a synchronous fake.

So the guard is the return type: `SteerResult`, and deliberately not `Promise<SteerResult>`. Making
the function `async` fails `npm run typecheck` in three places, one of them an unused
`@ts-expect-error`. **In this language, "does not suspend" is expressible as a return type** — which
means a concurrency property that would otherwise live in a comment can be handed to the gate.

Worth knowing because the reflex is to reach for a type guard when the claim is about *shape*. It is
also available when the claim is about *when*.

**And the general form, which covers both this and the injected-seam rule:** *the guard must read the
thing it is guarding, not a copy of it.* An assertion whose premise is written in the test, and a
test seam whose default is a stub, are the same failure — an instrument disconnected from its
subject.

**Measured on one guard, 2026-09-08: GPT Sol broke it three review rounds running, seven bypasses in
all, and every one was a single edit that moved the guard's subject and its definition of "correct"
together.** "The type mentions `EXPECTED` somewhere" passed a `string |` member. "The `satisfies`
target is spelled `readonly Expected[]`" passed once the interface was widened instead. "This one
literal is not assignable" passed once the alias in between was widened. `string extends keyof T`
missed a `` `w${string}` `` pattern index, which is narrower. Two degenerate cases sit under all of
them: `any` compares equal to everything, and a widened source widens both halves of a comparison
derived from it. Asking the compiler was not, by itself, the stronger question: a sampled literal
and an enumerated mechanism were both checks on a spelling. And a false `as` assertion cannot be
disproved from inside the type system at all, while it is trivially found as text.

### The `@/` alias, and where it may live

shadcn generates its imports as `@/lib/utils`, so the alias had to exist before any component landed
([web-client.md § Tailwind and shadcn](web-client.md#tailwind-and-shadcn-components)). Four things
resolve it, from four different files, and each fails its own way:

| Resolver | Reads | If the alias is missing there |
|---|---|---|
| vite | [`vite.config.ts`](../../vite.config.ts) | the dev server and the build cannot find the module |
| vitest | [`vitest.config.ts`](../../vitest.config.ts) | **vitest loads this file instead of `vite.config.ts`**, so an alias declared only there is invisible to tests while the dev server is perfectly happy |
| tsc, the client | [`src/web/tsconfig.json`](../../src/web/tsconfig.json) | the typecheck fails, or worse, resolves somewhere wrong |
| tsc, the tests | [`tests/tsconfig.json`](../../tests/tsconfig.json) | a test that imports a component which imports a shadcn one fails to typecheck, on a module vite and vitest both resolve perfectly well. Added 2026-08-25, when `article-thread-page.test.ts` became the first test to reach one |

**`paths` lives in the project that needs it, never in the base.** `paths` entries resolve relative to
the config file that declares them, so in `tsconfig.base.json` a `"@/*": ["./*"]` would point at the
repo root for `tests/` and the node side too, and `@/lib/utils` would resolve to a file that does not
exist there. **Both copies point at `src/web`** — `./*` from inside it, `../src/web/*` from `tests/`
— which is the point: these are browser modules, and the node project still has no way to reach them
by this name.

**There is no `baseUrl`, and there must not be.** The migration plan called for `"baseUrl": "."`;
**TypeScript 7 has removed it outright** (error TS5102). `paths` now resolves relative to its own
config file, which is exactly the behaviour we wanted anyway. This was caught by the typecheck rather
than reasoned out, which is the argument for proving the alias in every runtime instead of one.

### The trap: the shadcn CLI cannot resolve the alias here

The CLI reads the **root** [`tsconfig.json`](../../tsconfig.json) to work out where `@/` points. Our
`paths` are in `src/web/tsconfig.json`, where they belong, so the CLI finds nothing, gives up, and
writes a literal `./@/components/ui/` directory **at the repo root**. It reports success.

Move the file to `src/web/components/ui/` by hand and delete the stray `@` directory. Anyone running
`shadcn add` in this repo must expect this every time —
[setup-dev.md § Adding a UI component](setup-dev.md#adding-a-ui-component) has the sequence.

Leaving it where the CLI put it does not merely look untidy: nothing under `./@/` is inside any
project's file list, so it would be typechecked by nothing. The second guard below catches that — an
unowned `.tsx` fails `npm run typecheck` — which is the only reason this is a nuisance and not a
silent hole.

**Do not relax a base-config flag to make generated code compile.** Generated components are our code
the moment they land, which is the whole shadcn model. Fix the file.

## The flags, and why

`strict` is on, and so is everything below it in the base config. The ones worth explaining:

- **`noUncheckedIndexedAccess`** — the one that matters most here. `blocks[i]` and `nodes[id]` now
  give you `T | undefined`, so every lookup has to answer "what if it isn't there?". This repo
  addresses everything by block id through exactly those two shapes
  ([block-ids.md](block-ids.md)), and a lookup that quietly yields `undefined` is how a range check
  goes wrong without saying so. Where an index really is in range, say so in a comment and use `!` —
  the comment is the point, not the `!`.
- **`noUncheckedSideEffectImports`, `allowUnreachableCode: false`, `allowUnusedLabels: false`** —
  added 2026-08-31, and the only three left that cost nothing: measured at zero new errors across
  all three projects. Unlike everything else in this list they have no scar behind them, which is
  worth saying so nobody goes looking for the incident. Each closes a way for a mistake to look like
  intent — a side-effect import of a module that has moved, code that cannot run, a stray label
  where an object was meant. If one of them ever starts costing something, that is it working.
- **`exactOptionalPropertyTypes`** — "absent" and "present but undefined" stop being the same thing.
  This found a live bug the day it went on: `setAt(blockId, { history: "push", limitUrlUpdates:
  undefined })` — in `App.tsx` then, in
  [`src/web/reader/useReadingPosition.ts`](../../src/web/reader/useReadingPosition.ts) since
  2026-09-06 — was meant to cancel the position
  debounce so a spine click isn't sluggish, and cancelled nothing — nuqs resolves that option with
  `??`, so an explicit `undefined` falls straight through to `atParam`'s `debounce(...)`. It is
  `throttle(0)` now. See [url-state.md](url-state.md).
- **`verbatimModuleSyntax`** and **`isolatedModules`** — every file must make sense transpiled on
  its own, which is what tsx, vite and vitest all actually do to them.
- **`noEmit` in the base** — nothing here is ever built by `tsc`. The client goes through vite, the
  stages through tsx. `tsc` is a checker and only a checker.

**Deliberately off: `noPropertyAccessFromIndexSignature`.** It would force
`process.env["OPENROUTER_API_KEY"]` and `dataset["block"]` over the dotted form. Both are already
`string | undefined`, so the flag buys a typo check we mostly get elsewhere, at the cost of making
every environment and dataset read uglier. Turn it on if env-var typos ever actually bite.

## The two guards in `npm run typecheck`

[`scripts/typecheck.ts`](../../scripts/typecheck.ts) runs each project, but the reason it exists
rather than being `tsc && tsc && tsc` in package.json is the two things a plain run cannot tell you:

1. **Every project must resolve at least one file.** An empty project cannot fail. Exit 0 from one
   means nothing at all, and that is the exact shape of `fde38bb`.
2. **Every `.ts`/`.tsx` file in the repo must be resolved by some project.** This is what would have
   caught `tests/` going unchecked, and what catches the next directory somebody adds without
   thinking about which project owns it.

Projects are **discovered**, not listed, so adding a `tsconfig.json` anywhere is enough to get it
run. The file counts come from `tsc --listFiles` — the list tsc really used, not one recomputed from
`include`/`exclude`, which could go wrong in precisely the way tsc did.

Both guards were checked by breaking them on purpose: a project rigged to include and exclude the
same directory, a stray file outside every project, and a deliberate type error dropped into each of
the three in turn. That is the habit the whole of [silent-success.md](../reusable/silent-success.md)
argues for — **a check you have never seen fail is not yet a check.**

**And a third thing, which is a precondition rather than a guard: tsc has to have run.** Both guards
above describe a failure as a fact about a project's file list, so until 2026-09-03 a compiler that
never started was reported as a project that includes nothing — `resolved 0 files. Usually an
"include"/"exclude" inherited through "extends"`, three times over, in a linked worktree whose
`node_modules` had never been populated. `execFileSync` threw ENOENT, the catch read `err.stdout`
and found none, and an empty string is indistinguishable from a project that resolved nothing.

The verdict was right every time; only the stated cause was wrong, which is the cheaper half of the
same problem — a check that fails for the wrong reason costs about what one that does not fail
costs, because you spend the difference in `tsconfig.base.json` looking for something that is not
there. So the binary is checked once before any project is, and a catch with no stdout now says
*tsc did not run* rather than guessing at your config. Both were verified by breaking them: a tree
with no `node_modules` at all, and one whose `tsc` was present but unexecutable.

## Import loops

`npm run typecheck` also runs [`npm run cycles`](static-analysis.md#cycles-gate), and a loop fails it
with the files named. It is here because this is the command every session runs: while only
`npm run check` looked, two loops reached `dev` on one day
([postmortem](../postmortems/261024m-import-cycles-closed-by-a-new-caller.md)). Greg, 2026-12-27,
to whether the check every session runs should refuse loops too: *"2A"*, yes
([q-a7muuw](../user-feedback/questions/q-a7muuw.md)).

It runs beside the compiler, so it adds almost no time, and each prints its result whatever the other
says. A loop check that could not run fails too, and says that rather than naming a loop. To fix a
loop, put the shared piece in a file that imports neither side; a lazy `import()` is still a loop.

## Four ways to report it clean while it is red

All four happened. None is a flaw in the gate — the gate said the right thing every time.

**Filtering the summary away from the names.** `npm run typecheck 2>&1 | grep -E "^✓|^✗"` looks like
a reasonable way to see the results at a glance. It is not: the per-error lines are **indented**
under the `✗`, so that filter prints `✗ tests/tsconfig.json (607 files, 2 errors)` and drops every
file name beneath it. A count is not a diagnosis, and "2 errors, and I know which ones" is a sentence
that gets shorter as you say it. Read the whole output, or grep for `error TS` **as well** as the
summary lines.

Two more ways the text misleads, both from `scripts/typecheck.ts` writing `✓` with `console.log`
and `✗` with `console.error`. **Failures go to stderr**, so anything that keeps stdout alone — a
`2>/dev/null`, a `subprocess.run(...).stdout` — sees only ✓ lines: a mutation probe on 2026-09-08
reported "went red: False" over an exit code of 1 and four errors. And **the last lines are ✓
whenever the last project and the coverage check pass**, so `| tail -2` reads clean over a red
project (2026-09-07, a broken `Dock.tsx` found only when 115 tests went red). A pipe also replaces
the exit code with the last command's: `npm run typecheck | tail; echo $?` printed `EXIT=0` over two
`error TS6133` lines, and a `vitest … | tail -3 && git commit` committed over a red gate on
2026-09-08. The exit code is the one signal none of this reaches, as long as nothing sits to its
right in a pipe; `set -o pipefail` or `${PIPESTATUS[0]}` keep it when a pipe is unavoidable.

**Editing after the last run.** On 2026-08-29 a report said typecheck was clean except for one file
owned by another session. It had been true when the command was run; a one-line edit afterwards — made
to satisfy a *different* gate, `tests/fixture-ids.test.ts` — replaced an object literal and dropped a
required field. Every check run after that edit was a test run, and **vitest does not typecheck**, so
186 green tests said nothing about the red gate. docs/plans/260827aa-delete-the-importer.md § *And a green
report over a red gate* has the whole reconstruction.

> **The gate must be the last thing you run before you report, not the last thing you remember
> running.** An edit invalidates every gate run before it, including a one-line edit that only
> touched a test.

**Green on the union of everybody's unfinished work.** This one is invisible in a single-agent tree
and routine here. `npm run typecheck` reads the **working tree**, and several agents share this one —
so it answers *does my tree compile*, when the question at commit time is *does `HEAD` plus my commit
compile*. Those come apart the moment your code depends on a file somebody else has written and not
yet committed. On 2026-08-28 four lanes each had a green gate and `HEAD` did not compile, with 16
errors across four files; every one was a commit whose missing file was sitting untracked beside it.
The next day it happened again, to the person who had written that up: `113ce17` landed `App.tsx`
without the five panel files whose `Props` it had reshaped.

**Verifying a compile-time guard with a compiler that cannot see it.** Added 2026-09-09, and it is
the only one of the four found *twice in one night* — by two agents, in different files, about an hour
apart, neither aware of the other until they compared notes.

A compile-time guard is a test made of types: an `EveryKeyRequired<T>` that must stay `true`, or a
`@ts-expect-error` that must stay *used*. Both live in `tests/`, and **`tests/` is a separate project**
(§ The layout). So `npx tsc --noEmit -p tsconfig.json` and
`npx tsc --noEmit -p tools/fleet/web/tsconfig.json` do not read them at all. Both invocations exit `0`
over a guard that has stopped guarding, and exit `0` is exactly what you were looking for.

What makes this worse than the other three is that it fails in the direction of *confidence*. The
other three leave you with a red gate you have not looked at; this one leaves you believing you have
proved something. **A guard verified with a compiler invocation that cannot see it is
indistinguishable from a guard that does not work** — and the ritual that is supposed to catch exactly
this, mutating the guard and watching it go red, produces a green run under the wrong invocation and
reassures you.

> **Verify a guard by breaking it, under `npm run typecheck` and nothing narrower.** The mutation must
> make the gate exit non-zero. A `@ts-expect-error` guard fails as `TS2578: Unused '@ts-expect-error'
> directive`, which is the error to expect and to check by name — its absence is the whole signal.

The two instances, so the pattern is visible rather than asserted: a `Record<Speaker, string>`
exhaustiveness guard "verified" with `npx tsc -p tsconfig.json`, and a `LaunchProgress` union guard
"verified" with `npx tsc -p tools/fleet/web/tsconfig.json`. Different files, different projects, same
green.

**An import check does not catch it either**, which is the trap inside the trap. Resolving a file's
relative imports and refusing any that `git ls-files` does not know answers *can this be resolved*.
`113ce17` passed that and still had nine errors, because what had changed was the shape of a type
inside an **already-tracked** file. Resolution and type-checking are different questions.

> **Build the candidate, not the baseline.** That is literally *`HEAD` plus this commit*, which is
> the only one of the three possible greens you can act on before pushing.

```bash
npm run typecheck:committed                      # does HEAD compile?
npm run typecheck:committed -- src/a.ts tests/b.ts   # would HEAD + these compile?
```

That is [`scripts/typecheck-committed.ts`](../../scripts/typecheck-committed.ts): it lays `HEAD` out
with `git archive`, symlinks `node_modules` in, copies over the files you name, and runs this repo's
own typecheck there. It also names any file that is sitting untracked in your tree while a *committed*
file imports it, because `Cannot find module './reserved.js'` does not say which of three quite
different things went wrong.

**It was a four-step manual recipe here until 2026-08-31, and that was not enough.** The recipe was
right, it was written down, it had a worked example — and `HEAD` broke again the same way, because at
midnight the four-step check is the one you skip and `npm run typecheck` is one word. It is in
`npm run check` now, as a gate (since 2026-09-03; `scripts/check.ts` has `committed` as `gate: true`).

Expect to iterate: on `1ace072` the first round of fixes surfaced three more errors in test files that
also had to come along. And the inverse is worth knowing before you panic — a **red** suite in this
tree is no more evidence about `HEAD` than a green one. An uncommitted `src/db/schema.ts` declaring a
table with no migration made about 16 database tests fail here while `HEAD` was perfectly fine.

## Where this fits

- [testing.md](testing.md) — the other thing to run before committing, and the doc-link test that
  keeps this file honest
- [architecture.md](architecture.md) — the stages the node-side project covers
- [web-client.md](web-client.md) — what the client project is checking
- [../reusable/silent-success.md](../reusable/silent-success.md) — the family of bug this whole file
  is a response to
