/**
 * **When the two-hourly refresh restarts the dashboard, and when it must not.**
 * The real script, in a temporary home with a real git remote; only the restart
 * itself is a stand-in.
 *
 * Its list of what the dashboard is made of is also what `fleet-restart` holds
 * clean, and is checked here against what the dashboard really imports.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { FLEET_BUILD_INPUTS } from "../scripts/fleet-restart.js";
import { graphFrom, ROOT } from "./helpers/import-graph.js";
import { git } from "./helpers/temporary-checkout.js";

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "dashboard-refresh-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

it("lists what the dashboard's server, page and build import, and nothing else", () => {
  const reached = ["tools/fleet/server.ts", "tools/fleet/web/src/main.tsx", "vite.fleet.config.ts"].flatMap(graphFrom);
  const outside = reached.filter((file) => !file.startsWith("tools/fleet/"));
  expect([...FLEET_BUILD_INPUTS].sort()).toEqual([...new Set([...outside, "tools/fleet", "package.json", "package-lock.json"])].sort());
});

const LIST = "tools/fleet/build-inputs.txt";
let home: string;
let primary: string;
let other: string;

function commit(dir: string, file: string, text: string): string {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", file);
  return git(dir, "rev-parse", "HEAD");
}

function refresh(env: NodeJS.ProcessEnv = {}): { status: number | null; said: string; restarted: boolean } {
  rmSync(path.join(home, "restarted"), { force: true });
  const run = spawnSync("bash", [path.join(ROOT, "scripts/overseer-tools/dashboard-refresh.sh")], {
    env: { PATH: process.env["PATH"], HOME: home, GIT_AUTHOR_NAME: "t", ...env },
    encoding: "utf8",
  });
  return { status: run.status, said: run.stdout + run.stderr, restarted: existsSync(path.join(home, "restarted")) };
}

beforeEach(() => {
  home = mkdtempSync(path.join(scratch, "home-"));
  primary = path.join(home, "code", "spideryarn2");
  other = path.join(home, "other");
  const remote = path.join(home, "remote.git");
  git(home, "init", "-q", "--bare", "-b", "dev", remote);
  git(home, "clone", "-q", remote, other);
  git(other, "checkout", "-q", "-B", "dev");
  for (const file of FLEET_BUILD_INPUTS.filter((one) => one !== "tools/fleet")) commit(other, file, "one\n");
  commit(other, LIST, readFileSync(path.join(ROOT, LIST), "utf8"));
  git(other, "push", "-q", "origin", "dev");
  git(home, "clone", "-q", "-b", "dev", remote, primary);
  mkdirSync(path.join(primary, "node_modules", ".bin"), { recursive: true });
  const tsx = path.join(primary, "node_modules", ".bin", "tsx");
  writeFileSync(tsx, `#!/bin/sh\necho "$*" > '${home}/restarted'\n`);
  chmodSync(tsx, 0o755);
  mkdirSync(path.join(home, ".overseer"));
  writeFileSync(path.join(home, ".overseer", "dashboard-refresh-last-sha"), `${git(primary, "rev-parse", "HEAD")}\n`);
});

describe("the refresh", () => {
  it.each(["scripts/gjd-remote-repo.ts", "scripts/gjd-remote-tmux.ts", "scripts/worktree-roots.ts", "tools/overseer/lock.ts", "src/web/useDictation.ts", "tools/fleet/server.ts"])(
    "restarts for a change only to %s",
    (file) => {
      commit(other, file, "two\n");
      git(other, "push", "-q", "origin", "dev");
      const ran = refresh();
      expect(ran.said).toContain("restarting: build inputs changed");
      expect(ran.restarted).toBe(true);
    },
  );

  it("merges, and does not restart, for a change the dashboard does not read", () => {
    const sha = commit(other, "docs/a.md", "two\n");
    git(other, "push", "-q", "origin", "dev");
    expect(refresh()).toMatchObject({ status: 0, restarted: false, said: expect.stringContaining("nothing to restart") });
    expect(git(primary, "rev-parse", "HEAD")).toBe(sha);
  });

  it.each([
    ["another branch", ["checkout", "-q", "-b", "somebodys-feature"], "somebodys-feature"],
    ["a detached HEAD", ["checkout", "-q", "--detach"], "a detached HEAD"],
  ] as const)("fails and merges nothing on %s, whether or not there is anything new", (_name, switched, named) => {
    git(primary, ...switched);
    const before = git(primary, "rev-parse", "HEAD");
    expect(refresh()).toMatchObject({ status: 1, restarted: false, said: expect.stringContaining(named) });
    commit(other, "tools/fleet/server.ts", "two\n");
    git(other, "push", "-q", "origin", "dev");
    expect(refresh()).toMatchObject({ status: 1, restarted: false, said: expect.stringContaining(named) });
    expect(git(primary, "rev-parse", "HEAD")).toBe(before);
  });

  it("works in the primary, whatever GIT_DIR says", () => {
    const sha = commit(other, "docs/a.md", "two\n");
    git(other, "push", "-q", "origin", "dev");
    expect(refresh({ GIT_DIR: path.join(other, ".git"), GIT_WORK_TREE: other })).toMatchObject({ status: 0, said: expect.stringContaining("nothing to restart") });
    expect(git(primary, "rev-parse", "HEAD")).toBe(sha);
  });

  it("compares by the list in the commit, not a half-edited one in the working tree", () => {
    writeFileSync(path.join(primary, LIST), "tools/fleet\n");
    commit(other, "src/web/useDictation.ts", "two\n");
    git(other, "push", "-q", "origin", "dev");
    expect(refresh()).toMatchObject({ restarted: true, said: expect.stringContaining("restarting: build inputs changed") });
  });

  it("is not shown a replaced commit in place of the real one", () => {
    const old = git(primary, "rev-parse", "HEAD");
    const sha = commit(other, "src/web/useDictation.ts", "two\n");
    git(other, "push", "-q", "origin", "dev");
    git(primary, "fetch", "-q", "origin");
    git(primary, "merge", "-q", "--ff-only", "origin/dev");
    git(primary, "replace", sha, old);
    expect(refresh()).toMatchObject({ restarted: true, said: expect.stringContaining("restarting: build inputs changed") });
  });

  it("fails rather than guessing when the list cannot be read", () => {
    git(primary, "rm", "-q", LIST);
    git(primary, "commit", "-q", "-m", "no list");
    expect(refresh()).toMatchObject({ status: 1, restarted: false, said: expect.stringContaining(LIST) });
  });
});
