#!/usr/bin/env -S npx tsx
/**
 * **Does anything need the Overseer?** A script looks, every ten minutes, and the session gets a
 * message only when there is something to do (docs/plans/261227a, which has the reasons and what
 * watches this). What each kind of message asks for is docs/project/overseer.md § What a needs
 * message asks for.
 *
 *     npx tsx scripts/overseer-needs.ts     # print what it would say now; send and write nothing
 *
 * The real run is part of `overseer-watchdog.service`: scripts/overseer-watchdog.ts calls
 * {@link needsCheck}. Run any other way, that prints too and sends nothing.
 *
 * **Each need has a key.** One is said once it has been true for its `holdMs`, and again only
 * every `remindMs` while it lasts. A reading that failed is itself a need, after 15 minutes, and
 * the needs it would have found are left exactly as they were: neither cleared nor announced.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

import { type AppCommand, runAppCommand } from "../tools/fleet/app-command.js";
import { collectHealth, type HealthReport } from "../tools/fleet/health.js";
import { readRecentMessages } from "../tools/fleet/transcript.js";
import type { FleetRow } from "../tools/fleet/collect.js";
import { parseRequestId } from "../tools/fleet/receipt-journal.js";
import { type QueueView, readQueue, viewOf } from "../tools/overseer/idea-queue.js";
import { writeAtomically } from "../tools/overseer/jsonl.js";
import { storeRoot } from "../tools/overseer/store.js";
import { BOX_MESSAGE_MAX, type BoxEnvelope, describeBoxNotify, type FetchLike, type NotifyOptions, oneLine, postEnvelope, prepareEnvelope } from "./box-notify.js";
import { DEFAULT_FLEET_PORT } from "./gjd-remote-tell.js";
import { idsNamed, questionsCommand, type QuestionsDocument } from "./overseer-questions.js";
import { findOverseerSession, PACER_HEARTBEAT_FILE, readDeployLag, type SessionCheck, type TrunkRead } from "./overseer-watchdog-checks.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/* ------------------------------------------------------------------ *
 * Deciding what to say. Pure.
 * ------------------------------------------------------------------ */

export type Need = {
  key: string;
  /** What to do, for the Overseer. One sentence. */
  text: string;
  /** How long it must have been true. */
  holdMs: number;
  /** How often to say it again. */
  remindMs: number;
  /** True, but not to be said now: a session waiting while the box is busy. It keeps its place. */
  notNow?: true;
};

export type Reading = { source: string; needs: Need[] } | { source: string; failed: string };

type Mark = { source: string; since: string; said: string | null };
type Pending = { envelope: BoxEnvelope; to: string; keys: string[] };
export type NeedsState = {
  marks: Record<string, Mark>;
  /** Written down before it is posted, so that one whose fate is unknown is resent as itself. */
  pending: Pending | null;
  /** Since when a message has been owed and none has got through. */
  owedSince: string | null;
  /** The first message sent since the Overseer was last seen to take a turn. */
  unansweredSince: string | null;
};
export const EMPTY_NEEDS: NeedsState = { marks: {}, pending: null, owedSince: null, unansweredSince: null };

const FAILED_HOLD_MS = 15 * MINUTE;

/** The marks after these readings, and what is due to be said, in the readings' order. */
export function decideNeeds(before: NeedsState["marks"], readings: readonly Reading[], nowMs: number): { marks: NeedsState["marks"]; due: Need[] } {
  const marks: NeedsState["marks"] = {};
  const due: Need[] = [];
  const failed = new Set(readings.flatMap((r) => ("failed" in r ? [r.source] : [])));
  for (const [key, mark] of Object.entries(before)) if (failed.has(mark.source)) marks[key] = mark;
  for (const reading of readings) {
    const needs: Need[] =
      "failed" in reading
        ? [{ key: `lookup:${reading.source}`, text: `the check of ${reading.source} has been failing, so nothing is watching that: ${cut(reading.failed, 200)}`, holdMs: FAILED_HOLD_MS, remindMs: DAY }]
        : reading.needs;
    for (const need of needs) {
      // A failed reading's own need belongs to no source, so it goes as soon as the reading works.
      const mark = before[need.key] ?? { source: "failed" in reading ? "lookup" : reading.source, since: new Date(nowMs).toISOString(), said: null };
      marks[need.key] = mark;
      if (need.notNow || nowMs - Date.parse(mark.since) < need.holdMs) continue;
      if (mark.said === null || nowMs - Date.parse(mark.said) >= need.remindMs) due.push(need);
    }
  }
  return { marks, due };
}

