/**
 * **Work goes to the app; executables come from the tool** — tools/fleet/app-target.ts.
 *
 * While the tool lives inside the app the two are one checkout, so every other
 * test would pass with them confused. Here they are two real git repos with
 * different names and origins, which is what the extraction will make them
 * (plan 261223a, slice 1a), and a real child is run: a stand-in tsx in the tool
 * repo that writes down where it was started and with what. **No gjd-remote and
 * no Claude is ever run.**
 */
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

import { afterAll, describe, expect, it, vi } from "vitest";

import { APP_DIR_VAR, APP_SLUG, APP_TRUNK, askGitAside, checkAppCheckout, resolveAppTarget, resolveLaunchTarget, toolRoot, trustedAppCheckout, type AppTargetReading, type LaunchTargetReading } from "../tools/fleet/app-target.js";
import { REPO_WEB_URL } from "../tools/fleet/artefact-ref.js";
import { makeDeploys } from "../tools/fleet/deploys-wiring.js";
import { createNewSessionRoutes, newSessionTarget, realIo, type NewSessionRoutes } from "../tools/fleet/routes-new.js";
import { pinOf, type Launcher, type LaunchInput } from "../tools/overseer/launch-protocol.js";
import { gjdRemoteLauncher, headlessLauncher, tmuxHeadlessLauncher, type TmuxRun } from "../tools/overseer/launchers.js";
import { makeArtefactChecker } from "../tools/overseer/report-artefacts.js";
import { makeLaunchDir } from "./helpers/launch-fixture.js";

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "app-target-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();
}

/** A real repo with one commit; `origin` null for none. */
function repo(name: string, origin: string | null): string {
  const dir = path.join(scratch, name);
  mkdirSync(path.join(dir, "docs"), { recursive: true });
  git(dir, "init", "-q", "-b", "dev");
  if (origin !== null) git(dir, "remote", "add", "origin", origin);
  writeFileSync(path.join(dir, "docs", `only-in-${name}.md`), name);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", name);
  git(dir, "update-ref", "refs/remotes/origin/dev", "HEAD");
  return dir;
}

const APP = repo("the-app", "https://github.com/spideryarn/reading2.git");
const TOOL = repo("the-tool", "git@github.com:gregdetre/coordinator.git");

/* The two spellings of tsx the launches use, each a stand-in that records itself. */
const DASHBOARD_SAW = path.join(scratch, "dashboard-child.json");
mkdirSync(path.join(TOOL, "node_modules", "tsx", "dist"), { recursive: true });
writeFileSync(
  path.join(TOOL, "node_modules", "tsx", "dist", "cli.mjs"),
  `import { readFileSync, writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(DASHBOARD_SAW)}, JSON.stringify({ cwd: process.cwd(), gitDir: process.env.GIT_DIR, argv: process.argv.slice(1), stdin: readFileSync(0, "utf8") }));
console.log("✓ started 'stand-in'");\n`,
);
const OVERSEER_SAW = path.join(scratch, "overseer-child.txt");
mkdirSync(path.join(TOOL, "node_modules", ".bin"), { recursive: true });
const TSX = path.join(TOOL, "node_modules", ".bin", "tsx");
writeFileSync(TSX, `#!/bin/sh\n{ pwd -P; printf '%s\\n' "$0" "$1"; env | sed -n '/^GIT_DIR=/p'; } > '${OVERSEER_SAW}.tmp' && mv '${OVERSEER_SAW}.tmp' '${OVERSEER_SAW}'\n`);
chmodSync(TSX, 0o755);

const target = (env: NodeJS.ProcessEnv = { [APP_DIR_VAR]: APP }): LaunchTargetReading => resolveLaunchTarget({ env, toolRoot: TOOL });

async function until(done: () => boolean): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error("timed out waiting for the stand-in child");
    await new Promise((r) => setTimeout(r, 20));
  }
}

/* ---------------------------------------------------------------- *
 * The dashboard.
 * ---------------------------------------------------------------- */

function dashboard(read: () => LaunchTargetReading): NewSessionRoutes {
  return createNewSessionRoutes({
    io: { ...realIo(), healthLevel: () => "ok", log: () => {}, notifyOverseer: async () => ({ kind: "no-holder" }) },
    root: TOOL,
    target: read,
    roots: [scratch],
  });
}

