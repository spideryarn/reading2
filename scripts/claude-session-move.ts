/**
 * Move a running Claude session on this box to another Claude account, and back.
 *
 *   tsx scripts/claude-session-move.ts --session NAME --account NAME|ambient --new-id UUID [--yes]
 *   tsx scripts/claude-session-move.ts --session NAME --back [--yes]
 *
 * `gjd-remote move` runs this over ssh, from the box's primary checkout. It is a program on the box
 * and not a string of ssh commands because the question, the checks and the keystrokes have to
 * happen beside the tmux server, with nothing to interrupt them half way.
 *
 * A conversation belongs to the account that made it, so moving is **copying**: Claude Code's own
 * `--resume <old> --fork-session --session-id <new>`. The old conversation keeps every message, which
 * is what makes the way back possible.
 *
 * THE ORDER IS THE DESIGN.
 *  1. Everything that can refuse, refuses before anything changes.
 *  2. The tmux session is told its new conversation id BEFORE the old Claude is ended. That is what
 *     stops a message landing in between: `verifyTarget` in `tools/fleet/steer.ts` reads that id
 *     from tmux before every send and refuses one that has changed. A send already past that check
 *     gets the settling pause to land; one slower than that could still be cut off. It also means the record `--back` needs
 *     exists before there is anything to go back from.
 *  3. The old Claude is ended with SIGTERM to its one pid, never by typing `/exit`: keystrokes could
 *     land in a half-written message or a dialog. Never SIGKILL.
 *  4. Anything unexpected after that stops and says where things stand. It never retries, never
 *     answers a dialog, and never starts the old conversation by itself: after an unclear failure
 *     that is how two agents end up working in one folder.
 *
 * docs/plans/261228b-gjd-remote-good-at-several-claude-accounts.md
 */

import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

import type { AccountEntry } from "../tools/overseer/accounts.js";
import { releaseLock, stillOurs, takeLock } from "../tools/overseer/lock.js";
import { type ClaudeAccountsDeps, resolveForLaunch, verifyForLaunch, depsWith } from "./claude-accounts.js";
import { type ResolvedLaunchAccount, accountClaudeCommand, accountMetadata, accountOutcomeCommand, shq } from "./gjd-remote-account.js";
import {
  type Session,
  buildSessionScript,
  parseSessions,
  printableName,
  resolveSession,
  typeAtShellPromptCommand,
} from "./gjd-remote-tmux.js";
import { isMain } from "../src/is-main.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** What the session was before the move, in its tmux environment: all `--back` has to go on. */
export const MOVED_FROM_ENV = "GJD_MOVED_FROM";
/** Any of these would beat the login in the config directory. */
const COMPETING = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"];

export interface MovedFrom {
  v: 1;
  /** The conversation it was, and the one it was copied to. */
  from: string;
  to: string;
  /** Registry name, or `ambient`. */
  account: string;
  dir: string;
  at: string;
}

export function parseMovedFrom(value: string | null): MovedFrom | null {
  if (value === null) return null;
  try {
    const o = JSON.parse(value) as Partial<MovedFrom> | null;
    return o?.v === 1 && UUID.test(o.from ?? "") && UUID.test(o.to ?? "") && typeof o.account === "string" && typeof o.dir === "string" && o.dir.startsWith("/") && typeof o.at === "string"
      ? (o as MovedFrom)
      : null;
  } catch {
    return null;
  }
}

export interface MoveDeps {
  accounts: ClaudeAccountsDeps;
  /** Null when nobody is there to ask. */
  ask: ((question: string) => Promise<string>) | null;
  out: (line: string) => void;
  /** Makes Claude Code refresh its own expired login. Costs one very small turn. */
  refresh: (configDir: string | null) => void;
  jobsDir: string;
  /** Shell text that writes a launch's outcome to the account ledger. */
  outcome: (sessionUuid: string, outcome: "started" | "completed" | "failed") => string;
  /** How long to wait, in ms: for a message already being typed to land, for a shell prompt, for the
   *  new Claude to appear, and for its first answer. */
  waits: { settle: number; prompt: number; start: number; answer: number };
}

