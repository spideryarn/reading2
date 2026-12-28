/**
 * **Every test file is in exactly one suite, and says so when it reaches into the
 * other side's code.** docs/project/testing.md § Two suites.
 *
 * The app's suite is every test file `tests/control-plane-tests.json` does not
 * list, so "in both" and "in neither" cannot be written down. What can go wrong
 * is a file listed on the wrong side, or a new one nobody listed, and that is
 * read from what the file reaches: its imports, through the helpers under
 * `tests/`, and for the app's tests the control-plane paths it names.
 *
 * It cannot see a path built from pieces, or one handed to a child process.
 *
 * **The code itself is held to the same line** (slice 1e): the app imports and
 * runs nothing of the control plane's, and the control plane only what
 * CODE_CROSSINGS lists. § the code on each side, below.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { createVitest } from "vitest/node";
import { describe, expect, it } from "vitest";

import { CONTROL_PLANE_CONFIG, CONTROL_PLANE_LIST, filtersOfTheOtherSuite, readControlPlaneTests } from "../scripts/test-suites.js";
import { type AstNode, dynamicImportSpec, parseSource, walkAst } from "./helpers/ts-ast.js";
import { TEST_LANES } from "./store-migration-registry.js";

const ROOT = path.resolve(import.meta.dirname, "..");

/** The code that moves to the control plane's own repo in Stage 2 of plan 261223a. */
const CONTROL_PLANE_CODE =
  /^(tools\/(fleet|overseer)\/|infra\/hetzner\/|vite\.fleet\.config\.ts$|vitest\.control-plane\.config\.ts$|scripts\/(gjd-remote|overseer|fleet-|box-|remote-smoke-|run-claude|run-codex|subagent-cli|claude-accounts|claude-session-move|tmux-job|launch-dir|check-cloud-init|cloud-init-config|attention-eval))/;

/**
 * **Every file under `tests/` that reaches across, what it reaches, and why it
 * may.** Both directions. An entry that stops being true fails too, so this
 * shrinks as the two sides come apart; at Stage 2 every one must be answered.
 */
