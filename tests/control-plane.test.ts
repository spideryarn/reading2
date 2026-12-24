/**
 * **The app asking the control plane by command** (plan 261223a, slice 1e), with a
 * real child on the other side: a stand-in checkout whose scripts answer well,
 * badly or not at all. What the real commands print is the control plane's test,
 * tests/box-commands.test.ts.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { askControlPlane, CONTROL_PLANE_DIR_VAR, controlPlaneScript, type Question } from "../scripts/control-plane.js";
import { boxNotifier } from "../scripts/worktree-sweep-notify.js";
import { readBoxHealth } from "../tools/readiness/box-health.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIR = mkdtempSync(path.join(tmpdir(), "control-plane-"));
afterAll(() => rmSync(DIR, { recursive: true, force: true }));
mkdirSync(path.join(DIR, "scripts"));
symlinkSync(path.join(ROOT, "node_modules"), path.join(DIR, "node_modules"));

const ENV: NodeJS.ProcessEnv = { PATH: process.env["PATH"], TMPDIR: tmpdir(), [CONTROL_PLANE_DIR_VAR]: DIR };

/** Put `code` where the control plane would keep `name`. */
const script = (name: string, code: string): void => writeFileSync(path.join(DIR, "scripts", name), code);
const prints = (document: unknown): string => `console.log(${JSON.stringify(JSON.stringify(document))})`;

const question = (over: Partial<Question<number>> = {}): Question<number> => ({
  what: "the number",
  script: "number.ts",
  args: [],
  timeoutMs: 30_000,
  maxBytes: 10_000,
  kind: "number",
  schema: 1,
  parse: ({ n }) => (typeof n === "number" ? n : null),
  ...over,
});

describe("controlPlaneScript", () => {
  it("is this checkout until something names another", () => {
    expect(controlPlaneScript("control-plane.ts", {})).toEqual({
      ok: true,
      value: { dir: ROOT, cmd: path.join(ROOT, "node_modules/.bin/tsx"), args: [path.join(ROOT, "scripts/control-plane.ts")] },
    });
    script("number.ts", "");
    expect(controlPlaneScript("number.ts", ENV)).toMatchObject({ ok: true, value: { dir: DIR } });
  });

  it.each([
    ["a relative path", { [CONTROL_PLANE_DIR_VAR]: "../coordinator" }, "is not an absolute path"],
    ["a checkout without the script", { [CONTROL_PLANE_DIR_VAR]: DIR }, "has no scripts/gone.ts"],
    ["this checkout, once the code has moved", {}, "has no scripts/gone.ts"],
  ])("refuses %s, naming the variable to set", (_, env, why) => {
    const found = controlPlaneScript("gone.ts", env);
    expect(found.ok).toBe(false);
    expect(!found.ok && found.why).toContain(why);
    expect(!found.ok && found.why).toContain(CONTROL_PLANE_DIR_VAR);
  });
});

describe("askControlPlane", () => {
  it("reads one document, and hands over its input", () => {
    script("number.ts", 'import { readFileSync } from "node:fs"; console.log(JSON.stringify({ kind: "number", schema: 1, n: Number(readFileSync(0, "utf8")) }))');
    expect(askControlPlane(question({ input: "42" }), ENV)).toEqual({ ok: true, value: 42 });
  });

  it.each<[string, string, Partial<Question<number>>, string]>([
    ["a non-zero exit, even over a good document", `${prints({ kind: "number", schema: 1, n: 1 })}; console.error("no dashboard"); process.exitCode = 3`, {}, "exit 3: no dashboard"],
    ["silence", "", {}, "did not print one JSON document"],
    ["bad JSON", 'console.log("{")', {}, "did not print one JSON document"],
    ["another kind", prints({ kind: "letter", schema: 1, n: 1 }), {}, 'printed "letter"'],
    ["a schema from the future", prints({ kind: "number", schema: 2, n: 1 }), {}, "schema 2 and this build reads 1"],
    ["a bad field", prints({ kind: "number", schema: 1, n: "1" }), {}, "a part this build cannot read"],
    ["too much output", 'console.log("x".repeat(50_000))', {}, "more than 10000 bytes"],
    ["a deadline", "setInterval(() => {}, 1000)", { timeoutMs: 1_500 }, "1500 ms deadline"],
  ])("says why it has no answer: %s", (_, code, over, why) => {
    script("number.ts", code);
    const asked = askControlPlane(question(over), ENV);
    expect(asked.ok).toBe(false);
    expect(!asked.ok && asked.why).toContain("could not read the number, because");
    expect(!asked.ok && asked.why).toContain(why);
  });
});

