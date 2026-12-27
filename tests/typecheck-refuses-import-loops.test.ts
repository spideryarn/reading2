/**
 * **`npm run typecheck` refuses an import loop, and never hides one result behind the other.**
 *
 * Two loops reached `dev` on one day because the only check that saw them was
 * one sessions do not run
 * (docs/postmortems/261024m-import-cycles-closed-by-a-new-caller.md).
 *
 * It runs the real `scripts/typecheck.ts` over a scratch repository, because the
 * whole of this one takes most of a minute. The script finds its root from its
 * own path, so a copy checks the tree it was copied into.
 */
import { spawnSync } from "node:child_process";
import { closeSync, cpSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";

import { parseTypecheck } from "../tools/readiness/readiness-parse.js";

const REPO = path.resolve(import.meta.dirname, "..");
const { cycles: CYCLES } = JSON.parse(readFileSync(path.join(REPO, "package.json"), "utf8")).scripts as { cycles: string };

const LOOP = {
  "src/one.ts": 'import { two } from "./two.js";\nexport const one = (): number => two();\n',
  "src/two.ts": 'import { one } from "./one.js";\nexport const two = (): number => one();\n',
};
const CLEAN = {
  "src/one.ts": 'import { two } from "./two.js";\nexport const one = (): number => two();\n',
  "src/two.ts": "export const two = (): number => 2;\n",
};

let dir: string | null = null;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

function typecheck(files: Record<string, string>, cycles = CYCLES) {
  dir = mkdtempSync(path.join(tmpdir(), "typecheck-loops-"));
  for (const sub of ["src", "extension/src"]) mkdirSync(path.join(dir, sub), { recursive: true });
  mkdirSync(path.join(dir, "scripts"));
  for (const file of ["scripts/typecheck.ts", "biome.jsonc", ".gitignore"]) cpSync(path.join(REPO, file), path.join(dir, file));
  symlinkSync(path.join(REPO, "node_modules"), path.join(dir, "node_modules"), "dir");
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module", scripts: { cycles } }));
  writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { strict: true, module: "nodenext", target: "esnext", skipLibCheck: true, types: ["node"] },
      include: ["src", "extension", "scripts"],
    }),
  );
  for (const [file, text] of Object.entries(files)) writeFileSync(path.join(dir, file), text);
  // Synchronous pipe capture can return EPERM after the child has run in a
  // sandbox. Match check-steps.test.ts: capture to files, retaining the deploy
  // gate's stdout-then-stderr order.
  const stdout = path.join(dir, "stdout.log");
  const stderr = path.join(dir, "stderr.log");
  const out = openSync(stdout, "w");
  const err = openSync(stderr, "w");
  try {
    const run = spawnSync(process.execPath, ["--import", "tsx", "scripts/typecheck.ts"], {
      cwd: dir,
      stdio: ["ignore", out, err],
      timeout: 60_000,
    });
    if (run.error) throw run.error;
    return { code: run.status, out: `${readFileSync(stdout, "utf8")}${readFileSync(stderr, "utf8")}` };
  } finally {
    closeSync(out);
    closeSync(err);
  }
}

const lastLines = (out: string) => out.trimEnd().split("\n").slice(-20).join("\n");

it("passes a tree with no loop, and says it looked", () => {
  const { code, out } = typecheck(CLEAN);
  expect(out).toMatch(/^✓ no import loops \(\d+ files\)$/m);
  expect(code, out).toBe(0);
});

it("fails on a loop and names its files where the deploy gate will show them", () => {
  const { code, out } = typecheck(LOOP);
  expect(code, out).toBe(1);
  expect(lastLines(out)).toMatch(/✗ import loop.*src\/one\.ts, src\/two\.ts/);
  // Readiness still reads a finished run of one project with no type errors.
  expect(parseTypecheck(out)).toEqual({ counts: { kind: "typecheck", projects: 1, errors: 0 }, hasFooter: true });
});

it("reports a type error and a loop from the same run", () => {
  const { code, out } = typecheck({ ...LOOP, "src/three.ts": 'export const three: number = "3";\n' });
  expect(code, out).toBe(1);
  expect(lastLines(out)).toContain("src/three.ts(1,14): error TS2322");
  expect(lastLines(out)).toMatch(/✗ import loop.*src\/one\.ts, src\/two\.ts/);
});

it("names every file when there are more loops than Biome prints by default", () => {
  const many: Record<string, string> = {};
  for (let i = 0; i < 12; i++) {
    many[`src/a${i}.ts`] = `import { b } from "./b${i}.js";\nexport const a = (): number => b();\n`;
    many[`src/b${i}.ts`] = `import { a } from "./a${i}.js";\nexport const b = (): number => a();\n`;
  }
  const { code, out } = typecheck({ ...CLEAN, ...many });
  expect(code, out).toBe(1);
  const named = /✗ import loop: (.*)/.exec(out)?.[1]?.split(", ");
  expect(named?.sort()).toEqual(Object.keys(many).sort());
});

it("sees a loop in the extension as well as in src", () => {
  const inExtension = Object.fromEntries(Object.entries(LOOP).map(([file, text]) => [file.replace("src/", "extension/src/"), text]));
  const { code, out } = typecheck({ ...CLEAN, ...inExtension });
  expect(code, out).toBe(1);
  expect(out).toMatch(/✗ import loop.*extension\/src\/one\.ts, extension\/src\/two\.ts/);
});

it("finishes with the coverage line readiness takes as proof that the run ended", () => {
  const { code, out } = typecheck(CLEAN);
  expect(code, out).toBe(0);
  expect(out.trimEnd().split("\n").at(-1)).toMatch(/^✓ all \d+ source files are covered by some project$/);
});

it("still fails on a type error alone", () => {
  const { code, out } = typecheck({ ...CLEAN, "src/three.ts": 'export const three: number = "3";\n' });
  expect(code, out).toBe(1);
  expect(out).toContain("✓ no import loops");
});

for (const [how, command] of [["crashed", "exit 3"], ["exited 0 having checked nothing", "exit 0"]] as const) {
  it(`fails when the loop check ${how}, without calling it a loop`, () => {
    const { code, out } = typecheck(CLEAN, command);
    expect(code, out).toBe(1);
    expect(out).toContain("✗ the import loop check did not finish");
    expect(out).not.toContain("✗ import loop:");
  });
}
