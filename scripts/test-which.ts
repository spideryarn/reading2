/**
 * Which test files does this change touch?
 *
 *   npm run test:which                      # everything changed since origin/dev, committed or not
 *   npm run test:which -- src/web/foo.ts    # these files instead
 *   npm run test:which -- --run             # run all three lists as well
 *
 * It says what to run **first**. It is not a proof that the rest pass:
 * docs/project/testing.md § Which suites does my change touch.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { isMain } from "../src/is-main.js";
import { readControlPlaneTests } from "./test-suites.js";

export interface Which {
  /** Changed test files, and suites that import, mock or name a changed file. */
  direct: string[];
  /** Suites that import something in between which imports, or (a test helper) names, a changed file. */
  near: string[];
  /** Suites that name a folder or variable path holding a changed file, themselves or through a helper. */
  folder: string[];
  /** For each changed file, how many suites it alone puts in `direct` and `near`. */
  reach: Map<string, number>;
}

const isSuite = (file: string): boolean => /^tests\/.*\.test\.tsx?$/.test(file);
const isCode = (file: string): boolean => /\.m?[jt]sx?$/.test(file);

/**
 * The module specifiers in a file, type-only imports left out.
 *
 * Regular expressions, not the parser in tests/helpers/ts-ast.ts: that takes
 * about 16 s over this tree and these take about one. The price is an import
 * quoted in a comment counted as real, which only adds a suite.
 */