const cut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

/** One message, and the needs that are in it. What does not fit is left for the next run, unsaid. */
export function composeMessage(due: readonly Need[]): { text: string; keys: string[] } {
  const how = " How: docs/project/overseer.md § What a needs message asks for.";
  let body = "Needs you:";
  const keys: string[] = [];
  for (const need of due) {
    const next = ` (${keys.length + 1}) ${cut(oneLine(need.text), 400)}`;
    if (keys.length > 0 && body.length + next.length + how.length > BOX_MESSAGE_MAX) break;
    body += next;
    keys.push(need.key);
  }
  return { text: body + how, keys };
}

/* ------------------------------------------------------------------ *
 * What each reading makes of what it read. Pure.
 * ------------------------------------------------------------------ */

const IDLE_MS = 40 * MINUTE;
const STUCK_MS = 10 * MINUTE;
const RELEASE_BELOW = 6;
const RELEASE_AT_ONCE = 2;
const GIB = 1024 ** 3;

/** Why nothing should be started now, or null. The pacer's gates. Throws when one cannot be read. */
export function releaseHeld(health: Pick<HealthReport, "load" | "memory" | "swap" | "disk" | "homeDisk">): string | null {
  const { load, memory, swap } = health;
  const disk = health.homeDisk === undefined || health.homeDisk.kind === "none" ? health.disk : health.homeDisk;
  for (const one of [load, memory, swap, disk]) if (one.kind === "unknown") throw new Error(`the box's health could not be read: ${one.why}`);
  if (load.kind === "value" && load.load1 >= 20) return "load";
  if (memory.kind === "value" && memory.availableBytes < 9 * GIB) return "memory";
  if (swap.kind === "value" && swap.usedBytes >= 24 * GIB) return "swap";
  if (disk.kind === "value" && disk.availableKiB * 1024 < 3 * GIB) return "disk";
  return null;
}

/**
 * Sessions to look at, and sessions to release. `briefed` is the conversations started with a
 * brief: anything else is somebody's own and none of the Overseer's business.
 */
export function sessionNeeds(rows: readonly FleetRow[], briefed: ReadonlySet<string>, held: () => string | null, nowMs: number = Date.now()): Need[] {
  const needs: Need[] = [];
  for (const row of rows) {
    if (row.role.kind === "cannot-tell") throw new Error(`the role of session ${row.name} cannot be read: ${row.role.why}`);
  }
  const mine = rows.filter((row) => row.role.kind === "none" && row.claudeSessionId !== null && briefed.has(row.claudeSessionId));
  for (const row of mine) {
    const why = unattended(row, nowMs);
    if (why !== null) {
      needs.push({
        key: `look:${row.claudeSessionId}`,
        text: `session ${row.name} ${why.text}: read its last message, then close it, answer it or resume it`,
        holdMs: why.holdMs,
        remindMs: DAY,
      });
    }
  }
  const waiting = mine
    .flatMap((row) => (row.status.kind === "waiting" ? [{ name: row.name, secondsLeft: row.status.secondsLeft ?? Infinity }] : []))
    .sort((a, b) => a.secondsLeft - b.secondsLeft);
  if (waiting.length > 0) {
    const working = rows.filter((row) => row.role.kind !== "overseer" && row.meta.version === 1 && row.meta.kind === "claude" && row.status.kind === "working").length;
    const room = held() === null ? Math.min(RELEASE_AT_ONCE, RELEASE_BELOW - working) : 0;
    waiting.forEach(({ name }, i) => {
      needs.push({
        key: `release:${name}`,
        text: `session ${name} is waiting and the box has room (${working} working): release it, or a better one`,
        holdMs: 0,
        // Room comes and goes; one held when it was first said must be asked about again (Sol's R6).
        remindMs: HOUR,
        ...(i < room ? {} : { notNow: true as const }),
      });
    });
  }
  return needs;
}

