/**
 * **Asking the control plane something, by running one of its commands.**
 *
 * The fleet dashboard, the Overseer, gjd-remote and the agent wrappers are moving
 * to their own repo (plan 261223a), so the app imports none of them. What it still
 * needs, it runs. This is the mirror of tools/fleet/app-command.ts, and the only
 * place that knows where the control plane is.
 *
 * {@link CONTROL_PLANE_DIR_VAR} names its checkout. Unset means this one, which is
 * where it lives until the move. **A refusal, never a guess**: once the code has
 * gone, the default finds no script and says which variable to set.
 *
 * Every way of not getting an answer is `ok: false` with a sentence. None is an
 * empty answer.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** An absolute path to the control plane's checkout. Empty counts as unset. */
export const CONTROL_PLANE_DIR_VAR = "COORDINATOR_DIR";

export type Asked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly why: string };

/** What to spawn for one of the control plane's scripts. The caller chooses the cwd: it is where the work is. */
export type ControlPlaneScript = { readonly dir: string; readonly cmd: string; readonly args: readonly string[] };

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** `name` is a file under the control plane's `scripts/`. */
export function controlPlaneScript(name: string, env: NodeJS.ProcessEnv = process.env, here: string = HERE): Asked<ControlPlaneScript> {
  const named = (env[CONTROL_PLANE_DIR_VAR] ?? "").trim();
  const dir = named === "" ? here : named;
  const no = (what: string): Asked<ControlPlaneScript> => ({
    ok: false,
    why: `${named === "" ? "this checkout" : CONTROL_PLANE_DIR_VAR} (${dir}) ${what}. ${CONTROL_PLANE_DIR_VAR} must be the absolute path of the control plane's checkout`,
  });
  if (!path.isAbsolute(dir)) return no("is not an absolute path");
  const script = path.join(dir, "scripts", name);
  if (!existsSync(script)) return no(`has no scripts/${name}`);
  // Its own tsx: ours may be another version, or resolve another checkout's modules.
  const tsx = path.join(dir, "node_modules", ".bin", "tsx");
  if (!existsSync(tsx)) return no("has no node_modules/.bin/tsx, so `npm ci` has not run there");
  return { ok: true, value: { dir, cmd: tsx, args: [script] } };
}

export type Question<T> = {
  /** Finishes the sentence "could not read …". */
  readonly what: string;
  readonly script: string;
  readonly args: readonly string[];
  readonly input?: string;
  readonly timeoutMs: number;
  readonly maxBytes: number;
  /** The document's `kind` and `schema`, checked before {@link Question.parse}. */
  readonly kind: string;
  readonly schema: number;
  /** The rest of the document, or null when any part of it is not as expected. */
  parse(document: Readonly<Record<string, unknown>>): T | null;
};

/**
 * All a question's command is given of this process's environment: enough to run and
 * to find the box's own files. The mirror of `reportEnv` in tools/fleet/app-command.ts.
 */
const PASSED = ["PATH", "HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "TZ"] as const;

/** Those, and any `also` named that is set. Never the whole of ours: the app's own scripts hold production credentials. */
export function controlPlaneEnv(also: readonly string[] = [], env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries([...PASSED, ...also].flatMap((name) => (env[name] === undefined ? [] : [[name, env[name]]])));
}

const GONE = "[redacted]";

/** A copy of tools/fleet/redact.ts, which says what it is for. */
export function redactCredentials(text: string): string {
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, GONE)
    .replace(/([a-z][a-z0-9+.-]{0,30}:\/\/)[^\s"'<>]*@/gi, `$1${GONE}@`)
    .replace(/([?&](?:password|passwd|pwd|token|access_token|api_?key)=)[^\s&"']+/gi, `$1${GONE}`)
    .replace(/\b(Bearer\s+)[\w.~+/=-]{8,}/gi, `$1${GONE}`)
    .replace(/\b(authorization:\s*Basic\s+)\S+/gi, `$1${GONE}`)
    // NAME=value, "name": "value" and { name: 'value' }; a bare `token: words` is a sentence.
    .replace(/\b([A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|TOKEN|KEY|CREDENTIALS?|_PWD|_DSN)(?:_[A-Z0-9_]+)?=)("[^"]*"|'[^']*'|[^\s"',;]+)/g, `$1${GONE}`)
    .replace(/\b(\w*(?:secret|password|passwd|token|api_?key|private_?key|credentials?)\w*["']?\s*[:=]\s*)("[^"]*"|'[^']*')/gi, `$1${GONE}`)
    .replace(/\b(?:sk|pk|rk|sb_secret|gh[opsu]|github_pat|xox[abprs]|whsec)[-_][\w-]{16,}/g, GONE)
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, GONE);
}

/** A child's stderr can be a whole stack trace; the log needs a sentence. */
const MAX_WHY = 600;

/**
 * Run it and read one versioned JSON document from its stdout. Never throws.
 * Blocks, as the probes and `npm` calls beside it in the app's jobs do.
 */
export function askControlPlane<T>(question: Question<T>, env: NodeJS.ProcessEnv = process.env): Asked<T> {
  const no = (why: string): Asked<T> => {
    const shown = redactCredentials(why);
    return { ok: false, why: `could not read ${question.what}, because ${shown.length <= MAX_WHY ? shown : `${shown.slice(0, MAX_WHY)}…`}` };
  };
  const found = controlPlaneScript(question.script, env);
  if (!found.ok) return no(found.why);
  const { dir, cmd, args } = found.value;
  const ran = spawnSync(cmd, [...args, ...question.args], {
    cwd: dir,
    env: controlPlaneEnv([], env),
    encoding: "utf8",
    input: question.input ?? "",
    timeout: question.timeoutMs,
    maxBuffer: question.maxBytes,
    // Not SIGKILL: tsx passes this on to the script, and could not pass that one on.
    killSignal: "SIGTERM",
  });
  if (ran.error !== undefined) {
    const code = (ran.error as NodeJS.ErrnoException).code;
    if (code === "ETIMEDOUT") return no(`${question.script} was stopped at its ${question.timeoutMs} ms deadline`);
    if (code === "ENOBUFS") return no(`${question.script} printed more than ${question.maxBytes} bytes`);
    return no(`${question.script} could not be run: ${ran.error.message}`);
  }
  if (ran.status !== 0) {
    return no(`${question.script} ended with ${ran.signal ?? `exit ${ran.status}`}: ${ran.stderr.trim() || "it said nothing"}`);
  }
  let document: unknown;
  try {
    document = JSON.parse(ran.stdout);
  } catch {
    return no(`${question.script} did not print one JSON document`);
  }
  if (typeof document !== "object" || document === null || Array.isArray(document)) return no(`${question.script} did not print a JSON object`);
  const fields = document as Record<string, unknown>;
  if (fields["kind"] !== question.kind) return no(`${question.script} printed ${JSON.stringify(fields["kind"])}, not ${JSON.stringify(question.kind)}`);
  if (fields["schema"] !== question.schema) return no(`it is schema ${JSON.stringify(fields["schema"])} and this build reads ${question.schema}`);
  const value = question.parse(fields);
  return value === null ? no(`${question.script} printed a document with a part this build cannot read`) : { ok: true, value };
}
