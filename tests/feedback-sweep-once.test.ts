/**
 * **A feedback sweep is a success only if it read the list.** The model can end
 * well having stopped at a command that failed, so the wrapper wants the receipt
 * overseer-feedback.ts leaves. The real wrapper is run, against a stand-in for
 * run-claude that lists or does not.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, expect, it } from "vitest";

const WRAPPER = path.resolve(import.meta.dirname, "..", "scripts/overseer-tools/feedback-sweep-once.sh");
const dir = mkdtempSync(path.join(tmpdir(), "feedback-sweep-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function sweep(name: string, runClaude: string, before?: (scratch: string) => void) {
  const home = path.join(dir, name);
  const scratch = path.join(home, "scratch");
  const bin = path.join(home, "code/spideryarn2/node_modules/.bin");
  mkdirSync(bin, { recursive: true });
  mkdirSync(scratch);
  writeFileSync(path.join(bin, "tsx"), `#!/bin/sh\n${runClaude}\n`);
  chmodSync(path.join(bin, "tsx"), 0o755);
  before?.(scratch);
  const ran = spawnSync("/bin/bash", [WRAPPER], { encoding: "utf8", env: { PATH: process.env["PATH"], HOME: home, OVERSEER_SCRATCH: scratch } });
  return { status: ran.status, log: readFileSync(path.join(home, "code/spideryarn2/logs/feedback-sweep-loop.log"), "utf8") };
}

const LISTS = 'echo "unswept: 0 reports" > "$OVERSEER_FEEDBACK_RECEIPT"';

it("succeeds when the list was read", () => {
  expect(sweep("listed", LISTS).status).toBe(0);
});

it("fails, and says so, when run-claude ended well and the list was never read", () => {
  const ran = sweep("not-listed", "exit 0");
  expect(ran.status).toBe(3);
  expect(ran.log).toContain("never read the feedback list");
});

it("does not take an earlier sweep's receipt for this one's", () => {
  const ran = sweep("stale", "exit 0", (scratch) => {
    for (let minute = 0; minute < 24 * 60; minute += 1) {
      const stamp = `${String(Math.floor(minute / 60)).padStart(2, "0")}${String(minute % 60).padStart(2, "0")}`;
      writeFileSync(path.join(scratch, `fbsweep-${stamp}.listed`), "yesterday\n");
    }
  });
  expect(ran.status).toBe(3);
});

it("keeps run-claude's own failure", () => {
  expect(sweep("failed", `${LISTS}; exit 7`).status).toBe(7);
});