/** Why a session has stopped, when nothing we can see will start it again. */
function unattended({ status, pause }: FleetRow, nowMs: number): { text: string; holdMs: number } | null {
  switch (status.kind) {
    case "working":
    case "waiting":
    case "shell":
      return null;
    case "no-claude":
      return { text: "has no Claude running in it", holdMs: IDLE_MS };
    case "needs-you":
      return { text: "is stopped at a question or a prompt", holdMs: STUCK_MS };
    case "unknown":
      return { text: "cannot be read", holdMs: IDLE_MS };
    case "idle":
      // `overdue: false` also means it fired and the session wrote something afterwards.
      // Only a wake-up still in the future can bring an idle session back now.
      if (pause?.kind === "scheduled-wakeup" && !pause.overdue && Date.parse(pause.at) > nowMs) return null;
      if (pause?.kind === "rate-limited") return { text: "stopped at a usage limit", holdMs: IDLE_MS };
      // A dev server left running would otherwise hide a finished session for good.
      if (pause?.kind === "background-work") return { text: "has been idle for six hours with something still running under it", holdMs: 6 * HOUR };
      return { text: "has been idle for 40 minutes", holdMs: IDLE_MS };
    default: {
      const unreachable: never = status;
      return { text: `is in a state this does not know (${JSON.stringify(unreachable)})`, holdMs: IDLE_MS };
    }
  }
}

export type LastRun = { runId: string; sha: string | null; state: "pass" | "fail" | "void"; failedFiles: string[] };

export function readinessNeeds(runs: readonly LastRun[]): Need[] {
  const [last, before] = runs;
  if (last === undefined || before === undefined || last.state === "pass" || before.state === "pass") return [];
  const files = last.failedFiles.length === 0 ? "" : `, failing ${last.failedFiles.slice(0, 3).join(", ")}${last.failedFiles.length > 3 ? ` and ${last.failedFiles.length - 3} more` : ""}`;
  return [{ key: `readiness:${last.runId}`, text: `the last two readiness runs both ended without a pass (${last.state} at ${last.sha?.slice(0, 9) ?? "an unknown commit"}${files}), so nothing can deploy: send out the fix`, holdMs: 0, remindMs: DAY }];
}

const DEPLOY_AGE_MS = 6 * HOUR;

export function deployNeeds(trunk: TrunkRead, nowMs: number): Need[] {
  if (trunk.kind === "unknown") throw new Error(trunk.why);
  if (trunk.bookkeeping === null) throw new Error("the app could not say which commits are only changelog bookkeeping");
  if (trunk.oldestUndeployed === null || nowMs - trunk.oldestUndeployed.committedAtMs < DEPLOY_AGE_MS) return [];
  const count = trunk.undeployed - trunk.bookkeeping;
  return [{ key: `deploy:${trunk.mainSha.slice(0, 9)}`, text: `${count} commit(s) on dev are not in production, the oldest over 6 hours old (${trunk.oldestUndeployed.sha.slice(0, 9)}): deploy`, holdMs: 0, remindMs: 6 * HOUR }];
}

/** `answer` is `/api/health`'s status and body; `mainSha` null when git could not say. */
export function productionNeeds(answer: { status: number; body: string } | { failed: string }, mainSha: string | null): Need[] {
  const wrong = ((): string | null => {
    if ("failed" in answer) return `could not be reached (${cut(answer.failed, 120)})`;
    let body: { ok?: unknown; commit?: unknown } | null = null;
    try {
      body = JSON.parse(answer.body) as { ok?: unknown; commit?: unknown } | null;
    } catch {
      /* said below */
    }
    if (body?.ok !== true) return `says it is not healthy (HTTP ${answer.status})`;
    if (mainSha !== null && body.commit !== mainSha) return `is running ${String(body.commit).slice(0, 9)} and origin/main is ${mainSha.slice(0, 9)}`;
    return null;
  })();
  // Longer than a build takes, so a deploy going out is not one.
  return wrong === null ? [] : [{ key: "production", text: `production ${wrong}, for half an hour: https://www.spideryarn.com/api/health`, holdMs: 30 * MINUTE, remindMs: DAY }];
}

