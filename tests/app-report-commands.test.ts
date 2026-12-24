/**
 * The two commands the control plane asks this app by, run as it runs them.
 * Its own suite reads them through its own readers (tests/app-commands.test.ts);
 * this is what tells somebody changing the app that they have broken one.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..");

function ask(...args: string[]) {
  const home = mkdtempSync(path.join(tmpdir(), "app-report-"));
  const run = spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), args, {
    cwd: ROOT,
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: tmpdir() },
    timeout: 60_000,
  });
  return { ...run, home };
}

it.each([
  [["scripts/readiness-report.ts", "snapshot"], { schema: 1, kind: "readiness-snapshot", store: { kind: "absent" } }],
  [["scripts/readiness-report.ts", "streak", "--dev-sha", "0".repeat(40)], { schema: 1, kind: "readiness-streak", devSha: "0".repeat(40) }],
  [["scripts/admission-report.ts"], { schema: 1, kind: "admission", journal: { kind: "directory-absent" } }],
])("%s prints one document at the schema its readers know, and writes nothing", (args, document) => {
  const run = ask(...args);
  expect(run.status, run.stderr).toBe(0);
  expect(JSON.parse(run.stdout)).toMatchObject(document);
  expect(readdirSync(run.home)).toEqual([]);
}, 90_000);
