import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { makeAdmission, type Admission } from "../tools/fleet/admission-wiring.js";
import { ADMISSION_PATH, admissionRoute, type AdmissionRouteDeps } from "../tools/fleet/routes-admission.js";
import type { AdmissionCensusState, AdmissionRefusalJournal } from "../tools/fleet/wire.js";
import { parseAdmission } from "../tools/fleet/web/src/admission-client.js";
import { admissionDeps } from "./helpers/admission-answer.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const admissions: Admission[] = [];

const censusValue: AdmissionCensusState = {
  kind: "value",
  label: "observed",
  census: {
    byClass: {
      test: { roots: 1, uncertain: 2 },
      "codex-batch": { roots: 3, uncertain: 4 },
      browser: { roots: 5, uncertain: 6 },
    },
    changedUnderRead: 7,
    unreadable: 8,
    processesSeen: 21,
  },
  startedAtMs: 1_788_999_999_900,
  completedAtMs: 1_789_000_000_000,
  durationMs: 100,
  cadenceMs: 30_000,
};

afterEach(() => {
  for (const admission of admissions.splice(0)) admission.stop();
});

function trackedAdmission(options?: Parameters<typeof makeAdmission>[0]): Admission {
  const admission = makeAdmission({ autostart: false, ...options });
  admissions.push(admission);
  return admission;
}

const deps = (over: Parameters<typeof admissionDeps>[0] = {}): AdmissionRouteDeps => admissionDeps({ readCensus: () => censusValue, ...over });

function get(
  route: ReturnType<typeof admissionRoute>,
  url: string,
  method = "GET",
): { handled: boolean; status: number; headers: Record<string, string>; body: Record<string, unknown> | null } {
  let status = 0;
  let headers: Record<string, string> = {};
  let raw = "";
  const res = {
    writeHead(code: number, nextHeaders: Record<string, string>) {
      status = code;
      headers = nextHeaders;
      return res;
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) raw = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      return res;
    },
  };
  const handled = route.handle(
    { method, url, headers: {} } as unknown as import("node:http").IncomingMessage,
    res as unknown as import("node:http").ServerResponse,
  );
  return { handled, status, headers, body: raw === "" ? null : (JSON.parse(raw) as Record<string, unknown>) };
}

function withBrokenAnswer(): AdmissionRouteDeps {
  return {
    ...deps(),
    latest: () => {
      throw new Error("answer exploded");
    },
  };
}

describe("GET /api/admission", () => {
  it("handles the exact path with a query string", () => {
    const answer = get(admissionRoute(deps()), `${ADMISSION_PATH}?kind=test`);
    expect(answer.handled).toBe(true);
    expect(answer.status).toBe(200);
    expect(answer.headers["cache-control"]).toBe("no-store");
    expect(answer.body?.schema).toBe(1);
  });

  const journalArms: AdmissionRefusalJournal[] = [
    { kind: "read", entries: [], unparseableLines: 0 },
    { kind: "directory-absent" },
    { kind: "unreadable", why: "the journal file was denied" },
  ];

  it.each(journalArms)("carries the journal's $kind arm independently of the forecast", (journal) => {
    const answer = get(admissionRoute(deps({ readRefusals: () => journal })), ADMISSION_PATH);
    expect(answer.status).toBe(200);
    expect(answer.body?.journal).toEqual(journal);
    expect(answer.body?.outcome).toMatchObject({ kind: "would-admit" });
  });

  it.each([
    ["test", "forecast"],
    ["browser", "not-modelled"],
  ] as const)("carries the census on the %s label arm", (kind, label) => {
    const answer = get(admissionRoute(deps()), `${ADMISSION_PATH}?kind=${kind}`);

    expect(answer.status).toBe(200);
    expect(answer.body?.label).toBe(label);
    expect(answer.body?.census).toEqual(censusValue);
  });

  it("turns a throwing census cache read into a failed census without blanking the forecast", () => {
    const answer = get(
      admissionRoute(
        deps({
          censusCadenceMs: 77,
          readCensus: () => {
            throw new Error("census cache exploded");
          },
        }),
      ),
      ADMISSION_PATH,
    );

    expect(answer.status).toBe(200);
    expect(answer.body?.outcome).toMatchObject({ kind: "would-admit" });
    expect(answer.body?.census).toEqual({
      kind: "failed",
      label: "observed",
      why: "reading the admission census threw: census cache exploded",
      failedAtMs: 1_789_000_000_000,
      cadenceMs: 77,
      lastGood: null,
    });
  });

  it("answers a suffix under the admission prefix with the explicit 404 arm", () => {
    const answer = get(admissionRoute(deps()), `${ADMISSION_PATH}/x`);
    expect(answer.handled).toBe(true);
    expect(answer.status).toBe(404);
    expect(answer.body).toEqual({ error: "route-not-found", why: `no such route: ${ADMISSION_PATH}/x` });
    expect(answer.body).not.toHaveProperty("schema");
    expect(answer.body).not.toHaveProperty("kind");
  });

  it("refuses a write method before looking at the answer", () => {
    const latest = () => {
      throw new Error("a read-only route tried to read for POST");
    };
    const answer = get(admissionRoute({ ...deps(), latest }), ADMISSION_PATH, "POST");

    expect(answer.status).toBe(405);
    expect(answer.headers.allow).toBe("GET, HEAD");
    expect(answer.body).toEqual({
      error: "method-not-allowed",
      why: "this admission route is read-only; use GET or HEAD",
    });
  });

  it("supports HEAD without sending the forecast body", () => {
    const answer = get(admissionRoute(deps()), ADMISSION_PATH, "HEAD");
    expect(answer.status).toBe(200);
    expect(answer.body).toBeNull();
  });

  it("suppresses HEAD bodies on error responses too", () => {
    const notFound = get(admissionRoute(deps()), `${ADMISSION_PATH}/x`, "HEAD");
    const internalError = get(
      admissionRoute(
        withBrokenAnswer(),
      ),
      ADMISSION_PATH,
      "HEAD",
    );

    expect(notFound.status).toBe(404);
    expect(notFound.body).toBeNull();
    expect(internalError.status).toBe(500);
    expect(internalError.body).toBeNull();
  });

  it("returns false for a different route", () => {
    const answer = get(admissionRoute(deps()), "/api/state");
    expect(answer.handled).toBe(false);
    expect(answer.status).toBe(0);
    expect(answer.body).toBeNull();
  });

  it("turns an unexpected payload failure into a stated 500 answer", () => {
    const answer = get(
      admissionRoute(
        withBrokenAnswer(),
      ),
      ADMISSION_PATH,
    );
    expect(answer.handled).toBe(true);
    expect(answer.status).toBe(500);
    expect(answer.body).toEqual({
      error: "internal-error",
      why: "building the admission answer threw: answer exploded",
    });
  });
});

