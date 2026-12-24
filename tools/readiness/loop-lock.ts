/**
 * **One readiness loop at a time**, held for the loop's whole life.
 *
 * Copied from the control plane's `tools/overseer/lock.ts`, whose header has the
 * reasoning. Not `scripts/lockfile.ts`: that one cannot say "do I still hold it",
 * which the loop asks before every check, and never clears a dead holder, which
 * would leave the loop down after every hard kill.
 *
 * **The file's path and its JSON record must not change on their own.** A loop
 * started by an older build may be holding one, and a new build that could not
 * read it would run beside it.
 */
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, fstatSync, fsyncSync, openSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { hostname } from "node:os";

import { isProcessAlive } from "../../scripts/lockfile.js";
import { writeAll } from "./write-atomically.js";

/** How many times to retry after clearing a lock that named a dead process. */
const STALE_LOCK_ATTEMPTS = 3;

/** The record inside the file. The hostname and time are for a person telling a live holder from a recycled pid. */
export type LockHolder = { pid: number; instanceId: string; hostname: string; startedAt: string };

export type LockRefusal =
  | { reason: "already-running"; holder: LockHolder }
  | { reason: "lock-unreadable"; detail: string }
  | { reason: "lost-the-race" }
  | { reason: "unusable-directory"; detail: string };

/** The open descriptor is the claim; the record is who made it. */
export type HeldLock = { holder: LockHolder; fd: number };

type LockRead = { kind: "absent" } | { kind: "held"; holder: LockHolder } | { kind: "unreadable"; detail: string };

/** An unreadable lock is not an absent one: stealing it could start a second loop. */
function readLock(path: string): LockRead {
  if (!existsSync(path)) return { kind: "absent" };
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch (cause) {
    return { kind: "unreadable", detail: String(cause) };
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) return { kind: "unreadable", detail: "the lock is not an object" };
  const { pid, instanceId, hostname: host, startedAt } = json as Record<string, unknown>;
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0 || typeof instanceId !== "string" || typeof host !== "string" || typeof startedAt !== "string") {
    return { kind: "unreadable", detail: "the lock does not name a pid and an instance" };
  }
  return { kind: "held", holder: { pid, instanceId, hostname: host, startedAt } };
}

/**
 * Both the file and the record: the inode catches a lock deleted and made again,
 * the record one overwritten in place.
 */
export function stillOurs(lock: HeldLock, path: string): boolean {
  let onDisk: ReturnType<typeof statSync>;
  try {
    onDisk = statSync(path);
  } catch {
    return false;
  }
  const ours = fstatSync(lock.fd);
  if (onDisk.ino !== ours.ino || onDisk.dev !== ours.dev) return false;
  const read = readLock(path);
  return read.kind === "held" && read.holder.instanceId === lock.holder.instanceId;
}

/** Remove a lock just proved dead, and only if it is still the same record. */
function clearStaleLock(path: string, expected: LockHolder): void {
  const again = readLock(path);
  if (again.kind !== "held" || again.holder.instanceId !== expected.instanceId) return;
  try {
    unlinkSync(path);
  } catch {
    /* Somebody else cleared it first. */
  }
}

/**
 * Take the lock at `path`, or refuse. The claim is one `O_CREAT|O_EXCL` open, so
 * the kernel picks the winner. Clearing a dead holder's lock is not atomic, which
 * is why the loop goes on asking {@link stillOurs}.
 */
export function takeLock(path: string, now: () => Date): { ok: true; lock: HeldLock } | { ok: false; refusal: LockRefusal } {
  for (let attempt = 0; attempt < STALE_LOCK_ATTEMPTS; attempt += 1) {
    let fd: number;
    try {
      fd = openSync(path, "wx");
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== "EEXIST") {
        return { ok: false, refusal: { reason: "unusable-directory", detail: String(cause) } };
      }
      const existing = readLock(path);
      if (existing.kind === "unreadable") return { ok: false, refusal: { reason: "lock-unreadable", detail: existing.detail } };
      if (existing.kind === "held") {
        if (isProcessAlive(existing.holder.pid)) return { ok: false, refusal: { reason: "already-running", holder: existing.holder } };
        clearStaleLock(path, existing.holder);
      }
      continue;
    }
    const holder: LockHolder = { pid: process.pid, instanceId: randomUUID(), hostname: hostname(), startedAt: now().toISOString() };
    try {
      writeAll(fd, `${JSON.stringify(holder)}\n`);
      fsyncSync(fd);
    } catch (cause) {
      closeSync(fd);
      try {
        unlinkSync(path);
      } catch {
        /* An empty lock left behind is a refusal next time, the safe direction. */
      }
      return { ok: false, refusal: { reason: "unusable-directory", detail: String(cause) } };
    }
    return { ok: true, lock: { holder, fd } };
  }
  return { ok: false, refusal: { reason: "lost-the-race" } };
}

/** Release a lock, and remove its file only if it is still ours. */
export function releaseLock(lock: HeldLock, path: string): void {
  try {
    if (stillOurs(lock, path)) unlinkSync(path);
  } catch {
    /* Gone already. */
  }
  closeSync(lock.fd);
}

export function describeLockRefusal(refusal: LockRefusal, path: string): string {
  switch (refusal.reason) {
    case "already-running":
      return `Another writer holds ${path} (pid ${refusal.holder.pid}, started ${refusal.holder.startedAt} on ${refusal.holder.hostname}). Refusing to run beside it.`;
    case "lock-unreadable":
      return `${path} exists and names nobody (${refusal.detail}), so this cannot prove nobody is running. Check, then remove ${path}.`;
    case "lost-the-race":
      return `Another writer took ${path} at the same moment. Refusing to run beside it.`;
    case "unusable-directory":
      return `Could not take ${path}: ${refusal.detail}`;
  }
}