async function post(routes: NewSessionRoutes, body: unknown): Promise<{ status: number; json: { error?: string } }> {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    method: "POST",
    url: "/api/sessions/new",
    headers: { host: "127.0.0.1:8787", origin: "http://127.0.0.1:8787", "content-type": "application/json" },
  });
  const out = { status: 0, body: "" };
  const res = {
    headersSent: false,
    setHeader: () => {},
    writeHead: (status: number) => {
      out.status = status;
    },
    end: (chunk?: string) => {
      out.body += chunk ?? "";
    },
  };
  await routes.handle(req as never, res as never);
  return { status: out.status, json: JSON.parse(out.body) };
}

describe("a prompt-only launch from the dashboard", () => {
  it("runs the tool's gjd-remote, standing in the app", async () => {
    rmSync(DASHBOARD_SAW, { force: true });
    const routes = dashboard(() => target());
    expect((await post(routes, { prompt: "fix the thing" })).status).toBe(202);
    await until(() => routes.launches()[0]?.finishedAt !== null);

    const saw = JSON.parse(readFileSync(DASHBOARD_SAW, "utf8")) as { cwd: string; argv: string[]; stdin: string };
    expect(saw.cwd).toBe(APP);
    expect(saw.argv.slice(0, 3)).toEqual([path.join(TOOL, "node_modules", "tsx", "dist", "cli.mjs"), path.join(TOOL, "scripts", "gjd-remote.ts"), "new-claude"]);
    expect(saw.stdin).toBe("fix the thing");
    expect(routes.launches()[0]).toMatchObject({ dir: APP, progress: { state: "started" } });
  });

  it("starts it with no GIT_DIR of ours", async () => {
    rmSync(DASHBOARD_SAW, { force: true });
    vi.stubEnv("GIT_DIR", path.join(TOOL, ".git"));
    try {
      const routes = dashboard(() => target());
      expect((await post(routes, { prompt: "fix the thing" })).status).toBe(202);
      await until(() => routes.launches()[0]?.finishedAt !== null);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(JSON.parse(readFileSync(DASHBOARD_SAW, "utf8"))).not.toHaveProperty("gitDir");
  });

  it.each([
    ["the app is not there", { [APP_DIR_VAR]: path.join(scratch, "nowhere") }, /nowhere\) does not exist/],
    ["the tool has moved and nobody has named the app", {}, /this tool's own checkout .* is a checkout of gregdetre\/coordinator, not spideryarn\/reading2/],
    ["the named checkout is another repo", { [APP_DIR_VAR]: TOOL }, /SPIDERYARN_APP_DIR .* is a checkout of gregdetre\/coordinator/],
  ] as const)("is refused, and nothing runs, when %s", async (_name, env, why) => {
    rmSync(DASHBOARD_SAW, { force: true });
    const routes = dashboard(() => target(env));
    const answer = await post(routes, { prompt: "fix the thing" });
    expect(answer.status).toBe(503);
    expect(answer.json.error).toMatch(why);
    expect(routes.launches()).toEqual([]);
    expect(existsSync(DASHBOARD_SAW)).toBe(false);
  });

  it("FLEET_NEW_DIR still chooses the directory, and is held to the same origin", () => {
    const second = repo("another-app-checkout", "https://github.com/Spideryarn/reading2");
    expect(newSessionTarget({ FLEET_NEW_DIR: second })).toMatchObject({ ok: true, target: { dir: second } });
    expect(newSessionTarget({ FLEET_NEW_DIR: TOOL })).toMatchObject({ ok: false, why: expect.stringMatching(/^FLEET_NEW_DIR .*gregdetre\/coordinator/) });
  });
});

/* ---------------------------------------------------------------- *
 * The Overseer's launchers.
 * ---------------------------------------------------------------- */

function input(launcherKind: "tmux" | "headless" | "tmux-headless"): LaunchInput {
  const f = makeLaunchDir({ parent: scratch, launcherKind });
  const bytes = readFileSync(f.materialPath);
  return { occurrenceId: f.intent.occurrenceId, attempt: f.intent.attempt, correlationId: f.correlationId, artefactDir: f.dir, material: { bytes, pin: pinOf(bytes) }, run: f.intent.run };
}

/** A tmux with a server up; `new-session` runs its command here, so the shell line is checked by running it. */
const tmux: TmuxRun = (args) => {
  if (args[0] === "list-sessions") return { status: 0, stdout: "$0\n", stderr: "" };
  execFileSync("bash", ["-c", args.at(-1) ?? ""], { cwd: scratch });
  return { status: 0, stdout: "", stderr: "" };
};

/** The same as an executable, for the real runner: the environment is the runner's to give. */
const FAKE_TMUX = path.join(scratch, "tmux");
writeFileSync(FAKE_TMUX, `#!/bin/bash\n[ "$1" = list-sessions ] && { echo '$0'; exit 0; }\nexec bash -c "\${@: -1}"\n`);
chmodSync(FAKE_TMUX, 0o755);

const LAUNCHERS: readonly [string, "tmux" | "headless" | "tmux-headless", string, (app: () => LaunchTargetReading) => Launcher][] = [
  ["gjdRemoteLauncher", "tmux", "gjd-remote.ts", (app) => gjdRemoteLauncher({ toolRoot: TOOL, app })],
  ["headlessLauncher", "headless", "run-claude.ts", (app) => headlessLauncher({ toolRoot: TOOL, app, wrapper: "run-claude" })],
  // `node: "/bin/sh"` because the stand-in tsx is a shell script.
  ["tmuxHeadlessLauncher", "tmux-headless", "run-claude.ts", (app) => tmuxHeadlessLauncher({ toolRoot: TOOL, app, node: "/bin/sh", run: tmux })],
];

describe.each(LAUNCHERS)("%s", (_name, kind, script, make) => {
  it("runs the tool's script, standing in the app", async () => {
    rmSync(OVERSEER_SAW, { force: true });
    expect(make(() => target()).launch(input(kind)).kind).toBe("started");
    await until(() => existsSync(OVERSEER_SAW));
    expect(readFileSync(OVERSEER_SAW, "utf8").trim().split("\n")).toEqual([APP, TSX, path.join(TOOL, "scripts", script)]);
  });

  it("starts it with no GIT_DIR of ours", async () => {
    rmSync(OVERSEER_SAW, { force: true });
    vi.stubEnv("GIT_DIR", path.join(TOOL, ".git"));
    try {
      const launcher = _name === "tmuxHeadlessLauncher" ? tmuxHeadlessLauncher({ toolRoot: TOOL, app: () => target(), node: "/bin/sh", tmux: FAKE_TMUX }) : make(() => target());
      expect(launcher.launch(input(kind)).kind).toBe("started");
      await until(() => existsSync(OVERSEER_SAW));
    } finally {
      vi.unstubAllEnvs();
    }
    expect(readFileSync(OVERSEER_SAW, "utf8")).not.toContain("GIT_DIR");
  });

  it("refuses before any effect when the app is absent or is another repo", () => {
    rmSync(OVERSEER_SAW, { force: true });
    for (const env of [{ [APP_DIR_VAR]: path.join(scratch, "nowhere") }, { [APP_DIR_VAR]: TOOL }, {}]) {
      expect(make(() => target(env)).launch(input(kind))).toMatchObject({ kind: "refused-before-effect", why: expect.stringContaining(APP_SLUG) });
    }
    expect(existsSync(OVERSEER_SAW)).toBe(false);
  });
});

/* ---------------------------------------------------------------- *
 * What is read about the app: its deploys, and what reports point at.
 * ---------------------------------------------------------------- */

async function deploysFrom(app: AppTargetReading): Promise<{ kind: string; why?: string; versions?: { version: string }[]; git?: { main: { kind: string; sha?: string } } }> {
  return new Promise((resolve) => {
    let body = "";
    const res = {
      writeHead: () => res,
      end: (chunk?: string | Buffer) => {
        body += chunk ?? "";
        resolve(JSON.parse(body));
      },
    };
    makeDeploys(app).route.handle({ url: "/api/deploys", headers: {} } as never, res as never);
  });
}

describe("reading about the app", () => {
  it("takes the deploy record and the git tip from the app, not the tool", async () => {
    for (const dir of [APP, TOOL]) {
      mkdirSync(path.join(dir, "src", "web"), { recursive: true });
      const line = { version: "2026-09-01T10:00:00Z", deployment_id: path.basename(dir), sha: git(dir, "rev-parse", "HEAD"), previous_sha: null, commit_count: 1, invisible: false, generated_at: "2026-09-02T08:00:00Z", generated_by: { trawl: "t", review: "r", copy: "c" }, entries: [] };
      writeFileSync(path.join(dir, "src", "web", "changelog-versions.ndjson"), `${JSON.stringify(line)}\n`);
      git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    }
    const payload = await deploysFrom(target());
    expect(payload).toMatchObject({ kind: "deploys", newestRecordedSha: git(APP, "rev-parse", "HEAD"), git: { main: { kind: "ref", sha: git(APP, "rev-parse", "HEAD") } } });
    expect(git(APP, "rev-parse", "HEAD")).not.toBe(git(TOOL, "rev-parse", "HEAD"));
  });

  it("says why there are no deploys to show when the app is not known", async () => {
    expect(JSON.stringify(await deploysFrom(target({})))).toContain("not spideryarn/reading2");
  });

  it("looks for a report's commits and paths in the app, and could-not-look is never not-found", async () => {
    const roots = { decisionsRoot: path.join(scratch, "decisions"), queueRoot: path.join(scratch, "queue") };
    const check = makeArtefactChecker({ app: target(), ...roots });
    const ask = (one: typeof check, path: string) => one({ kind: "path", path }, () => true);
    expect(await ask(check, "docs/only-in-the-app.md")).toEqual({ state: "on-dev" });
    expect(await ask(check, "docs/only-in-the-tool.md")).toEqual({ state: "not-found" });
    const lost = makeArtefactChecker({ app: target({}), ...roots });
    expect(await ask(lost, "docs/only-in-the-app.md")).toMatchObject({ state: "unchecked" });
    expect(await lost({ kind: "commit", sha: git(APP, "rev-parse", "HEAD") }, () => true)).toMatchObject({ state: "unchecked" });
  });
});

/* ---------------------------------------------------------------- *
 * The target itself.
 * ---------------------------------------------------------------- */

describe("the app target", () => {
  it("defaults to the tool's own checkout while that is the app, and names its slug and trunk", () => {
    expect(resolveAppTarget({ env: {}, toolRoot: APP })).toEqual({ ok: true, target: { dir: APP, slug: APP_SLUG, trunk: APP_TRUNK } });
    expect(resolveAppTarget({ env: { [APP_DIR_VAR]: "  " }, toolRoot: APP }).ok).toBe(true);
    // Today, for real: this checkout is both.
    expect(resolveAppTarget({ env: {} })).toMatchObject({ ok: true, target: { dir: toolRoot() } });
  });

  it("refuses everything that is not the root of the app's checkout, and never prints a remote URL", () => {
    const cases: [string, RegExp][] = [
      ["relative/path", /not an absolute path/],
      [path.join(APP, "docs"), /inside a checkout rather than its root/],
      [path.join(APP, "docs", "only-in-the-app.md"), /not a directory/],
      [repo("no-origin", null), /no origin/],
      [repo("elsewhere", "https://user:sekrit@example.com/spideryarn/reading2.git"), /not a GitHub repository/],
      [scratch, /not a git checkout/],
    ];
    for (const [dir, why] of cases) {
      const read = checkAppCheckout(dir, "X");
      expect(read, dir).toMatchObject({ ok: false, why: expect.stringMatching(why) });
      expect(JSON.stringify(read)).not.toContain("sekrit");
    }
  });

  /* A git hook sets these, and they outrank `cwd`: the check read one repository
     while the launch, whose environment is cleaned, would have used another. */
  it("asks the directory it was given, whatever GIT_DIR and GIT_WORK_TREE say", () => {
    const plain = path.join(scratch, "not-a-repo");
    mkdirSync(plain);
    const before = { GIT_DIR: process.env["GIT_DIR"], GIT_WORK_TREE: process.env["GIT_WORK_TREE"] };
    process.env["GIT_DIR"] = path.join(APP, ".git");
    process.env["GIT_WORK_TREE"] = plain;
    try {
      expect(checkAppCheckout(plain, "X")).toMatchObject({ ok: false, why: expect.stringMatching(/not a git checkout/) });
      expect(checkAppCheckout(TOOL, "X")).toMatchObject({ ok: false, why: expect.stringMatching(/gregdetre\/coordinator/) });
    } finally {
      for (const [name, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });

  /* Configuration arrives by environment too, and can make another repository's
     origin read as the app's (Astra's second review of Stage 1, finding 2). */
  it("is not fooled by a rewrite of the origin in GIT_CONFIG_*", () => {
    vi.stubEnv("GIT_CONFIG_COUNT", "1");
    vi.stubEnv("GIT_CONFIG_KEY_0", "url.git@github.com:spideryarn/reading2.git.insteadOf");
    vi.stubEnv("GIT_CONFIG_VALUE_0", "git@github.com:gregdetre/coordinator.git");
    try {
      expect(git(TOOL, "remote", "get-url", "origin"), "git itself is fooled").toContain("spideryarn/reading2");
      for (const ask of [resolveLaunchTarget, trustedAppCheckout]) {
        expect(ask({ env: { [APP_DIR_VAR]: TOOL }, toolRoot: TOOL })).toMatchObject({ ok: false, why: expect.stringMatching(/gregdetre\/coordinator/) });
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("is the repository the dashboard links to", () => {
    expect(REPO_WEB_URL).toBe(`https://github.com/${APP_SLUG}`);
  });
});

/* ---------------------------------------------------------------- *
 * Where work may be started, and what may be trusted: the primary, on dev.
 * ---------------------------------------------------------------- */

describe("the checkout unattended work starts in", () => {
  const PRIMARY = repo("primary", "https://github.com/spideryarn/reading2.git");
  const LINKED = path.join(scratch, "linked");
  git(PRIMARY, "worktree", "add", "-q", "-b", "feature", LINKED);

  it("is the primary, on dev", () => {
    expect(resolveLaunchTarget({ env: { [APP_DIR_VAR]: PRIMARY }, toolRoot: TOOL })).toMatchObject({ ok: true, target: { dir: PRIMARY, primary: true } });
  });

  it("is never a linked worktree, which can still be read about", () => {
    expect(checkAppCheckout(LINKED, "X").ok).toBe(true);
    const read = resolveLaunchTarget({ env: { [APP_DIR_VAR]: LINKED }, toolRoot: TOOL });
    expect(read).toMatchObject({ ok: false, why: expect.stringMatching(/linked worktree/) });
    expect(JSON.stringify(read)).toContain(PRIMARY);
  });

  it("is refused on another branch and on a detached HEAD, and allowed again once it is back", () => {
    const at = () => resolveLaunchTarget({ env: { [APP_DIR_VAR]: PRIMARY }, toolRoot: TOOL });
    git(PRIMARY, "checkout", "-q", "-b", "other");
    expect(at()).toMatchObject({ ok: false, why: expect.stringMatching(/is on other, not dev/) });
    git(PRIMARY, "checkout", "-q", "--detach");
    expect(at()).toMatchObject({ ok: false, why: expect.stringMatching(/detached HEAD, not dev/) });
    git(PRIMARY, "checkout", "-q", "dev");
    expect(at().ok).toBe(true);
  });

  it("is looked at again for each launch, so a directory replaced since startup is caught", async () => {
    const dir = repo("replaced", "https://github.com/spideryarn/reading2.git");
    const before = process.env["FLEET_NEW_DIR"];
    process.env["FLEET_NEW_DIR"] = dir;
    try {
      expect(newSessionTarget().ok).toBe(true);
      rmSync(dir, { recursive: true });
      repo("replaced", "https://github.com/gregdetre/coordinator.git");
      rmSync(DASHBOARD_SAW, { force: true });
      const answer = await post(dashboard(newSessionTarget), { prompt: "fix the thing" });
      expect(answer).toMatchObject({ status: 503, json: { error: expect.stringMatching(/FLEET_NEW_DIR .*gregdetre\/coordinator/) } });
      expect(existsSync(DASHBOARD_SAW)).toBe(false);
    } finally {
      if (before === undefined) delete process.env["FLEET_NEW_DIR"];
      else process.env["FLEET_NEW_DIR"] = before;
    }
  });

  it("gives a whole lookup one deadline, however many questions it asks", async () => {
    const asked: number[] = [];
    const slow = { live: () => [], run: async (spec: { timeoutMs: number }) => {
      asked.push(spec.timeoutMs);
      await new Promise((done) => setTimeout(done, 60));
      return { kind: "ok", stdout: PRIMARY, stderr: "", tookMs: 60 } as const;
    } };
    const read = await askGitAside((git) => {
      for (const n of [1, 2, 3, 4, 5, 6]) git([String(n)], PRIMARY);
      return resolveLaunchTarget({ env: { [APP_DIR_VAR]: PRIMARY }, toolRoot: TOOL, git });
    }, { deadlineMs: 150, owner: slow });
    expect(read).toMatchObject({ ok: false, why: expect.stringMatching(/150ms/) });
    expect(asked.length).toBeLessThan(4);
    expect(asked).toEqual([...asked].sort((a, b) => b - a));
  });

  it("answers the same off the loop as on it", async () => {
    for (const dir of [PRIMARY, LINKED, TOOL]) {
      const options = { env: { [APP_DIR_VAR]: dir }, toolRoot: TOOL };
      expect(await askGitAside((git) => resolveLaunchTarget({ ...options, git }))).toEqual(resolveLaunchTarget(options));
      expect(await askGitAside((git) => trustedAppCheckout({ ...options, git }))).toEqual(trustedAppCheckout(options));
    }
  });

  /* Astra's second review, finding 3: every answer the dashboard owes waited on this git. */
  it("does not hold up the server while git is slow, whatever git does with SIGTERM", async () => {
    const bin = path.join(scratch, "slow-git");
    mkdirSync(bin);
    writeFileSync(path.join(bin, "git"), "#!/bin/sh\ntrap '' TERM\nsleep 3\nexit 1\n");
    chmodSync(path.join(bin, "git"), 0o755);
    vi.stubEnv("PATH", `${bin}:${process.env["PATH"]}`);
    vi.stubEnv("FLEET_NEW_DIR", PRIMARY);
    let last = performance.now();
    let longest = 0;
    const beat = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 20);
    try {
      const routes = createNewSessionRoutes({ io: { ...realIo(), healthLevel: () => "ok", log: () => {} }, root: TOOL, roots: [scratch] });
      expect(await post(routes, { prompt: "fix the thing" })).toMatchObject({ status: 503, json: { error: expect.stringContaining("FLEET_NEW_DIR") } });
      await new Promise((done) => setTimeout(done, 50));
    } finally {
      clearInterval(beat);
      vi.unstubAllEnvs();
    }
    expect(longest).toBeLessThan(1_000);
  }, 30_000);

  it("tells the person who asked for the launch why it was refused", async () => {
    const answer = await post(dashboard(() => resolveLaunchTarget({ env: { [APP_DIR_VAR]: LINKED }, toolRoot: TOOL })), { prompt: "fix the thing" });
    expect(answer).toMatchObject({ status: 503, json: { error: expect.stringMatching(/linked worktree/) } });
  });

  it("is what a pool home is told to trust, found from a worktree, and nothing at all when it cannot be established", () => {
    expect(trustedAppCheckout({ env: { [APP_DIR_VAR]: LINKED }, toolRoot: TOOL })).toMatchObject({ ok: true, target: { dir: PRIMARY } });
    git(PRIMARY, "checkout", "-q", "other");
    expect(trustedAppCheckout({ env: { [APP_DIR_VAR]: LINKED }, toolRoot: TOOL })).toMatchObject({ ok: false, why: expect.stringMatching(/is on other, not dev/) });
    git(PRIMARY, "checkout", "-q", "dev");
    // A worktree whose repository has gone: git cannot say, and the worktree is not the answer.
    const orphan = path.join(scratch, "orphan");
    cpSync(LINKED, orphan, { recursive: true });
    writeFileSync(path.join(orphan, ".git"), `gitdir: ${path.join(scratch, "gone", ".git", "worktrees", "orphan")}\n`);
    expect(trustedAppCheckout({ env: { [APP_DIR_VAR]: orphan }, toolRoot: TOOL }).ok).toBe(false);
  });
});
