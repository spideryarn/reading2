/**
 * Requests for a full readiness run: how a batch of commits gets one run rather
 * than one each. `npm run readiness:request` writes them and
 * `scripts/readiness-loop.ts` spends them.
 * docs/plans/261225a-full-test-runs-on-request-one-per-batch.md
 *
 * **One file per request, never one file rewritten.** The loop deletes exactly
 * the files it read, so a request made between its read and its delete has a
 * name the loop never saw, and survives. One shared file would need a lock.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import path from "node:path";

import { writeAtomically } from "./write-atomically.js";

export type FullRunRequest = {
  /** The file's name, which is the request's identity. */
  file: string;
  atMs: number;
  /** Who asked and why: for the log only. Null when the file would not read. */
  by: string | null;
  why: string | null;
};

const FILE = /^(\d{13})-[0-9a-f]{8}\.json$/;

export function requestsDir(readinessDir: string): string {
  if (!path.isAbsolute(readinessDir)) throw new Error("FLEET_READINESS_DIR must be absolute, so every checkout requests runs in the same store");
  return path.join(readinessDir, "full-run-requests");
}

export function addRequest(readinessDir: string, by: string, why: string | null, nowMs: number): FullRunRequest {
  const dir = requestsDir(readinessDir);
  mkdirSync(dir, { recursive: true });
  const file = `${String(nowMs).padStart(13, "0")}-${randomBytes(4).toString("hex")}.json`;
  writeAtomically(path.join(dir, file), dir, `${JSON.stringify({ by, why })}\n`);
  return { file, atMs: nowMs, by, why };
}

function textField(value: unknown, name: string): string | null {
  const field = typeof value === "object" && value !== null ? (value as Record<string, unknown>)[name] : undefined;
  return typeof field === "string" ? field : null;
}

/**
 * Every waiting request, oldest first. A file whose contents will not parse is
 * still a request: its name says when, and dropping it would lose somebody's run.
 */
export function readRequests(readinessDir: string): FullRunRequest[] {
  const dir = requestsDir(readinessDir);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return names.sort().flatMap((file): FullRunRequest[] => {
    const at = FILE.exec(file)?.[1];
    if (at === undefined) return [];
    let body: unknown = null;
    try {
      body = JSON.parse(readFileSync(path.join(dir, file), "utf8"));
    } catch {
      /* Named below as unreadable. */
    }
    return [{ file, atMs: Number(at), by: textField(body, "by"), why: textField(body, "why") }];
  });
}

/** Spend exactly these requests. Throws if one cannot be deleted, so a run is never started on a request that would start another. */
export function takeRequests(readinessDir: string, requests: readonly FullRunRequest[]): void {
  for (const { file } of requests) {
    try {
      unlinkSync(path.join(requestsDir(readinessDir), file));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}

export const describeRequests = (requests: readonly FullRunRequest[]): string =>
  requests.map((r) => `${r.by ?? "a request that would not read"}${r.why === null ? "" : ` (${r.why})`}`.replace(/\s+/g, " ")).join(", ");