export function replyNeeds(questions: QuestionsDocument, queue: QueueView): Need[] {
  const taken = new Set(queue.items.flatMap((item) => [...idsNamed(item.metadata.source)]));
  return [
    ...questions.replies
      .filter((reply) => !taken.has(reply.id))
      .map((reply) => ({
        key: `reply:${reply.id}`,
        text: `Greg replied (${reply.id}) to ${reply.questionId}${reply.title === null ? "" : `, "${cut(reply.title, 100)}"`}: act on it or queue it, with that id in the source`,
        holdMs: 0,
        remindMs: DAY,
      })),
    ...questions.abuse.map((id) => ({
      key: `abuse:${id}`,
      text: `tell Greg about ${id} under Attempted abuse in docs/user-feedback/awaiting-approval.md, and take the line off when he has seen it`,
      holdMs: 0,
      remindMs: DAY,
    })),
  ];
}

const DEBRIEF_AGE_MS = 12 * HOUR;

/** A sweep that started Claude, said once: what it leaves undone has needs of its own (Sol's R7). */
export function sweepNeeds(debriefs: readonly { name: string; atMs: number; bytes: number }[], nowMs: number): Need[] {
  return debriefs
    .filter((one) => /^fbsweep-.*\.md$/.test(one.name) && one.bytes > 0 && nowMs - one.atMs < DEBRIEF_AGE_MS)
    .map((one) => ({ key: `sweep:${one.name}`, text: `a feedback sweep did some work: read ~/.overseer/scratch/${one.name}`, holdMs: 0, remindMs: Infinity }));
}

const TIMERS = ["box-health", "overseer-watchdog", "feedback-sweep", "worktree-sweep", "dashboard-refresh", "box-tidy"].map((name) => `${name}.timer`);
/** Three of its runs. It writes its state on every one that finishes, so an old file is a script that no longer does. */
const BOX_HEALTH_AGE_MS = HOUR;

export function boxNeeds(isActive: string, boxHealthAtMs: number | null, nowMs: number): Need[] {
  const states = isActive.trim().split("\n");
  if (states.length !== TIMERS.length) throw new Error(`systemctl is-active printed ${states.length} states for ${TIMERS.length} timers`);
  const needs: Need[] = TIMERS.flatMap((unit, i) =>
    states[i] === "active" ? [] : [{ key: `timer:${unit}`, text: `${unit} is ${states[i]}, so what it runs has stopped: find out why and start it`, holdMs: 15 * MINUTE, remindMs: DAY }],
  );
  if (boxHealthAtMs === null || nowMs - boxHealthAtMs > BOX_HEALTH_AGE_MS) {
    const last = boxHealthAtMs === null ? "ever" : `since ${new Date(boxHealthAtMs).toISOString()}`;
    needs.push({ key: "box-health", text: `box-health has not finished a run ${last}, so nothing is watching the disks, memory or failed units: journalctl -u box-health -n 30`, holdMs: 0, remindMs: DAY });
  }
  return needs;
}

const SENTRY_PROJECT = "spideryarn-reading2";
const SENTRY_ID = /^SPIDERYARN-READING2-[0-9A-Z]{1,8}$/;
/** Longer than a weekend away from it, and short enough that a one-off from October is not news. */
const SENTRY_SEEN_MS = 3 * DAY;
const SENTRY_AT_ONCE = 5;

/**
 * Production's open errors in Sentry that happened lately. Fixing one is resolving it there, and
 * leaving one alone is archiving it there: either takes it off this list, and Sentry puts it back
 * if it returns.
 *
 * **None of an issue's own words are passed on.** The browser's key is public, so a stranger can
 * write an error's title, and this text lands in a session that acts on what it is told. Anything
 * of an unexpected shape throws, which is a failed reading and is said, rather than an empty list.
 */
