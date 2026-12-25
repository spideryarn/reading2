/**
 * `npm run test:which` — which suites a change touches. An invented tree, not
 * today's: the answer for the real one changes with every commit.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { changedFiles, main, whichSuites, suiteRuns } from "../scripts/test-which.js";

vi.mock("node:child_process", async (original) => {
  const actual = await original<typeof import("node:child_process")>();
  return { ...actual, execFileSync: vi.fn(actual.execFileSync), spawnSync: vi.fn(actual.spawnSync) };
});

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

describe("CLI selection", () => {
  const runInTree = (run: (root: string) => void) => {
    const root = mkdtempSync(path.join(tmpdir(), "test-which-cli-"));
    mkdirSync(path.join(root, "tests"));
    mkdirSync(path.join(root, "src"));
    writeFileSync(path.join(root, "src/a.css"), "");
    writeFileSync(path.join(root, "tests/guard.test.ts"), 'readdirSync("src");');
    vi.mocked(execFileSync).mockReturnValueOnce("src/a.css\0tests/guard.test.ts\0");
    vi.mocked(spawnSync).mockReturnValueOnce({ pid: 0, output: [], stdout: "", stderr: "", status: 0, signal: null });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try { run(root); } finally {
      log.mockRestore();
      vi.mocked(execFileSync).mockReset().mockImplementation(execFileSyncActual);
      vi.mocked(spawnSync).mockReset().mockImplementation(spawnSyncActual);
      rmSync(root, { recursive: true, force: true });
    }
  };
  // Retain the real implementations for the git integration cases below.
  const execFileSyncActual = vi.mocked(execFileSync).getMockImplementation()!;
  const spawnSyncActual = vi.mocked(spawnSync).getMockImplementation()!;

  it("--run includes the known folder guard even when no suite imports the changed file", () => {
    runInTree((root) => {
      expect(main([path.join(root, "src/a.css"), "--run"], root)).toBe(0);
      expect(spawnSync).toHaveBeenCalledWith("npx", ["vitest", "run", "tests/guard.test.ts"], expect.anything());
    });
  });

  it("naming the repo directory selects its suites", () => {
    runInTree((root) => {
      expect(main([root, "--run"], root)).toBe(0);
      expect(spawnSync).toHaveBeenCalledWith("npx", ["vitest", "run", "tests/guard.test.ts"], expect.anything());
    });
  });

  it("rejects an outside path before walking its parents forever", () => {
    runInTree((root) => {
      const dirname = path.posix.dirname;
      const guard = vi.spyOn(path.posix, "dirname").mockImplementation((file) => {
        if (file === "..") throw new Error("Parent walk cannot progress: dirname('..') is '..'");
        return dirname(file);
      });
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        expect(main([path.join(root, "../outside.ts"), "--run"], root)).toBe(2);
        expect(spawnSync).not.toHaveBeenCalled();
      } finally { guard.mockRestore(); error.mockRestore(); }
    });
  });

  it("a runner error cannot return success even when the child status is zero", () => {
    runInTree((root) => {
      vi.mocked(spawnSync).mockReset().mockReturnValueOnce({
        pid: 0, output: [], stdout: "", stderr: "", status: 0, signal: null, error: new Error("EPERM"),
      });
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      try { expect(main([path.join(root, "tests/guard.test.ts"), "--run"], root)).toBe(1); }
      finally { error.mockRestore(); }
    });
  });

  it("--run gives each suite its own command, because each refuses the other's files", () => {
    expect(suiteRuns(["tests/a.test.ts", "tests/fleet.test.ts"], ["tests/fleet.test.ts"])).toEqual([
      { command: "npx", args: ["vitest", "run"], files: ["tests/a.test.ts"] },
      { command: "npm", args: ["run", "test:control-plane", "--"], files: ["tests/fleet.test.ts"] },
    ]);
  });

  it("--run refuses an empty selection without starting vitest", () => {
    runInTree((root) => {
      expect(main([path.join(root, "absent.md"), "--run"], root)).toBe(2);
      expect(spawnSync).not.toHaveBeenCalled();
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining("NO SUITE SELECTED"));
    });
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

  it("includes readers of a template path's known folder, directly or through a helper", () => {
    const files = {
      // biome-ignore lint/suspicious/noTemplateCurlyInString: This is fixture source containing an interpolation.
      "tests/jats.test.ts": 'readFileSync(new URL(`./fixtures/europe-pmc/${id}.xml`, import.meta.url));',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: This is fixture source containing an interpolation.
      "tests/helpers/fixtures.ts": 'readFileSync(`evals/extraction/fixtures/${name}.html`);',
      "tests/extraction.test.ts": 'import "./helpers/fixtures.js";',
    };
    expect(which(files, "tests/fixtures/europe-pmc/PMC4595480.xml").folder).toEqual(["tests/jats.test.ts"]);
    expect(which(files, "evals/extraction/fixtures/paper.html").folder).toEqual(["tests/extraction.test.ts"]);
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
  /* Construct a root-level path: a missing file under src/ still selects folder guards. */
  const absent = ["no-such-file", process.pid, "md"].join(".");
  const run = spawnSync("npx", ["tsx", "scripts/test-which.ts", absent, "--run"], {
    cwd: path.resolve(import.meta.dirname, ".."),
    encoding: "utf8",
  });
  expect(run.stdout).toContain("NO SUITE SELECTED");
  expect(run.status).toBe(2);
}, 120_000);
