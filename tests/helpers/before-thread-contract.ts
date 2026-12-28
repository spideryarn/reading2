/**
 * **The schema as it was before two later migrations**, for the tests that
 * replay a migration against history:
 *
 * - `beforeThreadContract`: the day before `THREAD_CONTRACT_FILE`, for its own
 *   test (tests/thread-contract-migration.test.ts).
 * - `beforeThreadExpand`: the day before drizzle/20261227124947_thread_expand.sql,
 *   for the Sources contract's (tests/sources-contract-migration.test.ts), whose
 *   constraints and triggers that one replaced under the same names.
 *
 * Built from the earlier migrations' own SQL rather than retyped. Runs inside
 * the caller's transaction, which must roll back.
 */
import { readdirSync, readFileSync } from "node:fs";

import type { PoolClient } from "pg";

const DRIZZLE = new URL("../../drizzle/", import.meta.url);

export const THREAD_EXPAND_FILE = "20261227124947_thread_expand.sql";
export const THREAD_CONTRACT_FILE = "20261228002808_thread_contract.sql";

/** A migration's statements, split exactly where the migrator splits, leading comments stripped. */
export function statementsOf(file: string): string[] {
  return readFileSync(new URL(file, DRIZZLE), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.replace(/^(?:\s*--.*\n|\s*\n)*/, "").trim())
    .filter((s) => s !== "");
}

function migrationsBefore(file: string): string[] {
  return readdirSync(DRIZZLE).filter((f) => f.endsWith(".sql") && f < file).sort();
}

/** A constraint's definition as the last migration before `file` added it. */
export function lastAddBefore(file: string, table: string, name: string): string {
  let found: string | undefined;
  for (const f of migrationsBefore(file)) {
    for (const s of statementsOf(f)) {
      if (s.startsWith(`ALTER TABLE "spideryarn"."${table}" ADD CONSTRAINT "${name}"`)) found = s;
    }
  }
  if (!found) throw new Error(`no migration before ${file} adds ${name}`);
  return found;
}

async function restoreChecks(c: PoolClient, file: string, checks: readonly (readonly [table: string, name: string])[]): Promise<void> {
  for (const [table, name] of checks) {
    await c.query(`alter table "spideryarn"."${table}" drop constraint "${name}"`);
    await c.query(lastAddBefore(file, table, name));
  }
}

const STEP_CHECK = ["revision_step_runs", "revision_step_runs_step"] as const;
const NOTICE_CHECK = ["stale_notice_dismissals", "stale_notice_dismissals_mode"] as const;
const BUCKET_CHECK = ["rate_limit_events", "rate_limit_events_bucket"] as const;

export async function beforeThreadContract(c: PoolClient): Promise<void> {
  await restoreChecks(c, THREAD_CONTRACT_FILE, [STEP_CHECK, NOTICE_CHECK, BUCKET_CHECK]);
  const expand = statementsOf(THREAD_EXPAND_FILE);
  for (const s of expand) if (s.startsWith("CREATE FUNCTION")) await c.query(s);
  /* The old copies, equal to the new as the mirror left them: other suites'
     rows were written after the contract, under the new names only. */
  await c.query(`alter table "spideryarn"."article_revisions" add column "tweets" jsonb`);
  await c.query(`update "spideryarn"."article_revisions" set "tweets" = "spideryarn"."tweets_from_thread"("thread")`);
  await c.query(`insert into "spideryarn"."revision_step_runs"
    select (jsonb_populate_record(r, '{"step_name":"tweets"}')).* from "spideryarn"."revision_step_runs" r where "step_name" = 'thread'`);
  for (const s of expand) if (s.startsWith("CREATE TRIGGER")) await c.query(s);
  /* The Dig deeper table, from every statement that ever shaped it. */
  for (const f of migrationsBefore(THREAD_CONTRACT_FILE)) {
    for (const s of statementsOf(f)) {
      if (/^(?:CREATE|ALTER) TABLE "spideryarn"\."citation_investigations"/.test(s)) await c.query(s);
    }
  }
}

/** Further back still, from today's schema: `beforeThreadContract`, then the expand undone. */
export async function beforeThreadExpand(c: PoolClient): Promise<void> {
  await beforeThreadContract(c);
  await c.query(`drop trigger "article_revisions_mirror_renamed" on "spideryarn"."article_revisions"`);
  await c.query(`drop trigger "revision_step_runs_mirror_renamed" on "spideryarn"."revision_step_runs"`);
  for (const fn of [
    "article_revisions_mirror_renamed()",
    "revision_step_runs_mirror_renamed()",
    "step_name_partner(text)",
    "thread_from_tweets(jsonb)",
    "tweets_from_thread(jsonb)",
  ]) {
    await c.query(`drop function "spideryarn".${fn}`);
  }
  await c.query(`alter table "spideryarn"."article_revisions" drop column "thread"`);
  /* Another suite's rows in the new words, which the old checks would refuse. */
  await c.query(`delete from "spideryarn"."revision_step_runs" where "step_name" = 'thread'`);
  await c.query(`delete from "spideryarn"."stale_notice_dismissals" where "mode" = 'thread'`);
  await restoreChecks(c, THREAD_EXPAND_FILE, [STEP_CHECK, NOTICE_CHECK]);
}
