/**
 * **Asking the app something, by running one of its commands.**
 *
 * Readiness and test admission belong to the app (plan 261223a, D5), so this tool
 * imports neither. It runs `scripts/<name>` in the app's checkout, with the app's
 * own tsx, and reads one versioned JSON document from stdout.
 *
 * **Every way of not getting an answer is the same visible state**: an unknown app,
 * a checkout with no dependencies, a timeout, too much output, a non-zero exit, bad
 * JSON or a schema this build does not know. Each is `ok: false` with a sentence.
 * None is an empty answer, and none leaves the last good one standing as current.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import { appTarget, type AppTargetReading } from "./app-target.js";
import { processProbeOwner, type ProbeOwner } from "./child.js";
import { gitEnv } from "./git-env.js";
import type { Parsed } from "./parsed.js";
import { redactCredentials } from "./redact.js";

export type AppAnswer<T> = { readonly ok: true; readonly value: T; readonly tookMs: number } | { readonly ok: false; readonly why: string };

export type AppCommand<T> = {
  /** Finishes the sentence "could not read …". */
  readonly what: string;
  /** Under the app's `scripts/`. */
  readonly script: string;
  readonly args: readonly string[];
  readonly timeoutMs: number;
  readonly maxBytes: number;
  /** Variables it reads beyond {@link ALWAYS_PASSED}. */
  readonly env?: readonly string[];
  parse(document: unknown): Parsed<T>;
};

export type AppCommandDeps = {
  app?: AppTargetReading | undefined;
  owner?: ProbeOwner | undefined;
  env?: NodeJS.ProcessEnv | undefined;
};

/** What any command needs to run and to find the box's own files. */
const ALWAYS_PASSED = ["PATH", "HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "TZ"] as const;

/**
 * The environment of one report command: **what it is known to need, and nothing
 * else of ours**. A denylist would pass on the credential nobody had thought to name.
 */
function reportEnv(command: Pick<AppCommand<unknown>, "env">, source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const passed = [...ALWAYS_PASSED, ...(command.env ?? [])].flatMap((name) => (source[name] === undefined ? [] : [[name, source[name]] as const]));
  return gitEnv(Object.fromEntries(passed));
}

/** A child's stderr can be a whole stack trace; the page needs a sentence. */
const MAX_WHY = 600;

function clipped(why: string): string {
  // Redacted first: a clip through the middle of a credential would leave half of it.
  const shown = redactCredentials(why);
  return shown.length <= MAX_WHY ? shown : `${shown.slice(0, MAX_WHY)}… (${shown.length - MAX_WHY} more characters)`;
}

/** Never throws and never rejects. */
export async function runAppCommand<T>(command: AppCommand<T>, deps: AppCommandDeps = {}): Promise<AppAnswer<T>> {
  const no = (why: string): AppAnswer<T> => ({ ok: false, why: `could not read ${command.what}, because ${clipped(why)}` });
  try {
    const app = deps.app ?? appTarget();
    if (!app.ok) return no(app.why);
    const { dir } = app.target;
    // The app's own tsx: this tool's may be another version, or resolve another checkout's modules.
    const tsx = path.join(dir, "node_modules", ".bin", "tsx");
    if (!existsSync(tsx)) return no(`${dir} has no node_modules/.bin/tsx. Run \`npm ci\` there`);

    const ran = await (deps.owner ?? processProbeOwner()).run({
      key: `app:${command.script}:${command.args[0] ?? ""}`,
      cmd: tsx,
      args: [path.join("scripts", command.script), ...command.args],
      cwd: dir,
      env: reportEnv(command, deps.env),
      timeoutMs: command.timeoutMs,
      maxBytes: command.maxBytes,
    });
    if (ran.kind !== "ok") return no(ran.why);

    let document: unknown;
    try {
      document = JSON.parse(ran.stdout);
    } catch {
      return no(`${command.script} did not print one JSON document`);
    }
    const parsed = command.parse(document);
    return parsed.ok ? { ok: true, value: parsed.value, tookMs: ran.tookMs } : no(parsed.why);
  } catch (cause) {
    return no(cause instanceof Error ? cause.message : String(cause));
  }
}

export type LatestAnswer<T> = { readonly kind: "none-yet" } | { readonly kind: "answered"; readonly answer: AppAnswer<T>; readonly atMs: number };

export type AppReading<T> = {
  /** The outcome of the last finished ask, failures included. What a request serves. */
  latest(): LatestAnswer<T>;
  /** Ask now. Callers that overlap share the one run. Never rejects. */
  refresh(): Promise<AppAnswer<T>>;
};

/**
 * One question asked again and again, off the request path. **A failed ask replaces
 * the last good answer**: showing that one as current is the mistake this whole
 * seam is arranged against.
 */
export function appReading<T>(ask: () => Promise<AppAnswer<T>>, options: { nowMs?: () => number; onFailure?: (why: string) => void } = {}): AppReading<T> {
  const nowMs = options.nowMs ?? (() => Date.now());
  let latest: LatestAnswer<T> = { kind: "none-yet" };
  let inFlight: Promise<AppAnswer<T>> | null = null;

  const once = async (): Promise<AppAnswer<T>> => {
    let answer: AppAnswer<T>;
    try {
      answer = await ask();
    } catch (cause) {
      answer = { ok: false, why: cause instanceof Error ? cause.message : String(cause) };
    }
    latest = { kind: "answered", answer, atMs: nowMs() };
    if (!answer.ok) options.onFailure?.(answer.why);
    return answer;
  };

  return {
    latest: () => latest,
    refresh() {
      inFlight ??= once().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}
