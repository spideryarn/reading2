/**
 * `gjd-remote move`, driven against a real tmux server of its own with a stand-in `claude`.
 *
 * NOTHING HERE CAN REACH A REAL CLAUDE OR A REAL SESSION: `tmux` and `claude` on PATH are stubs in
 * a scratch directory (the first adds a private socket), HOME is scratch, and each pane's shell
 * starts from an empty environment. `fresh` checks what `claude` resolves to before going on.
 * See tests/gjd-remote-resume-overseer.test.ts for the day a test like this reached one.
 */
import { spawnSync, execFileSync } from "node:child_process";
import { copyFileSync, readdirSync, openSync, closeSync, existsSync, readlinkSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { depsWith } from "../scripts/claude-accounts.js";
import { MOVED_FROM_ENV, type MoveDeps, firstMessage, firstAnswer, main, parseMovedFrom } from "../scripts/claude-session-move.js";
import { ROW_COUNT, SESSION_SENTINEL, META, METADATA_VERSION, SESSION_ROLE_ENV, typeAtShellPromptCommand } from "../scripts/gjd-remote-tmux.js";
import { realIo, verifyTarget } from "../tools/fleet/steer.js";
import type { AccountEntry } from "../tools/overseer/accounts.js";

// These mocks pass through outside the isolated state-machine tests below.
vi.mock("node:child_process", async (original) => {
  const real = await original<typeof import("node:child_process")>();
  return { ...real, spawnSync: vi.fn(real.spawnSync) };
});
vi.mock("node:fs", async (original) => {
  const real = await original<typeof import("node:fs")>();
  return { ...real, copyFileSync: vi.fn(real.copyFileSync), existsSync: vi.fn(real.existsSync), readFileSync: vi.fn(real.readFileSync), readlinkSync: vi.fn(real.readlinkSync) };
});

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
    execFileSync("bash", ["-c", "true"], { encoding: "utf8" });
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
  /** The steer route's own check, with its real tmux, ps, pgrep and /proc. The stand-in is a script,
   *  so its interpreter comes off the front of its command line; the real Claude is a binary. */
  const reachable = (s: { id: string }) => {
    const io = realIo();
    const [paneId, panePid] = tmux("display-message", "-p", "-t", `${s.id}:`, "#{pane_id} #{pane_pid}").trim().split(" ");
    const target = { paneId: paneId as string, sessionId: s.id, panePid: Number(panePid), claudeSessionId: env(s.id, "CLAUDE_SESSION_ID") as string };
    return verifyTarget(target, { ...io, cmdline: (pid) => io.cmdline(pid)?.replace(`${process.execPath}\0`, "") ?? null });
  };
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
    expect(reachable(s)).toMatchObject({ ok: true });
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
    expect(reachable(s)).toMatchObject({ ok: true });
    expect(readFileSync(path.join(projects, `${s.old}.jsonl`), "utf8")).toBe(original);

    // The move done by hand: tmux told of a new id, the process left as it was.
    tmux("set-environment", "-t", s.id, "CLAUDE_SESSION_ID", s.next);
    expect(reachable(s)).toMatchObject({ ok: false, reason: { code: "no-claude-in-pane", why: expect.stringContaining(s.old) } });
  });

  // scripts/overseer-needs.ts watches the conversations named in these file names, and no others.
  it("carries the session's brief to the new conversation, and back to one that has lost its own", async () => {
    const s = await fresh();
    const briefs = path.join(home, "prompts");
    const brief = (id: string) => path.join(briefs, `launch-name-${id}.md`);
    mkdirSync(briefs, { recursive: true });
    writeFileSync(brief(s.old), "do the thing", { mode: 0o600 });
    const there = deps();
    expect(await move(s, there.deps), there.said()).toBe(0);
    expect(readFileSync(brief(s.next), "utf8")).toBe("do the thing");
    expect(readFileSync(brief(s.old), "utf8")).toBe("do the thing");
    rmSync(brief(s.old));
    const back = deps();
    expect(await main(["--session", s.name, "--back", "--yes"], back.deps), back.said()).toBe(0);
    expect(readFileSync(brief(s.old), "utf8")).toBe("do the thing");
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
    expect(env(s.id, "CLAUDE_SESSION_ID")).toBe(s.next);
    expect(JSON.parse(env(s.id, MOVED_FROM_ENV) as string)).toMatchObject({ from: s.old, to: s.next });
    const back = deps();
    expect(await main(["--session", s.name, "--back", "--yes"], back.deps), back.said()).toBe(0);
    expect(back.said()).toMatch(/never left its original conversation/);
    expect(running()).toContain(s.old);
    expect(env(s.id, "CLAUDE_SESSION_ID")).toBe(s.old);
    expect(JSON.parse(env(s.id, MOVED_FROM_ENV) as string)).toMatchObject({ from: s.old });
  });

  it("takes over a lock left by a move that died", async () => {
    const s = await fresh();
    const d = deps();
    d.deps.ask = async () => "n";
    mkdirSync(d.deps.jobsDir, { recursive: true });
    const dead = spawnSync("true").pid;
    writeFileSync(path.join(d.deps.jobsDir, ".move.lock"), JSON.stringify({ pid: dead, instanceId: "x", hostname: "x", startedAt: "2026-12-28T00:00:00.000Z" }));
    expect(await main(["--session", s.name, "--account", "pool1", "--new-id", s.next], d.deps)).toBe(1);
    expect(d.said()).toContain("Nothing was changed.");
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

// No process or tmux server is started by these tests. Only transcripts/jobs under /tmp are real.
describe("move failure boundaries", () => {
  const roots: string[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(spawnSync).mockReset();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  async function fixture(workLeaf = "work") {
    const fs = await vi.importActual<typeof import("node:fs")>("node:fs");
    const root = mkdtempSync(path.join(tmpdir(), "move-boundary-")); roots.push(root);
    const work = path.join(root, workLeaf);
    const poolDir = path.join(root, "pool");
    const projects = path.join(root, ".claude/projects", work.replace(/[^a-zA-Z0-9]/g, "-"));
    for (const dir of [work, poolDir, projects]) mkdirSync(dir, { recursive: true });
    symlinkSync(path.dirname(projects), path.join(poolDir, "projects"));
    const old = "10000000-0000-4000-8000-000000000001", next = "10000000-0000-4000-8000-000000000002";
    writeFileSync(path.join(projects, old + ".jsonl"), asked("original") + "\n" + said("saved"));
    const env = new Map<string, string>([["CLAUDE_SESSION_ID", old]]);
    const state = { name: "O'Brien", id: old, status: "idle", killed: false, started: false, stubborn: false, pane: "%1 5000", typeStatus: 0, typeOutput: "GJD_TYPED", profileError: false, generation: "123" };
    const b64 = (s: string) => Buffer.from(s).toString("base64");
    vi.mocked(existsSync).mockImplementation((p) => String(p).startsWith("/proc/") ? !state.killed || state.stubborn || state.started : fs.existsSync(p));
    vi.mocked(readFileSync).mockImplementation(((p: string, ...args: unknown[]) => {
      if (String(p).endsWith("/environ")) return state.started && env.get("CLAUDE_ACCOUNT") !== "ambient" ? `CLAUDE_CONFIG_DIR=${poolDir}\0` : "";
      if (String(p).endsWith("/stat")) {
        if (state.killed && !state.stubborn && !state.started) throw Object.assign(new Error("gone"), { code: "ENOENT" });
        return `5001 (fake) S ` + Array(18).fill("0").join(" ") + ` ${state.generation} 0`;
      }
      return fs.readFileSync(p, args[0] as Parameters<typeof readFileSync>[1]);
    }) as typeof readFileSync);
    vi.mocked(readlinkSync).mockImplementation((p) => String(p).startsWith("/proc/") ? work : fs.readlinkSync(p));
    const kill = vi.fn(() => { state.killed = true; });
    const realKill = process.kill.bind(process);
    vi.spyOn(process, "kill").mockImplementation((pid, signal) => (pid === 5001 && signal === "SIGTERM" ? (kill(), true) : realKill(pid, signal)));
    vi.mocked(spawnSync).mockImplementation(((file: string, args: string[]) => {
      let stdout = "";
      if (file === "ps") stdout = "5001 5000";
      else if (file === "claude") stdout = JSON.stringify(state.killed && !state.started && !state.stubborn ? [] : [{ pid: 5001, sessionId: state.id, status: state.status, name: state.name }]);
      else if (file === "tmux") {
        if (args[0] === "list-panes") stdout = state.pane;
        else if (args[0] === "show-environment") stdout = env.has(args[3]!) ? `${args[3]}=${env.get(args[3]!)}` : "";
        else if (args[0] === "set-environment") { if (args[1] === "-u") env.delete(args[4]!); else env.set(args[3]!, args[4]!); }
      } else if (file === "bash" && args[1]?.includes("GJD_TYPED")) {
        state.started = true; state.id = env.get("CLAUDE_SESSION_ID")!;
        writeFileSync(path.join(projects, state.id + ".jsonl"), asked("move " + state.id) + "\n" + said("ok"));
        return { status: state.typeStatus, stdout: state.typeOutput, stderr: "" };
      } else if (file === "bash" && args[1] !== "true") {
        stdout = [`${ROW_COUNT} 1`, ["$1", "1757000000", "0", "1", "0", old, "claude", b64(state.name), b64(""), METADATA_VERSION, "claude", "o/r", b64(work), b64("")].join("|"), SESSION_SENTINEL].join("\n");
      }
      return { status: 0, stdout, stderr: "" };
    }) as typeof spawnSync);
    const lines: string[] = [];
    const pool: AccountEntry = { name: "pool1", family: "claude", role: "pool", stateDir: poolDir, providerAccountId: "pool", providerTenantId: "org", addedAt: "t", familyData: {} };
    const deps: MoveDeps = {
      accounts: depsWith({ homeDir: root, registryPath: path.join(root, "registry.json"), readRegistry: async () => ({ kind: "value", schema: 1, accounts: [pool] }), authStatus: () => ({ kind: "value", loggedIn: true, email: null, authMethod: "claude.ai", apiProvider: "firstParty" }), profile: async (configDir) => {
        if (state.started && state.profileError) throw new Error("profile disappeared");
        return { kind: "value", configDir, takenAt: "t", accountUuid: configDir === poolDir ? "pool" : "usual", orgId: "org", email: "test@example.com" };
      } }),
      ask: null, out: (s) => lines.push(s), refresh: () => { throw new Error("no login allowed"); }, jobsDir: path.join(root, "jobs"), outcome: () => "true", waits: { settle: 0, prompt: 0, start: 0, answer: 0 },
    };
    const go = () => main(["--session", state.name, "--account", "pool1", "--new-id", next, "--yes"], deps);
    const back = () => main(["--session", state.name, "--back", "--yes"], deps);
    const record = { v: 1, from: old, to: next, account: "ambient", dir: work, at: "t" };
    return { state, env, deps, old, next, projects, kill, go, back, record, said: () => lines.join("\n") };
  }
  it("can complete an ordinary move and preserves literal shell arguments", async () => {
    const f = await fixture("work '$(printf wrong) `uname`");
    f.state.name = "O'Brien $(printf surprise) `uname`";
    expect(await f.go(), f.said()).toBe(0); expect(f.kill).toHaveBeenCalledOnce();
    const script = path.join(f.deps.jobsDir, readdirSync(f.deps.jobsDir).find((s) => s.endsWith(".sh"))!);
    const capture = path.join(f.deps.jobsDir, "args"), output = path.join(f.deps.jobsDir, "output");
    const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
    const fd = openSync(output, "w");
    try {
      // A function, not the CLI: the actual generated job is evaluated, but only records argv.
      execFileSync("/bin/bash", ["-c", `claude() { printf '%s\\0' "$PWD" "$CLAUDE_CONFIG_DIR" "$@" > ${quote(capture)}; }; export -f claude; bash ${quote(script)}`], { stdio: ["ignore", fd, fd] });
      const args = readFileSync(capture, "utf8").split("\0");
      expect(args.slice(2, 11)).toEqual(["--resume", f.old, "--fork-session", "--session-id", f.next, "--permission-mode", "auto", "--name", f.state.name]);
      expect(args[0]).toBe(f.record.dir);
      expect(args.at(-2)).toBe(firstMessage(f.next, "pool1", null));
    } finally { closeSync(fd); }
  });
  it("changes only the brief's conversation suffix, preserving UUIDs in its name and other briefs", async () => {
    const f = await fixture();
    const dir = path.join(path.dirname(f.deps.jobsDir), "prompts");
    mkdirSync(dir);
    const source = path.join(dir, `${f.old}-job-${f.old}.md`);
    const unrelated = path.join(dir, `${f.next}-job-${f.old}.md`);
    const destination = path.join(dir, `${f.old}-job-${f.next}.md`);
    writeFileSync(source, "original brief");
    writeFileSync(unrelated, "another brief");
    expect(await f.go(), f.said()).toBe(0);
    expect(readFileSync(unrelated, "utf8")).toBe("another brief");
    expect(readFileSync(destination, "utf8")).toBe("original brief");
    expect(readFileSync(source, "utf8")).toBe("original brief");
  });
  it("refuses a brief destination created after the directory check without overwriting it or stopping Claude", async () => {
    const f = await fixture();
    const fs = await vi.importActual<typeof import("node:fs")>("node:fs");
    const dir = path.join(path.dirname(f.deps.jobsDir), "prompts");
    mkdirSync(dir);
    const source = path.join(dir, `job-${f.old}.md`);
    const destination = path.join(dir, `job-${f.next}.md`);
    writeFileSync(source, "original brief");
    vi.mocked(copyFileSync).mockImplementationOnce((from, to, mode) => {
      expect(to).toBe(destination);
      writeFileSync(destination, "competing brief");
      fs.copyFileSync(from, to, mode);
    });
    const status = await f.go();
    expect(readFileSync(destination, "utf8")).toBe("competing brief");
    expect(status, f.said()).toBe(1);
    expect(f.kill).not.toHaveBeenCalled();
    expect(f.env.get("CLAUDE_SESSION_ID")).toBe(f.old);
  });
  it("refuses a reused PID before signalling", async () => {
    const f = await fixture(); f.deps.ask = async () => { f.state.generation = "999"; return "y"; };
    expect(await main(["--session", f.state.name, "--account", "pool1", "--new-id", f.next], f.deps)).toBe(1);
    expect(f.kill).not.toHaveBeenCalled();
  });
  it.each(["absent", "waiting"])("can go back from an unsaved copy that is %s", async (kind) => {
    const f = await fixture();
    f.env.set(MOVED_FROM_ENV, JSON.stringify(f.record)); f.env.set("CLAUDE_SESSION_ID", f.next);
    f.state.id = f.next; f.state.status = kind === "waiting" ? "waiting" : "idle";
    f.state.killed = kind === "absent";
    // The stand-in's next launch returns to an idle prompt.
    const out = f.deps.out;
    f.deps.out = (text) => { if (text.startsWith("Starting it")) f.state.status = "idle"; out(text); };
    expect(await f.back(), f.said()).toBe(0);
    expect(f.kill).toHaveBeenCalledTimes(kind === "waiting" ? 1 : 0);
    expect(f.env.get("CLAUDE_SESSION_ID")).toBe(f.old);
    expect(f.env.has(MOVED_FROM_ENV)).toBe(false);
  });
  it("does not claim an unsaved copy was saved when going back fails", async () => {
    const f = await fixture(); f.env.set(MOVED_FROM_ENV, JSON.stringify(f.record));
    f.state.id = f.next; f.state.status = "waiting"; f.state.typeStatus = 4;
    expect(await f.back(), f.said()).toBe(1);
    expect(f.said()).toContain(`original conversation was verified saved: ${f.old}`);
    expect(f.said()).not.toContain(`conversation is saved: ${f.next}`);
  });
  it("refuses a busy copy even when its first turn failed", async () => {
    const f = await fixture();
    f.env.set(MOVED_FROM_ENV, JSON.stringify(f.record)); f.state.id = f.next; f.state.status = "busy";
    writeFileSync(path.join(f.projects, f.next + ".jsonl"), [asked(f.next), said("denied", { isApiErrorMessage: true }), asked("do work"), said("working")].join("\n"));
    expect(await f.back(), f.said()).toBe(1);
    expect(f.kill).not.toHaveBeenCalled();
  });
  it("keeps recovery evidence and reports uncertainty after a stop timeout", async () => {
    const f = await fixture(); f.state.stubborn = true;
    expect(await f.go(), f.said()).toBe(1);
    expect(f.kill).toHaveBeenCalledOnce();
    expect(JSON.parse(f.env.get(MOVED_FROM_ENV) ?? "{}")).toMatchObject({ from: f.old, to: f.next });
    expect(f.env.get("CLAUDE_SESSION_ID")).toBe(f.next);
    expect(f.said()).not.toContain("nothing else was changed");
  });
  it("refuses an already saved destination before signalling", async () => {
    const f = await fixture(); writeFileSync(path.join(f.projects, f.next + ".jsonl"), asked("keep me"));
    expect(await f.go(), f.said()).toBe(1); expect(f.kill).not.toHaveBeenCalled();
  });
  it("refuses a pane moved to another session during confirmation", async () => {
    const f = await fixture(); f.deps.ask = async () => { f.state.pane = "%2 6000"; return "y"; };
    expect(await main(["--session", f.state.name, "--account", "pool1", "--new-id", f.next], f.deps), f.said()).toBe(1);
    expect(f.kill).not.toHaveBeenCalled();
  });
  it("stops before changing anything when its lock was taken over during the question", async () => {
    const f = await fixture();
    const before = new Map(f.env);
    f.deps.ask = async () => { rmSync(path.join(f.deps.jobsDir, ".move.lock")); return "y"; };
    expect(await main(["--session", f.state.name, "--account", "pool1", "--new-id", f.next], f.deps)).toBe(1);
    expect(f.said()).toContain("another move started");
    expect(f.kill).not.toHaveBeenCalled();
    expect(f.env).toEqual(before);
  });
  it("ends nothing, and leaves the winner's metadata alone, when its lock is lost just before the signal", async () => {
    // Two --backs carry the same record, so only the lock can say whose metadata this is.
    const f = await fixture();
    f.env.set(MOVED_FROM_ENV, JSON.stringify(f.record)); f.env.set("CLAUDE_SESSION_ID", f.next); f.env.set("CLAUDE_ACCOUNT", "pool1");
    f.state.id = f.next; f.state.started = true;
    writeFileSync(path.join(f.projects, f.next + ".jsonl"), asked(f.next) + "\n" + said("ok"));
    f.deps.waits.settle = 200;
    f.deps.ask = async () => {
      setTimeout(() => { rmSync(path.join(f.deps.jobsDir, ".move.lock")); f.env.set("CLAUDE_ACCOUNT", "winner"); }, 50);
      return "y";
    };
    expect(await main(["--session", f.state.name, "--back"], f.deps), f.said()).toBe(1);
    expect(f.said()).toContain("another move started");
    expect(f.kill).not.toHaveBeenCalled();
    expect(f.env.get("CLAUDE_ACCOUNT")).toBe("winner");
    expect(f.env.get("CLAUDE_SESSION_ID")).toBe(f.old);
  });
  it("does not put the record straight for a session that never left, once its lock is lost", async () => {
    const f = await fixture();
    f.env.set(MOVED_FROM_ENV, JSON.stringify(f.record)); f.env.set("CLAUDE_SESSION_ID", f.next); f.env.set("CLAUDE_ACCOUNT", "winner");
    const read = f.deps.accounts.readRegistry;
    f.deps.accounts.readRegistry = async (file) => { rmSync(path.join(f.deps.jobsDir, ".move.lock")); return read(file); };
    expect(await f.back(), f.said()).toBe(1);
    expect(f.said()).toContain("another move started");
    expect(f.env.get("CLAUDE_ACCOUNT")).toBe("winner");
  });
  it("will not guess the account of a session that never left, once it is unregistered", async () => {
    const f = await fixture();
    f.env.set(MOVED_FROM_ENV, JSON.stringify({ ...f.record, from: f.next }));
    f.state.id = f.next; f.state.started = true; f.env.set("CLAUDE_ACCOUNT", "pool1");
    f.deps.accounts.readRegistry = async () => ({ kind: "value", schema: 1, accounts: [] });
    expect(await f.back()).toBe(1);
    expect(f.said()).toContain("not a registered account any more");
    expect(f.env.get("CLAUDE_ACCOUNT")).toBe("pool1");
  });
  it("serializes moves before either can change metadata", async () => {
    const f = await fixture(); let other = -1;
    f.deps.ask = async () => { other = await f.go(); return "n"; };
    expect(await main(["--session", f.state.name, "--account", "pool1", "--new-id", f.next], f.deps)).toBe(1);
    expect(other).toBe(1); expect(f.kill).not.toHaveBeenCalled();
  });
  it("reports an ambiguous typed launch honestly and quotes recovery commands", async () => {
    const f = await fixture(); f.state.typeStatus = 4; f.state.typeOutput = "GJDERR send-keys failed part-way";
    expect(await f.go(), f.said()).toBe(1);
    expect(f.said()).not.toContain("The new Claude was not started");
    expect(f.said()).toContain("'O'\\''Brien' --back");
  });
  it("includes recovery guidance for unexpected errors after termination", async () => {
    const f = await fixture(); f.state.profileError = true;
    expect(await f.go(), f.said()).toBe(1);
    expect(f.said()).toContain("profile disappeared"); expect(f.said()).toContain("--back");
  });
});

// Pipe creation is denied in some review sandboxes. File descriptors still let us execute the
// generated Bash guard, with a shell function that cannot contact any tmux server.
describe("the typed launch guard", () => {
  it("refuses a replaced pane before any capture or keystrokes", () => {
    const root = mkdtempSync(path.join(tmpdir(), "move-shell-"));
    const output = path.join(root, "output");
    const fd = openSync(output, "w");
    const command = typeAtShellPromptCommand({ id: "$1", pane: { pane: "%1", pid: 5000 }, line: "echo must-not-run", expect: [], stale: "changed" });
    const stub = `tmux() { case "$1" in list-panes) printf '%s\\n' '%2 6000';; *) echo 'UNEXPECTED TMUX CALL'; return 99;; esac; }`;
    try {
      let status = 0;
      try { execFileSync("/bin/bash", ["-c", stub + "\n" + command], { stdio: ["ignore", fd, fd] }); }
      catch (error) { status = (error as { status: number }).status; }
      expect(status).toBe(5);
      expect(readFileSync(output, "utf8")).toBe("GJDERR the session pane changed; nothing was typed\n");
    } finally { closeSync(fd); rmSync(root, { recursive: true, force: true }); }
  });
});
