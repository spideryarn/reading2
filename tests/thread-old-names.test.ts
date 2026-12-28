/**
 * **What a row or a tab from before the Thread rename still says, and what it
 * gets.** Summary's Thread was `tweets` in the step, the job and the stale
 * notice until 2026-12-27 (plan
 * docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md).
 * Production held seven jobs naming the old step that day.
 *
 * The addresses are tests/old-tweets-addresses.test.tsx, the database's two
 * spellings tests/thread-contract-migration.test.ts, and a saved shelf
 * tests/shelf-cached-paint.test.tsx.
 */
import { createHash, randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeDb, getDb } from "../src/db/client.js";
import { jobs } from "../src/db/schema.js";
import { loadEnvLocal } from "../src/env.js";
import { mintId } from "../src/ids.js";
import { parseJobRequest } from "../src/routes.js";
import { currentLedgerName } from "../src/step-order.js";
import { currentStaleNoticeMode } from "../src/stale-notice.js";
import { workKeyFor } from "../src/store/jobs.js";
import { pgJobStore } from "../src/store/pg-jobs.js";
import type { Job, JobStep, OwnerId, StepName } from "../src/types.js";
import { pgReady } from "./helpers/pg-ready.js";
import { seedAuthUser } from "./helpers/seed-auth-user.js";

loadEnvLocal();
await pgReady({ suite: "tests/thread-old-names.test.ts", tables: ["spideryarn.jobs"] });

/* This file's own person, fresh each run; the stem lets a killed run's rubble be swept. */
const OWNER_STEM = "00000e27-0000-4000-8000-";
const OWNER = `${OWNER_STEM}${randomUUID().slice(-12)}` as OwnerId;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 10_000 });

beforeAll(async () => {
  await pool.query("delete from spideryarn.jobs where owner_id::text like $1", [`${OWNER_STEM}%`]);
  await pool.query("delete from auth.users where id::text like $1", [`${OWNER_STEM}%`]);
  await seedAuthUser(pool, { id: OWNER, email: `thread-old-names-${OWNER}@example.invalid` });
});
afterAll(async () => {
  await pool.query("delete from spideryarn.jobs where owner_id = $1", [OWNER]);
  await pool.query("delete from auth.users where id = $1", [OWNER]);
  await pool.end();
  await closeDb();
});

/** `workKeyFor`'s hash as the code at 86c7fb677 made it: the step in its own word. */
function oldWorkKey(steps: readonly (readonly [name: string, forced: boolean])[]): string {
  return createHash("sha256")
    .update(JSON.stringify({ steps, upload: "", profile: "", source: "" }))
    .digest("hex");
}

describe("the work key", () => {
  it.each([false, true])("is the one the old code gave the same request (forced: %s)", (forced) => {
    expect(workKeyFor(["thread"], new Set<StepName>(forced ? ["thread"] : []))).toBe(oldWorkKey([["tweets", forced]]));
    expect(workKeyFor(["structure", "thread"], new Set<StepName>(forced ? ["thread"] : []))).toBe(
      oldWorkKey([["structure", false], ["tweets", forced]]),
    );
  });

  it("changes no other step's", () => {
    expect(workKeyFor(["glossary"], new Set<StepName>(["glossary"]))).toBe(oldWorkKey([["glossary", true]]));
  });
});

describe("a forced thread queued by the old code", () => {
  const SLUG = "thread-old-names";
  const id = mintId();

  it("is read as a `thread` job, and a new request for the same work is handed it", async () => {
    await getDb().insert(jobs).values({
      id,
      ownerId: OWNER,
      slug: SLUG,
      workKey: oldWorkKey([["tweets", true]]),
      steps: [{ name: "tweets", label: "Writing the thread", status: "pending", force: true }] as unknown as JobStep[],
      status: "queued",
    });
    expect((await pgJobStore.get(id, OWNER))?.steps.map((s) => s.name)).toEqual(["thread"]);

    const asked: Job = {
      id: mintId(),
      ownerId: OWNER,
      slug: SLUG,
      steps: [{ name: "thread", label: "Writing the thread", status: "pending", force: true }],
      status: "queued",
      createdAt: new Date().toISOString(),
    };
    const outcome = await pgJobStore.enqueueOrGet(asked, {
      workKey: workKeyFor(["thread"], new Set<StepName>(["thread"])),
      reservesName: false,
      requiresArticle: false,
    });
    expect(outcome.kind, "a second paid thread was queued beside the first").not.toBe("created");
    const active = await getDb().select({ id: jobs.id }).from(jobs).where(eq(jobs.ownerId, OWNER));
    expect(active).toEqual([{ id }]);
  });
});

describe("a tab open across the deploy", () => {
  it("may still ask for `tweets`, forced or not", () => {
    const parsed = parseJobRequest({ slug: "a-slug", steps: ["tweets"], force: ["tweets"] });
    expect(parsed.steps).toEqual(["thread"]);
    expect(parsed.force).toEqual(["thread"]);
  });

  it("may still dismiss `tweets`' stale notice", () => {
    expect(currentStaleNoticeMode("tweets")).toBe("thread");
  });
});

describe("the ledger, which keeps the old word for ever", () => {
  it("counts it as the thread", () => {
    expect(currentLedgerName("tweets")).toBe("thread");
  });
});