export function sentryNeeds(body: unknown, nowMs: number): Need[] {
  if (!Array.isArray(body)) throw new Error("Sentry's answer is not a list of issues");
  const seen = body.flatMap((one: unknown) => {
    const { shortId, count, lastSeen } = (one ?? {}) as Record<string, unknown>;
    const at = typeof lastSeen === "string" ? Date.parse(lastSeen) : Number.NaN;
    if (typeof shortId !== "string" || !SENTRY_ID.test(shortId) || !/^\d{1,12}$/.test(String(count)) || Number.isNaN(at)) {
      throw new Error("Sentry's answer has an issue this cannot read");
    }
    return nowMs - at < SENTRY_SEEN_MS ? [{ shortId, count: String(count) }] : [];
  });
  const how = "find the cause and fix it, or archive it in Sentry with the reason";
  if (seen.length > SENTRY_AT_ONCE) {
    return [{ key: "sentry:many", text: `${seen.length} errors are open in Sentry and were seen in the last three days: ${how}`, holdMs: 0, remindMs: DAY }];
  }
  return seen.map(({ shortId, count }) => ({ key: `sentry:${shortId}`, text: `Sentry has an open error, ${shortId}, seen ${count} times: ${how}`, holdMs: 0, remindMs: DAY }));
}

/* ------------------------------------------------------------------ *
 * Looking.
 * ------------------------------------------------------------------ */

const lastRunsCommand: AppCommand<LastRun[]> = {
  what: "the last two readiness runs",
  script: "readiness-report.ts",
  args: ["last-runs"],
  timeoutMs: 60_000,
  maxBytes: 1024 * 1024,
  env: [],
  parse(raw) {
    const document = raw as { schema?: unknown; kind?: unknown; runs?: unknown } | null;
    if (document?.schema !== 2 || document.kind !== "readiness-last-runs" || !Array.isArray(document.runs)) return { ok: false, why: "it is not a readiness-last-runs document this build reads" };
    const whole = document.runs.every(
      (run: Partial<LastRun> | null) =>
        typeof run?.runId === "string" && (run.sha === null || typeof run.sha === "string") && ["pass", "fail", "void"].includes(String(run.state)) && Array.isArray(run.failedFiles) && run.failedFiles.every((f) => typeof f === "string"),
    );
    return whole ? { ok: true, value: document.runs as LastRun[] } : { ok: false, why: "one of its runs is incomplete" };
  },
};

const BRIEFS = path.join(homedir(), "gjd-remote", "prompts");
const BOX_HEALTH_STATE = "/var/lib/box-health/box-health.json";
const HEALTH_URL = "https://www.spideryarn.com/api/health";
const SNAPSHOT_AGE_MS = 10 * MINUTE;

async function readRows(fetcher: FetchLike): Promise<FleetRow[]> {
  const answer = await fetcher(`http://127.0.0.1:${DEFAULT_FLEET_PORT}/api/state`, { signal: AbortSignal.timeout(20_000) });
  if (answer.status !== 200) throw new Error(`the dashboard answered ${answer.status} for /api/state`);
  const state = JSON.parse(await answer.text()) as { schema?: unknown; error?: unknown; collectedAt?: unknown; rows?: unknown };
  const ageMs = Date.now() - Date.parse(String(state.collectedAt));
  if (state.schema !== 1 || state.error !== null || !Array.isArray(state.rows)) throw new Error("the dashboard's last look at the sessions failed");
  if (!(ageMs < SNAPSHOT_AGE_MS)) throw new Error(`the dashboard's list of sessions is from ${String(state.collectedAt)}`);
  return state.rows as FleetRow[];
}

/**
 * `token` is a read-only one of its own (`event:read`, `project:read`), not the build's
 * `SENTRY_AUTH_TOKEN`, which can upload and cannot read. A missing one throws: nothing would be watching.
 */
