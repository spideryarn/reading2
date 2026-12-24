/**
 * **Which test files are the control plane's**, for everything that has to agree:
 * both vitest configs, the deploy gate, and tests/test-suites.test.ts.
 *
 * `tests/control-plane-tests.json` lists them, and every other test file is the
 * app's, so no file can be in both suites or in neither. JSON because the deploy
 * reads the list of the commit it is deploying, not its own.
 * docs/project/testing.md § Two suites.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const CONTROL_PLANE_LIST = "tests/control-plane-tests.json";
export const CONTROL_PLANE_CONFIG = "vitest.control-plane.config.ts";

/** The control plane's test files in the checkout at `root`; null in one from before the suites were split. */
export function readControlPlaneTests(root: string): readonly string[] | null {
  const file = path.join(root, CONTROL_PLANE_LIST);
  if (!existsSync(file)) return null;
  const list: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(list) || list.length === 0 || !list.every((f) => typeof f === "string")) {
    throw new Error(`${CONTROL_PLANE_LIST} is not a list of test files`);
  }
  return list as string[];
}

/**
 * The test files named on a vitest command line that the suite it starts does
 * not have. vitest ignores a filter that matches nothing as long as another one
 * matches, so naming one file of each suite would be green having run half.
 */
export function filesOfTheOtherSuite(argv: readonly string[], controlPlane: readonly string[]): string[] {
  const runningControlPlane = argv.some((a) => a.endsWith(CONTROL_PLANE_CONFIG));
  return argv
    .map((a) => /(?:^|\/)(tests\/.+\.test\.tsx?)(?::\d+)?$/.exec(a)?.[1])
    .filter((f): f is string => f !== undefined && controlPlane.includes(f) !== runningControlPlane);
}