/** A refusal or a failure, in words for the person at the terminal. */
class Stop extends Error {}
const stop = (why: string): never => {
  throw new Stop(why);
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function run(file: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(file, args, { encoding: "utf8", timeout: 30_000, maxBuffer: 32 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function setEnv(tmuxId: string, values: Record<string, string | null>): void {
  for (const [key, value] of Object.entries(values)) {
    const r = run("tmux", value === null ? ["set-environment", "-u", "-t", tmuxId, key] : ["set-environment", "-t", tmuxId, key, value]);
    if (r.status !== 0) stop(`could not record ${key} on the tmux session: ${r.stderr.trim()}`);
  }
}

function getEnv(tmuxId: string, key: string): string | null {
  const r = run("tmux", ["show-environment", "-t", tmuxId, key]);
  const line = r.stdout.trim();
  return r.status === 0 && line.startsWith(`${key}=`) ? line.slice(key.length + 1) : null;
}

/* ---------------- what is running ---------------- */

interface LiveClaude {
  pid: number;
  startTime: string;
  sessionId: string;
  status: string;
  name: string | null;
  configDir: string | null;
  competing: string[];
  cwd: string;
}

function agentsList(): { pid: number; sessionId: string; status: string; name: string | null }[] {
  const r = run("claude", ["agents", "--json"]);
  let raw: unknown;
  try {
    raw = JSON.parse(r.stdout);
  } catch {
    raw = null;
  }
  if (r.status !== 0 || !Array.isArray(raw)) return stop("`claude agents --json` could not be read, so what the session is doing is unknown");
  return raw.map((item: Record<string, unknown>) => {
    const { pid, sessionId, status, name } = item ?? {};
    if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0 || typeof sessionId !== "string" || !UUID.test(sessionId) || typeof status !== "string") {
      return stop("`claude agents --json` has a record this cannot read, so what the session is doing is unknown");
    }
    return { pid, sessionId, status, name: typeof name === "string" && name !== "" ? name : null };
  });
}

function onlyPane(tmuxId: string): { pane: string; pid: number } {
  const r = run("tmux", ["list-panes", "-s", "-t", tmuxId, "-F", "#{pane_id} #{pane_pid}"]);
  const panes = r.stdout.trim().split("\n").filter(Boolean);
  if (r.status !== 0 || panes.length === 0) return stop("the session is gone");
  if (panes.length > 1) return stop("the session has more than one pane, and I will not guess which");
  const [pane, pid] = (panes[0] as string).split(" ");
  return { pane: pane as string, pid: Number(pid) };
}

function descendants(root: number): Set<number> {
  const children = new Map<number, number[]>();
  const r = run("ps", ["-eo", "pid=,ppid="]);
  if (r.status !== 0) stop("the process table could not be read");
  for (const line of r.stdout.trim().split("\n")) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number) as [number, number];
    children.set(ppid, [...(children.get(ppid) ?? []), pid]);
  }
  const found = new Set<number>();
  const todo = [...(children.get(root) ?? [])];
  for (let pid = todo.pop(); pid !== undefined; pid = todo.pop()) {
    if (found.has(pid)) continue;
    found.add(pid);
    todo.push(...(children.get(pid) ?? []));
  }
  return found;
}

/** Linux stat field 22, after the parenthesised name (which can itself contain spaces or `)`). */
function processStartTime(pid: number): string | null {
  let stat: string;
  try {
    stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch (error) {
    if (["ENOENT", "ESRCH"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw error;
  }
  const start = stat.slice(stat.lastIndexOf(")") + 1).trim().split(/\s+/)[19];
  if (stat.lastIndexOf(")") < 0 || start === undefined || !/^\d+$/.test(start)) return stop(`process ${pid}'s generation could not be read`);
  return start;
}

/** The one Claude in this pane, as Claude Code describes it: its id is the process's own answer, not
 *  the command line's, which goes stale at `/clear` and after a copy made from the account dialog. */
function claudeInPane(panePid: number): LiveClaude | null {
  const under = descendants(panePid);
  if (under.size === 0) return null;
  const mine = agentsList().filter((agent) => under.has(agent.pid));
  if (mine.length > 1) return stop("there is more than one Claude in that pane");
  const agent = mine[0];
  if (agent === undefined) return null;
  const startTime = processStartTime(agent.pid);
  if (startTime === null) return null;
  const env = new Map(
    readFileSync(`/proc/${agent.pid}/environ`, "utf8").split("\0").map((entry): [string, string] => {
      const at = entry.indexOf("=");
      return [entry.slice(0, at), entry.slice(at + 1)];
    }),
  );
  const cwd = readlinkSync(`/proc/${agent.pid}/cwd`);
  if (processStartTime(agent.pid) !== startTime) stop("the Claude process changed while it was being read; nothing was ended");
  return {
    ...agent,
    startTime,
    configDir: env.get("CLAUDE_CONFIG_DIR") || null,
    competing: COMPETING.filter((key) => env.get(key)),
    cwd,
  };
}

/* ---------------- transcripts ---------------- */

/** Where a conversation is saved, or null. Claude Code files each under a name made from the folder. */
function transcriptOf(deps: MoveDeps, id: string): string | null {
  const root = path.join(deps.accounts.homeDir, ".claude", "projects");
  if (!existsSync(root)) return null;
  const found = readdirSync(root).map((dir) => path.join(root, dir, `${id}.jsonl`)).filter((file) => existsSync(file));
  if (found.length > 1) return stop(`conversation ${id} is saved in more than one place: ${found.join(", ")}`);
  return found[0] ?? null;
}

const projectName = (dir: string): string => dir.replace(/[^a-zA-Z0-9]/g, "-");

type FirstAnswer = { kind: "none" } | { kind: "answered" } | { kind: "error"; text: string };

/**
 * What came back for the first message of a copy. The copy starts with the whole old history, so
 * this looks only after the line that carries `marker`.
 */
export function firstAnswer(transcript: string, marker: string): FirstAnswer {
  let asked = false;
  for (const line of transcript.split("\n")) {
    if (!line.trim()) continue;
    let o: { type?: unknown; isApiErrorMessage?: unknown; message?: { content?: unknown } } | null;
    try {
      o = JSON.parse(line);
    } catch {
      continue; // a line still being written
    }
    if (o?.type === "user" && !asked) asked = JSON.stringify(o.message?.content ?? "").includes(marker);
    if (o?.type !== "assistant" || !asked) continue;
    const content = Array.isArray(o.message?.content) ? (o.message.content as { type?: unknown; text?: unknown }[]) : [];
    const text = content.filter((c) => c.type === "text" && typeof c.text === "string").map((c) => c.text).join(" ").trim();
    if (o.isApiErrorMessage === true) return { kind: "error", text: text.slice(0, 300) };
    if (text !== "") return { kind: "answered" };
  }
  return { kind: "none" };
}

/** The first turn of the copy. Asked for on purpose: until there is one the copy is not saved, and it
 *  is the only thing that shows whether the new account accepts the old history. */
export function firstMessage(newId: string, account: string, workedIn: string | null): string {
  return (
    `This conversation has just been moved to another Claude account (${account}); the same folder and files are still here. ` +
    `Background jobs, connector sign-ins and approvals given for the old session did not come along.` +
    `${workedIn === null ? "" : ` You were last working in ${workedIn}.`} ` +
    `Reply with one short line and start no work: the next message will say what to do. (move ${newId})`
  );
}

/* ---------------- accounts ---------------- */

const AMBIENT: ResolvedLaunchAccount = {
  name: "ambient",
  family: "claude",
  stateDir: null,
  providerAccountId: null,
  providerTenantId: null,
  displayEmail: null,
  reason: "the usual Claude login",
};

const asLaunch = (entry: AccountEntry, reason: string): ResolvedLaunchAccount => ({
  name: entry.name,
  family: "claude",
  stateDir: entry.stateDir,
  providerAccountId: entry.providerAccountId,
  providerTenantId: entry.providerTenantId ?? null,
  displayEmail: entry.displayEmail ?? null,
  reason,
});

const real = (dir: string): string => (existsSync(dir) ? realpathSync(dir) : path.resolve(dir));
const usualDir = (deps: MoveDeps): string => path.join(deps.accounts.homeDir, ".claude");
const configDirOf = (account: ResolvedLaunchAccount, deps: MoveDeps): string => real(account.stateDir ?? usualDir(deps));

async function claudeAccounts(deps: MoveDeps): Promise<ResolvedLaunchAccount[]> {
  const reading = await deps.accounts.readRegistry(deps.accounts.registryPath);
  if (reading.kind === "error") return stop(reading.why);
  return [
    AMBIENT,
    ...reading.accounts
      .filter((entry) => entry.family === "claude" && real(entry.stateDir) !== real(usualDir(deps)))
      .map((entry) => asLaunch(entry, "named by gjd-remote move")),
  ];
}

/** Prove the account is ready, before anything is stopped for it. Returns who it is, in words. */
async function readyAccount(account: ResolvedLaunchAccount, cwd: string, deps: MoveDeps): Promise<string> {
  const dir = account.stateDir ?? usualDir(deps);
  let profile = await deps.accounts.profile(dir);
  if (profile.kind === "unknown" && profile.status === 401) {
    // Access tokens last hours, so an account nobody has used today looks like this. An ordinary
    // launch lets Claude refresh it on the way up; here that would be after the old one was ended.
    deps.out(`${account.name}'s login needs refreshing; asking Claude Code to do it…`);
    deps.refresh(account.stateDir);
    profile = await deps.accounts.profile(dir);
  }
  if (profile.kind === "unknown") return stop(`the ${account.name} account is not ready: ${profile.why}`);
  if (account.stateDir !== null) {
    const verified = await verifyForLaunch(account.name, deps.accounts, cwd);
    if (!verified.ok) return stop(`the ${account.name} account is not ready: ${verified.why}`);
  }
  return `${account.name} (${profile.email})`;
}

/* ---------------- the move ---------------- */

interface Plan {
  session: Session;
  /** The Claude to end; null only when going back from a copy that is no longer running. */
  live: LiveClaude | null;
  dir: string;
  target: ResolvedLaunchAccount;
  /** The conversation that will be running afterwards. */
  runs: string;
  claudeArgs: string;
  /** The tmux record while it happens; `null` values are cleared. */
  record: MovedFrom;
  back: boolean;
  /** Only an unsaved startup dialog may bypass the idle requirement. */
  startupDialog: boolean;
  marker: string | null;
}

/** The folder Claude files this conversation under, which is where `--resume` looks for it. */
function resumeDir(transcript: string, candidates: readonly (string | null)[]): string {
  const wanted = path.basename(path.dirname(transcript));
  const dir = candidates.find((c): c is string => c !== null && c.startsWith("/") && projectName(c) === wanted && existsSync(c));
  return dir ?? stop(`the folder this conversation was started in could not be worked out from ${transcript}`);
}

function refuseUnlessIdle(live: LiveClaude, name: string): void {
  if (live.status === "idle") return;
  stop(
    live.status === "waiting"
      ? `${name} has a question or a dialog open. Answer it first, then move it.`
      : `${name} is working, or has a background job running (Claude Code says "${live.status}"). Move it when it is idle.`,
  );
}

async function planMove(session: Session, live: LiveClaude | null, to: string, newId: string, deps: MoveDeps): Promise<{ plan: Plan; from: ResolvedLaunchAccount }> {
  const name = printableName(session.name);
  if (live === null) return stop(`no Claude is running in ${name} that Claude Code lists, so there is nothing to move`);
  refuseUnlessIdle(live, name);
  if (live.competing.length > 0) stop(`that Claude runs on ${live.competing.join(", ")}, not on an account's login`);
  const accounts = await claudeAccounts(deps);
  const from = accounts.find((account) => configDirOf(account, deps) === real(live.configDir ?? usualDir(deps)));
  if (from === undefined) return stop(`that Claude uses ${live.configDir}, which is not a registered account, so there would be no way back`);
  const target = accounts.find((account) => account.name === to);
  if (target === undefined) return stop(`no Claude account called ${JSON.stringify(to)}; there is ${accounts.map((a) => a.name).join(", ")}`);
  if (target.name === from.name) return stop(`${name} is already on ${to}`);
  if (newId === live.sessionId || transcriptOf(deps, newId) !== null || agentsList().some((a) => a.sessionId === newId)) {
    stop(`the destination conversation ${newId} already exists; choose a fresh id`);
  }
  const transcript = transcriptOf(deps, live.sessionId);
  if (transcript === null) return stop(`${name} has no saved conversation yet, so there is nothing to move. Start a new session with --account ${to} instead.`);
  const dir = resumeDir(transcript, [session.meta.version === 1 ? session.meta.dir : null, live.cwd]);
  const label = live.name ?? session.name;
  return {
    from,
    plan: {
      session,
      live,
      dir,
      target,
      runs: newId,
      claudeArgs:
        `--resume ${live.sessionId} --fork-session --session-id ${newId} --permission-mode auto --name ${shq(label)} ` +
        `-- ${shq(firstMessage(newId, target.name, live.cwd === dir ? null : live.cwd))}`,
      record: { v: 1, from: live.sessionId, to: newId, account: from.name, dir, at: deps.accounts.now().toISOString() },
      back: false,
      startupDialog: false,
      marker: newId,
    },
  };
}

async function planBack(session: Session, live: LiveClaude | null, deps: MoveDeps): Promise<Plan> {
  const name = printableName(session.name);
  const record = parseMovedFrom(getEnv(session.id, MOVED_FROM_ENV)) ?? stop(`${name} has no record of a move, so there is nothing to go back to`);
  if (live !== null && live.sessionId !== record.to) stop(`${name} is running conversation ${live.sessionId}, which is not the copy the move made`);
  const elsewhere = agentsList().find((agent) => agent.sessionId === record.from);
  if (elsewhere) stop(`the original conversation is already running, as process ${elsewhere.pid}`);
  if (transcriptOf(deps, record.from) === null) stop(`the original conversation ${record.from} is not saved on this box any more`);
  const target = (await claudeAccounts(deps)).find((account) => account.name === record.account);
  if (target === undefined) return stop(`the account it came from, ${record.account}, is not registered any more`);
  const copy = transcriptOf(deps, record.to);
  const startupDialog = copy === null;
  if (live !== null && !(startupDialog && live.status === "waiting")) refuseUnlessIdle(live, name);
  return {
    session,
    live,
    dir: record.dir,
    target,
    runs: record.from,
    claudeArgs: `--resume ${record.from} --permission-mode auto --name ${shq(live?.name ?? session.name)}`,
    record,
    back: true,
    startupDialog,
    marker: null,
  };
}

/** What to add to any failure after the old Claude was ended. */
function whereThingsStand(plan: Plan): string {
  const name = shq(plan.session.name);
  return (
    `  The original conversation was verified saved: ${plan.record.from}. The pane may need recovery.\n` +
    `  Look at the pane first:  gjd-remote resume ${name}\n` +
    `  ${plan.back ? "Then try again:        " : "Then, to go back:      "}  gjd-remote move ${name} --back`
  );
}

function checkPane(plan: Plan, expected: { pane: string; pid: number }): void {
  const current = onlyPane(plan.session.id);
  if (current.pane !== expected.pane || current.pid !== expected.pid) stop("the session's pane changed; nothing further was done");
}

async function endOldClaude(plan: Plan, pane: { pane: string; pid: number }, owned: () => void, deps: MoveDeps): Promise<void> {
  const live = plan.live;
  if (live === null) return;
  // For a message that was already being typed when the id changed: once it lands, this reads busy.
  await sleep(deps.waits.settle);
  checkPane(plan, pane);
  const now = claudeInPane(pane.pid);
  if (now === null || now.pid !== live.pid || now.sessionId !== live.sessionId || now.startTime !== live.startTime) return stop("the session changed while I was looking at it; nothing was ended");
  if (!(plan.startupDialog && now.status === "waiting")) refuseUnlessIdle(now, printableName(plan.session.name));
  owned();
  process.kill(live.pid, "SIGTERM");
}

async function typeWhenReady(plan: Plan, script: string, pane: { pane: string; pid: number }, deps: MoveDeps): Promise<void> {
  const command = typeAtShellPromptCommand({
    id: plan.session.id,
    line: `bash ${script}`,
    pane,
    expect: [["CLAUDE_SESSION_ID", plan.runs]],
    stale: "the session was changed by something else",
  });
  const deadline = Date.now() + deps.waits.prompt;
  for (;;) {
    const r = run("bash", ["-c", command]);
    if (r.status === 0 && r.stdout.trim() === "GJD_TYPED") return;
    // Only 3 is "not yet, and nothing was typed". Anything else may have typed part of the line.
    if (r.status !== 3 || Date.now() >= deadline) stop(`${r.status === 3 ? "The new Claude was not started" : "The launch result is uncertain; it may already be running"}: ${r.stdout.replace(/^GJDERR /, "").trim() || r.stderr.trim()}`);
    await sleep(250);
  }
}

function paneText(pane: string): string {
  const lines = run("tmux", ["capture-pane", "-p", "-t", pane]).stdout.split("\n").filter((line) => line.trim() !== "");
  return lines.slice(-14).map((line) => `    | ${line}`).join("\n");
}

async function waitForNew(plan: Plan, pane: { pane: string; pid: number }, deps: MoveDeps): Promise<LiveClaude> {
  const deadline = Date.now() + deps.waits.start;
  for (;;) {
    const live = claudeInPane(pane.pid);
    if (live !== null && live.sessionId === plan.runs && live.status !== "waiting") return live;
    if (Date.now() >= deadline) {
      return stop(
        `The new Claude has not started normally${live === null ? "" : ` (Claude Code says "${live.status}")`}. It may be asking something, which I will not answer for you. The pane shows:\n${paneText(pane.pane)}`,
      );
    }
    await sleep(500);
  }
}

/**
 * Give the conversation about to run its session's brief, under its own id.
 *
 * The brief is `~/gjd-remote/prompts/<name>-<uuid>.md`, and the uuid in that file name is how
 * scripts/overseer-needs.ts knows a session is the Overseer's to watch. Without this a moved session
 * could stop and nobody would be told (2026-12-28, 70 minutes). No brief means somebody's own
 * session, which has nothing to carry.
 */
function carryBrief(plan: Plan, deps: MoveDeps): void {
  const dir = path.join(path.dirname(deps.jobsDir), "prompts");
  if (!existsSync(dir)) return;
  const other = plan.back ? plan.record.to : plan.record.from;
  const files = readdirSync(dir);
  if (files.some((file) => file.endsWith(`-${plan.runs}.md`))) return;
  const suffix = `-${other}.md`;
  const brief = files.find((file) => file.endsWith(suffix));
  if (brief === undefined) return;
  const destination = `${brief.slice(0, -suffix.length)}-${plan.runs}.md`;
  // The launch name may itself contain the old id. Change only the suffix, and never replace a
  // brief that appeared after the directory listing; a failed copy leaves the old Claude running.
  try {
    copyFileSync(path.join(dir, brief), path.join(dir, destination), constants.COPYFILE_EXCL);
  } catch (error) {
    stop(`could not carry the brief to ${destination}; nothing was ended: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function carryOut(plan: Plan, pane: { pane: string; pid: number }, lock: { holds: () => boolean; owned: () => void }, deps: MoveDeps): Promise<void> {
  const { session, target } = plan;
  const name = printableName(session.name);
  const keys = ["CLAUDE_SESSION_ID", "CLAUDE_ACCOUNT", "CLAUDE_ACCOUNT_META", MOVED_FROM_ENV];
  const before = Object.fromEntries(keys.map((key) => [key, getEnv(session.id, key)]));

  carryBrief(plan, deps);
  mkdirSync(deps.jobsDir, { recursive: true });
  const script = path.join(deps.jobsDir, `move-${plan.runs}-${randomUUID()}.sh`);
  if (!/^[a-zA-Z0-9_./-]+$/.test(script)) stop(`the job path has characters I will not type into a shell: ${script}`);
  writeFileSync(
    script,
    [
      `#!/bin/bash`,
      `# Written by scripts/claude-session-move.ts for the tmux session ${name}.`,
      `cd ${shq(plan.dir)} || exit 1`,
      accountClaudeCommand(target, `claude ${plan.claudeArgs}`),
      `_gjd_status=$?`,
      `if [ "$_gjd_status" -eq 0 ]; then ${deps.outcome(plan.runs, "completed")}; else ${deps.outcome(plan.runs, "failed")}; fi 2>/dev/null`,
      `exit "$_gjd_status"`,
      ``,
    ].join("\n"),
    { mode: 0o700 },
  );

  lock.owned();
  try {
    // BEFORE the old Claude ends: see the header, 2.
    setEnv(session.id, {
      [MOVED_FROM_ENV]: JSON.stringify(plan.record),
      CLAUDE_ACCOUNT: target.name,
      CLAUDE_ACCOUNT_META: accountMetadata(target),
      CLAUDE_SESSION_ID: plan.runs,
    });
    await endOldClaude(plan, pane, lock.owned, deps);
  } catch (error) {
    // Nothing has been ended, so nothing has moved: put the session's own account of itself back,
    // unless another move holds the lock now, and what is there is its own.
    if (lock.holds()) setEnv(session.id, before);
    throw error;
  }

  try {
    if (plan.live !== null) {
      const { pid, startTime } = plan.live;
      for (const deadline = Date.now() + deps.waits.prompt; processStartTime(pid) === startTime; await sleep(100)) {
        if (Date.now() < deadline) continue;
        stop(`the old Claude (process ${pid}) was asked to stop, but its exit is unconfirmed. It may still stop later. I did not force it; the recovery record is kept.`);
      }
      deps.out(`Ended the old Claude.`);
    }
    await startNewClaude(plan, script, pane, deps);
  } catch (error) {
    stop(`${error instanceof Error ? error.message : String(error)}\n${whereThingsStand(plan)}`);
  }
}

async function startNewClaude(plan: Plan, script: string, pane: { pane: string; pid: number }, deps: MoveDeps): Promise<void> {
  const { session, target } = plan;
  const name = printableName(session.name);
  // The launch ledger is how a later recovery finds which account a conversation is on.
  const reserved = await resolveForLaunch(target.name, plan.runs, deps.accounts, session.name);
  if (!reserved.ok) stop(`The new Claude was not started: ${reserved.why}`);
  checkPane(plan, pane);
  if (agentsList().some((a) => a.sessionId === plan.runs)) stop(`conversation ${plan.runs} is already running; nothing was typed`);
  await typeWhenReady(plan, script, pane, deps);
  deps.out(`Starting it on ${target.name}…`);

  const live = await waitForNew(plan, pane, deps);
  run("bash", ["-c", deps.outcome(plan.runs, "started")]);
  if (real(live.configDir ?? usualDir(deps)) !== configDirOf(target, deps) || live.competing.length > 0) {
    stop(`The new Claude is running, but NOT on ${target.name}: it uses ${live.configDir ?? "the usual login"}${live.competing.length ? ` and ${live.competing.join(", ")}` : ""}.`);
  }
  deps.out(`✓ running as conversation ${live.sessionId}, using ${live.configDir ?? "the usual login"}`);
  const profile = await deps.accounts.profile(target.stateDir ?? usualDir(deps));
  deps.out(
    profile.kind === "value" && (target.providerAccountId === null || profile.accountUuid === target.providerAccountId)
      ? `✓ that login is ${profile.email}`
      : `? who that login is could not be confirmed just now${profile.kind === "unknown" ? `: ${profile.why}` : ""}`,
  );
  if (plan.marker !== null) await reportFirstAnswer(plan, plan.marker, deps);
  if (plan.back) {
    setEnv(session.id, { [MOVED_FROM_ENV]: null });
    deps.out(`${name} is back on its original conversation. Anything said in the copy stays in the copy: ${plan.record.to}`);
  } else {
    deps.out(`To undo it:  gjd-remote move ${shq(session.name)} --back`);
  }
}

async function reportFirstAnswer(plan: Plan, marker: string, deps: MoveDeps): Promise<void> {
  const deadline = Date.now() + deps.waits.answer;
  for (;;) {
    const file = transcriptOf(deps, plan.runs);
    const answer: FirstAnswer = file === null ? { kind: "none" } : firstAnswer(readFileSync(file, "utf8"), marker);
    if (answer.kind === "answered") return deps.out(`✓ it answered its first message there`);
    if (answer.kind === "error") return stop(`The new Claude started, but its first message failed: ${answer.text}`);
    if (Date.now() >= deadline) {
      return deps.out(`? no answer to its first message yet, after ${Math.round(deps.waits.answer / 1000)} seconds. A long conversation can take a while: look before relying on it.`);
    }
    await sleep(1000);
  }
}

export async function main(argv: readonly string[], deps: MoveDeps): Promise<number> {
  let release = (): void => {};
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        session: { type: "string" },
        account: { type: "string" },
        "new-id": { type: "string" },
        back: { type: "boolean", default: false },
        yes: { type: "boolean", default: false },
      },
    });
    const { session: wanted, account, back } = values;
    if (!wanted || back === (account !== undefined)) return stop("needs --session, and either --account or --back");
    const newId = values["new-id"] ?? "";
    if (!back && !UUID.test(newId)) return stop("--account needs --new-id, a uuid");

    // One move at a time on the box, the question included: two at once would each put back the
    // other's record. A lock whose owner has died, say at a dropped connection, is taken over.
    mkdirSync(deps.jobsDir, { recursive: true });
    const lockPath = path.join(deps.jobsDir, ".move.lock");
    const taken = takeLock(lockPath, deps.accounts.now);
    if (!taken.ok) return stop("holder" in taken.refusal ? `another move is going on, as process ${taken.refusal.holder?.pid ?? "unknown"}` : `the move lock could not be taken: ${taken.refusal.detail}`);
    release = () => releaseLock(taken.lock, lockPath);
    // Two moves can both take over one dead owner's lock (see lock.ts), so ask again before acting.
    const holds = (): boolean => stillOurs(taken.lock, lockPath);
    const owned = (): void => {
      if (!holds()) stop("another move started at the same moment; this one stopped, and changed nothing further");
    };
    const listing = parseSessions(run("bash", ["-c", buildSessionScript()]).stdout);
    if (listing.failure !== null) return stop(listing.failure);
    const found = resolveSession(listing.sessions, wanted);
    if (!found.ok) return stop(found.why);
    const session = found.session;
    const name = printableName(session.name);
    if (session.role.kind === "overseer") return stop("that is the Overseer, which this does not move");
    if (session.role.kind === "cannot-tell") return stop(`whether that is the Overseer cannot be told: ${session.role.why}`);
    const pane = onlyPane(session.id);
    const live = claudeInPane(pane.pid);
    if (live?.pid === pane.pid) return stop("Claude is the pane's own process, so ending it would close the session");

    if (back && live !== null && parseMovedFrom(getEnv(session.id, MOVED_FROM_ENV))?.from === live.sessionId) {
      // A move that asked the old Claude to stop, and it never did.
      const on = (await claudeAccounts(deps)).find((account) => configDirOf(account, deps) === real(live.configDir ?? usualDir(deps)));
      if (on === undefined) return stop(`${name} is still on its original conversation, but it uses ${live.configDir}, which is not a registered account any more`);
      owned();
      // The record of the move stays: that Claude was asked to stop, and may yet.
      setEnv(session.id, { CLAUDE_SESSION_ID: live.sessionId, CLAUDE_ACCOUNT: on.name, CLAUDE_ACCOUNT_META: accountMetadata(on) });
      deps.out(`${name} never left its original conversation, and its record now says so. Nothing was ended. If that Claude stops later, run this again.`);
      return 0;
    }
    if (back) {
      const plan = await planBack(session, live, deps);
      const who = await readyAccount(plan.target, plan.dir, deps);
      deps.out(`Take ${name} back to its original conversation, on ${who}.`);
      deps.out(`Anything said since the move stays in the copy and will not be in the original.`);
      if (!(await agreed(values.yes, deps))) return 1;
      await carryOut(plan, pane, { holds, owned }, deps);
      return 0;
    }
    const { plan, from } = await planMove(session, live, account as string, newId, deps);
    const fromProfile = await deps.accounts.profile(from.stateDir ?? usualDir(deps));
    const who = await readyAccount(plan.target, plan.dir, deps);
    deps.out(`Move ${name}`);
    deps.out(`  from  ${from.name}${fromProfile.kind === "value" ? ` (${fromProfile.email})` : ""}`);
    deps.out(`  to    ${who}`);
    deps.out(`This copies the conversation, including every file Claude read in it, to that second account.`);
    deps.out(`The folder stays the same and the original conversation is kept.`);
    deps.out(`Lost: any unsent text in its input box, Remote Control, approvals given for this session, and rewind.`);
    deps.out(`Its first message there rereads the whole conversation, which uses some of that account's week.`);
    if (!(await agreed(values.yes, deps))) return 1;
    await carryOut(plan, pane, { holds, owned }, deps);
    return 0;
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    deps.out(`✗ ${error.message}`);
    return 1;
  } finally {
    release();
  }
}