export async function readSentryIssues(fetcher: FetchLike, token: string | undefined): Promise<unknown> {
  if (!token) throw new Error("there is no SENTRY_READ_TOKEN in .env.local");
  const url = new URL("https://sentry.io/api/0/organizations/greg-detre/issues/");
  url.search = new URLSearchParams({ query: `is:unresolved project:${SENTRY_PROJECT}`, environment: "production", sort: "date", project: "-1", limit: "100" }).toString();
  const res = await fetcher(url.href, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  if (res.status !== 200) throw new Error(`Sentry answered HTTP ${res.status}`);
  return JSON.parse(await res.text()) as unknown;
}

/** One name out of the file, so that the rest of its secrets never enter this process or its children. */
function sentryToken(): string | undefined {
  return parseEnv(readFileSync(path.join(import.meta.dirname, "../.env.local"), "utf8")).SENTRY_READ_TOKEN;
}

/** Every reading, each on its own: one that fails takes none of the others with it. */
export async function readNeeds(trunk: TrunkRead, fetcher: FetchLike): Promise<Reading[]> {
  const look = async (source: string, needs: () => Need[] | Promise<Need[]>): Promise<Reading> => {
    try {
      return { source, needs: await needs() };
    } catch (cause) {
      return { source, failed: cause instanceof Error ? cause.message : String(cause) };
    }
  };
  return Promise.all([
    look("production", async () => {
      const answer = await fetcher(HEALTH_URL, { signal: AbortSignal.timeout(30_000) }).then(
        async (res) => ({ status: res.status, body: await res.text() }),
        (cause: unknown) => ({ failed: cause instanceof Error ? cause.message : String(cause) }),
      );
      return productionNeeds(answer, trunk.kind === "known" ? trunk.mainSha : null);
    }),
    look("Sentry", async () => sentryNeeds(await readSentryIssues(fetcher, sentryToken()), Date.now())),
    look("Greg's replies", async () => {
      const read = readQueue();
      const queue = viewOf(read);
      if (queue === null) throw new Error(read.kind === "unreadable" ? read.why : "the queue cannot be read");
      if (queue.problems.length > 0) throw new Error(`the queue has ${queue.problems.length} problem(s)`);
      const questions = await runAppCommand(questionsCommand);
      if (!questions.ok) throw new Error(questions.why);
      return replyNeeds(questions.value, queue);
    }),
    look("readiness", async () => {
      const runs = await runAppCommand(lastRunsCommand);
      if (!runs.ok) throw new Error(runs.why);
      return readinessNeeds(runs.value);
    }),
    look("deploys", () => deployNeeds(trunk, Date.now())),
    look("sessions", async () => {
      const briefed = new Set(readdirSync(BRIEFS).flatMap((name) => /-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.md$/.exec(name)?.[1] ?? []));
      return sessionNeeds(await readRows(fetcher), briefed, () => releaseHeld(collectHealth({ includeSwapActivity: false })));
    }),
    look("feedback sweeps", () => {
      const dir = path.join(storeRoot(), "scratch");
      return sweepNeeds(readdirSync(dir).filter((name) => name.startsWith("fbsweep-")).map((name) => {
        const at = statSync(path.join(dir, name), { throwIfNoEntry: false });
        return { name, atMs: at?.mtimeMs ?? 0, bytes: at?.isFile() ? at.size : 0 };
      }), Date.now());
    }),
    look("the box's timers", () => {
      const run = spawnSync("systemctl", ["is-active", ...TIMERS], { encoding: "utf8", timeout: 20_000 });
      if (run.error !== undefined) throw run.error;
      return boxNeeds(run.stdout, statSync(BOX_HEALTH_STATE, { throwIfNoEntry: false })?.mtimeMs ?? null, Date.now());
    }),
  ]);
}

/** Whether the Overseer has taken a turn since `sinceMs`. A usage-limit error is not one. */
export async function overseerTurnSince(sinceMs: number, fetcher: FetchLike, readMessages: typeof readRecentMessages = readRecentMessages): Promise<boolean> {
  const row = (await readRows(fetcher)).find((one) => one.role.kind === "overseer");
  if (row === undefined) throw new Error("no session holds the Overseer claim");
  // Tool results produce no displayed turn and can fill the whole first window. Widen it
  // until we find a turn, cover the interval, or hit the budget; a bounded miss is unknown.
  for (let scale = 1; scale <= 4; scale *= 2) {
    const read = await readMessages({ claudeSessionId: row.claudeSessionId, dir: row.meta.version === 1 ? row.meta.dir : null, limit: 40 * scale, maxBytes: scale * 8 * 1024 * 1024 });
    if (read.kind !== "found") throw new Error(read.why);
    if (read.turns.some((turn) => turn.speaker === "assistant" && turn.at !== null && Date.parse(turn.at) > sinceMs)) return true;
    if (read.recordsUnparseable > 0) throw new Error("the Overseer's transcript contains unreadable records");
    if (read.reachedStartOfFile || read.turns.some((turn) => turn.at !== null && Date.parse(turn.at) <= sinceMs)) return false;
  }
  throw new Error("the Overseer's transcript tail does not reach back to the message, so whether it has taken a turn is unknown");
}

/* ------------------------------------------------------------------ *
 * One run.
 * ------------------------------------------------------------------ */

export type NeedsDeps = {
  read: () => Promise<Reading[]>;
  /** The store: this check's state, and the heartbeat box-health watches. */
  root: string;
  now: () => number;
  notify: NotifyOptions;
  /** False: say what would be sent; send and write nothing. */
  live: boolean;
  log: (line: string) => void;
  turnSince: (sinceMs: number) => Promise<boolean>;
};

const STATE_FILE = "needs.json";
const OWED_MS = HOUR;
const UNANSWERED_MS = 45 * MINUTE;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isTime = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value) && Number.isFinite(Date.parse(value));
const isOptionalTime = (value: unknown): boolean => value === null || isTime(value);

