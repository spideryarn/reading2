/**
 * **The commands the app runs here**, for real: `box-health-report.ts` and
 * `box-notify.ts` (plan 261223a, slice 1e). What the app makes of each answer is
 * read with the app's own parser, so the two cannot drift. The rules behind them
 * are tested beside their code: tests/fleet-health.test.ts, tests/box-jobs.test.ts.
 */
import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { postQuestion, prepareQuestion } from "../scripts/worktree-sweep-notify.js";
import { BOX_HEALTH_QUESTION } from "../tools/readiness/box-health.js";

const ROOT = path.resolve(import.meta.dirname, "..");

type Ran = { code: number | null; stdout: string; stderr: string };
/** Not `spawnSync`: the stand-in dashboard answers from this process. */
function run(script: string, args: readonly string[], input = ""): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(ROOT, "node_modules/.bin/tsx"), [path.join(ROOT, "scripts", script), ...args], { cwd: ROOT });
    const ran: Ran = { code: null, stdout: "", stderr: "" };
    child.stdout.on("data", (chunk) => (ran.stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (ran.stderr += String(chunk)));
    child.on("error", reject);
    child.on("close", (code) => resolve({ ...ran, code }));
    child.stdin.end(input);
  });
}

function document(ran: Ran, question: { kind: string; schema: number }): Record<string, unknown> {
  expect(ran.code, ran.stderr).toBe(0);
  const printed = JSON.parse(ran.stdout) as Record<string, unknown>;
  expect(printed).toMatchObject({ kind: question.kind, schema: question.schema });
  return printed;
}

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

/** A dashboard with one Overseer, answering each post from `answers`. */
async function dashboard(answers: unknown[]): Promise<{ port: string; posted: string[] }> {
  const at = new Date().toISOString();
  const overseer = {
    id: "$1",
    name: "Overseer",
    paneId: "%2",
    panePid: 3,
    claudeSessionId: "af18a711-60cd-41c7-a02c-401f88fdfb74",
    status: { kind: "working" },
    role: { kind: "overseer" },
  };
  const posted: string[] = [];
  const listening = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += String(chunk)));
    req.on("end", () => {
      if (req.method === "POST") posted.push(body);
      const answer = req.method === "POST" ? answers.shift() : { schema: 1, error: null, collectedAt: at, servedAt: at, rows: [overseer] };
      res.end(JSON.stringify(answer));
    });
  });
  server = listening;
  await new Promise<void>((resolve) => listening.listen(0, "127.0.0.1", resolve));
  return { port: String((listening.address() as AddressInfo).port), posted };
}

describe("box-health-report.ts", () => {
  it("prints a verdict the readiness loop can read, whatever the machine", async () => {
    const health = BOX_HEALTH_QUESTION.parse(document(await run("box-health-report.ts", []), BOX_HEALTH_QUESTION));
    expect(health?.reasons.length).toBeGreaterThan(0);
    /* Off Linux most probes fail, and that must not read as well. */
    if (process.platform !== "linux") expect(health?.level).not.toBe("ok");
  });
});

describe("box-notify.ts", () => {
  it("prepares an envelope without sending it, then posts exactly that one", async () => {
    const { port, posted } = await dashboard([{ ok: true, op: "message", verified: {}, sent: [["send-keys", "-t", "%2", "-l", "--", "x"]] }]);
    const ask = prepareQuestion("three trees\nneed judging");
    const prepared = ask.parse(document(await run("box-notify.ts", [...ask.args, "--port", port], ask.input), ask));
    if (prepared?.kind !== "ready") throw new Error(JSON.stringify(prepared));
    expect(posted).toEqual([]);
    expect(prepared.envelope).toMatchObject({ speaker: "box", text: "three trees need judging", requestId: expect.stringMatching(/^rq-/) });

    const post = postQuestion(prepared.envelope, prepared.to);
    expect(post.parse(document(await run("box-notify.ts", [...post.args, "--port", port], post.input), post))).toEqual({ kind: "sent", to: "Overseer" });
    expect(posted).toEqual([JSON.stringify(prepared.envelope)]);
  });

  it("answers `not-sent` with a reason when there is no dashboard", async () => {
    const { port } = await dashboard([]);
    await new Promise((resolve) => server?.close(resolve));
    const ask = prepareQuestion("x");
    expect(ask.parse(document(await run("box-notify.ts", [...ask.args, "--port", port], ask.input), ask))).toMatchObject({
      kind: "not-sent",
      why: expect.stringContaining("could not read the dashboard"),
    });
  });

  it.each([
    [["prepare"], ""],
    [["post"], "{}"],
    [["send"], "x"],
    [["prepare", "--port", "x"], "x"],
  ])("prints no document for bad use: %j", async (args, input) => {
    const ran = await run("box-notify.ts", args, input);
    expect(ran.code).toBe(1);
    expect(ran.stdout).toBe("");
    expect(ran.stderr).toContain("box-notify: ");
  });
});
