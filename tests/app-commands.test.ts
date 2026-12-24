/**
 * **The seam between the app and the control plane**, with a real child on the
 * other side of it: slice 1c of plan 261223a.
 *
 * The app answers two questions as commands, `scripts/readiness-report.ts` and
 * `scripts/admission-report.ts`. The dashboard and the watchdog run them in the
 * app's checkout and import nothing behind them. So the tests here use two
 * temporary checkouts holding **only the files each side's imports reach**, a
 * HOME of their own, and stand-ins for the app where the point is a failure.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { recordRefusal } from "../admission-journal.js";
import type { AdmissionReport as AppAdmissionReport } from "../scripts/admission-report.js";
import { checkDeployLag } from "../scripts/overseer-watchdog-checks.js";
import type { ReadinessSnapshotReport, ReadinessStreakReport } from "../scripts/readiness-report.js";
import { makeAdmission } from "../tools/fleet/admission-wiring.js";
import type { AdmissionReport } from "../tools/fleet/admission-wire.js";
import { appReading, runAppCommand, type AppAnswer, type AppCommand } from "../tools/fleet/app-command.js";
import { admissionCommand, readinessSnapshotCommand, readinessStreakCommand } from "../tools/fleet/app-reports.js";
import { APP_DIR_VAR, resolveAppTarget, type AppTargetReading } from "../tools/fleet/app-target.js";
import { probeOwner } from "../tools/fleet/child.js";
import { parseSnapshotReport, parseStreakReport, type SnapshotReport, type StreakReport } from "../tools/fleet/readiness-wire.js";
import { makeReadiness } from "../tools/fleet/readiness-wiring.js";
import { openReadinessStore } from "../tools/readiness/readiness-store.js";
import type { FinishedRecord } from "../tools/readiness/readiness.js";
import { graphFrom, ROOT } from "./helpers/import-graph.js";

/* The compiler's half of the contract: what the app prints is what the tool reads. */
const _snapshot = (app: ReadinessSnapshotReport): SnapshotReport => app;
const _streak = (app: ReadinessStreakReport): Omit<StreakReport, "notReleasePaths"> => app;
const _admission = (app: AppAdmissionReport): AdmissionReport => app;
void [_snapshot, _streak, _admission];

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "app-commands-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const HOME = path.join(scratch, "home");
/** Nothing of this process's own: not its HOME, its stores, its app, or vitest's settings. */
const ENV: NodeJS.ProcessEnv = { PATH: process.env["PATH"], HOME, TMPDIR: tmpdir(), TMUX_TMPDIR: scratch };
beforeEach(() => {
  rmSync(HOME, { recursive: true, force: true });
  mkdirSync(HOME);
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

const relative = (entry: string): string[] => graphFrom(entry).map((file) => path.relative(ROOT, path.resolve(ROOT, file)));

/** A git checkout holding exactly what `entries` import, and this checkout's dependencies. */
function checkout(name: string, origin: string, entries: readonly string[]): string {
  const dir = path.join(scratch, name);
  mkdirSync(dir);
  for (const file of new Set(entries.flatMap(relative))) {
    if (file.startsWith("..") || file.includes("node_modules")) continue;
    cpSync(path.join(ROOT, file), path.join(dir, file), { recursive: true });
  }
  writeFileSync(path.join(dir, "package.json"), '{"type":"module"}\n');
  writeFileSync(path.join(dir, ".gitignore"), "node_modules\n");
  symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"));
  git(dir, "init", "-q", "-b", "dev");
  git(dir, "remote", "add", "origin", origin);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", name);
  return dir;
}

const TOOL_ENTRIES = ["scripts/overseer-watchdog.ts", "tools/fleet/readiness-wiring.ts", "tools/fleet/admission-wiring.ts"];
const APP = checkout("the-app", "git@github.com:spideryarn/reading2.git", ["scripts/readiness-report.ts", "scripts/admission-report.ts"]);
const TOOL = checkout("the-tool", "https://github.com/gregdetre/coordinator.git", TOOL_ENTRIES);
const SHA = git(APP, "rev-parse", "HEAD");
git(APP, "update-ref", "refs/remotes/origin/dev", SHA);
git(APP, "update-ref", "refs/remotes/origin/main", SHA);

const target = (dir: string): AppTargetReading => ({ ok: true, target: { dir, slug: "spideryarn/reading2", trunk: "dev" } });
const ask = <T>(command: AppCommand<T>, dir = APP): Promise<AppAnswer<T>> => runAppCommand(command, { app: target(dir), owner: probeOwner(), env: ENV });

function finished(over: Partial<FinishedRecord> = {}): FinishedRecord {
  const tree = { kind: "known", sha: SHA, branch: "readiness-checks", dirty: false } as const;
  return {
    schema: 1,
    runId: "aabbccddeeff",
    startedAt: new Date(Date.now() - 120_000).toISOString(),
    pid: 1,
    host: "box",
    procStartToken: null,
    cwd: path.join(APP, ".claude/worktrees/readiness-checks"),
    check: "test",
    scope: "full",
    commandLine: "vitest run",
    treeAtStart: tree,
    source: "wrapper",
    state: "finished",
    at: new Date(Date.now() - 60_000).toISOString(),
    durationMs: 60_000,
    outcome: "fail",
    exit: 1,
    counts: { kind: "vitest", files: null, tests: null },
    treeAtEnd: tree,
    logPath: null,
    why: null,
    failedTestFiles: { files: ["tests/one.test.ts"], total: 1 },
    ...over,
  };
}

function record(run: FinishedRecord): void {
  const store = openReadinessStore(path.join(HOME, ".fleet-readiness"));
  if (store.kind !== "open") throw new Error(store.why);
  store.store.put(run);
}

/** Every file under `dir`, with its bytes and its time. */
function onDisk(dir: string): unknown[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .sort()
    .map((name) => {
      const file = path.join(dir, name);
      const at = statSync(file);
      return at.isFile() ? [name, at.mtimeMs, readFileSync(file, "utf8")] : [name];
    });
}

describe("what the tool imports", () => {
  it.each(["tools/fleet/server.ts", "scripts/overseer-watchdog.ts", "scripts/overseer.ts", "scripts/claude-accounts.ts"])("%s reaches none of the app's readiness, admission or changelog code", (entry) => {
    const app = relative(entry).filter((file) =>
      /^(tools\/readiness\/|vitest-admission\.ts|admission-journal\.ts|scripts\/(readiness-|admission-|changelog\/))/.test(file),
    );
    expect(app).toEqual([]);
  });

  it("is a check that can fail: the app's own command does reach it", () => {
    expect(relative("scripts/readiness-report.ts")).toContain("tools/readiness/readiness-store.ts");
  });
});

describe("the real commands, through the tool's readers", () => {
  it("carries the verdict, the evidence and the failed files", async () => {
    record(finished());
    const before = onDisk(HOME);
    const answer = await ask(readinessSnapshotCommand);
    if (!answer.ok) throw new Error(answer.why);
    const { store, windowHours, snapshot } = answer.value;
    expect(store.kind).toBe("open");
    expect(windowHours).toBe(24);
    expect(snapshot.verdict).toMatchObject({ kind: "not-ready", sha: SHA });
    expect(snapshot.dev).toMatchObject({ kind: "known", devSha: SHA });
    expect(snapshot.readings.map((r) => r.record)).toEqual([JSON.parse(JSON.stringify(finished({ startedAt: snapshot.readings[0]!.record.startedAt, at: (snapshot.readings[0]!.record as FinishedRecord).at })))]);
    expect(onDisk(HOME)).toEqual(before);
  }, 60_000);

  it("says nothing has been recorded, and that is not `could not read`", async () => {
    const empty = await ask(readinessSnapshotCommand);
    expect(empty).toMatchObject({ ok: true, value: { store: { kind: "absent" }, snapshot: { verdict: { kind: "unknown" }, diagnostics: { storeRefused: null } } } });
    expect(readdirSync(HOME), "asking created nothing").toEqual([]);

    mkdirSync(path.join(HOME, ".fleet-readiness"));
    writeFileSync(path.join(HOME, ".fleet-readiness", "runs"), "a file where the directory should be");
    const refused = await ask(readinessSnapshotCommand);
    expect(refused).toMatchObject({ ok: true, value: { store: { kind: "refused" }, snapshot: { verdict: { kind: "unknown" }, diagnostics: { storeRefused: expect.any(String) } } } });
  }, 60_000);

  it("answers the watchdog's question about the commit it names, with the files that are not a release", async () => {
    record(finished());
    const answer = await ask(readinessStreakCommand(SHA));
    expect(answer).toMatchObject({
      ok: true,
      value: {
        streak: { kind: "known", head: { kind: "red" }, lastReady: null },
        notReleasePaths: ["src/web/changelog-versions.ndjson", "src/web/changelog-pending.json"],
      },
    });
  }, 60_000);

  it("says ready, with runs its reader accepts as evidence, when dev has passed", async () => {
    const passed = { outcome: "pass", exit: 0, failedTestFiles: null } as const;
    record(finished(passed));
    record(finished({ ...passed, runId: "aabbccddeef0", check: "typecheck", counts: { kind: "typecheck", projects: null, errors: null } }));
    expect(await ask(readinessSnapshotCommand)).toMatchObject({ ok: true, value: { snapshot: { verdict: { kind: "ready", sha: SHA } } } });
    expect(await ask(readinessStreakCommand(SHA))).toMatchObject({ ok: true, value: { streak: { kind: "known", head: { kind: "ready", sha: SHA } } } });
  }, 60_000);

  it("prints no document and exits non-zero for a question it does not know", async () => {
    const answer = await ask({ ...readinessSnapshotCommand, args: ["snapshoot"] });
    expect(answer).toMatchObject({ ok: false, why: expect.stringContaining("usage: readiness-report.ts") });
  }, 60_000);

  it("carries the forecast and the refusals, and leaves the journal as it was", async () => {
    expect(await ask(admissionCommand)).toMatchObject({ ok: true, value: { forecast: { kind: "decided" }, journal: { kind: "directory-absent" } } });
    expect(readdirSync(HOME)).toEqual([]);

    const dir = path.join(HOME, ".fleet-admission");
    const input = { source: "test-run", policyVersion: 1, snapshot: { kind: "broken", why: "fixture" }, reserveBytes: 4_000_000 } as const;
    expect(recordRefusal(input, { dir })).toBe(true);
    // Far over the cap, so a reader that still pruned would show.
    const [name] = readdirSync(dir) as [string];
    for (let i = 0; i < 300; i += 1) {
      const copy = name.replace(/\.\d{3}Z/, `.${String(i).padStart(3, "0")}Z`);
      // The original's own millisecond may be one of these, and cpSync refuses a file onto itself.
      if (copy !== name) cpSync(path.join(dir, name), path.join(dir, copy));
    }
    const before = onDisk(dir);
    expect(before.length).toBeGreaterThan(256);
    const answer = await ask(admissionCommand);
    expect(answer).toMatchObject({ ok: true, value: { journal: { kind: "read", unparseableLines: 0 } } });
    expect(onDisk(dir)).toEqual(before);
  }, 60_000);

  it("says a broken reserve file by name instead of a forecast", async () => {
    mkdirSync(path.join(HOME, ".config", "spideryarn"), { recursive: true });
    writeFileSync(path.join(HOME, ".config", "spideryarn", "vitest-memory-reserve-gb"), "many");
    expect(await ask(admissionCommand)).toMatchObject({ ok: true, value: { forecast: { kind: "unknown", why: expect.stringContaining("must be a positive number") } } });
  }, 60_000);
});

/* ------------------------------------------------------------------ */

let standIns = 0;
/** An app whose tsx is `script`. */
function standIn(script: string): AppTargetReading {
  standIns += 1;
  const dir = path.join(scratch, `stand-in-${standIns}`);
  mkdirSync(path.join(dir, "node_modules", ".bin"), { recursive: true });
  writeFileSync(path.join(dir, "node_modules", ".bin", "tsx"), `#!/bin/sh\n${script}\n`);
  chmodSync(path.join(dir, "node_modules", ".bin", "tsx"), 0o755);
  return target(dir);
}

const quick = <T>(command: AppCommand<T>): AppCommand<T> => ({ ...command, timeoutMs: 300, maxBytes: 2_000 });
const noApp: AppTargetReading = resolveAppTarget({ env: {}, toolRoot: TOOL });

const FAILURES: readonly (readonly [string, () => AppTargetReading, RegExp])[] = [
  ["no checkout of the app", () => noApp, /spideryarn\/reading2/],
  ["no dependencies in the app", () => target(mkdtempSync(path.join(scratch, "bare-"))), /node_modules\/\.bin\/tsx/],
  ["a non-zero exit", () => standIn("echo 'the store is on fire' >&2; exit 3"), /the store is on fire/],
  ["bad JSON", () => standIn("echo '{\"schema\":1,'"), /did not print one JSON document/],
  ["nothing at all", () => standIn("exit 0"), /did not print one JSON document/],
  ["an unknown version", () => standIn("echo '{\"schema\":2}'"), /schema 2 and this build reads 1/],
  ["another document", () => standIn("echo '{\"schema\":1,\"kind\":\"weather\"}'"), /"weather"/],
  ["a timeout", () => standIn("exec sleep 3"), /deadline/],
  ["too much output", () => standIn("yes x | head -c 9000"), /2000|bytes/],
];

describe("every way of not getting an answer", () => {
  it.each(FAILURES)("%s is a stated failure for all three questions", async (_name, app, why) => {
    const reading = app();
    for (const command of [quick(readinessSnapshotCommand), quick(readinessStreakCommand(SHA)), quick(admissionCommand)]) {
      const answer = await runAppCommand<unknown>(command as AppCommand<unknown>, { app: reading, owner: probeOwner(), env: ENV });
      expect(answer.ok).toBe(false);
      if (!answer.ok) {
        expect(answer.why).toMatch(/^could not read the app's/);
        expect(answer.why).toMatch(why);
      }
    }
  }, 30_000);

  it("runs the app's tsx, not this tool's", async () => {
    expect(await runAppCommand(readinessSnapshotCommand, { app: standIn("echo APPS-OWN-TSX >&2; exit 9"), owner: probeOwner(), env: ENV })).toMatchObject({
      ok: false,
      why: expect.stringContaining("APPS-OWN-TSX"),
    });
  });

  it("hands the app's command what it needs to find things, and nothing else of this process's", async () => {
    const app = standIn('env | cut -d= -f1 | sort | tr "\\n" " " >&2; exit 4');
    const env = { ...ENV, FLEET_READINESS_DIR: "/r", SPIDERYARN_WORKTREE_ROOT: "/w", LANG: "C", GIT_DIR: "/elsewhere", MY_TOKEN: "x", DATABASE_URL_PROD: "x", WHATEVER: "x" };
    const names = async (command: AppCommand<unknown>): Promise<string[]> => {
      const answer = await runAppCommand(command, { app, owner: probeOwner(), env });
      return (answer.ok ? "" : answer.why).replace(/^.*code 4: /, "").split(" ").filter((name) => !["", "PWD", "OLDPWD", "SHLVL", "_", "__CF_USER_TEXT_ENCODING"].includes(name));
    };
    const always = ["GIT_NO_REPLACE_OBJECTS", "GIT_OPTIONAL_LOCKS", "GIT_TERMINAL_PROMPT", "HOME", "LANG", "PATH", "TMPDIR"];
    expect(await names(admissionCommand as AppCommand<unknown>)).toEqual(always);
    expect(await names(readinessSnapshotCommand as AppCommand<unknown>)).toEqual([...always, "FLEET_READINESS_DIR", "SPIDERYARN_WORKTREE_ROOT", "TMUX_TMPDIR"].sort());
  });

  it("does not repeat a credential the command printed on its way down", async () => {
    const app = standIn(`echo 'connect postgres://reader:hunter2@db.example/app failed; STRIPE_SECRET_KEY=sk_test_0123456789abcdef0123' >&2; exit 1`);
    const answer = await runAppCommand(admissionCommand, { app, owner: probeOwner(), env: ENV });
    const why = answer.ok ? "" : answer.why;
    expect(why).toContain("db.example/app failed");
    expect(why).not.toMatch(/hunter2|sk_test/);
  });

  it("refuses a document with one field it cannot read, rather than dropping it", async () => {
    record(finished());
    const { stdout } = spawnSync(path.join(APP, "node_modules/.bin/tsx"), ["scripts/readiness-report.ts", "snapshot"], { cwd: APP, env: ENV, encoding: "utf8" });
    expect(parseSnapshotReport(JSON.parse(stdout)).ok).toBe(true);
    const spoil = (change: (doc: { snapshot: Record<string, never> & { readings: { state: string }[] } }) => void): unknown => {
      const doc = JSON.parse(stdout);
      change(doc);
      return doc;
    };
    expect(parseSnapshotReport(spoil((d) => (d.snapshot.readings[0]!.state = "splendid")))).toMatchObject({ ok: false, why: expect.stringContaining("snapshot.readings") });
    expect(parseSnapshotReport(spoil((d) => delete (d.snapshot as Record<string, unknown>)["verdict"]))).toMatchObject({ ok: false, why: expect.stringContaining("snapshot.verdict") });
  }, 60_000);

  it("refuses an answer about another commit", () => {
    const doc = { schema: 1, kind: "readiness-streak", devSha: "b".repeat(40), store: { kind: "absent", dir: "/s" }, windowMs: 1, streak: { kind: "unknown", why: "x" }, notReleasePaths: ["a"] };
    expect(parseStreakReport(doc, "b".repeat(40)).ok).toBe(true);
    expect(parseStreakReport(doc, SHA)).toMatchObject({ ok: false, why: expect.stringContaining(`not ${SHA}`) });
  });
});

describe("the dashboard's refresh", () => {
  const good = (value: number): AppAnswer<number> => ({ ok: true, value, tookMs: 1 });

  it("shares one run between callers that overlap, and asks again afterwards", async () => {
    const log = path.join(scratch, "starts");
    rmSync(log, { force: true });
    const app = standIn(`echo started >> '${log}'; sleep 0.3; echo 'no' >&2; exit 1`);
    const admission = makeAdmission({ autostart: false, app, owner: probeOwner(), env: ENV });
    const answers = await Promise.all([admission.refresh(), admission.refresh(), admission.refresh()]);
    expect(readFileSync(log, "utf8")).toBe("started\n");
    expect(new Set(answers).size).toBe(1);
    await admission.refresh();
    expect(readFileSync(log, "utf8")).toBe("started\nstarted\n");
  });

  it("replaces a good answer with the failure after it, and recovers", async () => {
    const queue: AppAnswer<number>[] = [good(1), { ok: false, why: "gone" }, good(2)];
    const reading = appReading(async () => queue.shift()!, { nowMs: () => 7 });
    expect(reading.latest()).toEqual({ kind: "none-yet" });
    await reading.refresh();
    expect(reading.latest()).toEqual({ kind: "answered", atMs: 7, answer: good(1) });
    await reading.refresh();
    expect(reading.latest()).toEqual({ kind: "answered", atMs: 7, answer: { ok: false, why: "gone" } });
    await reading.refresh();
    expect(reading.latest()).toMatchObject({ answer: good(2) });
  });

  it("turns an ask that throws into a failure, and does not stay latched", async () => {
    let calls = 0;
    const reading = appReading<number>(async () => {
      calls += 1;
      throw new Error("fell over");
    });
    expect(await reading.refresh()).toEqual({ ok: false, why: "fell over" });
    await reading.refresh();
    expect(calls).toBe(2);
  });

  it("serves `unavailable` with the reason, and starts nothing from a request", async () => {
    const readiness = makeReadiness({ refreshMs: 60_000, app: noApp, owner: probeOwner(), onFailure: () => {} });
    const get = (): Record<string, unknown> => {
      let body = "";
      readiness.route.handle(
        { url: "/api/readiness", method: "GET", headers: {} } as never,
        { writeHead: () => undefined, end: (chunk: string | Buffer) => { body = chunk.toString(); } } as never,
      );
      return JSON.parse(body) as Record<string, unknown>;
    };
    expect(get()).toMatchObject({ kind: "unavailable", why: expect.stringContaining("has not finished") });
    expect(get()).toMatchObject({ kind: "unavailable", why: expect.stringContaining("has not finished") });
    await readiness.refresh();
    expect(get()).toMatchObject({ kind: "unavailable", why: expect.stringMatching(/could not read the app's readiness.*reading2/) });
    expect(readiness.lines.error).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */

describe("the watchdog's deploy check, asking the app", () => {
  const HOUR = 3_600_000;
  const NOW = Date.now();

  /** The app's checkout with a real origin, whose dev is ahead of main by commits `ages` hours old. */
  function trunk(name: string, commits: readonly { hoursAgo: number; file: string }[]): string {
    const origin = path.join(scratch, `${name}.git`);
    const dir = path.join(scratch, name);
    git(scratch, "init", "-q", "--bare", origin);
    git(scratch, "init", "-q", "-b", "main", dir);
    git(dir, "remote", "add", "origin", origin);
    git(dir, "commit", "-q", "--allow-empty", "-m", "base");
    git(dir, "push", "-q", "origin", "main");
    for (const { hoursAgo, file } of commits) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), String(hoursAgo));
      git(dir, "add", ".");
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", "-c", "commit.gpgsign=false", "commit", "-q", "-m", file], {
        cwd: dir,
        env: { ...process.env, GIT_COMMITTER_DATE: new Date(NOW - hoursAgo * HOUR).toISOString() },
      });
    }
    git(dir, "push", "-q", "origin", "HEAD:dev");
    return dir;
  }

  const unavailable = async (): Promise<AppAnswer<StreakReport>> => ({ ok: false, why: "could not read the app's readiness, because it broke" });

  it("is unknown, never ok, when the app is not known", async () => {
    const check = await checkDeployLag(NOW, { app: noApp });
    expect(check.state).toBe("unknown");
    expect(check.detail).toContain("spideryarn/reading2");
  });

  it("is unknown, never ok, when the command will not answer and production is keeping up", async () => {
    for (const [name, commits] of [["caught-up", []], ["one-hour", [{ hoursAgo: 1, file: "src/a.ts" }]]] as const) {
      const check = await checkDeployLag(NOW, { app: target(trunk(name, commits)), askStreak: unavailable });
      expect(check.state).toBe("unknown");
      expect(check.detail).toContain("it broke");
    }
  });

  it("still says production is behind when the command will not answer", async () => {
    const check = await checkDeployLag(NOW, { app: target(trunk("behind", [{ hoursAgo: 30, file: "src/a.ts" }])), askStreak: unavailable });
    expect(check.state).toBe("unhealthy");
    expect(check.detail).toContain("30 hours behind");
    expect(check.detail).toContain("the app could not say which files those are");
    expect(check.detail).toContain("it broke");
  });

  it("leaves out the bookkeeping the app names", async () => {
    const app = target(trunk("bookkeeping", [{ hoursAgo: 30, file: "notes/shipped.json" }]));
    const check = await checkDeployLag(NOW, {
      app,
      askStreak: async () => ({
        ok: true,
        tookMs: 1,
        value: { store: { kind: "open", dir: "/s" }, windowMs: HOUR, streak: { kind: "known", head: { kind: "ready", sha: SHA, evidence: [] }, lastReady: null }, notReleasePaths: ["notes/shipped.json"] },
      }),
    });
    expect(check).toMatchObject({ state: "ok", detail: expect.stringContaining("1 changelog bookkeeping") });
  });

  it("runs from the tool's checkout, against the app's: two repos", () => {
    const bare = path.join(scratch, "the-app.git");
    git(scratch, "clone", "-q", "--bare", APP, bare);
    git(bare, "update-ref", "refs/heads/main", SHA);
    record(finished());
    // The app is known by its GitHub origin, and that origin is fetched, so ssh is a stand-in serving the bare copy.
    const ssh = path.join(scratch, "ssh");
    writeFileSync(ssh, `#!/bin/sh\nexec git upload-pack '${bare}'\n`);
    chmodSync(ssh, 0o755);
    const run = spawnSync(path.join(TOOL, "node_modules/.bin/tsx"), ["scripts/overseer-watchdog.ts"], {
      cwd: TOOL,
      env: { ...ENV, [APP_DIR_VAR]: APP, OVERSEER_STORE_DIR: path.join(HOME, ".overseer"), GIT_SSH_COMMAND: ssh, GIT_SSH_VARIANT: "simple" },
      encoding: "utf8",
    });
    const line = run.stdout.split("\n").find((l) => l.includes("deploy-lag")) ?? run.stderr;
    expect(line).toContain("deploy-lag ok");
    expect(line).toContain("has everything on dev");
    expect(line).toMatch(/dev's head has been red for at least/);
    expect(run.status, "no daemon has run here, so the whole is still a failure").toBe(1);
    expect(existsSync(path.join(HOME, ".overseer"))).toBe(false);
  }, 60_000);
});
