/**
 * The environment this tool runs git with. A copy of the pure half of the app's
 * `tools/readiness/readiness-git.ts`, which says why each line is here. Copied
 * rather than imported because that file stays with the app when this tool moves
 * to its own repo (docs/plans/261223a-pull-the-overseer-fleet-dashboard-and-gjd-remote-into-their-own-repo.md).
 */

/** No git call may hold anything up for longer than this. */
export const GIT_TIMEOUT_MS = 5_000;

/** Inherited variables that make `cwd` and `git -C` address another checkout. */
const GIT_LOCATION_ENV = [
  "GIT_DIR",
  "GIT_COMMON_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_NAMESPACE",
] as const;

export function gitEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = { ...source };
  for (const name of GIT_LOCATION_ENV) delete env[name];
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_OPTIONAL_LOCKS = "0";
  env.GIT_NO_REPLACE_OBJECTS = "1";
  return env;
}