const CROSSINGS: Record<string, { reaches: readonly string[]; why: string }> = {
  /* The app's suite, reaching the control plane. */
  "tests/dictation-codes.test.ts": { reaches: ["tools/"], why: "one [mic-…] code must mean one thing in both programs; each repo keeps its own scan after Stage 2" },
  "tests/doc-links.test.ts": { reaches: ["infra/hetzner/README.md"], why: "that README is one of the docs whose links are checked" },
  "tests/no-undeclared-spend.test.ts": { reaches: ["scripts/claude-session-move.ts", "scripts/gjd-remote-env.ts", "scripts/gjd-remote.ts", "scripts/overseer-activate.ts", "scripts/overseer.ts", "scripts/run-claude.ts", "tools/fleet/describe.ts", "tools/overseer/accounts.ts", "tools/overseer/attention-classify.ts", "tools/overseer/attention-cli.ts", "tools/overseer/codex-auth.ts", "tools/overseer/launchers.ts"], why: "the spend register covers the whole tree; the control plane needs its own at Stage 2" },
  "tests/vitest-memory-admission.test.ts": { reaches: ["infra/hetzner/provision.sh"], why: "the app sets a value that provisioning writes; Stage 2 leaves the box's half with provisioning" },
  "tests/vitest-worker-caps.test.ts": { reaches: ["infra/hetzner/provision.sh"], why: "the app sets a value that provisioning writes; Stage 2 leaves the box's half with provisioning" },
  "tests/worktree-roots.test.ts": { reaches: ["infra/hetzner/provision.sh"], why: "the app sets a value that provisioning writes; Stage 2 leaves the box's half with provisioning" },

  /* The control plane's suite, reaching the app. */
  "tests/app-commands.test.ts": { reaches: ["admission-journal.ts", "scripts/admission-report.ts", "scripts/readiness-report.ts", "tools/readiness/readiness-store.ts", "tools/readiness/readiness.ts"], why: "the contract between the two, run end to end; the app's half is tests/app-report-commands.test.ts" },
  "tests/box-commands.test.ts": { reaches: ["scripts/worktree-sweep-notify.ts", "tools/readiness/box-health.ts"], why: "the other direction of the same contract: the app's own parsers read what box-notify and box-health-report print" },
  "tests/fleet-redact.test.ts": { reaches: ["scripts/control-plane.ts"], why: "two copies of one redaction, held together while they share a repo" },
  "tests/overseer-feedback.test.ts": { reaches: ["scripts/feedback-unswept.ts"], why: "the app's own code makes the documents the sweep's list is built from" },
  "tests/fleet-actions-route.test.ts": { reaches: ["scripts/worktree-roots.ts"], why: "where worktrees live is the app's rule, and the dashboard and recovery apply it; Stage 2 asks or copies" },
  "tests/overseer-recovery-view.test.ts": { reaches: ["scripts/worktree-roots.ts"], why: "where worktrees live is the app's rule, and the dashboard and recovery apply it; Stage 2 asks or copies" },
  "tests/fleet-admission-explain.test.ts": { reaches: ["vitest-admission.ts"], why: "explains the app's real refusals, so it takes them from the app" },
  "tests/helpers/admission-answer.ts": { reaches: ["scripts/admission-report.ts", "vitest-admission.ts"], why: "the app's admission document, for the dashboard's tests" },
  "tests/fleet-deploys.test.ts": { reaches: ["src/changelog.ts"], why: "reads the app's deploy record as the app writes it" },
  "tests/fleet-dictation-cap-warning.test.tsx": { reaches: ["src/web/useDictation.ts"], why: "the dashboard borrows the app's microphone; D3 copies it" },
  "tests/fleet-dictation-control.test.tsx": { reaches: ["src/web/useDictation.ts"], why: "the dashboard borrows the app's microphone; D3 copies it" },
  "tests/fleet-new-session-deadline.test.tsx": { reaches: ["src/web/useDictation.ts"], why: "the dashboard borrows the app's microphone; D3 copies it" },
  "tests/fleet-new-session-mic.test.tsx": { reaches: ["src/web/useDictation.ts"], why: "the dashboard borrows the app's microphone; D3 copies it" },
  "tests/fleet-transcribe.test.ts": { reaches: ["src/dictation-limits.ts"], why: "the dashboard borrows the app's microphone; D3 copies it" },
  "tests/fleet-readiness-route.test.ts": { reaches: ["tools/readiness/readiness-collect.ts", "tools/readiness/readiness-store.ts", "tools/readiness/readiness.ts"], why: "the tab's fixtures are the app's own records; Stage 2 records documents instead" },
  "tests/overseer-watchdog-checks.test.ts": { reaches: ["scripts/changelog/release-paths.ts", "tools/readiness/readiness-streak.ts", "tools/readiness/readiness.ts"], why: "the tab's fixtures are the app's own records; Stage 2 records documents instead" },
  "tests/helpers/wrapper-env.ts": { reaches: ["src/env.ts"], why: "the wrappers load the app's environment reader; Stage 2 gives them their own" },
  "tests/overseer-attention-classify.test.ts": { reaches: ["src/spend-declarations.ts"], why: "its paid call is declared in the app's register" },
  "tests/setup/provider-guard.ts": { reaches: ["src/spend-declarations.ts"], why: "which hosts cost money; the guard is shared by both suites" },
};

type Reach = { file: string; foreign: string };

type Contents = { imports: string[]; literals: string[]; joined: string[]; computed: boolean };

const parsed = new Map<string, Contents>();

const TEST_CODE = /\.(ts|tsx|mts|mjs)$/;

/** Every module a file imports, types included and mocks too, repo-relative; and every string it holds. */
function read(file: string): Contents {
  const known = parsed.get(file);
  if (known) return known;
  const result = readSource(file, readFileSync(path.join(ROOT, file), "utf8"));
  parsed.set(file, result);
  return result;
}

