/**
 * **The control plane's own suite**: `npm run test:control-plane`.
 *
 * The tests of the fleet dashboard, the Overseer, gjd-remote, the agent wrappers
 * and the box, listed in tests/control-plane-tests.json. They leave with that
 * code in Stage 2 of docs/plans/261223a; docs/project/testing.md § Two suites.
 *
 * **Importing the app's config is what admits this run.** Evaluating it asks for
 * memory, journals a refusal, clears the runner's account variables and makes the
 * run's temp root, exactly as `npm test` does. Stage 2 has to replace what it
 * supplies: that, and the setup files, which import `src/env.ts`.
 *
 * One lane, with Postgres and Storage poisoned: nothing here may need either.
 */
import { defineConfig } from "vitest/config";

import { ALIAS, COMMON, CONTROL_PLANE, PARALLEL_WORKERS, UNIT_SETUP } from "./vitest.config.js";

export default defineConfig({
  resolve: { alias: ALIAS },
  test: {
    ...COMMON,
    name: "control-plane",
    include: [...CONTROL_PLANE],
    setupFiles: UNIT_SETUP,
    maxWorkers: PARALLEL_WORKERS,
  },
});
