/** The readiness loop's one-at-a-time lock, whose file an older build may be holding. */
import { closeSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

import { describeLockRefusal, releaseLock, stillOurs, takeLock, type HeldLock } from "../tools/readiness/loop-lock.js";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "loop-lock-"));
  file = path.join(dir, "readiness-loop.lock");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const NOW = new Date("2026-12-24T00:00:00.000Z");
function take(): HeldLock {
  const got = takeLock(file, () => NOW);
  if (!got.ok) throw new Error(describeLockRefusal(got.refusal, file));
  return got.lock;
}
/** A record as the build before slice 1e wrote it. */
const record = (pid: number): string => `{"pid":${pid},"instanceId":"5f0c","hostname":"box","startedAt":"2026-12-23T00:00:00.000Z"}\n`;
/** Above every platform's largest pid. */
const DEAD = 2 ** 30;

it("writes the record an older build reads", () => {
  const lock = take();
  const { instanceId, ...rest } = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  expect(rest).toEqual({ pid: process.pid, hostname: hostname(), startedAt: NOW.toISOString() });
  expect(instanceId).toBe(lock.holder.instanceId);
  releaseLock(lock, file);
  expect(existsSync(file)).toBe(false);
});

it("refuses while an older build's loop is alive, and leaves its file alone", () => {
  writeFileSync(file, record(process.pid));
  expect(takeLock(file, () => NOW)).toMatchObject({ ok: false, refusal: { reason: "already-running", holder: { instanceId: "5f0c" } } });
  expect(readFileSync(file, "utf8")).toBe(record(process.pid));
});

it("takes over from a dead holder, and never from a file it cannot read", () => {
  writeFileSync(file, record(DEAD));
  releaseLock(take(), file);
  writeFileSync(file, "");
  expect(takeLock(file, () => NOW)).toMatchObject({ ok: false, refusal: { reason: "lock-unreadable" } });
});

it("knows it has lost the lock, by a new file or by a new record, and then removes nothing", () => {
  const lock = take();
  expect(stillOurs(lock, file)).toBe(true);
  writeFileSync(file, record(process.pid));
  expect(stillOurs(lock, file)).toBe(false);
  rmSync(file);
  expect(stillOurs(lock, file)).toBe(false);
  writeFileSync(file, `${JSON.stringify(lock.holder)}\n`);
  expect(stillOurs(lock, file)).toBe(false);
  releaseLock(lock, file);
  expect(existsSync(file)).toBe(true);
  expect(() => closeSync(lock.fd)).toThrow();
});
