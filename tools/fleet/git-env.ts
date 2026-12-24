/**
 * The environment this tool runs git with, and starts sessions with.
 *
 * **Every inherited `GIT_*` is dropped, bar the few named here.** Some name
 * another repository outright (`GIT_DIR`), some configure git to read one as
 * another (`GIT_CONFIG_COUNT` and its keys can rewrite an origin), and git adds
 * to them: a list of the bad ones is out of date the day it is written.
 *
 * Stricter than the app's own `tools/readiness/readiness-git.ts`, which this began as a
 * copy of: this tool asks git which repository it is about to act on.
 */

/** No git call may hold anything up for longer than this. */
export const GIT_TIMEOUT_MS = 5_000;

/**
 * How to log in, who is committing, and two that only make git stricter. None of
 * them can change which repository is meant.
 */
const KEPT = new Set([
  "GIT_SSH",
  "GIT_SSH_COMMAND",
  "GIT_SSH_VARIANT",
  "GIT_ASKPASS",
  "GIT_AUTHOR_NAME",
  "GIT_AUTHOR_EMAIL",
  "GIT_COMMITTER_NAME",
  "GIT_COMMITTER_EMAIL",
  "GIT_TERMINAL_PROMPT",
  "GIT_NO_REPLACE_OBJECTS",
]);

/**
 * For a child that may run git of its own: a session, a launcher. It is not given
 * {@link gitEnv}'s settings, only left any it would have had. A session is a
 * terminal a person attaches to: a prompt there can be answered, and showing
 * replaced objects is git's ordinary behaviour, so both are its own to choose.
 */
export function withoutGitRedirects(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(source).filter(([name]) => !name.startsWith("GIT_") || KEPT.has(name)));
}

/** For git itself, asked by this tool: also no prompt, no lock taken to read, and no replaced objects. */
export function gitEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...withoutGitRedirects(source), GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1" };
}
