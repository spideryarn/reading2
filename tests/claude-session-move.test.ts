/**
 * `gjd-remote move`, driven against a real tmux server of its own with a stand-in `claude`.
 *
 * NOTHING HERE CAN REACH A REAL CLAUDE OR A REAL SESSION: `tmux` and `claude` on PATH are stubs in
 * a scratch directory (the first adds a private socket), HOME is scratch, and each pane's shell
 * starts from an empty environment. `fresh` checks what `claude` resolves to before going on.
 * See tests/gjd-remote-resume-overseer.test.ts for the day a test like this reached one.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { depsWith } from "../scripts/claude-accounts.js";
import { MOVED_FROM_ENV, type MoveDeps, firstAnswer, main, parseMovedFrom } from "../scripts/claude-session-move.js";
import { META, METADATA_VERSION, SESSION_ROLE_ENV } from "../scripts/gjd-remote-tmux.js";
import type { AccountEntry } from "../tools/overseer/accounts.js";

const line = (o: unknown) => JSON.stringify(o);
const asked = (text: string) => line({ type: "user", message: { content: text } });
const said = (text: string, extra = {}) => line({ type: "assistant", message: { content: [{ type: "text", text }] }, ...extra });

describe("firstAnswer", () => {
  it("ignores the history the copy starts with", () => {
    expect(firstAnswer([asked("old"), said("old answer")].join("\n"), "M1")).toEqual({ kind: "none" });
    expect(firstAnswer([asked("old"), said("old answer"), asked("note M1")].join("\n"), "M1")).toEqual({ kind: "none" });
  });
  it("tells an answer from Claude Code's own error line", () => {
    expect(firstAnswer([asked("note M1"), said("ok")].join("\n"), "M1")).toEqual({ kind: "answered" });
    expect(firstAnswer([asked("note M1"), said("API Error: 403", { isApiErrorMessage: true })].join("\n"), "M1")).toEqual({ kind: "error", text: "API Error: 403" });
  });
  it("skips thinking-only records and a half-written last line", () => {
    const thinking = line({ type: "assistant", message: { content: [{ type: "thinking", thinking: "hm" }] } });
    expect(firstAnswer([asked("M1"), thinking, '{"type":"assis'].join("\n"), "M1")).toEqual({ kind: "none" });
  });
});

describe("parseMovedFrom", () => {
  it("refuses anything incomplete", () => {
    const good = { v: 1, from: "00000000-0000-4000-8000-000000000001", to: "00000000-0000-4000-8000-000000000002", account: "ambient", dir: "/x", at: "t" };
    expect(parseMovedFrom(JSON.stringify(good))).toEqual(good);
    for (const bad of [null, "", "null", "{", JSON.stringify({ ...good, from: "x" }), JSON.stringify({ ...good, dir: "rel" }), JSON.stringify({ ...good, account: undefined })]) {
      expect(parseMovedFrom(bad)).toBeNull();
    }
  });
});

const usable = process.platform === "linux" && (() => {
  try {
    execFileSync("tmux", ["-V"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

/** Enough of Claude Code: `agents --json`, a session file, a transcript, and a clean exit on SIGTERM. */
const FAKE_CLAUDE = `#!${process.execPath}
const fs = require("fs"), path = require("path");
const home = process.env.HOME, live = path.join(home, "live"), argv = process.argv.slice(2);
const has = (f) => fs.existsSync(path.join(home, f));
if (argv[0] === "agents") {
  const rows = fs.readdirSync(live).map((f) => JSON.parse(fs.readFileSync(path.join(live, f), "utf8")))
    .filter((r) => fs.existsSync("/proc/" + r.pid))
    .map((r) => ({ ...r, status: has("status-" + r.sessionId) ? fs.readFileSync(path.join(home, "status-" + r.sessionId), "utf8") : r.status }));
  console.log(JSON.stringify(rows)); process.exit(0);
}
const val = (f) => { const i = argv.indexOf(f); return i < 0 ? null : argv[i + 1]; };
const resumed = val("--resume"), fork = argv.includes("--fork-session"), id = val("--session-id") ?? resumed;
const at = argv.indexOf("--"), prompt = at < 0 ? null : argv[at + 1];
fs.appendFileSync(path.join(home, "starts"), JSON.stringify({ argv, cwd: process.cwd(), config: process.env.CLAUDE_CONFIG_DIR ?? null, key: process.env.ANTHROPIC_API_KEY ?? null }) + "\\n");
const file = (x) => path.join(home, ".claude/projects", process.cwd().replace(/[^a-zA-Z0-9]/g, "-"), x + ".jsonl");
if (resumed && !fs.existsSync(file(resumed))) { console.error("No conversation found"); process.exit(1); }
const row = { pid: process.pid, sessionId: id, status: fork && has("dialog-" + resumed) ? "waiting" : "idle", kind: "interactive", name: val("--name") ?? "titled" };
fs.writeFileSync(path.join(live, String(process.pid)), JSON.stringify(row));
if (fork && has("dialog-" + resumed)) console.log("This session belongs to another account");
else if (prompt) {
  const reply = has("deny-" + resumed) ? { type: "assistant", isApiErrorMessage: true, message: { content: [{ type: "text", text: "API Error: 403 denied" }] } }
    : { type: "assistant", message: { content: [{ type: "text", text: "Moved." }] } };
  fs.writeFileSync(file(id), (fork ? fs.readFileSync(file(resumed), "utf8") : "") + [{ type: "user", message: { content: prompt } }, reply].map((o) => JSON.stringify(o) + "\\n").join(""));
}
process.on("SIGTERM", () => { if (has("stubborn-" + id)) return; fs.unlinkSync(path.join(live, String(process.pid))); process.exit(143); });
setInterval(() => {}, 1000);
`;

