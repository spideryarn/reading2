/**
 * Ask the readiness loop for one full run of the checks on `origin/dev`.
 *
 *   npm run readiness:request -- --by <who> [--why "<what landed>"]
 *
 * For the end of a job, once it is pushed. The loop looks every twenty minutes;
 * requests that arrive while a run is going share the next one.
 * docs/project/readiness.md § A full run happens when somebody asks
 */
import { spawnSync } from "node:child_process";

import { isMain } from "../src/is-main.js";
import { addRequest, readRequests } from "../tools/readiness/full-run-request.js";
import { readinessDirFromEnv } from "../tools/readiness/readiness-store.js";

const USAGE = 'usage: npm run readiness:request -- --by <who> [--why "<what landed>"]';

export function parseRequestArgs(argv: readonly string[]): { by: string; why: string | null } | null {
  let by = "";
  let why: string | null = null;
  for (let i = 0; i < argv.length; i += 2) {
    const value = argv[i + 1]?.trim() ?? "";
    if (value === "" || value.startsWith("--")) return null;
    if (argv[i] === "--by") by = value;
    else if (argv[i] === "--why") why = value;
    else return null;
  }
  return by === "" ? null : { by, why };
}

function git(...args: string[]): { ok: boolean; out: string } {
  const r = spawnSync("git", args, { encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim() };
}

function main(): number {
  const args = parseRequestArgs(process.argv.slice(2));
  if (args === null) {
    console.error(USAGE);
    return 1;
  }
  /* The run is of origin/dev, so work that is only here would not be in it. */
  const fetched = git("fetch", "--quiet", "origin", "dev").ok;
  if (!fetched) console.warn("! could not fetch origin/dev, so not checked that your work is pushed");
  else if (!git("merge-base", "--is-ancestor", "HEAD", "origin/dev").ok) {
    console.warn("! this checkout's HEAD is not on origin/dev: the run will not include it. Push, then ask again.");
  }
  const dir = readinessDirFromEnv();
  addRequest(dir, args.by, args.why, Date.now());
  const waiting = readRequests(dir).length;
  console.log(`✓ full run requested for origin/dev${fetched ? ` (now ${git("rev-parse", "--short", "origin/dev").out})` : ""}; ${waiting} request(s) waiting for the loop`);
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
