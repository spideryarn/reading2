/**
 * The deploys composition, in one importable place.
 *
 * **The same lesson `health-wiring.ts` exists for.** A test that builds its own
 * record path and its own probe, hands them to its own `deploysRoute` and reads
 * the answer back proves the route works — and stays green if `server.ts` mounts
 * it against a *different* path, which is the whole failure. So the composition
 * lives here, `server.ts` holds nothing but a call to it, and
 * `tests/fleet-deploys-route.test.ts` drives **the same function the server
 * does**.
 *
 * What that still cannot prove is that `server.ts` calls `route.handle` in its
 * request path — that line is in a file no test can import, because importing it
 * binds port 8787. A source check covers it, the same guard
 * `tests/fleet-health-wiring.test.ts` uses.
 */
import path from "node:path";

import { appTarget, type AppTargetReading } from "./app-target.js";
import { gitProbe } from "./git-probe.js";
import { deploysRoute, readRecordFrom, type DeploysPayload } from "./routes-deploys.js";

/**
 * Where an app checkout keeps its deploy record.
 *
 * Under `src/web/` because it is imported by the public `/changelog` page
 * through Vite's `?raw` — docs/project/changelog.md § The page. This tool only
 * ever reads it.
 */
export function deployRecordIn(appDir: string): string {
  return path.join(appDir, "src", "web", "changelog-versions.ndjson");
}

export type DeploysWiring = {
  route: {
    handle(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse): boolean;
  };
  /** What to say at startup: which record, and which checkout it is reading git from. */
  lines: { log: string[] };
};

/**
 * The record and the git beside it are the APP's, never this tool's own
 * checkout: they are one directory only while the tool lives inside the app
 * (app-target.ts). An app that is not known is an unreadable record with the
 * reason, not a dashboard that will not start.
 */
export function makeDeploys(app: AppTargetReading = appTarget()): DeploysWiring {
  if (!app.ok) {
    const { why } = app;
    return {
      route: deploysRoute({
        readRecord: () => ({ ok: false, why }),
        git: gitProbe({ repoRoot: "/", run: async () => ({ ok: false, why, status: null }) }),
        nowMs: () => Date.now(),
      }),
      lines: { log: [`deploys record → none: ${why}`] },
    };
  }
  const recordPath = deployRecordIn(app.target.dir);
  return {
    route: deploysRoute({
      readRecord: readRecordFrom(recordPath),
      git: gitProbe({ repoRoot: app.target.dir }),
      nowMs: () => Date.now(),
    }),
    /* Named at startup rather than only on a request, because "the dashboard is
       reading a record that is not the one you are editing" is a thing you want
       to find in the log rather than by disbelieving a number on a phone. */
    lines: { log: [`deploys record → ${recordPath}`] },
  };
}

export type { DeploysPayload };