describe("the production composition", () => {
  it("uses the wall clock when production does not inject one", () => {
    const before = Date.now();
    const composed = trackedAdmission();
    const composedNow = composed.deps.nowMs();
    const after = Date.now();

    expect(composedNow).toBeGreaterThanOrEqual(before);
    expect(composedNow).toBeLessThanOrEqual(after);
  });

  it("says it has not asked yet, rather than showing an empty forecast", () => {
    const answer = get(trackedAdmission({ nowMs: () => 1_789_000_000_000 }).route, ADMISSION_PATH);
    const why = "this dashboard has not finished asking the app about test admission yet";
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      outcome: { kind: "unknown", why },
      journal: { kind: "unreadable", why },
      policy: { gateVersion: null, explanation: null },
      computedAtMs: 1_789_000_000_000,
    });
  });

  it("says why the app could not be asked, on the forecast and the journal alike", async () => {
    const composed = trackedAdmission({ app: { ok: false, why: "no checkout of the app here" } });
    await composed.refresh();
    const answer = get(composed.route, ADMISSION_PATH);
    expect(answer.status).toBe(200);
    expect(answer.body?.outcome).toMatchObject({ kind: "unknown", why: expect.stringContaining("no checkout of the app here") });
    expect(answer.body?.journal).toMatchObject({ kind: "unreadable", why: expect.stringContaining("no checkout of the app here") });
    // What the browser makes of it: the reason, not "no answer".
    const view = parseAdmission(answer.body);
    expect(view.kind).toBe("answer");
    expect(JSON.stringify(view)).toContain("no checkout of the app here");
  });

  it("serves an injected census through the real composition and delegates stop", () => {
    let stopped = false;
    const composed = trackedAdmission({
      census: {
        read: () => censusValue,
        stop: () => {
          stopped = true;
        },
      },
    });

    const answer = get(composed.route, ADMISSION_PATH);
    expect(answer.status).toBe(200);
    expect(answer.body?.census).toEqual(censusValue);

    composed.stop();
    expect(stopped).toBe(true);
  });

  it("can disable census autostart without pretending a pass completed", () => {
    const startedAtMs = 1_789_123_456_789;
    const composed = trackedAdmission({ autostart: false, nowMs: () => startedAtMs });

    expect(composed.deps.readCensus()).toEqual({
      kind: "not-yet-computed",
      label: "observed",
      startedAtMs,
    });
  });
});

describe("server.ts", () => {
  const source = readFileSync(join(REPO, "tools", "fleet", "server.ts"), "utf8");
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  it("mounts the admission route in uncommented request-path code", () => {
    expect(code).toContain("if (admission.route.handle(req, res)) return;");
  });

  it("builds the admission composition exactly once", () => {
    expect(code.filter((line) => line.includes("makeAdmission("))).toHaveLength(1);
  });
});

/**
 * **The caller's clock is the caller's, or it is nothing.**
 *
 * `requestedAtClientMs` is documented on the wire as the CALLER's clock, and the
 * plan review that introduced it (F7) asked for exactly that: diagnostic only,
 * never sorted on, with any future ordering field stamped `receivedAtMs` by
 * whatever owns admission. Nothing over HTTP supplies a caller clock today, so
 * the honest value is null.
 *
 * The first version of this route filled it from `deps.nowMs()` — the SERVER's
 * clock — which is a true number under a false label, and the failure is the
 * quiet kind: a later queue reading this field would sort on server time
 * believing it held client time, or believe it had client data it never
 * received. The assertion names the server clock specifically rather than only
 * checking for null, so that refilling the field from any server-side instant
 * goes red instead of passing a looser check.
 */
describe("the caller's clock", () => {
  it("is null over HTTP, and is never the server's clock wearing the caller's name", () => {
    const serverClock = 1_789_000_000_000;
    const answer = get(admissionRoute(deps({ nowMs: () => serverClock })), `${ADMISSION_PATH}?kind=test`);

    const request = answer.body?.request as Record<string, unknown>;
    expect(request.requestedAtClientMs).toBeNull();
    expect(request.requestedAtClientMs).not.toBe(serverClock);
    /* The server's own stamp still has a home, and it is a different field. */
    expect(answer.body?.computedAtMs).toBe(serverClock);
  });

  it("does not invent a caller-declared cost when the HTTP API accepts none", () => {
    const answer = get(admissionRoute(deps()), `${ADMISSION_PATH}?kind=browser&cost=light`);
    const request = answer.body?.request as Record<string, unknown>;

    expect(request.cost).toBeNull();
    expect(request.cost).not.toBe("heavy");
    expect(request.cost).not.toBe("light");
  });
});
