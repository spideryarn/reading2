/**
 * **Which test files are the control plane's**, for everything that has to agree:
 * both vitest configs, the deploy gate, and tests/test-suites.test.ts.
 *
 * `tests/control-plane-tests.json` lists them, and every other test file is the
 * app's, so no file can be in both suites or in neither. JSON because the deploy
 * reads the list of the commit it is deploying, not its own.
 * docs/project/testing.md § Two suites.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

/** Every test file under `tests/` in the checkout at `root`, of either suite. */
export function allTestFiles(root: string): string[] {
  return readdirSync(path.join(root, "tests"), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.test\.tsx?$/.test(f))
    .map((f) => `tests/${f.split(path.sep).join("/")}`);
}

/** Whether vitest's `filter` picks `file`: its own rule (`filterFiles`, vitest 4), a piece of the path in any case. */
function picks(filter: string, file: string, root: string, cwd: string): boolean {
  const named = filter.replace(/:\d+$/, "");
  if (path.isAbsolute(named) && path.join(root, file).startsWith(named)) return true;
  const relative = path.relative(root, path.resolve(cwd, named)) + (named.endsWith("/") ? "/" : "");
  return [named, relative].some((piece) => file.toLowerCase().includes(piece.toLowerCase()));
}

/**
 * The filters on a vitest command line that find nothing in this suite and something
 * in the other. vitest ignores a filter that matches nothing as long as another one
 * matches, so naming one file of each suite would be green having run half.
 */
export function filtersOfTheOtherSuite(filters: readonly string[], here: readonly string[], there: readonly string[], root: string, cwd: string): string[] {
  const finds = (filter: string, files: readonly string[]): boolean => files.some((file) => picks(filter, file, root, cwd));
  return filters.filter((filter) => !finds(filter, here) && finds(filter, there));
}
