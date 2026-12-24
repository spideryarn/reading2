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

import { readinessReport } from "../scripts/readiness-report.js";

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

it.each([["snapshot"], ["streak", "--dev-sha", "0".repeat(40)]])("%s looks at the store once: what it says of the store and what it read there are one reading", (...args) => {
  let opened = 0;
  const report = readinessReport(args, ROOT, () => {
    opened += 1;
    return opened === 1 ? { kind: "refused", why: "the first look failed" } : { kind: "open", dir: "/s", read: () => ({ readings: [], unreadable: [], filesInWindow: 0 }) };
  });
  expect(opened).toBe(1);
  expect(report.store).toEqual({ kind: "refused", why: "the first look failed" });
  if (report.kind === "readiness-streak") expect(report.streak).toEqual({ kind: "unknown", why: "the first look failed" });
  else expect(report.snapshot).toMatchObject({ verdict: { kind: "unknown" }, diagnostics: { storeRefused: "the first look failed" } });
});
