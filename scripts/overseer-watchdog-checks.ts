/**
 * Two checks `scripts/overseer-watchdog.ts` runs beside its daemon check, both
 * about the Overseer SESSION rather than the daemon: is it still pacing the
 * queue, and is production keeping up with dev?
 *
 * Why they exist: the session's queue pacer is a Claude Code scheduled job, and
 * a recurring one is deleted 7 days after it is made. It expired silently on
 * 2026-10-07 at 23:15 UTC and production went 17 hours undeployed while a red
 * test sat on dev; nothing outside the session noticed. Greg, 2026-10-08:
 * *"Why haven't there been any deploys in 17h? … ideally improve so it's less
 * likely to break going forwards"*. The plan is
 * docs/plans/261008g-watchdog-alarms-for-a-stopped-pacer-and-production-lagging-dev.md;
 * the session side is scripts/overseer-tools/standing-jobs.md.
 *
 * **Three states, and `unknown` is never `ok`** (docs/reusable/silent-success.md).
 * A heartbeat that will not parse, a tmux that cannot be asked, a fetch that
 * failed: each says so, and the watchdog exits non-zero for it, because a check
 * that cannot read its input has not found things healthy. So does an app that
 * cannot be found, or whose readiness command will not answer: this side imports
 * none of the app's code and asks it by running `scripts/readiness-report.ts`.
 *
 * The judging functions are pure and take what was read; the readers beside
 * them do the IO. Same split as `assessWatchdog` / `main` next door.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { OVERSEER_ROLE } from "../tools/fleet/overseer-claim.js";
import { runAppCommand, type AppAnswer } from "../tools/fleet/app-command.js";
import { readinessStreakCommand } from "../tools/fleet/app-reports.js";
import { appTarget, type AppTargetReading } from "../tools/fleet/app-target.js";
import { GIT_TIMEOUT_MS, gitEnv } from "../tools/fleet/git-env.js";
import type { ReadinessStreak, StreakReport } from "../tools/fleet/readiness-wire.js";
import { storeRoot } from "../tools/overseer/store.js";
import { SESSION_ROLE_ENV } from "./gjd-remote-tmux.js";

export type CheckState = "ok" | "unhealthy" | "unknown";
export type SessionCheck = { name: "pacer" | "deploy-lag"; state: CheckState; detail: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** One line, the way the daemon's verdict is printed: the mark, the name, the state. */
export function formatCheck(check: SessionCheck): string {
  const mark = check.state === "ok" ? "✓" : check.state === "unhealthy" ? "✗" : "?";
  return `${mark} ${check.name} ${check.state} -- ${check.detail}`;
}

/* ------------------------------------------------------------------ *
 * 1. The pacer heartbeat.
 * ------------------------------------------------------------------ */

/**
 * The file each pacer tick writes, `date -u +%FT%TZ > ~/.overseer/pacer-heartbeat`
 * (standing-jobs.md § 1). Read under `storeRoot()`, which is `~/.overseer` on the
 * box: the unit sets `OVERSEER_STORE_DIR` to exactly that, and the pacer's text
 * names the literal path. If either moves, both must.
 */
export const PACER_HEARTBEAT_FILE = "pacer-heartbeat";

/**
 * The pacer runs hourly at :12 (twice hourly until 2026-10-12), so this is two
 * missed ticks and half an hour's slack, not one unlucky one.
 */
export const MAX_PACER_AGE_MS = 150 * MINUTE;

/** How far ahead of this clock a heartbeat may be before it is not believed. */
const FUTURE_SLACK_MS = 5 * MINUTE;

export type HeartbeatRead = { kind: "absent" } | { kind: "unreadable"; why: string } | { kind: "text"; text: string };

/**
 * Whether a tmux session holds the Overseer claim (`GJD_ROLE=overseer`,
 * docs/plans/260908j-mark-one-session-as-the-overseer.md) — by claim rather than
 * by the name "Overseer", since a renamed session is still the Overseer.
 */
export type OverseerSession = { kind: "present"; name: string } | { kind: "absent" } | { kind: "cannot-tell"; why: string };

const RECREATE =
  "Recreate the three jobs in the Overseer session from scripts/overseer-tools/standing-jobs.md, exactly as written, " +
  "and check CronList shows three.";