async function agreed(yes: boolean, deps: MoveDeps): Promise<boolean> {
  if (!yes) {
    if (deps.ask === null) return stop("nobody is here to say yes; add --yes if you mean it");
    if (!/^y(es)?$/i.test((await deps.ask("Go ahead? [y/N] ")).trim())) {
      deps.out("Nothing was changed.");
      return false;
    }
  }
  return true;
}

if (isMain(import.meta.url)) {
  const accounts = depsWith();
  // A laptop that closes half way must not stop the half that puts things back together.
  const outlive = () => {
    process.on("SIGHUP", () => {});
    process.stdout.on("error", () => {});
    process.stderr.on("error", () => {});
  };
  const prompt = async (question: string): Promise<string> => {
    const reader = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await reader.question(question);
    } finally {
      reader.close();
      outlive();
    }
  };
  if (process.argv.includes("--yes")) outlive();
  process.exitCode = await main(process.argv.slice(2), {
    accounts,
    ask: process.stdin.isTTY === true ? prompt : null,
    out: (line) => console.log(line),
    refresh: (configDir) => {
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(ANTHROPIC_|CLAUDE)/.test(key)));
      spawnSync("claude", ["-p", "--no-session-persistence", "--model", "haiku", "--tools", "", "--", "Reply with OK."], {
        cwd: tmpdir(),
        env: { ...env, ...(configDir === null ? {} : { CLAUDE_CONFIG_DIR: configDir }) },
        stdio: "ignore",
        timeout: 60_000,
      });
    },
    jobsDir: path.join(homedir(), "gjd-remote", "jobs"),
    outcome: accountOutcomeCommand,
    waits: { settle: 3000, prompt: 30_000, start: 45_000, answer: 150_000 },
  });
}
