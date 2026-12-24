/**
 * `npm run test:which` — which suites a change touches. An invented tree, not
 * today's: the answer for the real one changes with every commit.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { changedFiles, whichSuites } from "../scripts/test-which.js";

const which = (files: Record<string, string>, ...changed: string[]) =>
  whichSuites(new Map(Object.entries(files)), changed);

describe("list 1: suites that touch a changed file themselves", () => {
  it.each([
    ["an import", 'import { a } from "../src/a.js";'],
    ["an import over several lines", 'import {\n  a,\n  type B,\n} from "../src/a.js";'],
    ["a bare import", 'import "../src/a.js";'],
    ["a dynamic import", 'const { a } = await import("../src/a.js");'],
    ["a mock", 'vi.mock("../src/a.js", () => ({}));'],
    ["a mock given as an import", 'vi.mock(import("../src/a.js"), () => ({}));'],
    ["a late mock", 'vi.doMock("../src/a.js");'],
    ["the real module behind a mock", 'await vi.importActual<typeof import("../src/a.js")>("../src/a.js");'],
    ["its path in quotes", 'readFileSync(join(repo, "src/a.ts"));'],
    ["its path from the test", 'new URL("../src/a.ts", import.meta.url);'],
    ["its path in pieces", 'path.join(ROOT, "src", "a.ts");'],
  ])("%s", (_name, text) => {
    expect(which({ "src/a.ts": "", "tests/x.test.ts": text }, "src/a.ts").direct).toEqual(["tests/x.test.ts"]);
  });

  it.each([
    ["import type", 'import type { A } from "../src/a.js";'],
    ["export type", 'export type { A } from "../src/a.js";'],
    ["a clause of nothing but types", 'import { type A, type B } from "../src/a.js";'],
  ])("not %s, which is gone at run time", (_name, text) => {
    const found = which({ "src/a.ts": "", "tests/x.test.ts": text }, "src/a.ts");
    expect([...found.direct, ...found.near, ...found.folder]).toEqual([]);
  });

  it("a type-only import does not swallow the real one after it", () => {
    const text = 'import type { B } from "../src/b.js";\nimport { a } from "../src/a.js";';
    expect(which({ "src/a.ts": "", "src/b.ts": "", "tests/x.test.ts": text }, "src/a.ts").direct).toEqual([
      "tests/x.test.ts",
    ]);
  });

  it("the changed test itself, but not one that was deleted", () => {
    expect(which({ "tests/x.test.ts": "" }, "tests/x.test.ts", "tests/gone.test.ts").direct).toEqual([
      "tests/x.test.ts",
    ]);
  });

  it("whoever still imports a path that no longer exists", () => {
    const files = { "src/new.tsx": "", "tests/x.test.ts": 'vi.mock("../src/old.js", () => ({}));' };
    expect(which(files, "src/old.tsx", "src/new.tsx").direct).toEqual(["tests/x.test.ts"]);
  });

  it("through the @/ alias", () => {
    const files = { "src/web/ui/b.tsx": "", "tests/x.test.ts": 'import { B } from "@/ui/b";' };
    expect(which(files, "src/web/ui/b.tsx").direct).toEqual(["tests/x.test.ts"]);
  });
});

describe("lists 2 and 3", () => {
  const chain = {
    "src/a.ts": "",
    "src/b.ts": 'import "./a.js";',
    "src/c.ts": 'import "./b.js";',
    "tests/one.test.ts": 'import "../src/a.js"; import "../src/b.js";',
    "tests/two.test.ts": 'import "../src/b.js";',
    "tests/three.test.ts": 'import "../src/c.js";',
  };

  it("two imports away is near, three is not, and a suite is listed once", () => {
    expect(which(chain, "src/a.ts")).toMatchObject({
      direct: ["tests/one.test.ts"],
      near: ["tests/two.test.ts"],
      folder: [],
    });
    expect(which(chain, "src/a.ts").reach.get("src/a.ts")).toBe(2);
  });

  it("a suite whose helper names the file is near", () => {
    const files = {
      "tests/helpers/css.ts": 'export const css = read("src/web/a.css");',
      "tests/x.test.ts": 'import { css } from "./helpers/css.js";',
    };
    expect(which(files, "src/web/a.css").near).toEqual(["tests/x.test.ts"]);
  });

  it("the way to the repo root is not a reading of tests/", () => {
    const files = {
      "tests/helpers/root.ts": 'path.resolve(import.meta.dirname, "..", "..");',
      "tests/x.test.ts": 'import { ROOT } from "./helpers/root.js";',
    };
    expect(which(files, "tests/other.test.ts").folder).toEqual([]);
  });

  it("a suite that reads a folder above the file, itself or through a helper", () => {
    const files = {
      "tests/a.test.ts": 'readdirSync(path.join(ROOT, "src", "web"));',
      "tests/b.test.ts": 'glob("src/web/**");',
      "tests/c.test.ts": 'import { srcFiles } from "./helpers/walk.js";',
      "tests/helpers/walk.ts": 'readdirSync(path.join(ROOT, "src"));',
      "tests/other.test.ts": 'readdirSync("src/store");',
      "tests/attribute.test.ts": 'expect(img.getAttribute("src")).toBe("x");',
    };
    expect(which(files, "src/web/styles/a.css").folder).toEqual([
      "tests/a.test.ts",
      "tests/b.test.ts",
      "tests/c.test.ts",
    ]);
  });
});

it("changedFiles: committed, staged, unstaged, untracked, deleted, and both names of a rename", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "test-which-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir });
  const write = (file: string, text: string) => writeFileSync(path.join(dir, file), text);
  try {
    git("init", "-q");
    mkdirSync(path.join(dir, "src"));
    for (const f of ["same", "committed", "staged", "unstaged", "deleted", "old name"]) write(`src/${f}.ts`, `${f}\n`);
    git("add", ".");
    git("commit", "-qm", "base");
    git("update-ref", "refs/remotes/origin/dev", "HEAD");
    write("src/committed.ts", "changed\n");
    git("commit", "-qam", "mine");
    write("src/staged.ts", "changed\n");
    git("mv", "src/old name.ts", "src/new name.ts");
    git("add", "src/staged.ts");
    write("src/staged.ts", "staged\n"); // put back on disk, still changed in the index
    write("src/unstaged.ts", "changed\n");
    write("src/untracked.ts", "");
    renameSync(path.join(dir, "src/deleted.ts"), path.join(dir, "elsewhere.txt"));
    expect(changedFiles(dir)).toEqual([
      "elsewhere.txt",
      "src/committed.ts",
      "src/deleted.ts",
      "src/new name.ts",
      "src/old name.ts",
      "src/staged.ts",
      "src/unstaged.ts",
      "src/untracked.ts",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("--run with nothing selected says so and does not exit as a pass", () => {
  /* The name is put together here so that this file does not name it. */
  const absent = ["src", `no-such-file-${process.pid}.ts`].join("/");
  const run = spawnSync("npx", ["tsx", "scripts/test-which.ts", absent, "--run"], {
    cwd: path.resolve(import.meta.dirname, ".."),
    encoding: "utf8",
  });
  expect(run.stdout).toContain("NO SUITE SELECTED");
  expect(run.status).toBe(2);
}, 120_000);
