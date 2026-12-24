/**
 * A git checkout in a temporary directory holding exactly what `entries` import,
 * and this checkout's dependencies. For running one of the app's or the control
 * plane's commands without it reading this checkout's own logs and worktrees.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { graphFrom, ROOT } from "./import-graph.js";

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** A PATH whose tmux says only where it was told to look, so a test needs none installed and can see that it was told. */
export function pathWithTmuxStandIn(scratch: string): string {
  const bin = path.join(scratch, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, "tmux"), '#!/bin/sh\necho "stand-in tmux, sockets in ${TMUX_TMPDIR:-the default place}" >&2\nexit 1\n', { mode: 0o755 });
  return `${bin}:${process.env["PATH"]}`;
}

/** What `entry` reaches, relative to this checkout. */
export const reachedBy = (entry: string): string[] => graphFrom(entry).map((file) => path.relative(ROOT, path.resolve(ROOT, file)));

export function temporaryCheckout(dir: string, origin: string, entries: readonly string[]): string {
  mkdirSync(dir, { recursive: true });
  for (const file of new Set(entries.flatMap(reachedBy))) {
    if (file.startsWith("..") || file.includes("node_modules")) continue;
    cpSync(path.join(ROOT, file), path.join(dir, file), { recursive: true });
  }
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}\n');
  writeFileSync(path.join(dir, ".gitignore"), "node_modules\n");
  symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"));
  git(dir, "init", "-q", "-b", "dev");
  git(dir, "remote", "add", "origin", origin);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", path.basename(dir));
  return dir;
}
