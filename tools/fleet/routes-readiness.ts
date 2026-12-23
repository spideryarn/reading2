/**
 * `GET /api/readiness` — whether dev is green, and the day behind that answer.
 *
 * A route module rather than lines in `server.ts`, for the same reason
 * `routes-health-history.ts` is one: importing `server.ts` binds port 8787, so
 * anything living there cannot be driven by a test. This handler takes a
 * snapshot source and an `IncomingMessage`, and a test can hand it both.
 *
 * ## It serves a snapshot. It computes nothing.
 *
 * The answer comes from a command run in the app's checkout on the refresh loop
 * (`readiness-wiring.ts`), and this hands over whatever that last said. A handler
 * that ran it would hold a phone's request for the length of a git walk on a box
 * that has reached load average 391.
 *
 * The consequence is that the answer is **up to one refresh old**, and
 * `collectedAt` says so rather than leaving the page to assume. Same contract as
 * the health payload.
 *
 * ## Two arms, because "nothing recorded" is not "we could not look"
 *
 * `{ kind: "readiness", … }` carries an answer, possibly an `unknown` one with
 * its reason. `{ kind: "unavailable", why }` says there is no current snapshot:
 * the first refresh has not finished, or the last one could not read the app's
 * answer. **A failed refresh replaces the snapshot before it**, which until
 * 2026-12-23 stayed up looking current but for its age. Drawn as the same empty
 * page those become one claim, and it would be the wrong one.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";

import type { LatestAnswer } from "./app-command.js";
import type { ReadinessSnapshot, SnapshotReport } from "./readiness-wire.js";

export const READINESS_PATH = "/api/readiness";

/** Compress anything above this. Below it the header costs more than it saves. */
const GZIP_ABOVE_BYTES = 8 * 1024;

/**
 * What the browser gets.
 *
 * **This type crosses the server/browser boundary**, so it lives beside the
 * shape it describes until `wire.ts` claims it, and moves there mechanically.
 */
export type ReadinessPayload =
  | ({ schema: 1; kind: "readiness"; windowHours: number; refreshMs: number } & ReadinessSnapshot)
  | { schema: 1; kind: "unavailable"; why: string };

/**
 * Does this `Accept-Encoding` actually want gzip?
 *
 * Exported for its test. `q=0` is a refusal, and a substring check cannot see
 * one; `*` counts unless it is itself refused.
 */
export function acceptsGzip(header: string): boolean {
  for (const part of header.split(",")) {
    const [name = "", ...params] = part.trim().split(";");
    const token = name.trim().toLowerCase();
    if (token !== "gzip" && token !== "*") continue;
    const q = params.map((p) => p.trim().toLowerCase()).find((p) => p.startsWith("q="));
    if (q !== undefined && Number(q.slice(2)) === 0) continue;
    return true;
  }
  return false;
}

export type ReadinessRouteDeps = {
  /** The outcome of the last refresh, failures included. */
  latest(): LatestAnswer<SnapshotReport>;
  refreshMs: number;
};

export function readinessPayload(deps: ReadinessRouteDeps): ReadinessPayload {
  const latest = deps.latest();
  if (latest.kind === "none-yet") {
    return {
      schema: 1,
      kind: "unavailable",
      why:
        "this dashboard has not finished a readiness collection yet — nothing has been looked at, " +
        "which is not the same as nothing having been recorded",
    };
  }
  if (!latest.answer.ok) return { schema: 1, kind: "unavailable", why: latest.answer.why };
  const { windowHours, snapshot } = latest.answer.value;
  return { schema: 1, kind: "readiness", windowHours, refreshMs: deps.refreshMs, ...snapshot };
}

/**
 * Mount it. Returns false for a request that is not its own, the same shape as
 * `healthHistoryRoute().handle` — so `server.ts` keeps holding nothing but
 * wiring.
 */
export function readinessRoute(deps: ReadinessRouteDeps): {
  handle(req: IncomingMessage, res: ServerResponse): boolean;
} {
  return {
    handle(req, res): boolean {
      const url = req.url ?? "/";
      if (!url.startsWith(READINESS_PATH)) return false;
      /* An exact path, so the `startsWith` that mounts it cannot quietly widen
         into `/api/readiness/../something`. The same rule the other routes state. */
      const path = url.split("?")[0] ?? "";
      if (path !== READINESS_PATH) {
        res.writeHead(404, { "content-type": "application/json", "cache-control": "no-store" });
        res.end(JSON.stringify({ schema: 1, kind: "unavailable", why: `no such route: ${path}` }));
        return true;
      }

      let body: string;
      try {
        body = JSON.stringify(readinessPayload(deps));
      } catch (err) {
        /* The snapshot is built not to throw — every failure of it is an arm —
           so this is for the case where that is itself wrong. A hung request is
           indistinguishable from a dead box on a phone. */
        res.writeHead(500, { "content-type": "application/json", "cache-control": "no-store" });
        res.end(
          JSON.stringify({
            schema: 1,
            kind: "unavailable",
            why: `building the readiness answer threw: ${err instanceof Error ? err.message : String(err)}`,
          }),
        );
        return true;
      }

      /* `gzip;q=0` means "I would rather you did not", and `includes("gzip")`
         said yes to it. A client that asks not to be gzipped and is gzipped
         anyway is a small dishonesty in a file about not telling small
         dishonesties. */
      const accepts = acceptsGzip(String(req.headers["accept-encoding"] ?? ""));
      /* Byte length, not string length: the answer is full of sentences with
         `·` and `—` in them, and the threshold was measuring characters. */
      if (accepts && Buffer.byteLength(body, "utf8") > GZIP_ABOVE_BYTES) {
        const packed = gzipSync(body);
        res.writeHead(200, {
          "content-type": "application/json",
          "content-encoding": "gzip",
          "cache-control": "no-store",
          /* Anything caching by URL must know the answer varies by header. */
          vary: "accept-encoding",
          "content-length": String(packed.length),
        });
        res.end(packed);
        return true;
      }
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store", vary: "accept-encoding" });
      res.end(body);
      return true;
    },
  };
}
