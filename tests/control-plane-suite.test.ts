/**
 * **The control plane's suite runs under the same protections as the app's**,
 * checked from inside one of its workers. It borrows them by importing
 * vitest.config.ts, and a borrowed protection that stopped arriving would look
 * like a green run. The app's own checks of these are in its suite, which is a
 * different process.
 */
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, it } from "vitest";

import { ACCOUNT_ROUTING_VARIABLES } from "./helpers/account-neutral-env.js";
import { UNIT_LANE_POISON, UNIT_LANE_STORAGE_POISON } from "./helpers/unit-lane-poison.js";
import { providerGuardInstalled } from "./setup/provider-guard.js";
import { RUN_TEMP_PREFIX } from "./setup/run-temp-root.js";

it("may not call a paid provider", () => {
  expect(providerGuardInstalled()).toBe(true);
});

it("has no database and no storage", () => {
  expect(process.env.DATABASE_URL).toBe(UNIT_LANE_POISON);
  expect(process.env.SUPABASE_URL).toBe(UNIT_LANE_STORAGE_POISON);
});

it("puts temp files in this run's own directory", () => {
  expect(path.basename(tmpdir()).startsWith(`${RUN_TEMP_PREFIX}${process.ppid}-`)).toBe(true);
});

/* Cannot fail on a runner that carries none of them; tests/account-neutral-env.test.ts says why. */
it("does not carry the runner's account", () => {
  const inherited = ACCOUNT_ROUTING_VARIABLES.filter((name) => /^(CLAUDE|CODEX)_/.test(name) && !name.endsWith("_API_KEY"));
  expect(inherited.filter((name) => process.env[name] !== undefined)).toEqual([]);
});