/** The same, of a source handed in. `joined` is a call's strings as one path; `computed` is an `import()` of something that is not a string. */
function readSource(file: string, source: string): Contents {
  const imports = new Set<string>();
  const literals: string[] = [];
  const joined: string[] = [];
  let computed = false;
  const add = (spec: unknown): void => {
    if (typeof spec !== "string") return;
    const target = resolveImport(file, spec);
    if (target !== null) imports.add(target);
  };
  const ast = parseSource(source);
  if ((ast.errors ?? []).length > 0) throw new Error(`${file} could not be parsed, so what it reaches is unknown`);
  walkAst(ast.program, (n) => {
    if (/^(Import|Export\w*)Declaration$/.test(String(n.type))) add((n.source as AstNode | null | undefined)?.value);
    else if (n.type === "StringLiteral") literals.push(String(n.value));
    else if (n.type === "TemplateElement") literals.push(String((n.value as { cooked?: unknown }).cooked ?? ""));
    else if (n.type === "CallExpression") {
      const callee = n.callee as AstNode;
      const property = (callee.property as AstNode | undefined)?.name;
      const args = n.arguments as AstNode[];
      if ((typeof property === "string" && /mock|import/i.test(property)) || callee.name === "require") add(args[0]?.value);
      /* `path.join(ROOT, "scripts", "x.ts")` names one file in several strings. */
      const pieces = args.filter((a) => a.type === "StringLiteral").map((a) => String(a.value));
      if (pieces.length > 1) joined.push(pieces.join("/"));
    } else if (n.type === "TSImportType") {
      const argument = n.argument as AstNode;
      add(argument.value ?? (argument.literal as AstNode | undefined)?.value);
    } else if (n.type === "TSExternalModuleReference") add((n.expression as AstNode).value);
    const dynamic = dynamicImportSpec(n);
    if (dynamic?.spec === null) computed = true;
    add(dynamic?.spec);
  });
  return { imports: [...imports], literals, joined, computed };
}

/** The repo-relative file a specifier names, or null for a package. */
function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? path.join(ROOT, "src/web", spec.slice(2)) : spec.startsWith(".") ? path.resolve(ROOT, path.dirname(from), spec) : null;
  if (base === null) return null;
  const found = [base.replace(/\.js$/, ".ts"), base.replace(/\.js$/, ".tsx"), `${base}.ts`, `${base}.tsx`, base].find((p) => /\.[a-z]+$/.test(p) && existsSync(p));
  return path.relative(ROOT, found ?? base);
}

/** What `test` reaches on the other side, and which file under `tests/` holds the edge. */
function crossingsOf(test: string, controlPlane: boolean): Reach[] {
  const out: Reach[] = [];
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const { imports, literals } = read(file);
    for (const target of imports) {
      if (target.startsWith("tests/")) {
        if (TEST_CODE.test(target)) visit(target);
      } else if (CONTROL_PLANE_CODE.test(target) !== controlPlane) out.push({ file, foreign: target });
    }
    if (controlPlane) return;
    for (const text of literals) {
      /* All of `tools/`, as a tree to scan. */
      if (text === "tools/") out.push({ file, foreign: text });
      const named = /^(?:\.{1,2}\/)*((?:tools\/(?:fleet|overseer)|infra\/hetzner|scripts)\/\S*)$/.exec(text)?.[1];
      if (named !== undefined && CONTROL_PLANE_CODE.test(named)) out.push({ file, foreign: named.replace(/\.js$/, ".ts") });
    }
  };
  visit(test);
  return out;
}

const ALL = readdirSync(path.join(ROOT, "tests"), { recursive: true, encoding: "utf8" })
  .filter((rel) => /\.test\.tsx?$/.test(rel))
  .map((rel) => `tests/${rel}`)
  /* This file names both sides because it is about the line between them. */
  .filter((file) => file !== "tests/test-suites.test.ts")
  .sort();
const CONTROL = readControlPlaneTests(ROOT) ?? [];

