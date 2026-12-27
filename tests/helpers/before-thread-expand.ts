/**
 * **The schema as it was the day before drizzle/20261227124947_thread_expand.sql**,
 * for the two tests that replay a migration against history: that one's own
 * (tests/thread-expand-migration.test.ts), and the Sources contract's, whose
 * constraints and triggers this one later replaced under the same names.
 *
 * Runs inside the caller's transaction, which must roll back. Goes with the
 * plan's contract migration, or moves to its test.
 */
import { readdirSync, readFileSync } from "node:fs";

import type { PoolClient } from "pg";

const DRIZZLE = new URL("../../drizzle/", import.meta.url);

export const THREAD_EXPAND_FILE = "20261227124947_thread_expand.sql";

/** A migration's statements, split exactly where the migrator splits, leading comments stripped. */
export function statementsOf(file: string): string[] {
  return readFileSync(new URL(file, DRIZZLE), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.replace(/^(?:\s*--.*\n|\s*\n)*/, "").trim())
    .filter((s) => s !== "");
}

/** A constraint's definition as the last migration before `file` added it. */
export function lastAddBefore(file: string, table: string, name: string): string {
  let found: string | undefined;
  for (const f of readdirSync(DRIZZLE).filter((f) => f.endsWith(".sql") && f < file).sort()) {
    for (const s of statementsOf(f)) {
      if (s.startsWith(`ALTER TABLE "spideryarn"."${table}" ADD CONSTRAINT "${name}"`)) found = s;
    }
  }
  if (!found) throw new Error(`no migration before ${file} adds ${name}`);
  return found;
}

export async function beforeThreadExpand(c: PoolClient): Promise<void> {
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
  for (const [table, name] of [
    ["revision_step_runs", "revision_step_runs_step"],
    ["stale_notice_dismissals", "stale_notice_dismissals_mode"],
  ] as const) {
    await c.query(`alter table "spideryarn"."${table}" drop constraint "${name}"`);
    await c.query(lastAddBefore(THREAD_EXPAND_FILE, table, name));
  }
}
