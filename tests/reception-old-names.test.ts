/**
 * **What a tab or a row from before the rename still says about Reception and
 * Claims, and what it gets.**
 *
 * Plan docs/plans/261009w-peer-review-becomes-sources-all-the-way-down.md,
 * Stage 3: Reception's step, job, route and chat origin were all called
 * `debate` until 2026-10-09, the claims list's `debate-claims`, and a reader's
 * claim check's job `debate-check`. tests/bibliography-old-names.test.ts is
 * Stage 2's half and says why. The old GET and POST paths answered for one
 * deploy and went with the contract (plan 261227b); what stays:
 *
 * - job ingress reads an old step name as its new one;
 * - the ledger's old names are classified, counted and labelled as the new.
 *
 * The real dispatcher with the store's reads injected, as
 * tests/bibliography-old-names.test.ts does: no database, no socket. A
 * sent `debate` origin, now refused, is tests/chat-origin-route.test.ts.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { costCategoryOf } from "../src/cost-categories.js";
import { taskOf } from "../src/cost-cube.js";
import { currentLedgerName, currentStepName } from "../src/step-order.js";
import { NONE_YET_AS_NULL_HEADER } from "../src/types.js";
import { lineName } from "../src/web/ArticleCost.js";
import { acceptAny, AUTHED_HEADERS } from "./helpers/authed.js";

const stores = vi.hoisted(() => ({
  loadReception: vi.fn(),
  loadSourcesClaims: vi.fn(),
  sweep: vi.fn(),
  profile: vi.fn(),
}));

vi.mock("../src/store/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/store/index.js")>();
  const { guardDbStore } = await import("../src/store/db-errors.js");
  const loads = guardDbStore("old-names-test", {
    loadReception: stores.loadReception,
    loadSourcesClaims: stores.loadSourcesClaims,
  });
  return {
    ...actual,
    ...loads,
    readerStore: { ...actual.readerStore, readProfile: stores.profile },
    sourcesClaimChecksStore: { ...actual.sourcesClaimChecksStore, sweep: stores.sweep },
  };
});

const { handleApi, parseJobRequest } = await import("../src/routes.js");

const SLUG = "old-names";
const RECEPTION = { version: "debate/7", slug: SLUG, searchedAt: "2026-10-09T00:00:00.000Z" };
const FOUND = { reception: RECEPTION, stale: false, outdated: true };
const LIST = { version: "debate-claims/1", slug: SLUG, claims: [] };
const LIST_FOUND = { claimList: LIST, stale: true, outdated: false };

beforeEach(() => {
  vi.resetAllMocks();
  stores.profile.mockResolvedValue(null);
  stores.loadReception.mockResolvedValue(FOUND);
  stores.loadSourcesClaims.mockResolvedValue(LIST_FOUND);
  stores.sweep.mockResolvedValue([]);
});

async function call(method: string, url: string, asks = true, body?: unknown) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const req = Object.assign(
    (async function* () {
      yield* chunks;
    })(),
    {
      method,
      url,
      headers: {
        ...AUTHED_HEADERS,
        ...(asks ? { [NONE_YET_AS_NULL_HEADER]: "1" } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
    },
  ) as unknown as IncomingMessage;
  let out = "";
  const res = {
    statusCode: 0,
    writableEnded: false,
    destroyed: false,
    setHeader() {},
    getHeader() { return undefined; },
    flushHeaders() {},
    on() {},
    once() {},
    write(chunk: string) { out += chunk; return true; },
    end(chunk = "") { out += chunk; this.writableEnded = true; },
  };
  await handleApi(req, res as unknown as ServerResponse, acceptAny);
  return { status: res.statusCode, body: out };
}

describe("Reception's and Claims' paths", () => {
  it("GET /api/reception/:slug answers with the new envelope", async () => {
    const res = await call("GET", `/api/reception/${SLUG}`);
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual(FOUND);
  });

  it("GET /api/sources-claims/:slug answers the list", async () => {
    const res = await call("GET", `/api/sources-claims/${SLUG}`);
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual(LIST_FOUND);
  });

  /* The old paths answered for one deploy and went with the contract (plan
     261227b): a tab loaded before 2026-10-09 is long gone. */
  it("no longer answers the old GET or POST paths", async () => {
    for (const [method, path] of [
      ["GET", `/api/debate/${SLUG}`],
      ["GET", `/api/debate-claims/${SLUG}`],
      ["GET", `/api/debate-claims/${SLUG}/checks`],
      ["POST", `/api/debate-claims/${SLUG}/checks`],
    ] as const) {
      expect((await call(method, path, false, method === "POST" ? {} : undefined)).status, `${method} ${path}`).toBe(404);
    }
    expect(stores.loadReception).not.toHaveBeenCalled();
    expect(stores.loadSourcesClaims).not.toHaveBeenCalled();
    expect(stores.sweep).not.toHaveBeenCalled();
  });
});

describe("job ingress, for a tab that still names `debate` or `debate-claims`", () => {
  it("reads the old step names in `steps` and `force` as the new ones", () => {
    const parsed = parseJobRequest({
      slug: "a-slug",
      steps: ["debate", "debate-claims"],
      force: ["debate", "debate-claims"],
    });
    expect(parsed.steps).toEqual(["reception", "sources-claims"]);
    expect(parsed.force).toEqual(["reception", "sources-claims"]);
  });
});

describe("the ledger's old names (F10)", () => {
  it("canonicalises the two steps and the claim check's job", () => {
    expect(currentLedgerName("debate")).toBe("reception");
    expect(currentLedgerName("debate-claims")).toBe("sources-claims");
    expect(currentLedgerName("debate-check")).toBe("sources-claim-check");
    /* A job rename is not a step rename. */
    expect(currentStepName("debate-check")).toBe("debate-check");
    expect(currentStepName("debate")).toBe("reception");
  });

  it("classifies an old row under its new name", () => {
    expect(costCategoryOf({ scopeKind: "request", job: "debate-check", stepName: null })).toBe(
      costCategoryOf({ scopeKind: "request", job: "sources-claim-check", stepName: null }),
    );
    expect(costCategoryOf({ scopeKind: "job_step", job: "debate", stepName: "debate" })).toBe(
      costCategoryOf({ scopeKind: "job_step", job: "reception", stepName: "reception" }),
    );
    expect(costCategoryOf({ scopeKind: "job_step", job: "debate-claims", stepName: "debate-claims" })).toBe(
      costCategoryOf({ scopeKind: "job_step", job: "sources-claims", stepName: "sources-claims" }),
    );
  });

  it("names an old row by its new name in the cost cube and the article's cost view", () => {
    expect(taskOf({ job: "debate", stepName: "debate" })).toBe("reception");
    expect(taskOf({ job: "debate-claims", stepName: "debate-claims" })).toBe("sources-claims");
    expect(taskOf({ job: "debate-check", stepName: null })).toBe("sources-claim-check");
    expect(lineName({ job: "debate-check", stepName: null } as never)).toBe("sources-claim-check");
  });
});