describe("the two suites", () => {
  it("lists only files that exist, once each, in order", () => {
    expect(CONTROL.filter((f) => !ALL.includes(f)), `in ${CONTROL_PLANE_LIST} and not on disk`).toEqual([]);
    expect(CONTROL).toEqual([...new Set(CONTROL)].sort());
  });

  it("gives the control plane no test that needs a database", () => {
    expect(CONTROL.filter((f) => f in TEST_LANES)).toEqual([]);
  });

  it("has every test file in exactly one of the two, by vitest's own collection", async () => {
    const collect = async (config: string): Promise<string[]> => {
      const vitest = await createVitest("test", { watch: false, config: path.join(ROOT, config) });
      try {
        return (await vitest.globTestSpecifications()).map((s) => path.relative(ROOT, s.moduleId));
      } finally {
        await vitest.close();
      }
    };
    const app = await collect("vitest.config.ts");
    const control = await collect("vitest.control-plane.config.ts");
    expect(app.length).toBeGreaterThan(1000);
    expect([...app, ...control].sort()).toEqual([...ALL, "tests/test-suites.test.ts"].sort());
  }, 120_000);

  it("reaches across only where CROSSINGS says, and everywhere it says", () => {
    const found = new Map<string, Set<string>>();
    for (const test of ALL) {
      for (const { file, foreign } of crossingsOf(test, CONTROL.includes(test))) {
        found.set(file, (found.get(file) ?? new Set()).add(foreign));
      }
    }
    const actual = Object.fromEntries([...found].sort().map(([file, reaches]) => [file, [...reaches].sort()]));
    const stated = Object.fromEntries(Object.entries(CROSSINGS).sort().map(([file, c]) => [file, [...c.reaches].sort()]));
    expect(
      actual,
      `A test reaches the other side's code. If the file is new and about the fleet dashboard, the Overseer, gjd-remote, the agent wrappers or the box, add it to ${CONTROL_PLANE_LIST}. ` +
        "If it really is about both, add it to CROSSINGS here with the reason.",
    ).toEqual(stated);
  }, 120_000);
});

/**
 * **Every piece of the app the control plane's code still reaches**, which is
 * what Stage 2 of plan 261223a has to copy or replace before the two can be
 * apart. An entry that stops being true fails, so it only shrinks. The app has
 * no such list: it may reach nothing (`scripts/control-plane.ts` is its way).
 */
const DICTATION = { why: "the dashboard borrows the app's microphone", stage2: "copy the closure (D3); tests/fleet-imports.test.ts has all of it" };
const WORKTREES = { why: "where worktrees live is the app's rule", stage2: "copy the leaf, with a test against the app's" };
const IS_MAIN = { why: "was this file run or imported", stage2: "copy" };
const CODE_CROSSINGS: Record<string, { reaches: readonly string[]; why: string; stage2: string }> = {
  "infra/hetzner/provision.sh": { reaches: ["scripts/prune-old-screenshots.ts", "scripts/worktree-sweep-daily.ts"], why: "it writes box-tidy's advice and the worktree sweep's unit", stage2: "the unit runs in the app's checkout; the advice names it" },
  "infra/hetzner/systemd/worktree-sweep.service": { reaches: ["scripts/worktree-sweep-daily.ts"], why: "the sweep is the app's, on the box's timer", stage2: "the unit runs in the app's checkout" },
  "scripts/claude-accounts.ts": { reaches: ["src/is-main.ts"], ...IS_MAIN },
  "scripts/claude-session-move.ts": { reaches: ["src/is-main.ts"], ...IS_MAIN },
  "scripts/gjd-remote-env.ts": { reaches: ["src/db/ssl.ts"], why: "whether a database URL is this machine's", stage2: "copy isLocalDatabaseUrl" },
  "scripts/run-claude.ts": { reaches: ["src/is-main.ts"], ...IS_MAIN },
  "scripts/run-codex.ts": { reaches: ["src/is-main.ts"], ...IS_MAIN },
  "scripts/subagent-cli.ts": { reaches: ["src/env.ts"], why: "the wrappers load .env.local before they look for a CLI", stage2: "copy, and give the new checkout its own .env.local" },
  "vitest.control-plane.config.ts": { reaches: ["vitest.config.ts"], why: "importing it is what admits a run and gives it a temp root, setup files and worker cap", stage2: "replace what it supplies, or two repos start runs without seeing each other" },
  "tools/fleet/actions.ts": { reaches: ["scripts/worktree-check.ts", "scripts/worktree-remove.ts", "scripts/worktree-roots.ts"], why: `${WORKTREES.why}, and so is removing one safely`, stage2: `${WORKTREES.stage2}; the two commands are named and run from the app's primary checkout, which tests/fleet-remove-worktree-two-repos.test.ts proves with two repos` },
  "tools/fleet/collect.ts": { reaches: ["scripts/worktree-roots.ts"], ...WORKTREES },
  "tools/fleet/routes-actions.ts": { reaches: ["scripts/worktree-roots.ts"], ...WORKTREES },
  "tools/fleet/routes-transcribe.ts": { reaches: ["src/dictation-limits.ts"], ...DICTATION },
  "tools/fleet/transcribe.ts": { reaches: ["src/dictation-fillers.ts", "src/dictation-limits.ts"], ...DICTATION },
  "tools/fleet/vocabulary.ts": { reaches: ["src/vocabulary.ts"], ...DICTATION },
  "tools/fleet/web/src/DictationControl.tsx": { reaches: ["src/web/mic-recording.ts", "src/web/useDictation.ts", "src/web/useDictationField.ts"], ...DICTATION },
  "tools/fleet/web/src/dictation-client.ts": { reaches: ["src/dictation-limits.ts", "src/web/transcriber.ts"], ...DICTATION },
  "tools/overseer/recovery-view.ts": { reaches: ["scripts/worktree-roots.ts"], ...WORKTREES },
};