export function assessPacer(
  heartbeat: HeartbeatRead,
  session: OverseerSession,
  nowMs: number,
  maxAgeMs: number = MAX_PACER_AGE_MS,
): SessionCheck {
  const check = (state: CheckState, detail: string): SessionCheck => ({ name: "pacer", state, detail });

  if (heartbeat.kind === "unreadable") {
    return check("unknown", `the pacer heartbeat exists but could not be read (${heartbeat.why}), so whether the queue is being paced is not known`);
  }
  if (heartbeat.kind === "absent") {
    if (session.kind === "present") {
      return check("unhealthy", `the Overseer session (${session.name}) is running but no pacer tick has ever written a heartbeat: its scheduled jobs are missing. ${RECREATE}`);
    }
    if (session.kind === "absent") {
      return check("unhealthy", `no Overseer session is running and there is no pacer heartbeat, so nothing is pacing the queue or deploying. Start the Overseer, then: ${RECREATE}`);
    }
    return check("unknown", `there is no pacer heartbeat, and whether an Overseer session exists could not be asked (${session.why})`);
  }

  const text = heartbeat.text.trim();
  // The exact shape `date -u +%FT%TZ` writes, and nothing looser: Date.parse
  // accepts a great deal that the pacer never writes.
  const atMs = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(text) ? Date.parse(text) : Number.NaN;
  if (Number.isNaN(atMs)) {
    return check("unknown", `the pacer heartbeat does not hold a UTC time (${JSON.stringify(text.slice(0, 60))}), so its age is not known`);
  }
  const ageMs = nowMs - atMs;
  if (ageMs < -FUTURE_SLACK_MS) {
    return check("unknown", `the pacer heartbeat says ${text}, ${Math.round(-ageMs / MINUTE)} min in the future; a clock is wrong, and its age is not known`);
  }
  const ageMin = Math.max(0, Math.round(ageMs / MINUTE));
  if (ageMs > maxAgeMs) {
    const where =
      session.kind === "present"
        ? `the Overseer session (${session.name}) is still there but has stopped pacing the queue`
        : session.kind === "absent"
          ? "no Overseer session is running, so nothing is pacing the queue"
          : "the Overseer session has stopped pacing the queue";
    return check(
      "unhealthy",
      `last pacer tick ${ageMin} min ago (${text}), over the ${Math.round(maxAgeMs / MINUTE)} min threshold: ${where}, ` +
        `so nothing is releasing work or deploying. ${RECREATE}`,
    );
  }
  if (session.kind === "cannot-tell") {
    return check("unknown", `last pacer tick ${ageMin} min ago, but the Overseer session could not be read (${session.why})`);
  }
  if (session.kind === "absent") {
    return check("unhealthy", `last pacer tick ${ageMin} min ago, but no Overseer session is running. Start the Overseer, then: ${RECREATE}`);
  }
  return check("ok", `last pacer tick ${ageMin} min ago`);
}

export function readPacerHeartbeat(root: string = storeRoot()): HeartbeatRead {
  try {
    return { kind: "text", text: readFileSync(join(root, PACER_HEARTBEAT_FILE), "utf8") };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { kind: "absent" };
    return { kind: "unreadable", why: `${code ?? "error"}: ${(err as Error).message}` };
  }
}

const TMUX_TIMEOUT_MS = 5_000;

