/**
 * The two commands the control plane asks this app by, run as it runs them.
 * Its own suite reads them through its own readers (tests/app-commands.test.ts);
 * this is what tells somebody changing the app that they have broken one.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, expect, it } from "vitest";

import { readinessReport } from "../scripts/readiness-report.js";
import { git, temporaryCheckout } from "./helpers/temporary-checkout.js";

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "app-report-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/* A copy, so that neither this checkout's own logs nor its worktrees are read. */
const APP = temporaryCheckout(path.join(scratch, "app"), "git@github.com:spideryarn/reading2.git", ["scripts/readiness-report.ts", "scripts/admission-report.ts"]);
git(APP, "update-ref", "refs/remotes/origin/dev", "HEAD");

/** What the control plane allows a snapshot: tools/fleet/app-reports.ts. Node's own default is 1 MiB. */
const MAX_BYTES = 32 * 1024 * 1024;

function ask(...args: string[]) {
  const home = mkdtempSync(path.join(scratch, "home-"));
  const run = spawnSync(path.join(APP, "node_modules/.bin/tsx"), args, {
    cwd: APP,
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: tmpdir(), TMUX_TMPDIR: scratch, SPIDERYARN_WORKTREE_ROOT: path.join(scratch, "worktrees") },
    timeout: 60_000,
    maxBuffer: MAX_BYTES,
  });
  return { ...run, home };
}

it("reads no tmux session and no worktree but the ones it is pointed at", () => {
  mkdirSync(path.join(scratch, "worktrees", "a-tree"), { recursive: true });
  const { snapshot } = JSON.parse(ask("scripts/readiness-report.ts", "snapshot").stdout);
  expect(snapshot.diagnostics).toMatchObject({ checkoutsScanned: 2, tmuxWhy: expect.stringContaining(scratch) });
}, 90_000);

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
  const report = readinessReport(args, APP, () => {
    opened += 1;
    return opened === 1 ? { kind: "refused", why: "the first look failed" } : { kind: "open", dir: "/s", read: () => ({ readings: [], unreadable: [], filesInWindow: 0 }) };
  });
  expect(opened).toBe(1);
  expect(report.store).toEqual({ kind: "refused", why: "the first look failed" });
  if (report.kind === "readiness-streak") expect(report.streak).toEqual({ kind: "unknown", why: "the first look failed" });
  else expect(report.snapshot).toMatchObject({ verdict: { kind: "unknown" }, diagnostics: { storeRefused: "the first look failed" } });
});
