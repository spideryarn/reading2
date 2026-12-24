/**
 * **The app that work happens in, as opposed to where this tool's code lives.**
 *
 * Until 2026-12-23 both were "up two directories from this file". They are the
 * same checkout only while the tool lives inside the app: after the move in
 * docs/plans/261223a-pull-the-overseer-fleet-dashboard-and-gjd-remote-into-their-own-repo.md,
 * a prompt typed into the dashboard would have started a session in the tool's
 * repo and reported success. So:
 *
 *  - {@link toolRoot} finds **executables**: tsx, `scripts/gjd-remote.ts`.
 *  - {@link appTarget} says where **work** goes: a session's cwd, the deploy
 *    record, the commits a report points at.
 *
 * **Reading about the app and starting work in it are two questions.** Any
 * checkout of the app will do for a report, a linked worktree included
 * ({@link appTarget}). An unattended session, and the one directory a pool home
 * is told to trust, need the primary checkout on the trunk, asked afresh each
 * time ({@link resolveLaunchTarget}, {@link trustedAppCheckout}).
 *
 * One app, named here. Not a registry; a second app is a later stage.
 *
 * **A refusal, never a guess.** The default is the tool's own checkout, and only
 * because its git origin is checked: once the tool moves, that default stops
 * being the app and says so, rather than being the wrong repo quietly.
 */
import { realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { localRepo, runGit, type GitRunner } from "../../scripts/gjd-remote-repo.js";
import { limit, processProbeOwner, type ProbeOwner } from "./child.js";
import { GIT_TIMEOUT_MS, gitEnv } from "./git-env.js";

/** The app's git origin, in `remoteSlug`'s lower-cased form. Never a folder name: the box's checkout is `spideryarn2`. */
export const APP_SLUG = "spideryarn/reading2";
/** The app's trunk, as a branch on `origin`. */
export const APP_TRUNK = "dev";
/** An absolute path to the app's checkout, for when it is not the tool's own. Empty counts as unset. */
export const APP_DIR_VAR = "SPIDERYARN_APP_DIR";

export type AppTarget = { readonly dir: string; readonly slug: string; readonly trunk: string };
/** A target that was the app's primary checkout, on its trunk, when it was asked. A launcher takes only this. */
export type LaunchTarget = AppTarget & { readonly primary: true };
export type LaunchTargetReading = { readonly ok: true; readonly target: LaunchTarget } | AppTargetRefusal;
export type AppTargetRefusal = { readonly ok: false; readonly why: string };
export type AppTargetReading = { readonly ok: true; readonly target: AppTarget } | AppTargetRefusal;

/** The checkout this tool's code is in. For executables only; never where work goes. */
export function toolRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

/**
 * Is `dir` the root of a checkout of the app? `from` says who named it and `fix`
 * which variable to change, so a refusal says what to do.
 *
 * Synchronous git unless told otherwise, each call bounded: for startup and for
 * a command. Inside a request, {@link askGitAside}.
 */
export function checkAppCheckout(dir: string, from: string, fix: string = from, git: GitRunner = runGit): AppTargetReading {
  const no = (what: string): AppTargetRefusal => ({
    ok: false,
    why: `${from} ${what}, so it is not known where ${APP_SLUG} is checked out. Set ${fix} to its absolute path and restart`,
  });
  if (!path.isAbsolute(dir)) return no(`is ${JSON.stringify(dir)}, which is not an absolute path`);
  try {
    if (!statSync(dir).isDirectory()) return no(`(${dir}) is not a directory`);
  } catch {
    return no(`(${dir}) does not exist or cannot be read`);
  }
  const repo = localRepo(dir, git);
  switch (repo.kind) {
    case "not-git":
      return no(`(${dir}) is not a git checkout, or git could not say`);
    case "no-origin":
      return no(`(${dir}) is a git checkout with no origin`);
    case "submodule":
      return no(`(${dir}) is a git submodule`);
    case "unrecognised-remote":
      // The URL is left out: a hand-made remote can have a token in it.
      return no(`(${dir}) has an origin that is not a GitHub repository`);
    case "repo":
      if (repo.slug !== APP_SLUG) return no(`(${dir}) is a checkout of ${repo.slug}, not ${APP_SLUG}`);
      if (realpathSync(repo.toplevel) !== realpathSync(dir)) return no(`(${dir}) is inside a checkout rather than its root, ${repo.toplevel}`);
      return { ok: true, target: { dir: path.resolve(dir), slug: APP_SLUG, trunk: APP_TRUNK } };
    default: {
      const never: never = repo;
      throw new Error(String(never));
    }
  }
}

export type AppTargetOptions = { env?: NodeJS.ProcessEnv; toolRoot?: string; git?: GitRunner };

/** The target from an environment and a tool checkout: the override if there is one, else the tool's own checkout if that really is the app. */
export function resolveAppTarget(options: AppTargetOptions = {}): AppTargetReading {
  const named = ((options.env ?? process.env)[APP_DIR_VAR] ?? "").trim();
  return named === ""
    ? checkAppCheckout(options.toolRoot ?? toolRoot(), "this tool's own checkout", APP_DIR_VAR, options.git)
    : checkAppCheckout(named, APP_DIR_VAR, APP_DIR_VAR, options.git);
}

let read: AppTargetReading | undefined;

/** This process's target, read once and kept. A refusal is kept too: it clears on restart, like the variable that fixes it. */
export function appTarget(): AppTargetReading {
  read ??= resolveAppTarget();
  return read;
}

/** Which checkout `dir` is, and what it is on. Null when git cannot say. */
function headOf(dir: string, git: GitRunner = runGit): { linked: boolean; primary: string; branch: string | null } | null {
  const [gitDir, commonDir, ref, ...rest] = (git(["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir", "--symbolic-full-name", "HEAD"], dir) ?? "").split("\n");
  if (!gitDir || !commonDir || !ref || rest.length > 0) return null;
  const branch = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null;
  return { linked: realpathSync(gitDir) !== realpathSync(commonDir), primary: path.dirname(commonDir), branch };
}

function launchable(read: AppTargetReading, from: string, git?: GitRunner): LaunchTargetReading {
  if (!read.ok) return read;
  const { dir } = read.target;
  const no = (what: string): AppTargetRefusal => ({ ok: false, why: `${from} (${dir}) ${what}` });
  let head: ReturnType<typeof headOf>;
  try {
    head = headOf(dir, git);
  } catch (cause) {
    return no(`could not be read: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  if (head === null) return no("may not be the primary checkout: git could not say");
  if (head.linked) return no(`is a linked worktree, and unattended work starts only in the primary checkout, ${head.primary}. Set ${APP_DIR_VAR} to that`);
  if (head.branch !== APP_TRUNK) return no(`is on ${head.branch ?? "a detached HEAD"}, not ${APP_TRUNK}. Switch it back to ${APP_TRUNK} first`);
  return { ok: true, target: { ...read.target, primary: true } };
}

/** {@link checkAppCheckout}, and that it is the primary checkout on the trunk. */
export function checkLaunchCheckout(dir: string, from: string, fix: string = from, git?: GitRunner): LaunchTargetReading {
  return launchable(checkAppCheckout(dir, from, fix, git), from, git);
}

/** Where unattended work may start, or why nowhere. Never kept: a checkout can be moved, replaced or switched while this process runs. */
export function resolveLaunchTarget(options: AppTargetOptions = {}): LaunchTargetReading {
  const named = ((options.env ?? process.env)[APP_DIR_VAR] ?? "").trim();
  return launchable(resolveAppTarget(options), named === "" ? "this tool's own checkout" : APP_DIR_VAR, options.git);
}

/**
 * The primary checkout of the app, which is what a pool home's trust list gets: a
 * worktree there would be trusted after it is deleted. Found from a linked
 * worktree by asking git, then held to every check itself.
 */
export function trustedAppCheckout(options: AppTargetOptions = {}): LaunchTargetReading {
  const read = resolveAppTarget(options);
  if (!read.ok) return read;
  const head = headOf(read.target.dir, options.git);
  if (head === null) return { ok: false, why: `git could not say which primary checkout ${read.target.dir} belongs to` };
  return checkLaunchCheckout(head.primary, "the app's primary checkout", APP_DIR_VAR, options.git);
}

/** One lookup at a time: they share a probe key, and a second child under it would be refused. */
const oneLookup = limit(1);

/**
 * One of the readings above, for inside a request: git runs beside the event
 * loop, and the whole lookup, its wait for another one included, has a single deadline.
 *
 * `judge` is run again after each answer until it has asked nothing new, so
 * there is one judge and not a second, asynchronous copy of it. A git that did
 * not finish is a refusal; one that said no is an answer, as for {@link runGit}.
 */
export async function askGitAside(
  judge: (git: GitRunner) => LaunchTargetReading,
  { deadlineMs = GIT_TIMEOUT_MS, owner = processProbeOwner() }: { deadlineMs?: number; owner?: ProbeOwner } = {},
): Promise<LaunchTargetReading> {
  const endsAt = performance.now() + deadlineMs;
  return oneLookup(async () => {
    const answers = new Map<string, string | undefined>();
    for (;;) {
      const unanswered: { key: string; args: string[]; cwd: string }[] = [];
      const reading = judge((args, cwd) => {
        const key = JSON.stringify([cwd, args]);
        if (!answers.has(key)) unanswered.push({ key, args, cwd });
        return answers.get(key);
      });
      const next = unanswered[0];
      if (next === undefined) return reading;
      const left = Math.ceil(endsAt - performance.now());
      if (left <= 0) return { ok: false, why: `git did not say within ${deadlineMs}ms which checkout the app is` };
      const ran = await owner.run({ key: "app-checkout", cmd: "git", args: next.args, cwd: next.cwd, env: gitEnv(), timeoutMs: left, graceMs: 200 });
      if (ran.kind === "ok") answers.set(next.key, ran.stdout.trim());
      else if (ran.kind === "failed" && ran.exitCode !== null) answers.set(next.key, undefined);
      else return { ok: false, why: `git did not say within ${deadlineMs}ms which checkout the app is: ${ran.why}` };
    }
  });
}