function specifiersOf(text: string): string[] {
  const code = text
    .replace(/\btypeof\s+import\([^)]*\)/g, "")
    .replace(/\b(?:import|export)\s+type\s[^"'`;=()]*?\bfrom\s*["'][^"'\n]+["']/g, "")
    .replace(/\b(?:import|export)\s*\{([^{}]*)\}\s*from\s*["'][^"'\n]+["']/g, (all, names: string) =>
      names.split(",").every((n) => /^\s*(type\s|$)/.test(n)) && names.trim() !== "" ? "" : all,
    );
  const found = [
    ...code.matchAll(/\b(?:from|import)\s*["']([^"'\n]+)["']/g),
    ...code.matchAll(/\b(?:import|mock|doMock|importActual)\s*(?:<[^()]*>)?\(\s*["'`]([^"'`\n]+)["'`]/g),
  ];
  return found.map((m) => m[1] ?? "");
}

function resolveSpecifier(from: string, spec: string, known: ReadonlySet<string>): string | null {
  const bare = spec.replace(/\?.*$/, "");
  let base: string;
  if (bare.startsWith("@/")) base = path.posix.join("src/web", bare.slice(2));
  else if (bare.startsWith(".")) base = path.posix.join(path.posix.dirname(from), bare);
  else return null;
  const stem = base.replace(/\.jsx?$/, "");
  const candidates = [`${stem}.ts`, `${stem}.tsx`, base, `${base}/index.ts`, `${base}/index.tsx`];
  return candidates.find((c) => known.has(c)) ?? null;
}

/** A lone word such as `"src"` is as often an HTML attribute, so it is a folder only in a file that lists one. */
const LISTS_A_FOLDER = /readdir|\bglob(Sync)?\(|ls-files|opendir/;

/** Every quoted path in a test, as a repo path: `"../src/a.ts"`, `"src", "a.ts"` and `"src/web/**"` included. */
function pathsNamed(file: string, text: string): Set<string> {
  const named = new Set<string>();
  const listsFolders = LISTS_A_FOLDER.test(text);
  // A variable fixture name still tells us which folder the suite reads.
  for (const m of text.matchAll(/`([\w@.*/[\]-]+\/)\$\{/g)) {
    const prefix = m[1]!.replace(/\/+$/, "");
    if (/^[./]*$/.test(prefix)) continue;
    named.add(prefix.startsWith(".") ? path.posix.join(path.posix.dirname(file), prefix) : prefix);
  }
  /* The second pass reads `path.join(ROOT, "src", "web")` as one path. */
  for (const source of [text, text.replace(/["'`]\s*,\s*["'`]/g, "/")]) {
    for (const m of source.matchAll(/["'`]([\w@.*/[\]-]+)["'`]/g)) {
      const quoted = (m[1] ?? "").replace(/\/\*.*$/, "").replace(/(.)\/+$/, "$1");
      if (/^[./]*$/.test(quoted)) continue; // `".."` on its way to the repo root
      if (quoted.startsWith(".")) named.add(path.posix.join(path.posix.dirname(file), quoted));
      else if (listsFolders || /[./]/.test(quoted)) named.add(path.posix.normalize(quoted));
    }
  }
  return named;
}

/** Who imports each file, and which files under tests/ name each path. */
function buildGraph(files: ReadonlyMap<string, string>, known: ReadonlySet<string>) {
  const importers = new Map<string, Set<string>>();
  const namers = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string, file: string): void => {
    const set = map.get(key);
    if (set) set.add(file);
    else map.set(key, new Set([file]));
  };
  for (const [file, text] of files) {
    for (const spec of specifiersOf(text)) {
      const target = resolveSpecifier(file, spec, known);
      if (target && target !== file) add(importers, target, file);
    }
    if (file.startsWith("tests/")) for (const name of pathsNamed(file, text)) add(namers, name, file);
  }
  return { importers, namers };
}

/**
 * @param files every code file in the tree, repo path to text
 * @param changed repo paths, including ones that no longer exist: whoever
 *   still names a deleted or renamed file's old path is what broke
 */
export function whichSuites(files: ReadonlyMap<string, string>, changed: readonly string[]): Which {
  const { importers, namers } = buildGraph(files, new Set([...files.keys(), ...changed]));
  const importing = (among: Iterable<string>): string[] => [...among].flatMap((f) => [...(importers.get(f) ?? [])]);
  const direct = new Set<string>();
  const near = new Set<string>();
  const folder = new Set<string>();
  const reach = new Map<string, number>();
  for (const file of changed) {
    const first = new Set([...(importers.get(file) ?? []), ...(namers.get(file) ?? [])]);
    if (files.has(file)) first.add(file);
    const second = importing(first);
    for (const f of first) if (isSuite(f)) direct.add(f);
    for (const f of second) if (isSuite(f)) near.add(f);
    reach.set(file, new Set([...first, ...second].filter(isSuite)).size);
    for (let dir = path.posix.dirname(file); dir !== "."; dir = path.posix.dirname(dir)) {
      const readers = namers.get(dir) ?? [];
      for (const f of [...readers, ...importing(readers)]) if (isSuite(f)) folder.add(f);
    }
  }
  const without = (set: Set<string>, ...seen: Set<string>[]): string[] =>
    [...set].filter((f) => !seen.some((s) => s.has(f))).sort();
  return { direct: [...direct].sort(), near: without(near, direct), folder: without(folder, direct, near), reach };
}

const ROOT = path.resolve(import.meta.dirname, "..");
const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
const paths = (out: string): string[] => out.split("\0").filter(Boolean);

/** Committed, staged, unstaged and untracked. `--no-renames` gives a rename as both its paths. */
export function changedFiles(root: string): string[] {
  const base = git(root, "merge-base", "HEAD", "origin/dev").trim();
  return [
    ...new Set([
      ...paths(git(root, "diff", "--no-renames", "--name-only", "-z", base)),
      ...paths(git(root, "diff", "--cached", "--no-renames", "--name-only", "-z", base)),
      ...paths(git(root, "ls-files", "--others", "--exclude-standard", "-z")),
    ]),
  ].sort();
}

/** The app's half of a selection and the control plane's, each with the command that will take it. */
export function suiteRuns(selected: readonly string[], controlPlane: readonly string[]): { command: string; args: string[]; files: string[] }[] {
  return [
    { command: "npx", args: ["vitest", "run"], files: selected.filter((f) => !controlPlane.includes(f)) },
    { command: "npm", args: ["run", "test:control-plane", "--"], files: selected.filter((f) => controlPlane.includes(f)) },
  ];
}

export function main(argv: string[], root = ROOT): number {
  const unknown = argv.filter((a) => a.startsWith("-") && a !== "--run");
  if (unknown.length > 0) {
    console.error(`Unknown option ${unknown.join(" ")}. Usage: npm run test:which -- [--run] [files…]`);
    return 2;
  }
  const named = argv.filter((a) => a !== "--run").map((a) => path.relative(root, path.resolve(a)));
  if (named.some((f) => f === ".." || f.startsWith(`..${path.sep}`) || path.isAbsolute(f))) {
    console.error("Files must be inside the repository.");
    return 2;
  }
  const tree = [...new Set(paths(git(root, "ls-files", "-co", "--exclude-standard", "-z")))];
  const changed = named.length === 0 ? changedFiles(root) : named.flatMap((file) => {
    const full = path.join(root, file);
    if (!existsSync(full)) console.log(`${file} is not on disk: looking for whoever still names it.`);
    else if (statSync(full).isDirectory()) return tree.filter((f) => file === "" || f.startsWith(`${file}/`));
    return [file];
  });
  const files = new Map<string, string>();
  for (const file of tree) {
    if (isCode(file) && existsSync(path.join(root, file))) files.set(file, readFileSync(path.join(root, file), "utf8"));
  }
  const { direct, near, folder, reach } = whichSuites(files, changed);

  console.log(`${changed.length} changed file(s)${named.length === 0 ? " against origin/dev, uncommitted ones included" : ""}.`);
  const list = (title: string, suites: string[]): void =>
    console.log(`\n${title}: ${suites.length}\n${suites.map((s) => `  ${s}`).join("\n")}`);
  list("1. Changed tests, and suites that import, mock or name a changed file", direct);
  list("2. Suites within two imports of one", near);
  list("3. Suites that read a folder or variable path holding one as text", folder);
  for (const [file, count] of reach) {
    if (count > 100) console.log(`\n${file} is imported so widely that it alone brings in ${count} of these.`);
  }

  const command = (suites: string[]): string =>
    suiteRuns(suites, readControlPlaneTests(root) ?? [])
      .filter((r) => r.files.length > 0)
      .map((r) => [r.command, ...r.args, ...r.files].join(" "))
      .join("\n");
  if (direct.length > 0) console.log(`\nList 1:\n${command(direct)}`);
  const selected = [...direct, ...near, ...folder];
  if (near.length + folder.length > 0) console.log(`\nAll three lists:\n${command(selected)}`);
  console.log("\nThis is what to run first, not a proof that the other suites pass.");

  if (selected.length === 0) console.log("NO SUITE SELECTED, so there is nothing to run and nothing was tested.");
  if (!argv.includes("--run")) return 0;
  if (selected.length === 0) return 2;
  /* Each suite refuses the other's files, so a change that touches both needs
     two runs: one after the other, to keep the load of one. Both run whatever
     the first says, and the first failure is the answer. */
  let status = 0;
  for (const { command: program, args, files: suites } of suiteRuns(selected, readControlPlaneTests(root) ?? [])) {
    if (suites.length === 0) continue;
    const run = spawnSync(program, [...args, ...suites], { cwd: root, stdio: "inherit" });
    if (run.error) console.error(`vitest did not complete: ${run.error.message}`);
    status ||= run.error ? 1 : (run.status ?? 1);
  }
  return status;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