/** Files whose `import()` takes a path worked out at run time, each read by hand and none reaching across. */
const COMPUTED_IMPORTS: readonly string[] = [
  "evals/chat-commands/run.ts",
  "evals/cost/audit-261005/break-the-scan.ts",
  "evals/extraction/comments-arms.mts",
  "evals/extraction/comments-short-post.mts",
  "evals/guide/run.ts",
  "evals/pdf/bylines.mts",
  "evals/pdf/minimal-metadata/cheap-model-spike.mts",
  "evals/pdf/minimal-metadata/no-model-spike.mjs",
  "evals/shelf-topic-clusters/hier.ts",
  "evals/shelf-topic-clusters/replay-shelf.ts",
  "evals/shelf-topic-clusters/widen-stored.ts",
  "scripts/cost-analysis-chart.ts",
  "scripts/eval/skim-coverage-eval.ts",
  "scripts/remote-smoke-browser.mjs",
];

/** Data about files: who spends money, and which files an idea touches. Their strings are not something they run. */
const REGISTERS: readonly string[] = ["src/spend-declarations.ts", "tools/overseer/idea-queue-seed.ts"];

const SHELL = /\.(sh|service)$/;

/** A script handed to a program in a shell line, and what stands before it in the path. */
const SHELL_RUN =
  /(?:^|[\s"'=/])(?:tsx|node|bash|sh|exec|source|\.)\s+(?:-\S+\s+)*["']?([^\s"';|)]*?)((?:scripts|tools|infra|src|evals)\/[\w./-]+\.(?:ts|mts|mjs|js|sh|py))/g;

/**
 * What one file of code reaches on the other side: its imports of every kind,
 * and the scripts it names as a whole string, or runs in a shell line.
 *
 * It cannot see a path built at run time, one inside a longer string (printed
 * advice, mostly), or `package.json`, which both sides share.
 */
