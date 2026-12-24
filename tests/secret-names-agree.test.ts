/**
 * What a test worker may not hold, and what an agent's child may not see, are one
 * rule in two programs: tests/helpers/secret-names.ts and scripts/subagent-cli.ts.
 * Goes when Stage 2 of plan 261223a puts them in two repos.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, it } from "vitest";

import { holdsSecret as wrappers } from "../scripts/subagent-cli.js";
import { holdsSecret as tests } from "./helpers/secret-names.js";

const rules = (file: string): string[] =>
  readFileSync(path.resolve(import.meta.dirname, "..", file), "utf8").match(/^const SECRET_\w+ = .+$/gm) ?? [];

it("the two copies of the secret-name rule are the same", () => {
  expect(rules("tests/helpers/secret-names.ts")).toHaveLength(4);
  expect(rules("tests/helpers/secret-names.ts")).toEqual(rules("scripts/subagent-cli.ts"));
  const names = ["PGPASSWORD", "SSH_AUTH_SOCK", "OPENAI_API_KEY", "DATABASE_URL", "HTTPS_PROXY", "AUTHOR", "KEYBOARD_LAYOUT", "XDG_SESSION_TYPE", "PATH", "DATABASE_URL_PROD"];
  expect(names.map((name) => tests(name, ""))).toEqual([true, true, true, true, true, false, false, false, false, true]);
  expect(names.map((name) => wrappers(name, ""))).toEqual(names.map((name) => tests(name, "")));
  for (const both of [tests, wrappers]) expect(both("ANYTHING", "postgres://u:p@h/db")).toBe(true);
});