describe.runIf(usable)("moving a session", { timeout: 60_000 }, () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "gjd-move-")));
  const bin = path.join(root, "bin");
  const home = path.join(root, "home");
  const work = path.join(root, "work");
  const poolDir = path.join(home, ".claude-pool1");
  const projects = path.join(home, ".claude", "projects", work.replace(/[^a-zA-Z0-9]/g, "-"));
  const realTmux = usable ? execFileSync("bash", ["-c", "command -v tmux"], { encoding: "utf8" }).trim() : "";
  const saved = { PATH: process.env.PATH, HOME: process.env.HOME, TMUX: process.env.TMUX };
  const tmux = (...args: string[]) => execFileSync(path.join(bin, "tmux"), args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const flag = (name: string) => path.join(home, name);
  /** The last time the stand-in was started to resume `id`. */
  const resumedLast = (id: string) =>
    readFileSync(flag("starts"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((o) => o.argv[1] === id).at(-1);
  const env = (id: string, key: string) => {
    try {
      return tmux("show-environment", "-t", id, key).trim().slice(key.length + 1);
    } catch {
      return null;
    }
  };
  let made = 0;

  const pool: AccountEntry = {
    name: "pool1", family: "claude", role: "pool", stateDir: poolDir, providerAccountId: "uuid-pool", providerTenantId: "org-pool",
    displayEmail: "pool@example.com", addedAt: "2026-12-28T00:00:00.000Z", familyData: {},
  };

  function deps(over: Partial<MoveDeps> = {}, expired = false): { deps: MoveDeps; said: () => string; refreshed: () => number } {
    const lines: string[] = [];
    let refreshed = 0;
    return {
      said: () => lines.join("\n"),
      refreshed: () => refreshed,
      deps: {
        accounts: depsWith({
          homeDir: home,
          registryPath: path.join(home, ".claude-accounts", "registry.json"),
          readRegistry: async () => ({ kind: "value", schema: 1, accounts: [pool] }),
          authStatus: () => ({ kind: "value", loggedIn: true, email: null, authMethod: "claude.ai", apiProvider: "firstParty" }),
          profile: async (configDir) => {
            const takenAt = "2026-12-28T00:00:00.000Z";
            if (configDir !== poolDir) return { kind: "value", configDir, takenAt, accountUuid: "uuid-usual", orgId: "org-usual", email: "usual@example.com" };
            if (expired && refreshed === 0) return { kind: "unknown", configDir, takenAt, why: "profile request failed with HTTP 401", status: 401 };
            return { kind: "value", configDir, takenAt, accountUuid: "uuid-pool", orgId: "org-pool", email: "pool@example.com" };
          },
        }),
        ask: null,
        out: (l) => lines.push(l),
        refresh: () => { refreshed += 1; },
        jobsDir: path.join(home, "jobs"),
        outcome: () => "true",
        waits: { settle: 50, prompt: 5000, start: 4000, answer: 4000 },
        ...over,
      },
    };
  }

  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

  /** A session with a running stand-in, on the usual login, holding a saved conversation. */
  async function fresh(opts: { saved?: boolean } = {}): Promise<{ id: string; name: string; old: string; next: string }> {
    made += 1;
    const name = `s${made}`;
    const old = uuid(made * 2);
    if (opts.saved !== false) writeFileSync(path.join(projects, `${old}.jsonl`), `${asked("hello")}\n${said("hi")}\n`);
    tmux("new-session", "-d", "-s", name, "-x", "160", "-y", "40", "-c", work,
      `/usr/bin/env -i PATH='${bin}:/usr/bin:/bin' HOME='${home}' TERM=xterm /bin/bash --norc --noprofile -i`);
    for (const [key, value] of [["CLAUDE_SESSION_ID", old], [META.version, METADATA_VERSION], [META.kind, "claude"], [META.repo, "o/r"], [META.dir, work]] as const) {
      tmux("set-environment", "-t", name, key, value);
    }
    const id = tmux("display-message", "-p", "-t", `${name}:`, "#{session_id}").trim();
    tmux("send-keys", "-t", `${id}:`, `command -v claude; claude ${opts.saved === false ? "--session-id" : "--resume"} ${old} --name ${name}`, "Enter");
    const up = () => execFileSync("claude", ["agents", "--json"], { encoding: "utf8" }).includes(old);
    for (const end = Date.now() + 10_000; Date.now() < end && !up(); ) await sleep(50);
    expect(up()).toBe(true);
    expect(tmux("capture-pane", "-p", "-J", "-t", `${id}:`)).toContain(path.join(bin, "claude"));
    return { id, name, old, next: uuid(made * 2 + 1) };
  }
  const move = (s: { name: string; next: string }, d: MoveDeps, to = "pool1") => main(["--session", s.name, "--account", to, "--new-id", s.next, "--yes"], d);
  const running = () => (JSON.parse(execFileSync("claude", ["agents", "--json"], { encoding: "utf8" })) as { sessionId: string }[]).map((r) => r.sessionId);

  beforeAll(() => {
    for (const dir of [bin, work, projects, poolDir, path.join(home, "live"), path.join(home, ".claude-accounts")]) mkdirSync(dir, { recursive: true });
    symlinkSync(path.join(home, ".claude", "projects"), path.join(poolDir, "projects"));
    writeFileSync(path.join(bin, "tmux"), `#!/bin/sh\nexec ${realTmux} -S ${path.join(root, "sock")} "$@"\n`);
    writeFileSync(path.join(bin, "claude"), FAKE_CLAUDE);
    for (const f of ["tmux", "claude"]) chmodSync(path.join(bin, f), 0o755);
    process.env.PATH = `${bin}:${process.env.PATH}`;
    process.env.HOME = home;
    delete process.env.TMUX;
  });
  afterAll(() => {
    try {
      tmux("kill-server");
    } catch {}
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });

  it("moves it, keeps the original, and brings it back", async () => {
    const s = await fresh();
    const original = readFileSync(path.join(projects, `${s.old}.jsonl`), "utf8");
    const there = deps();
    expect(await move(s, there.deps), there.said()).toBe(0);
    expect(running()).toContain(s.next);
    expect(running()).not.toContain(s.old);
    expect(resumedLast(s.old)).toMatchObject({ config: poolDir, cwd: work, key: null });
    expect(resumedLast(s.old).argv.slice(0, 9)).toEqual(["--resume", s.old, "--fork-session", "--session-id", s.next, "--permission-mode", "auto", "--name", s.name]);
    expect(env(s.id, "CLAUDE_SESSION_ID")).toBe(s.next);
    expect(env(s.id, "CLAUDE_ACCOUNT")).toBe("pool1");
    expect(JSON.parse(env(s.id, "CLAUDE_ACCOUNT_META") as string)).toMatchObject({ name: "pool1", providerAccountId: "uuid-pool" });
    expect(there.said()).toMatch(/from {2}ambient \(usual@example.com\)[\s\S]*to {4}pool1 \(pool@example.com\)/);
    expect(there.said()).toContain("✓ it answered its first message there");
    expect(readFileSync(path.join(home, ".claude-accounts", "reservations.ndjson"), "utf8")).toContain(`"accountName":"pool1","providerAccountId":"uuid-pool","sessionUuid":"${s.next}"`);

    const again = deps();
    expect(await move({ ...s, next: uuid(900) }, again.deps)).toBe(1);
    expect(again.said()).toContain("already on pool1");

    const home_ = deps();
    expect(await main(["--session", s.name, "--back", "--yes"], home_.deps), home_.said()).toBe(0);
    expect(running()).toContain(s.old);
    expect(running()).not.toContain(s.next);
    expect(resumedLast(s.old)).toMatchObject({ config: null });
    expect(resumedLast(s.old).argv).not.toContain("--fork-session");
    expect(env(s.id, "CLAUDE_SESSION_ID")).toBe(s.old);
    expect(env(s.id, "CLAUDE_ACCOUNT")).toBe("ambient");
    expect(env(s.id, MOVED_FROM_ENV)).toBeNull();
    expect(readFileSync(path.join(projects, `${s.old}.jsonl`), "utf8")).toBe(original);
  });

  it.each([
    ["busy", /is working, or has a background job/],
    ["waiting", /a question or a dialog open/],
    ["something-new", /something-new/],
  ])("refuses a session that is %s, and changes nothing", async (status, why) => {
    const s = await fresh();
    writeFileSync(flag(`status-${s.old}`), status);
    const d = deps();
    expect(await move(s, d.deps)).toBe(1);
    expect(d.said()).toMatch(why);
    expect(running()).toContain(s.old);
    expect(env(s.id, "CLAUDE_SESSION_ID")).toBe(s.old);
    expect(env(s.id, MOVED_FROM_ENV)).toBeNull();
  });

  it("puts everything back when work arrives between the question and the end", async () => {
    const s = await fresh();
    const d = deps({ ask: async () => { writeFileSync(flag(`status-${s.old}`), "busy"); return "y"; } });
    expect(await main(["--session", s.name, "--account", "pool1", "--new-id", s.next], d.deps)).toBe(1);
    expect(running()).toContain(s.old);
    expect(env(s.id, "CLAUDE_SESSION_ID")).toBe(s.old);
    expect(env(s.id, "CLAUDE_ACCOUNT")).toBeNull();
    expect(env(s.id, MOVED_FROM_ENV)).toBeNull();
  });

  it("does not force a Claude that will not stop", async () => {
    const s = await fresh();
    writeFileSync(flag(`stubborn-${s.old}`), "");
    const d = deps();
    d.deps.waits.prompt = 500;
    expect(await move(s, d.deps)).toBe(1);
    rmSync(flag(`stubborn-${s.old}`));
    expect(d.said()).toMatch(/did not force it/);
    expect(running()).toContain(s.old);
    expect(env(s.id, "CLAUDE_SESSION_ID")).toBe(s.old);
  });

  it("refuses the Overseer, a second pane, an unsaved conversation, an unknown account, and no yes", async () => {
    const s = await fresh();
    const refuses = async (args: string[], why: RegExp) => {
      const d = deps();
      expect(await main(args, d.deps)).toBe(1);
      expect(d.said()).toMatch(why);
      expect(running()).toContain(s.old);
    };
    const go = ["--session", s.name, "--account", "pool1", "--new-id", s.next];
    await refuses(go, /add --yes/);
    await refuses(["--session", s.name, "--account", "nobody", "--new-id", s.next, "--yes"], /there is ambient, pool1/);
    await refuses(["--session", s.name, "--back", "--yes"], /no record of a move/);
    tmux("set-environment", "-t", s.id, SESSION_ROLE_ENV, "overseer");
    await refuses([...go, "--yes"], /Overseer/);
    tmux("set-environment", "-u", "-t", s.id, SESSION_ROLE_ENV);
    tmux("split-window", "-d", "-t", `${s.id}:`);
    await refuses([...go, "--yes"], /more than one pane/);
    const unsaved = await fresh({ saved: false });
    const d = deps();
    expect(await move(unsaved, d.deps)).toBe(1);
    expect(d.said()).toMatch(/no saved conversation yet/);
    expect(running()).toContain(unsaved.old);
  });

  it("asks Claude Code to refresh an expired login before ending anything", async () => {
    const s = await fresh();
    const d = deps({}, true);
    expect(await move(s, d.deps), d.said()).toBe(0);
    expect(d.refreshed()).toBe(1);
  });

  it("reports a dialog without answering it, and can still go back", async () => {
    const s = await fresh();
    writeFileSync(flag(`dialog-${s.old}`), "");
    const d = deps();
    d.deps.waits.start = 1500;
    expect(await move(s, d.deps)).toBe(1);
    rmSync(flag(`dialog-${s.old}`));
    expect(d.said()).toMatch(/will not answer for you[\s\S]*belongs to another account[\s\S]*--back/);
    const back = deps();
    expect(await main(["--session", s.name, "--back", "--yes"], back.deps), back.said()).toBe(0);
    expect(running()).toContain(s.old);
  });

  it("reports a refused first message, and can still go back", async () => {
    const s = await fresh();
    writeFileSync(flag(`deny-${s.old}`), "");
    const d = deps();
    expect(await move(s, d.deps)).toBe(1);
    rmSync(flag(`deny-${s.old}`));
    expect(d.said()).toMatch(/first message failed: API Error: 403[\s\S]*--back/);
    const back = deps();
    expect(await main(["--session", s.name, "--back", "--yes"], back.deps), back.said()).toBe(0);
    expect(running()).toContain(s.old);
  });
});
