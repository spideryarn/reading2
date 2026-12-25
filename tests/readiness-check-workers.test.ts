/**
 * The readiness loop's check takes half the machine when the box is quiet, and
 * leaves the box's own cap in charge when it is not.
 * docs/plans/261223c-readiness-check-takes-half-a-quiet-box.md.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

import { checkWorkersEnv } from "../scripts/readiness-loop.js";
import { quietBoxWorkers } from "../tools/readiness/readiness-loop.js";
import { halfTheMachine } from "../vitest-admission.js";

const cores = 16;
const wanted = 8;

test("a quiet box gives the check the workers it wants", () => {
  expect(quietBoxWorkers({ load1: 3, cores, deployRunning: false, wanted })).toBe(8);
});

test("the last load with room is taken, and the first without is not", () => {
  expect(quietBoxWorkers({ load1: 8, cores, deployRunning: false, wanted })).toBe(8);
  expect(quietBoxWorkers({ load1: 8.01, cores, deployRunning: false, wanted })).toBeNull();
});

test("a deploy keeps the box however low the load is", () => {
  expect(quietBoxWorkers({ load1: 0, cores, deployRunning: true, wanted })).toBeNull();
});

test("the environment carries the number, and nothing at all when the cap should apply", () => {
  const roomy = { load1: 0, cores: 1024, deployRunning: false };
  expect(checkWorkersEnv(roomy, undefined)).toEqual({ VITEST_MAX_WORKERS: String(halfTheMachine()) });
  // An empty variable means unset everywhere else, so it does here too.
  expect(checkWorkersEnv(roomy, " ")).toEqual({ VITEST_MAX_WORKERS: String(halfTheMachine()) });
  expect(checkWorkersEnv({ ...roomy, deployRunning: true }, undefined)).toEqual({});
});

test("a number chosen by whoever started the loop is not replaced", () => {
  expect(checkWorkersEnv({ load1: 0, cores: 1024, deployRunning: false }, "3")).toEqual({});
});

test("the loop launches its check with that environment", () => {
  // Pins the production wiring; tick's injected boundaries are exercised in readiness-loop.test.ts.
  const root = fileURLToPath(new URL("..", import.meta.url));
  const loop = readFileSync(path.join(root, "scripts/readiness-loop.ts"), "utf8");
  expect(loop).toMatch(/const workers = deps.checkWorkersEnv\(\{ load1, cores: availableParallelism\(\), deployRunning: liveDeploy\(\) !== null \}\);/);
  // The load is read before the loop's own builds can raise it.
  expect(loop.indexOf("const load1 = loadavg()")).toBeGreaterThan(0);
  expect(loop.indexOf("const load1 = loadavg()")).toBeLessThan(loop.indexOf("prepareRunner(runner, preparation, target);"));
  expect(loop).toMatch(/runReadinessCheck\(runner, decision\.sha, store, \{ \.\.\.stamped, \.\.\.workers \}, /);
});