function isPending(value: unknown): boolean {
  if (value === null) return true;
  if (!isRecord(value) || typeof value.to !== "string" || value.to === "" || !Array.isArray(value.keys) || value.keys.length === 0 || !value.keys.every((key) => typeof key === "string" && key !== "")) return false;
  const envelope = value.envelope;
  if (!isRecord(envelope)) return false;
  const request = parseRequestId(envelope.requestId, 0);
  return envelope.speaker === "box" && request.ok && Number.isFinite(new Date(request.mintedAt).getTime()) &&
    typeof envelope.sessionId === "string" && /^\$\d+$/.test(envelope.sessionId) &&
    (envelope.paneId === null || (typeof envelope.paneId === "string" && /^%\d+$/.test(envelope.paneId))) &&
    (envelope.claudeSessionId === null || typeof envelope.claudeSessionId === "string") &&
    (envelope.panePid === null || (typeof envelope.panePid === "number" && Number.isSafeInteger(envelope.panePid) && envelope.panePid > 0)) &&
    isRecord(envelope.status) && typeof envelope.status.kind === "string" &&
    typeof envelope.text === "string" && envelope.text !== "" && oneLine(envelope.text) === envelope.text;
}

function readState(file: string): NeedsState {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return EMPTY_NEEDS;
    throw cause;
  }
  const state: unknown = JSON.parse(text);
  if (!isRecord(state) || !isRecord(state.marks) || !Object.values(state.marks).every((mark) => isRecord(mark) && typeof mark.source === "string" && mark.source !== "" && isTime(mark.since) && isOptionalTime(mark.said)) ||
    !isPending(state.pending) || !isOptionalTime(state.owedSince) || !isOptionalTime(state.unansweredSince)) {
    throw new Error("it is not this check's state");
  }
  return state as NeedsState;
}