describe("what the command is given and what it may say back", () => {
  it("is told where things are, and nothing else of this process's", () => {
    script("number.ts", "console.error(Object.keys(process.env).sort().join(' ')); process.exitCode = 1");
    const asked = askControlPlane(question(), { ...ENV, HOME: DIR, LANG: "C", MY_TOKEN: "x", DATABASE_URL_PROD: "x", WHATEVER: "x" });
    const why = asked.ok ? "" : asked.why;
    expect(why).toMatch(/HOME LANG .*PATH.* TMPDIR/);
    expect(why).not.toMatch(/MY_TOKEN|DATABASE_URL_PROD|WHATEVER/);
  });

  it("has a credential it printed taken out", () => {
    script("number.ts", "console.error('connect postgres://reader:hunter2@db.example/app failed'); process.exitCode = 1");
    const asked = askControlPlane(question(), ENV);
    expect(!asked.ok && asked.why).toContain("db.example/app failed");
    expect(!asked.ok && asked.why).not.toContain("hunter2");
  });
});

describe("the box's health, for the readiness loop", () => {
  it("is what the control plane says", () => {
    script("box-health-report.ts", prints({ schema: 1, kind: "box-health", level: "strained", reasons: ["load is high"] }));
    expect(readBoxHealth(ENV)).toEqual({ level: "strained", reasons: ["load is high"] });
  });

  it.each([
    ["a level it does not know", { level: "fine", reasons: ["x"] }],
    ["ok without a reason", { level: "ok", reasons: [] }],
  ])("is unknown, never ok, for %s", (_, verdict) => {
    script("box-health-report.ts", prints({ schema: 1, kind: "box-health", ...verdict }));
    expect(readBoxHealth(ENV)).toMatchObject({ level: "unknown", reasons: [expect.stringContaining("could not read the box's health")] });
  });

  it("is unknown when the command is not there", () => {
    rmSync(path.join(DIR, "scripts", "box-health-report.ts"));
    expect(readBoxHealth(ENV)).toMatchObject({ level: "unknown", reasons: [expect.stringContaining("has no scripts/box-health-report.ts")] });
  });
});

describe("the sweep's notifier", () => {
  it("calls no answer from `prepare` not sent, and no answer from `post` uncertain", () => {
    /* `post` may have been stopped after the message went. */
    script("box-notify.ts", "process.exitCode = 1");
    expect(boxNotifier(ENV).prepare("x").kind).toBe("not-sent");
    expect(boxNotifier(ENV).post({}, "Overseer").kind).toBe("uncertain");
  });

  it("hands the envelope back exactly as it came", () => {
    script(
      "box-notify.ts",
      `import { readFileSync } from "node:fs";
       const input = readFileSync(0, "utf8");
       const outcome = process.argv[2] === "prepare" ? { kind: "ready", envelope: { z: 1, a: input }, to: "Overseer" } : { kind: "not-sent", why: input };
       console.log(JSON.stringify({ schema: 1, kind: "box-notify", outcome }));`,
    );
    const prepared = boxNotifier(ENV).prepare("needs judging");
    if (prepared.kind !== "ready") throw new Error(prepared.why);
    expect(boxNotifier(ENV).post(prepared.envelope, prepared.to)).toEqual({
      kind: "not-sent",
      why: '{"envelope":{"z":1,"a":"needs judging"},"to":"Overseer"}',
    });
  });
});
