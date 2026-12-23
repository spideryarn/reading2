/**
 * **What the readiness command asks of tmux and git**, with real children: a
 * `tmux` that ignores TERM, and a scratch repository. (The dashboard stopped
 * running these itself on 2026-12-23; how it runs the command, and that a slow
 * one cannot hold it up, is tests/app-commands.test.ts.)
 */
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { liveSessionNames } from "../tools/readiness/readiness-collect.js";
import { gitEnv, snapshotDev } from "../tools/readiness/readiness-git.js";

describe("which tmux sessions exist", () => {
  let bin: string;
  let path: string | undefined;

  /** A `tmux` first on PATH, so the real command line is what gets run. */
  const fakeTmux = (script: string): void => {
    writeFileSync(join(bin, "tmux"), `#!/bin/sh\n${script}\n`);
    chmodSync(join(bin, "tmux"), 0o755);
  };

  beforeEach(() => {
    bin = mkdtempSync(join(tmpdir(), "readiness-fake-tmux-"));
    path = process.env["PATH"];
    process.env["PATH"] = `${bin}${delimiter}${path ?? ""}`;
  });
  afterEach(() => {
    process.env["PATH"] = path;
    rmSync(bin, { recursive: true, force: true });
  });

  it("stops waiting for a tmux that ignores TERM, and says it did not look", () => {
    fakeTmux("trap '' TERM\nexec sleep 6");
    const started = performance.now();
    const answer = liveSessionNames(200);
    expect(performance.now() - started).toBeLessThan(3_000);
    /* "We did not look" — never an empty set, which would call every session
       gone and void the whole board. */
    expect(answer).not.toHaveProperty("names");
    expect("why" in answer && answer.why).toMatch(/tmux would not list its sessions/);
  });

  it("returns the names a tmux that answers printed", () => {
    fakeTmux('printf "alpha\\n beta \\n\\n"');
    expect(liveSessionNames()).toEqual({ names: new Set(["alpha", "beta"]) });
  });
});

describe("the dev snapshot", () => {
  let repo: string;
  const git = (...args: string[]): string =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], {
      cwd: repo,
      encoding: "utf8",
      env: gitEnv(),
    }).trim();
  const commit = (message: string): string => {
    git("commit", "--allow-empty", "-m", message);
    return git("rev-parse", "HEAD");
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "readiness-git-async-"));
    git("init", "--quiet", "-b", "work");
  });
  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it("counts dev against the primary and against production", () => {
    const a = commit("A");
    commit("B");
    const c = commit("C");
    git("update-ref", "refs/remotes/origin/dev", c);
    git("update-ref", "refs/remotes/origin/main", a);
    git("update-ref", "refs/heads/work", a);
    expect(snapshotDev(repo, "2026-10-04T12:00:00.000Z")).toMatchObject({ kind: "known", devSha: c, primarySha: a, primaryBehind: 2, trunkGap: 2 });
  });

  it("says unknown, with the reason, where there is no origin/dev", () => {
    commit("A");
    const snapshot = snapshotDev(repo, "2026-10-04T12:00:00.000Z");
    expect(snapshot.kind).toBe("unknown");
    expect(snapshot.kind === "unknown" && snapshot.why).toMatch(/without origin\/dev/);
  });
});
