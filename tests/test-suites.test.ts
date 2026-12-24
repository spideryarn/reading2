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
 * What the *code* imports across the line is slice 1e's guard, not this one.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { createVitest } from "vitest/node";
import { describe, expect, it } from "vitest";

import { CONTROL_PLANE_LIST, filesOfTheOtherSuite, readControlPlaneTests } from "../scripts/test-suites.js";
import { type AstNode, dynamicImportSpec, parseSource, walkAst } from "./helpers/ts-ast.js";
import { TEST_LANES } from "./store-migration-registry.js";

const ROOT = path.resolve(import.meta.dirname, "..");

/** The code that moves to the control plane's own repo in Stage 2 of plan 261223a. */
const CONTROL_PLANE_CODE =
  /^(tools\/(fleet|overseer)\/|infra\/hetzner\/|vite\.fleet\.config\.ts$|scripts\/(gjd-remote|overseer|fleet-|box-|remote-smoke-|run-claude|run-codex|subagent-cli|claude-accounts|tmux-job|launch-dir|check-cloud-init|attention-eval))/;

/**
 * **Every file under `tests/` that reaches across, what it reaches, and why it
 * may.** Both directions. An entry that stops being true fails too, so this
 * shrinks as the two sides come apart; at Stage 2 every one must be answered.
 */
const CROSSINGS: Record<string, { reaches: readonly string[]; why: string }> = {
  /* The app's suite, reaching the control plane. */
  "tests/changelog-before-deploy.test.ts": { reaches: ["scripts/run-claude.ts"], why: "release notes spawn the wrapper by path; the forwarder of slice 1b answers it" },
  "tests/dictation-codes.test.ts": { reaches: ["tools/"], why: "one [mic-…] code must mean one thing in both programs; each repo keeps its own scan after Stage 2" },
  "tests/doc-links.test.ts": { reaches: ["infra/hetzner/README.md"], why: "that README is one of the docs whose links are checked" },
  "tests/feedback-unswept.test.ts": { reaches: ["tools/overseer/idea-queue.ts"], why: "scripts/feedback-unswept.ts reads the Overseer's queue; its owner is undecided" },
  "tests/helpers/scrub-secrets.ts": { reaches: ["scripts/subagent-cli.ts"], why: "isSecretName, used by every lane; a leaf the app should own a copy of" },
  "tests/no-undeclared-spend.test.ts": { reaches: ["scripts/gjd-remote-env.ts", "scripts/gjd-remote.ts", "scripts/overseer-activate.ts", "scripts/overseer.ts", "scripts/run-claude.ts", "tools/fleet/describe.ts", "tools/overseer/accounts.ts", "tools/overseer/attention-classify.ts", "tools/overseer/attention-cli.ts", "tools/overseer/codex-auth.ts", "tools/overseer/launchers.ts"], why: "the spend register covers the whole tree; the control plane needs its own at Stage 2" },
  "tests/test-workers-hold-no-secrets.test.ts": { reaches: ["scripts/subagent-cli.ts"], why: "isSecretName again" },
  "tests/vitest-memory-admission.test.ts": { reaches: ["infra/hetzner/provision.sh"], why: "the app sets a value that provisioning writes; Stage 2 leaves the box's half with provisioning" },
  "tests/vitest-worker-caps.test.ts": { reaches: ["infra/hetzner/provision.sh"], why: "the app sets a value that provisioning writes; Stage 2 leaves the box's half with provisioning" },
  "tests/worktree-roots.test.ts": { reaches: ["infra/hetzner/provision.sh"], why: "the app sets a value that provisioning writes; Stage 2 leaves the box's half with provisioning" },
  "tests/worktree-sweep-daily.test.ts": { reaches: ["scripts/box-notify.ts"], why: "the sweep tells the Overseer through the box's notifier" },

  /* The control plane's suite, reaching the app. */
  "tests/app-commands.test.ts": { reaches: ["admission-journal.ts", "scripts/admission-report.ts", "scripts/readiness-report.ts", "tools/readiness/readiness-store.ts", "tools/readiness/readiness.ts"], why: "the contract between the two, run end to end; the app's half is tests/app-report-commands.test.ts" },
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
  "tests/gjd-remote-envpolicy.test.ts": { reaches: ["src/ai-call.ts", "src/cli-ledger.ts", "src/models.ts", "src/store/ai-calls.ts"], why: "gjd-remote's own model call, which D4 drops" },
  "tests/helpers/wrapper-env.ts": { reaches: ["src/env.ts"], why: "the wrappers load the app's environment reader; Stage 2 gives them their own" },
  "tests/overseer-attention-classify.test.ts": { reaches: ["src/spend-declarations.ts"], why: "its paid call is declared in the app's register" },
  "tests/setup/provider-guard.ts": { reaches: ["src/spend-declarations.ts"], why: "which hosts cost money; the guard is shared by both suites" },
};

type Reach = { file: string; foreign: string };

const parsed = new Map<string, { imports: string[]; literals: string[] }>();

const TEST_CODE = /\.(ts|tsx|mts|mjs)$/;

/** Every module a file imports, types included and mocks too, repo-relative; and every string it holds. */
function read(file: string): { imports: string[]; literals: string[] } {
  const known = parsed.get(file);
  if (known) return known;
  const imports = new Set<string>();
  const literals: string[] = [];
  const add = (spec: unknown): void => {
    if (typeof spec !== "string") return;
    const target = resolveImport(file, spec);
    if (target !== null) imports.add(target);
  };
  const ast = parseSource(readFileSync(path.join(ROOT, file), "utf8"));
  if ((ast.errors ?? []).length > 0) throw new Error(`${file} could not be parsed, so what it reaches is unknown`);
  walkAst(ast.program, (n) => {
    if (/^(Import|Export\w*)Declaration$/.test(String(n.type))) add((n.source as AstNode | null | undefined)?.value);
    else if (n.type === "StringLiteral") literals.push(String(n.value));
    else if (n.type === "TemplateElement") literals.push(String((n.value as { cooked?: unknown }).cooked ?? ""));
    else if (n.type === "CallExpression") {
      const callee = n.callee as AstNode;
      const property = (callee.property as AstNode | undefined)?.name;
      if (typeof property === "string" && /mock|import/i.test(property)) add((n.arguments as AstNode[])[0]?.value);
    }
    add(dynamicImportSpec(n)?.spec);
  });
  const result = { imports: [...imports], literals };
  parsed.set(file, result);
  return result;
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

describe("filesOfTheOtherSuite", () => {
  const list = ["tests/fleet-a.test.ts"];

  it("names a control-plane file asked of `npm test`, however its path is written", () => {
    expect(filesOfTheOtherSuite(["node", "vitest", "run", "tests/b.test.ts", "/repo/tests/fleet-a.test.ts:12"], list)).toEqual(list);
    expect(filesOfTheOtherSuite(["node", "vitest", "run", "tests/b.test.ts", "fleet"], list)).toEqual([]);
  });

  it("names an app file asked of the control plane's suite", () => {
    const argv = ["node", "vitest", "run", "--config", "vitest.control-plane.config.ts", "tests/fleet-a.test.ts", "tests/b.test.ts"];
    expect(filesOfTheOtherSuite(argv, list)).toEqual(["tests/b.test.ts"]);
  });
});
