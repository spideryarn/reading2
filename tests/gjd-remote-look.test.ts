/**
 * `gjd-remote look`, against a real tmux server of its own: a private socket, and a `tmux` on PATH
 * that adds it, so nothing here can reach a real session.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lastLines, lookCommand } from "../scripts/gjd-remote-tmux.js";

describe("lastLines", () => {
  it("reports no lines for an empty or entirely blank pane", () => {
    expect(lastLines("", 40)).toEqual([]);
    expect(lastLines("  \n\n  \n", 40)).toEqual([]);
  });
  it("drops the blank lines under the text, keeps those inside it, and takes the end", () => {
    expect(lastLines("a\n\nb  \n\n\n", 40)).toEqual(["a", "", "b"]);
    expect(lastLines("a\nb\nc\n", 2)).toEqual(["b", "c"]);
  });
  it("escapes control characters", () => {
    expect(lastLines("a\u001b[2J\rb\u009bc", 5)).toEqual(["a\\x1b[2J\\x0db\\x9bc"]);
  });
});

describe("lookCommand", () => {
  it("takes only a tmux id and a positive count", () => {
    for (const [id, n] of [["name", 5], ["$1;x", 5], ["$1", 0], ["$1", 1.5]] as const) expect(() => lookCommand(id, n)).toThrow();
  });
});

const tmuxProbe = spawnSync("tmux", ["-V"]);
const haveTmux = tmuxProbe.status === 0 && !tmuxProbe.error;

describe.runIf(haveTmux)("looking at a real pane", { timeout: 30_000 }, () => {
  const root = mkdtempSync(path.join(tmpdir(), "gjd-look-"));
  const realTmux = haveTmux ? execFileSync("sh", ["-c", "command -v tmux"], { encoding: "utf8" }).trim() : "";
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${root}:${process.env["PATH"]}` };
  delete env["TMUX"];
  const tmux = (...args: string[]) => execFileSync(path.join(root, "tmux"), args, { encoding: "utf8", env }).trim();
  const look = (id: string, n: number) => lastLines(execFileSync("sh", ["-c", lookCommand(id, n)], { encoding: "utf8", env }), n);
  const until = async (ok: () => boolean) => {
    for (const end = Date.now() + 10_000; !ok(); ) {
      if (Date.now() > end) throw new Error("the pane never got there");
      await new Promise((r) => setTimeout(r, 50));
    }
  };

  beforeAll(() => {
    writeFileSync(path.join(root, "tmux"), `#!/bin/sh\nexec ${realTmux} -f /dev/null -S ${path.join(root, "sock")} "$@"\n`);
    chmodSync(path.join(root, "tmux"), 0o755);
  });
  afterAll(() => {
    try { tmux("kill-server"); } catch {}
    rmSync(root, { recursive: true, force: true });
  });

  it("reads past the top of the screen, and changes nothing about the pane", async () => {
    const id = tmux("new-session", "-d", "-P", "-F", "#{session_id}", "-x", "80", "-y", "10", "seq 1 60; exec cat");
    await until(() => look(id, 5).includes("60"));
    const state = () => tmux("display-message", "-p", "-t", `${id}:`, "#{window_width}x#{window_height} #{pane_in_mode} #{session_attached} #{cursor_x},#{cursor_y} #{history_size}");
    tmux("copy-mode", "-t", `${id}:`);
    const before = state();
    expect(look(id, 30)).toEqual(Array.from({ length: 30 }, (_, i) => String(31 + i)));
    expect(state()).toBe(before);
  });

  it("does not pass off what the shell printed earlier as part of a full-screen program", async () => {
    const id = tmux("new-session", "-d", "-P", "-F", "#{session_id}", "-x", "80", "-y", "10", "seq 1 60; tput -T screen smcup; tput -T screen clear; echo FULL; exec cat");
    await until(() => look(id, 5).includes("FULL"));
    expect(look(id, 40)).toEqual(["FULL"]);
  });
});