export async function runNeeds(deps: NeedsDeps): Promise<SessionCheck> {
  const check = (state: SessionCheck["state"], detail: string): SessionCheck => ({ name: "needs", state, detail });
  const file = path.join(deps.root, STATE_FILE);
  let state: NeedsState;
  try {
    state = readState(file);
  } catch (cause) {
    return check("unknown", `${file} cannot be read (${(cause as Error).message}), so what has been said is not known and nothing is sent. Look at it, then delete it: everything still true is said again`);
  }
  const readings = await deps.read();
  const { marks, due } = decideNeeds(state.marks, readings, deps.now());
  const failed = readings.flatMap((one) => ("failed" in one ? [`${one.source} (${cut(one.failed, 160)})`] : []));
  const seen = `${Object.keys(marks).length} known, ${due.length} to say${failed.length === 0 ? "" : `; could not read ${failed.join(", ")}`}`;
  /* A blip is not worth waking anybody; one that lasts fails the unit as well as being said. */
  const lasting = Object.entries(marks).some(([key, mark]) => key.startsWith("lookup:") && deps.now() - Date.parse(mark.since) >= FAILED_HOLD_MS);
  if (!deps.live) {
    if (due.length > 0) deps.log(`would tell the Overseer: ${composeMessage(due).text}`);
    return check(failed.length > 0 ? "unknown" : "ok", `${seen}; nothing sent or written, because this is not the timer's run`);
  }

  const save = (next: NeedsState): void => {
    state = next;
    mkdirSync(deps.root, { recursive: true });
    writeAtomically(file, deps.root, `${JSON.stringify(state)}\n`);
  };
  const post = async (pending: Pending): Promise<void> => {
    const outcome = await postEnvelope(pending.envelope, pending.to, deps.notify);
    deps.log(`needs: ${describeBoxNotify(outcome)}: ${pending.envelope.text}`);
    if (outcome.kind === "uncertain") return;
    const at = new Date(deps.now()).toISOString();
    // An abandoned one may have been typed, and nobody can now say. Its needs stay unsaid, so the next
    // run says them again as a new message: heard twice does no harm, and never heard does.
    if (outcome.kind === "not-sent" || outcome.kind === "abandoned") return save({ ...state, pending: null });
    const request = parseRequestId(pending.envelope.requestId, deps.now());
    if (!request.ok) throw new Error("the saved message has an unreadable request id");
    // A reply may precede the retry that confirms delivery; start at the original attempt.
    const attemptedAt = new Date(request.mintedAt).toISOString();
    const said = Object.fromEntries(Object.entries(state.marks).map(([key, mark]) => [key, pending.keys.includes(key) ? { ...mark, said: at } : mark]));
    save({ marks: said, pending: null, owedSince: null, unansweredSince: state.unansweredSince ?? attemptedAt });
  };

  const owed = due.length > 0 || state.pending !== null;
  save({ ...state, marks, owedSince: owed ? (state.owedSince ?? new Date(deps.now()).toISOString()) : null });
  if (state.pending !== null) {
    // Its needs are due again next run if it turns out not to have been sent.
    await post(state.pending);
  } else if (due.length > 0) {
    const { text, keys } = composeMessage(due);
    const prepared = await prepareEnvelope(text, deps.notify);
    if (prepared.kind === "ready") {
      const pending = { envelope: prepared.envelope, to: prepared.to, keys };
      save({ ...state, pending });
      await post(pending);
    } else deps.log(`needs: ${describeBoxNotify(prepared)}: ${text}`);
  }

  const nowMs = deps.now();
  let answered: string | null = null;
  if (state.unansweredSince !== null) {
    const sinceMs = Date.parse(state.unansweredSince);
    try {
      if (await deps.turnSince(sinceMs)) save({ ...state, unansweredSince: null });
      else if (nowMs - sinceMs >= UNANSWERED_MS) answered = `the Overseer has taken no turn since it was sent a message at ${state.unansweredSince}: it is stuck, or at a usage limit`;
    } catch (cause) {
      if (nowMs - sinceMs >= UNANSWERED_MS) answered = `whether the Overseer has seen the message of ${state.unansweredSince} cannot be read: ${(cause as Error).message}`;
    }
  }
  // Last, so that it says a whole run finished. box-health alarms when it is old.
  writeAtomically(path.join(deps.root, PACER_HEARTBEAT_FILE), deps.root, `${new Date(nowMs).toISOString()}\n`);
  if (answered !== null) return check("unhealthy", answered);
  if (state.owedSince !== null && nowMs - Date.parse(state.owedSince) >= OWED_MS) return check("unhealthy", `no message has reached the Overseer since ${state.owedSince}, and there is something to say (${seen})`);
  return check(lasting ? "unknown" : "ok", seen);
}

/** Only the timer's own run may type into the Overseer's session, whoever else runs the watchdog. */
export function isTheTimersRun(readCgroup: () => string = () => readFileSync("/proc/self/cgroup", "utf8")): boolean {
  try {
    return readCgroup().split("\n").some((line) => /^\d+:[^:]*:(.*)$/.exec(line)?.[1]?.split("/").includes("overseer-watchdog.service") === true);
  } catch {
    return false;
  }
}

export function needsCheck(trunk: TrunkRead, live: boolean = isTheTimersRun()): Promise<SessionCheck> {
  const fetcher = fetch as unknown as FetchLike;
  return runNeeds({
    read: () => readNeeds(trunk, fetcher),
    root: storeRoot(),
    now: Date.now,
    notify: {},
    live,
    log: (line) => console.log(line),
    turnSince: (sinceMs) => overseerTurnSince(sinceMs, fetcher),
  });
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { trunk } = await readDeployLag();
  const { state, detail } = await needsCheck(trunk, false);
  console.log(`${state}: ${detail}; Overseer session: ${findOverseerSession().kind}`);
}
