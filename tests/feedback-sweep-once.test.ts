/**
 * **A feedback sweep is a success only if it read the list.** The model can end
 * well having stopped at a command that failed, so the wrapper wants the receipt
 * overseer-feedback.ts leaves. The real wrapper is run, against a stand-in for
 * run-claude that lists or does not.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, expect, it } from "vitest";

const WRAPPER = path.resolve(import.meta.dirname, "..", "scripts/overseer-tools/feedback-sweep-once.sh");
const dir = mkdtempSync(path.join(tmpdir(), "feedback-sweep-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** `gate` stands in for overseer-feedback-gate.ts: by default it finds one thing. */
const WORK = `echo 'report spya-aaaaaa: no note'; exit 0`;

function sweep(name: string, runClaude: string, gate = WORK) {
  const home = path.join(dir, name);
  const scratch = path.join(home, "scratch");
  const bin = path.join(home, "code/spideryarn2/node_modules/.bin");
  mkdirSync(bin, { recursive: true });
  mkdirSync(scratch);
  writeFileSync(path.join(bin, "tsx"), `#!/bin/sh\ncase "$1" in\n*overseer-feedback-gate.ts) ${gate};;\n*run-claude.ts) touch '${home}/claude-ran'\n${runClaude};;\n*) exit 99;;\nesac\n`);
  chmodSync(path.join(bin, "tsx"), 0o755);
  const ran = spawnSync("/bin/bash", [WRAPPER], { encoding: "utf8", env: { PATH: process.env["PATH"], HOME: home, OVERSEER_SCRATCH: scratch } });
  return { status: ran.status, scratch, claudeRan: existsSync(path.join(home, "claude-ran")), log: readFileSync(path.join(home, "code/spideryarn2/logs/feedback-sweep-loop.log"), "utf8") };
}

const LISTS = `printf 'unswept: 0 reports, 0 addenda (since 2026-12-01)\\ncomplete\\n' > "$OVERSEER_FEEDBACK_RECEIPT"`;

it("succeeds when the list was read", () => {
  expect(sweep("listed", LISTS).status).toBe(0);
});

it("fails, and says so, when run-claude ended well and the list was never read", () => {
  const ran = sweep("not-listed", "exit 0");
  expect(ran.status).toBe(3);
  expect(ran.log).toContain("never read the feedback list");
});

it.each([
  ["empty, as a full disk leaves it", ': > "$OVERSEER_FEEDBACK_RECEIPT"'],
  ["a directory", 'mkdir "$OVERSEER_FEEDBACK_RECEIPT"'],
  ["the start of a tally", 'printf "unswept: 1" > "$OVERSEER_FEEDBACK_RECEIPT"'],
  ["a tally with nothing to say it was finished", 'echo "unswept: 0 reports, 0 addenda (since x)" > "$OVERSEER_FEEDBACK_RECEIPT"'],
  ["something else's words", 'echo yesterday > "$OVERSEER_FEEDBACK_RECEIPT"'],
])("fails, and does not say the list was never read, when the receipt is %s", (_name, leaves) => {
  const ran = sweep(`bad-${leaves.replace(/\W/g, "")}`, leaves);
  expect(ran.status).toBe(3);
  expect(ran.log).toContain("is not a feedback list's receipt");
  expect(ran.log).not.toContain("never read the feedback list");
});

it("says so when the list was read and only its receipt could not be written", () => {
  const ran = sweep("unwritten", 'while [ "$1" != --activity-log ]; do shift; done; echo "but its receipt could not be written: ENOSPC" > "$2"');
  expect(ran.status).toBe(3);
  expect(ran.log).toContain("its receipt could not be written");
  expect(ran.log).not.toContain("never read the feedback list");
});

it("gives each sweep a receipt, a debrief and a log of its own, two in one minute included", () => {
  const paths = [1, 2, 3].map(() => {
    const seen = path.join(dir, "seen");
    rmSync(path.join(dir, "again"), { recursive: true, force: true });
    expect(sweep("again", `echo "$OVERSEER_FEEDBACK_RECEIPT" > '${seen}'; ${LISTS}; while [ "$1" != --output ]; do shift; done; echo "$2 $4" >> '${seen}'`).status).toBe(0);
    return readFileSync(seen, "utf8").trim().split(/\s+/);
  });
  expect(new Set(paths.flat()).size).toBe(9);
});

it("keeps run-claude's own failure", () => {
  expect(sweep("failed", `${LISTS}; exit 7`).status).toBe(7);
});

it("starts no Claude when the gate finds nothing, and says so in the log", () => {
  const ran = sweep("quiet", LISTS, "exit 10");
  expect(ran).toMatchObject({ status: 0, claudeRan: false });
  expect(ran.log).toContain("nothing to do");
});

it.each([1, 2, 126, 127, 137])("fails, and starts no Claude, when the gate exits %i: it could not tell", (code) => {
  const ran = sweep(`gate-${code}`, LISTS, `echo 'no database' >&2; exit ${code}`);
  expect(ran.claudeRan).toBe(false);
  expect(ran.status).not.toBe(0);
  expect(ran.log).toMatch(/FAILED: .*could not tell/);
  expect(ran.log).toContain("no database");
});

it("gives Claude the prompt and what the gate found, and loads no connected tools", () => {
  const seen = path.join(dir, "prompt-seen");
  const ran = sweep("prompted", `echo "$@" > '${seen}'; ${LISTS}; while [ "$1" != --prompt-file ]; do shift; done; cat "$2" >> '${seen}'`);
  expect(ran).toMatchObject({ status: 0, claudeRan: true });
  const given = readFileSync(seen, "utf8");
  expect(given).toContain("You are the feedback sweep");
  expect(given).toContain("report spya-aaaaaa: no note");
  expect(given.split("\n")[0]).not.toMatch(/--mcp|sentry/i);
});