function tmux(args: string[]): { ok: true; out: string } | { ok: false; status: number | null; err: string } {
  const ran = spawnSync("tmux", args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", timeout: TMUX_TIMEOUT_MS, killSignal: "SIGKILL" });
  if (ran.error !== undefined) return { ok: false, status: null, err: ran.error.message };
  if (ran.status !== 0) return { ok: false, status: ran.status, err: ran.stderr.trim() };
  return { ok: true, out: ran.stdout };
}

/** Only explicit missing-variable / vanished-session answers prove no claim. */
function readOverseerClaim(id: string, ask: typeof tmux): "claimed" | "unclaimed" | "cannot-tell" {
  const role = ask(["show-environment", "-t", id, SESSION_ROLE_ENV]);
  if (role.ok) {
    const lines = role.out.replace(/\n$/, "").split("\n");
    if (lines.length !== 1) return "cannot-tell";
    const line = lines[0] ?? "";
    if (line === `${SESSION_ROLE_ENV}=${OVERSEER_ROLE}`) return "claimed";
    return line.startsWith(`${SESSION_ROLE_ENV}=`) || line === `-${SESSION_ROLE_ENV}` ? "unclaimed" : "cannot-tell";
  }
  const still = ask(["has-session", "-t", id]);
  const missingVariable = role.status === 1 && role.err === `unknown variable: ${SESSION_ROLE_ENV}`;
  const vanished = !still.ok && still.status === 1 && still.err === `can't find session: ${id}`;
  return (still.ok && missingVariable) || vanished ? "unclaimed" : "cannot-tell";
}

/**
 * Who holds the claim, asked the way `scripts/gjd-remote-tmux.ts` asks it: a
 * by-name read, and when that fails, `has-session` to tell *holds no role* from
 * *has gone*. Exactly one line `GJD_ROLE=overseer` is a claim; anything else
 * that is not a clean miss means this session could not be read.
 */
export function findOverseerSession(ask: typeof tmux = tmux): OverseerSession {
  const listed = ask(["list-sessions", "-F", "#{session_id}\t#{session_name}"]);
  if (!listed.ok) {
    // No server is the ordinary "no sessions" of a box nobody has logged in to.
    if (listed.status === 1 && /^(no server running on .+|error connecting to .+ \(No such file or directory\))$/.test(listed.err)) return { kind: "absent" };
    return { kind: "cannot-tell", why: `tmux list-sessions: ${listed.err || `exit ${String(listed.status)}`}` };
  }
  const unreadable: string[] = [];
  for (const line of listed.out.split("\n")) {
    if (line === "") continue;
    const match = /^(\$\d+)\t(.+)$/.exec(line);
    if (match === null) return { kind: "cannot-tell", why: "tmux list-sessions returned an unrecognized session line" };
    const id = match[1] ?? "";
    const name = match[2] ?? "";
    const claim = readOverseerClaim(id, ask);
    if (claim === "claimed") return { kind: "present", name };
    if (claim === "cannot-tell") unreadable.push(name);
  }
  if (unreadable.length > 0) return { kind: "cannot-tell", why: `the role of ${unreadable.join(", ")} could not be read` };
  return { kind: "absent" };
}

/* ------------------------------------------------------------------ *
 * 2. Production behind dev.
 * ------------------------------------------------------------------ */

/**
 * Production may trail dev by this much before it is an alarm. The 6-hourly check aims for
 * twelve (it was 3-hourly aiming for six, with a 12-hour alarm, until 2026-10-12).
 */
export const MAX_DEPLOY_LAG_MS = 24 * HOUR;

/** A fetch goes to GitHub, so it gets longer than the local questions. */
const FETCH_TIMEOUT_MS = 60_000;

type TrunkCommit = { sha: string; committedAtMs: number; paths: readonly string[] };

/** What git said: the commits on dev that production lacks. */
export type TrunkLog = { kind: "unknown"; why: string } | { kind: "known"; mainSha: string; devSha: string; commits: readonly TrunkCommit[] };

/** The same, with the changelog's own commits told apart. */
export type TrunkRead =
  | { kind: "unknown"; why: string }
  | {
      kind: "known";
      mainSha: string;
      devSha: string;
      /** How many commits `origin/main..origin/dev` holds, bookkeeping included. */
      undeployed: number;
      /**
       * How many of those are changelog bookkeeping only — see {@link isChangelogBookkeeping}.
       * Null when the app could not say which files those are, and then every commit is counted.
       */
      bookkeeping: number | null;
      /**
       * The non-bookkeeping one with the oldest committer time, or null when
       * there are none.
       */
      oldestUndeployed: { sha: string; committedAtMs: number } | null;
    };

/**
 * **A commit that only records a deploy is not undeployed work.**
 * `npm run changelog:promote` commits the deploy record to dev after every
 * deploy, and that commit reaches production only with the next release — so
 * counting it made every quiet 12 hours an alarm (2026-10-12, when the alarm was
 * at 12 hours). The files are
 * the changelog's own two, the same list the deploy gate already says is not a
 * release. The app owns it (`NOT_RELEASE_PATHS`) and its readiness command
 * supplies it as `notReleasePaths`. A commit with no path list — a merge, an empty
 * commit — is counted: this only ever drops a commit it can show is bookkeeping.
 */
export function isChangelogBookkeeping(paths: readonly string[], notReleasePaths: readonly string[]): boolean {
  return paths.length > 0 && paths.every((p) => notReleasePaths.includes(p));
}

/** `notReleasePaths` is null when the app could not supply it. */
export function measureTrunk(log: TrunkLog, notReleasePaths: readonly string[] | null): TrunkRead {
  if (log.kind === "unknown") return log;
  const counted = notReleasePaths === null ? log.commits : log.commits.filter((c) => !isChangelogBookkeeping(c.paths, notReleasePaths));
  let oldest: { sha: string; committedAtMs: number } | null = null;
  for (const { sha, committedAtMs } of counted) {
    if (oldest === null || committedAtMs < oldest.committedAtMs) oldest = { sha, committedAtMs };
  }
  return {
    kind: "known",
    mainSha: log.mainSha,
    devSha: log.devSha,
    undeployed: log.commits.length,
    bookkeeping: notReleasePaths === null ? null : log.commits.length - counted.length,
    oldestUndeployed: oldest,
  };
}

function git(cwd: string, args: string[], timeoutMs = GIT_TIMEOUT_MS): { ok: true; out: string } | { ok: false; why: string } {
  const ran = spawnSync("git", args, {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    // gitEnv strips inherited redirects; no prompt, so a missing credential
    // fails rather than waiting for a terminal a systemd unit does not have.
    env: { ...gitEnv(), GIT_TERMINAL_PROMPT: "0" },
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (ran.error !== undefined) return { ok: false, why: `git ${args[0]}: ${ran.error.message}` };
  if (ran.status !== 0) return { ok: false, why: `git ${args[0]}: ${ran.stderr.trim().split("\n").slice(-1)[0] ?? `exit ${String(ran.status)}`}` };
  // Preserve path bytes in log output; trimming can turn a different filename
  // ending in spaces into one of the excluded changelog paths.
  return { ok: true, out: ran.stdout };
}

/**
 * Fetch, then compare. **The fetch is not optional**: the readiness loop is the
 * only other thing on the box that fetches `dev`, so if it has stopped, the
 * local `origin/dev` freezes and the lag would read as nothing. One retry,
 * because the loop's own fetch can hold the ref lock for a moment.
 */
export function readTrunk(cwd: string): TrunkLog {
  // Explicit destinations do not depend on remote.origin.fetch mapping both
  // branches. Leave FETCH_HEAD alone; this check only consumes tracking refs.
  const fetchArgs = ["fetch", "--quiet", "--atomic", "--no-write-fetch-head", "origin",
    "+refs/heads/dev:refs/remotes/origin/dev", "+refs/heads/main:refs/remotes/origin/main"];
  let fetched = git(cwd, fetchArgs, FETCH_TIMEOUT_MS);
  if (!fetched.ok) fetched = git(cwd, fetchArgs, FETCH_TIMEOUT_MS);
  if (!fetched.ok) return { kind: "unknown", why: `${fetched.why}, so origin/main and origin/dev may be stale` };

  const main = git(cwd, ["rev-parse", "--verify", "origin/main^{commit}"]);
  if (!main.ok) return { kind: "unknown", why: main.why };
  const dev = git(cwd, ["rev-parse", "--verify", "origin/dev^{commit}"]);
  if (!dev.ok) return { kind: "unknown", why: dev.why };
  const mainSha = main.out.trim();
  const devSha = dev.out.trim();
  // Each commit as NUL, "<sha> <committer time>", then the paths it changed,
  // one per line — the framing release-paths.ts § releaseCommits reads. Merges
  // print no paths. Quoted paths cannot match the exclusions; both are counted.
  const log = git(cwd, ["log", "--format=%x00%H %ct", "--name-only", "--no-renames", `${mainSha}..${devSha}`]);
  if (!log.ok) return { kind: "unknown", why: log.why };

  const commits: TrunkCommit[] = [];
  for (const chunk of log.out.split("\0")) {
    // Only empty lines are framing. Whitespace-only filenames are real paths.
    const lines = chunk.split("\n").filter((l) => l !== "");
    const header = lines.shift();
    if (header === undefined) continue;
    const match = /^([0-9a-f]{40}) (\d+)$/.exec(header);
    if (match === null) return { kind: "unknown", why: `git log printed a line this does not understand: ${JSON.stringify(header.slice(0, 80))}` };
    commits.push({ sha: match[1] ?? "", committedAtMs: Number(match[2]) * 1000, paths: lines });
  }
  return { kind: "known", mainSha, devSha, commits };
}

/** Hours to print; a lower bound rounds down so it never overstates the evidence. */
function hours(ms: number, lowerBound = false): string {
  const h = Math.max(0, ms / HOUR);
  if (lowerBound) return h < 10 ? (Math.floor(h * 10) / 10).toFixed(1) : String(Math.floor(h));
  return h < 10 ? h.toFixed(1) : String(Math.round(h));
}

function describeStreak(streak: ReadinessStreak, nowMs: number, windowMs: number): string {
  if (streak.kind === "unknown") return `whether dev is deployable is unknown: ${streak.why}`;
  const { head, lastReady } = streak;
  if (head.kind === "ready") return "dev's head is ready to deploy";
  const headLine =
    head.kind === "not-ready"
      ? `dev's head has been red for at least ${hours(nowMs - head.sinceMs, true)} hours (${head.why})`
      : `dev's head is not yet shown ready (${head.why})`;
  const ended = { "not-ready": "when it failed a rerun", unknown: "when a later run left it undecided", moved: "when dev moved past it", "last-seen": "when it was last seen" } as const;
  const passLine =
    lastReady === null
      ? `the readiness loop has passed no dev commit in the last ${hours(windowMs)} hours`
      : `dev has been undeployable for about ${hours(nowMs - lastReady.untilMs)} hours: the last commit the readiness loop ` +
        `passed, ${lastReady.sha.slice(0, 9)}, stopped counting at ${new Date(lastReady.untilMs).toISOString()}, ${ended[lastReady.how]}`;
  return `${passLine}; ${headLine}`;
}

export function assessDeployLag(
  trunk: TrunkRead,
  streak: ReadinessStreak,
  nowMs: number,
  /** How far back the app's readiness answer looks: it says, and nothing here assumes. */
  windowMs: number,
  maxLagMs: number = MAX_DEPLOY_LAG_MS,
): SessionCheck {
  const check = (state: CheckState, detail: string): SessionCheck => ({ name: "deploy-lag", state, detail });
  if (trunk.kind === "unknown") {
    return check("unknown", `how far production is behind dev could not be read: ${trunk.why}`);
  }
  const readiness = describeStreak(streak, nowMs, windowMs);
  // Within the threshold, an unreadable readiness store still stops this
  // reading as ok; a head the loop has not reached yet does not.
  const quiet: CheckState = streak.kind === "unknown" || trunk.bookkeeping === null ? "unknown" : "ok";
  if (trunk.oldestUndeployed === null) {
    const except =
      trunk.bookkeeping === 0 || trunk.bookkeeping === null
        ? ""
        : ` but ${trunk.bookkeeping} changelog bookkeeping commit(s), which touch only changelog files and are not counted`;
    return check(quiet, `production (origin/main ${trunk.mainSha.slice(0, 9)}) has everything on dev${except}. ${readiness}`);
  }
  const lagMs = nowMs - trunk.oldestUndeployed.committedAtMs;
  const leftOut =
    trunk.bookkeeping === null
      ? " (any that only record a deploy in the changelog are counted, because the app could not say which files those are)"
      : trunk.bookkeeping === 0
        ? ""
        : ` (${trunk.bookkeeping} of them changelog bookkeeping, not counted)`;
  const behind =
    `production is ${hours(lagMs)} hours behind dev: ${trunk.undeployed} commit(s) on origin/dev are not on origin/main${leftOut}, ` +
    `the oldest counted ${trunk.oldestUndeployed.sha.slice(0, 9)} committed ${new Date(trunk.oldestUndeployed.committedAtMs).toISOString()}`;
  if (lagMs <= maxLagMs) return check(quiet, `${behind}. ${readiness}`);
  return check(
    "unhealthy",
    `${behind}, over the ${hours(maxLagMs)} hour threshold. ${readiness}. ` +
      "Deploy if dev is ready (docs/project/overseer.md § Deploying); if it is red, fix that first. " +
      "If nothing has tried, check the pacer line above.",
  );
}

/* ------------------------------------------------------------------ */

export type SessionCheckDeps = {
  app?: AppTargetReading | undefined;
  askStreak?: ((devSha: string) => Promise<AppAnswer<StreakReport>>) | undefined;
};

/**
 * Production's lag behind dev, read from the app's checkout. **An app that will
 * not answer is never `ok`**, and it does not hide a lag git can still see.
 */
export async function checkDeployLag(nowMs: number, deps: SessionCheckDeps = {}): Promise<SessionCheck> {
  const app = deps.app ?? appTarget();
  const unread = (why: string): SessionCheck => assessDeployLag({ kind: "unknown", why }, { kind: "unknown", why }, nowMs, 0);
  if (!app.ok) return unread(app.why);
  const log = readTrunk(app.target.dir);
  if (log.kind === "unknown") return unread(log.why);
  const answer = await (deps.askStreak ?? ((devSha: string) => runAppCommand(readinessStreakCommand(devSha), { app })))(log.devSha);
  if (!answer.ok) return assessDeployLag(measureTrunk(log, null), { kind: "unknown", why: answer.why }, nowMs, 0);
  const { streak, notReleasePaths, windowMs } = answer.value;
  return assessDeployLag(measureTrunk(log, notReleasePaths), streak, nowMs, windowMs);
}

/** Both checks, read from the box. What `main()` in the watchdog calls. */
export async function runSessionChecks(nowMs: number = Date.now(), deps: SessionCheckDeps = {}): Promise<SessionCheck[]> {
  const pacer = assessPacer(readPacerHeartbeat(), findOverseerSession(), nowMs);
  return [pacer, await checkDeployLag(nowMs, deps)];
}
