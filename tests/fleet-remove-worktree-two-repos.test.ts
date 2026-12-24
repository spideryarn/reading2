/**
 * **Removing an app's worktree from a dashboard that lives in another repo.** The
 * registration, the check and the remover are the app's; the dashboard's own
 * checkout has none of them. Two real repositories, the plan's real git, and
 * stand-ins only for the app's two scripts.
 */
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

import { afterAll, afterEach, expect, it, vi } from "vitest";

import { APP_DIR_VAR } from "../tools/fleet/app-target.js";
import { makeActionRoutes, realActionDeps } from "../tools/fleet/routes-actions.js";
import { git } from "./helpers/temporary-checkout.js";

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "two-repos-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

const APP = path.join(scratch, "the-app");
const TREE = path.join(APP, ".claude", "worktrees", "finished");
const RAN = path.join(scratch, "ran");

git(scratch, "init", "-q", "-b", "dev", APP);
git(APP, "remote", "add", "origin", "git@github.com:spideryarn/reading2.git");
git(APP, "commit", "-q", "--allow-empty", "-m", "one");
git(APP, "worktree", "add", "-q", "-b", "worktree-finished", TREE);
mkdirSync(path.join(APP, "node_modules", ".bin"), { recursive: true });
writeFileSync(path.join(APP, "node_modules", ".bin", "tsx"), `#!/bin/sh\nenv | grep '^GIT_DIR=\\|^GIT_WORK_TREE=' >> '${RAN}'\necho "$PWD $*" >> '${RAN}'\n`);
chmodSync(path.join(APP, "node_modules", ".bin", "tsx"), 0o755);

/** The routes as the server makes them, with only the switch turned on. */
async function removeTree(mode: "dry-run" | "run"): Promise<{ status: number; json: Record<string, unknown> }> {
  const routes = makeActionRoutes({ ...realActionDeps(), actEnabled: () => true, log: () => {} });
  const body = JSON.stringify({
    paneId: "%99001", sessionId: "$99001", claudeSessionId: "0f1e2d3c-4b5a-4978-8796-a5b4c3d2e1f0", panePid: 424242, status: { kind: "idle" },
    actionId: "remove-worktree", confirm: true, worktreeDir: TREE, branch: "worktree-finished", mode,
  });
  const req = Object.assign(Readable.from([Buffer.from(body)]), {
    method: "POST", url: "/api/actions/session", headers: { host: "127.0.0.1:8787", origin: "http://127.0.0.1:8787", "content-type": "application/json" }, socket: { remoteAddress: "127.0.0.1" },
  }) as unknown as IncomingMessage;
  return new Promise((resolve) => {
    let status = 0;
    const res = { writeHead: (code: number) => { status = code; return res; }, setHeader: () => res, end: (text: string) => resolve({ status, json: JSON.parse(text) as Record<string, unknown> }) };
    expect(routes.handle(req, res as unknown as ServerResponse)).toBe(true);
  });
}

it("runs the app's check and the app's remover, for a tree the app has registered", async () => {
  vi.stubEnv(APP_DIR_VAR, APP);
  const answer = await removeTree("run");
  expect(answer).toMatchObject({ status: 200, json: { ok: true } });
  expect(readFileSync(RAN, "utf8").trim().split("\n")).toEqual([
    `${APP} ${APP}/scripts/worktree-check.ts --root ${TREE}`,
    `${TREE} ${APP}/scripts/worktree-remove.ts`,
  ]);
});

/* A dashboard started from a git hook: these outrank the cwd each step is given. */
it("runs its git in the app, whatever GIT_DIR and GIT_WORK_TREE say", async () => {
  const other = path.join(scratch, "the-tool");
  git(scratch, "init", "-q", "-b", "dev", other);
  rmSync(RAN, { force: true });
  vi.stubEnv(APP_DIR_VAR, APP);
  vi.stubEnv("GIT_DIR", path.join(other, ".git"));
  vi.stubEnv("GIT_WORK_TREE", other);
  expect(await removeTree("run")).toMatchObject({ status: 200, json: { ok: true } });
  const ran = readFileSync(RAN, "utf8");
  expect(ran).toContain("worktree-remove.ts");
  expect(ran).not.toContain("GIT_");
});

it("refuses, and says why, when it does not know where the app is", async () => {
  vi.stubEnv(APP_DIR_VAR, path.join(scratch, "nowhere"));
  const answer = await removeTree("dry-run");
  expect(answer.status).toBeGreaterThanOrEqual(400);
  expect(answer.json).toMatchObject({ code: "plan-refused", why: expect.stringContaining(APP_DIR_VAR) });
});