function codeCrossings(file: string, source: string): string[] {
  const controlPlane = CONTROL_PLANE_CODE.test(file);
  const reached = new Set<string>();
  const reach = (target: string): void => {
    if (!/^(tests|node_modules)\//.test(target) && CONTROL_PLANE_CODE.test(target) !== controlPlane) reached.add(target);
  };
  if (SHELL.test(file)) {
    for (const line of source.split("\n")) {
      if (/^\s*(#|\/\/)/.test(line)) continue;
      for (const [, before = "", script = ""] of line.matchAll(SHELL_RUN)) {
        /* The app's one setting for where the control plane is. */
        if (!before.startsWith("${COORDINATOR_DIR:-")) reach(script);
      }
    }
    return [...reached].sort();
  }
  const { imports, literals, joined } = readSource(file, source);
  for (const target of imports) reach(target);
  if (REGISTERS.includes(file)) return [...reached].sort();
  for (const text of [...literals, ...joined]) {
    /* While the two suites share a repo, the app's side has to know this name to tell them apart. */
    if (text === CONTROL_PLANE_CONFIG) continue;
    if (!/^[\w./-]+\.(ts|tsx|mts|mjs|js|sh|py)$/.test(text)) continue;
    /* From the checkout's root, or from the file itself as in `new URL("./x.ts", import.meta.url)`. */
    const fromRoot = text.replace(/^(\.{0,2}\/)+/, "");
    for (const named of text.startsWith(".") ? [fromRoot, path.join(path.dirname(file), text)] : [fromRoot]) {
      const script = [named, named.replace(/\.js$/, ".ts")].find((p) => existsSync(path.join(ROOT, p)));
      if (script !== undefined) reach(script);
    }
  }
  return [...reached].sort();
}

/** Every file of code in the checkout, uncommitted ones included. Tests have CROSSINGS, and docs run nothing. */
const CODE = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1e8 })
  .split("\0")
  .filter((file) => (TEST_CODE.test(file) || SHELL.test(file)) && !/^(tests|docs)\//.test(file) && existsSync(path.join(ROOT, file)));

describe("the code on each side", () => {
  it("has the app reaching nothing of the control plane's, and the control plane only what CODE_CROSSINGS says", () => {
    expect(CODE.length).toBeGreaterThan(1000);
    const actual: Record<string, string[]> = {};
    for (const file of CODE) {
      const reaches = codeCrossings(file, readFileSync(path.join(ROOT, file), "utf8"));
      if (reaches.length > 0) actual[file] = reaches;
    }
    expect(
      actual,
      "Code reaches across the line. In the app, run the control plane's script through scripts/control-plane.ts. " +
        "In the control plane, ask the app by command through tools/fleet/app-command.ts, or add it to CODE_CROSSINGS here with the reason and what Stage 2 does about it.",
    ).toEqual(Object.fromEntries(Object.entries(CODE_CROSSINGS).map(([file, c]) => [file, [...c.reaches].sort()])));
  }, 120_000);

  it("lists only the control plane's files, so that the app's exceptions stay at none", () => {
    expect(Object.keys(CODE_CROSSINGS).filter((file) => !CONTROL_PLANE_CODE.test(file))).toEqual([]);
  });

  it("knows every import() whose target it cannot read", () => {
    const computed = CODE.filter((file) => TEST_CODE.test(file) && read(file).computed).sort();
    expect(computed, "Read what the new one imports. If it is on its own side of the line, add it to COMPUTED_IMPORTS.").toEqual([...COMPUTED_IMPORTS].sort());
  }, 120_000);

  /* Each kind of edge, both ways, so that no kind can go unread without a red here. */
  const APP = "scripts/example.ts";
  const TOOL = "tools/fleet/example.ts";
  it.each([
    ["an import", APP, 'import { x } from "../tools/fleet/health.js";', "tools/fleet/health.ts"],
    ["a type-only import", APP, 'import type { X } from "../tools/fleet/health.js";', "tools/fleet/health.ts"],
    ["a type named inline", APP, 'type X = import("../tools/fleet/health.js").HealthReport;', "tools/fleet/health.ts"],
    ["a re-export", APP, 'export * from "../tools/fleet/health.js";', "tools/fleet/health.ts"],
    ["a dynamic import", APP, 'await import("../tools/fleet/health.js");', "tools/fleet/health.ts"],
    ["a require", APP, 'require("../tools/fleet/health.js");', "tools/fleet/health.ts"],
    ["a script it runs", APP, 'spawnSync("npx", ["tsx", "scripts/box-notify.ts"]);', "scripts/box-notify.ts"],
    ["a script joined from pieces", APP, 'spawnSync("npx", ["tsx", path.join(ROOT, "scripts", "box-notify.ts")]);', "scripts/box-notify.ts"],
    ["a script under a directory worked out at run time", APP, 'spawnSync("npx", ["tsx", `${root}/scripts/box-notify.ts`]);', "scripts/box-notify.ts"],
    ["a script beside it", APP, 'new URL("./box-notify.ts", import.meta.url);', "scripts/box-notify.ts"],
    ["a script a shell line runs", "scripts/example.sh", "npx tsx scripts/box-notify.ts post", "scripts/box-notify.ts"],
    ["an import, the other way", TOOL, 'import { x } from "../../src/env.js";', "src/env.ts"],
    ["a type-only import, the other way", TOOL, 'import type { X } from "../../src/env.js";', "src/env.ts"],
    ["a dynamic import, the other way", TOOL, 'await import("../../src/env.js");', "src/env.ts"],
    ["a script it runs, the other way", TOOL, 'spawnSync("npx", ["tsx", "scripts/readiness-report.ts"]);', "scripts/readiness-report.ts"],
    ["a script a unit runs", "infra/hetzner/systemd/example.service", "ExecStart=/x/node_modules/.bin/tsx scripts/readiness-report.ts", "scripts/readiness-report.ts"],
  ])("sees %s", (_kind, file, source, target) => {
    expect(codeCrossings(file, source)).toEqual([target]);
  });

  it("does not take a comment, a sentence or the setting's own path for a crossing", () => {
    expect(codeCrossings(APP, '/* scripts/box-notify.ts */ console.log("run npx tsx scripts/box-notify.ts yourself");')).toEqual([]);
    expect(codeCrossings("scripts/example.sh", '# npx tsx scripts/box-notify.ts\nnpx tsx "${COORDINATOR_DIR:-.}/scripts/tmux-job.ts"')).toEqual([]);
  });
});

describe("filtersOfTheOtherSuite", () => {
  const app = ["tests/deploy-ready.test.ts", "tests/fleet-readiness.test.ts"];
  const controlPlane = ["tests/fleet-readiness-route.test.ts", "tests/overseer-queue.test.ts"];
  const strays = (...filters: string[]) => filtersOfTheOtherSuite(filters, app, controlPlane, "/repo", "/repo");

  it.each([
    "tests/fleet-readiness-route.test.ts",
    "/repo/tests/fleet-readiness-route.test.ts:12",
    "fleet-readiness-route.test.ts",
    "./tests/Overseer-Queue",
    "overseer",
  ])("names %s, which vitest would drop without a word beside a filter that matches", (filter) => {
    expect(strays("deploy-ready.test.ts", filter)).toEqual([filter]);
  });

  it("leaves alone a filter that finds something here, or nothing anywhere", () => {
    expect(strays("deploy", "fleet-readiness", "tests/", "no-such-test")).toEqual([]);
  });

  it("reads a relative path from where vitest was started", () => {
    expect(filtersOfTheOtherSuite(["../tests/overseer-queue.test.ts"], app, controlPlane, "/repo", "/repo/src")).toEqual(["../tests/overseer-queue.test.ts"]);
  });

  it.each([
    ["the app's", ["--project", "unit", "deploy-partial-evidence.test.ts", "fleet-readiness-route.test.ts"], "fleet-readiness-route.test.ts"],
    ["the control plane's", ["--config", CONTROL_PLANE_CONFIG, "fleet-readiness-route.test.ts", "deploy-partial-evidence.test.ts"], "deploy-partial-evidence.test.ts"],
  ])("stops a real vitest that was given both, in %s suite", (_, argv, stray) => {
    const ran = spawnSync(process.execPath, [path.join(ROOT, "node_modules/vitest/vitest.mjs"), "list", "--filesOnly", ...argv], { cwd: ROOT, encoding: "utf8" });
    expect(ran.status).not.toBe(0);
    expect(ran.stderr).toContain(`not in this suite: ${stray}`);
  }, 60_000);
});
