/** Two small file writes the readiness code needs. The control plane has its own copies: the two are separate programs. */
import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, openSync, renameSync, writeSync } from "node:fs";

/** `writeSync` may write less than it was given, and says so only in its return value. */
export function writeAll(fd: number, text: string): void {
  const buffer = Buffer.from(text, "utf8");
  let written = 0;
  while (written < buffer.length) {
    const wrote = writeSync(fd, buffer, written, buffer.length - written);
    if (wrote <= 0) throw new Error(`wrote ${wrote} of ${buffer.length - written} remaining bytes`);
    written += wrote;
  }
}

/**
 * Write a sibling, flush it, then rename it over the target, so a reader never
 * sees half a file. The directory's own flush makes the rename durable, and is
 * best-effort: not every platform lets you open a directory.
 */
export function writeAtomically(path: string, directory: string, text: string): void {
  const temp = `${path}.tmp-${process.pid}-${randomUUID()}`;
  const fd = openSync(temp, "w");
  try {
    writeAll(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(temp, path);
  try {
    const dir = openSync(directory, "r");
    try {
      fsyncSync(dir);
    } finally {
      closeSync(dir);
    }
  } catch {
    /* The rename still happened. */
  }
}
