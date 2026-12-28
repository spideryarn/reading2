/**
 * The schema drift guard, proved against the broken state.
 *
 * A check that has only ever been green is not evidence
 * ([silent-success.md](../docs/reusable/silent-success.md)), and this one exists
 * precisely to be believed when it is green. So the DDL half drops a real column
 * inside a transaction, asserts the check goes red and names it, and rolls back.
 *
 * Two halves, because they fail in different ways:
 *
 * 1. **The comparison**, tested with fixtures and no database at all. Always
 *    runs, including on a fresh clone with no Docker.
 * 2. **The query**, tested against a real Postgres and skipped loudly without
 *    one — following tests/db-schema.test.ts, which explains why the probe runs
 *    at module load rather than in `beforeAll`.
 *
 * See docs/plans/260827w-schema-drift-guard.md.
 */

import type { PoolClient } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import {
  ACTUAL_SCHEMA_SQL,
  type ActualSchema,
  type DeclaredColumn,
  compareSchema,
  declaredTables,
  driftWarnings,
  readActualSchema,
} from "../src/db/schema-drift.js";
import { isLocalDatabaseUrl } from "../src/db/ssl.js";
import { loadEnvLocal } from "../src/env.js";
import { pgReady } from "./helpers/pg-ready.js";

loadEnvLocal();

/* ------------------------------------------------------------------ */
/* 1. The comparison, with no database                                 */
/* ------------------------------------------------------------------ */

/** A column the database is happy to offer: nullable, so never "required". */
function col(table: string, column: string, extra: Partial<ActualSchema["columns"][0]> = {}) {
  return {
    table,
    column,
    nullable: true,
    hasDefault: false,
    generated: false,
    identity: false,
    selectable: true,
    ...extra,
  };
}

/** A column as the CODE declares it. Nullable and undefaulted unless said. */
function dc(name: string, extra: Partial<DeclaredColumn> = {}): DeclaredColumn {
  return { name, notNull: false, hasDefault: false, ...extra };
}

describe("compareSchema", () => {
  const declared = [{ table: "jobs", columns: [dc("id"), dc("profile")] }];

  it("is clean when the database has every declared column", () => {
    const report = compareSchema(declared, {
      schemaUsable: true,
      columns: [col("jobs", "id"), col("jobs", "profile")],
    });
    expect(report.missingOrInaccessible).toEqual([]);
    expect(driftWarnings(report)).toEqual([]);
  });

  it("names the column when the database lacks it — the 42703 that started this", () => {
    const report = compareSchema(declared, {
      schemaUsable: true,
      columns: [col("jobs", "id")],
    });
    expect(report.missingOrInaccessible).toEqual(["jobs.profile"]);
    expect(driftWarnings(report).join(" ")).toContain("jobs.profile");
  });

  it("ignores a harmless extra column, which a rollback creates routinely", () => {
    const report = compareSchema(declared, {
      schemaUsable: true,
      columns: [col("jobs", "id"), col("jobs", "profile"), col("jobs", "future_thing")],
    });
    expect(report.missingOrInaccessible).toEqual([]);
    expect(report.requiredButUndeclared).toEqual([]);
  });

  it("flags an extra column the database REQUIRES, which breaks inserts from older code", () => {
    /* GPT Sol's finding 5: "extra columns cannot break old code" is false. A
       NOT NULL column with no default cannot be omitted from an insert. */
    const report = compareSchema(declared, {
      schemaUsable: true,
      columns: [
        col("jobs", "id"),
        col("jobs", "profile"),
        col("jobs", "tenant_id", { nullable: false }),
      ],
    });
    expect(report.requiredButUndeclared).toEqual(["jobs.tenant_id"]);
    expect(driftWarnings(report).join(" ")).toContain("inserts will fail");
  });

  it("does not flag a required extra that has a default, or is generated, or is an identity", () => {
    const report = compareSchema(declared, {
      schemaUsable: true,
      columns: [
        col("jobs", "id"),
        col("jobs", "profile"),
        col("jobs", "a", { nullable: false, hasDefault: true }),
        col("jobs", "b", { nullable: false, generated: true }),
        col("jobs", "c", { nullable: false, identity: true }),
      ],
    });
    expect(report.requiredButUndeclared).toEqual([]);
  });

  it("ignores NOT NULL columns on tables this code does not declare", () => {
    const report = compareSchema(declared, {
      schemaUsable: true,
      columns: [col("jobs", "id"), col("jobs", "profile"), col("someone_else", "x", { nullable: false })],
    });
    expect(report.requiredButUndeclared).toEqual([]);
  });

  it("says so when the role cannot USAGE the schema, rather than crying total drift", () => {
    const report = compareSchema(declared, { schemaUsable: false, columns: [] });
    const warnings = driftWarnings(report).join(" ");
    expect(warnings).toContain("cannot USAGE");
    /* Both facts reported: the privilege gap AND what is missing under it. */
    expect(warnings).toContain("jobs.profile");
  });

  it("refuses to call an empty declaration clean — discovery breaking is not health", () => {
    const report = compareSchema([], { schemaUsable: true, columns: [] });
    expect(driftWarnings(report)[0]).toContain("discovery is broken");
  });

  it("goes red when the database default the code relies on is gone", () => {
    /* The false green GPT Sol found in the second review. `jobs.cancelling` is
       declared `.notNull().default(false)` and pg-jobs.ts `tryEnqueue` never
       sets it, so the DATABASE default is the only thing filling it in. The
       column still exists once the default is dropped, so existence alone
       reports health while every insert fails. */
    const withDefault = [{ table: "jobs", columns: [dc("cancelling", { notNull: true, hasDefault: true })] }];
    const clean = compareSchema(withDefault, {
      schemaUsable: true,
      columns: [col("jobs", "cancelling", { nullable: false, hasDefault: true })],
    });
    expect(clean.defaultLost).toEqual([]);

    const broken = compareSchema(withDefault, {
      schemaUsable: true,
      columns: [col("jobs", "cancelling", { nullable: false, hasDefault: false })],
    });
    expect(broken.missingOrInaccessible).toEqual([]);
    expect(broken.defaultLost).toEqual(["jobs.cancelling"]);
    expect(driftWarnings(broken).join(" ")).toContain("omit them will fail");
  });

  it("goes red when a NULLABLE column's database default is gone — nothing fails, the value just stops being kept", () => {
    /* GPT Sol's review of docs/plans/261003j, finding 5. `created_at` on
       `glossary_hidden_entries` and four others is nullable with
       `default now()`, and no store names it: the database default is the only
       thing that stamps the time. Lose the default and every insert still
       succeeds, writing null — the time silently stops being kept. The check
       used to look only at `not null` columns, where a lost default at least
       fails loudly. */
    const declaredNullable = [
      { table: "glossary_hidden_entries", columns: [dc("created_at", { notNull: false, hasDefault: true })] },
    ];
    const clean = compareSchema(declaredNullable, {
      schemaUsable: true,
      columns: [col("glossary_hidden_entries", "created_at", { nullable: true, hasDefault: true })],
    });
    expect(clean.defaultLost).toEqual([]);
    expect(driftWarnings(clean)).toEqual([]);

    const broken = compareSchema(declaredNullable, {
      schemaUsable: true,
      columns: [col("glossary_hidden_entries", "created_at", { nullable: true, hasDefault: false })],
    });
    expect(broken.missingOrInaccessible).toEqual([]);
    expect(broken.nullabilityMismatch).toEqual([]);
    expect(broken.defaultLost).toEqual(["glossary_hidden_entries.created_at"]);
    expect(driftWarnings(broken).join(" ")).toContain("become null");

    /* The exceptions stay exceptions: a generated or identity column has no
       `column_default` and is filled in all the same. */
    for (const how of [{ generated: true }, { identity: true }]) {
      const exempt = compareSchema(declaredNullable, {
        schemaUsable: true,
        columns: [col("glossary_hidden_entries", "created_at", { nullable: true, hasDefault: false, ...how })],
      });
      expect(exempt.defaultLost).toEqual([]);
    }
  });

  it("treats a column it cannot SELECT as inaccessible, not as present", () => {
    /* information_schema lists a column the role holds ANY privilege on, so an
       INSERT-only grant makes an unreadable column look healthy. Finding 3. */
    const report = compareSchema(declared, {
      schemaUsable: true,
      columns: [col("jobs", "id"), col("jobs", "profile", { selectable: false })],
    });
    expect(report.missingOrInaccessible).toEqual(["jobs.profile"]);
  });

  it("notices when code and database disagree about NOT NULL", () => {
    const report = compareSchema([{ table: "jobs", columns: [dc("id", { notNull: true })] }], {
      schemaUsable: true,
      columns: [col("jobs", "id", { nullable: true })],
    });
    expect(report.nullabilityMismatch).toEqual([
      "jobs.id (code says not null, database says nullable)",
    ]);
  });

  it("compares identifiers exactly, so a quoted camelCase column is not folded away", () => {
    const report = compareSchema([{ table: "t", columns: [dc("camelCase")] }], {
      schemaUsable: true,
      columns: [col("t", "camelcase")],
    });
    expect(report.missingOrInaccessible).toEqual(["t.camelCase"]);
  });
});

describe("declaredTables", () => {
  it("finds every table, keyed by DATABASE name rather than TypeScript name", () => {
    const declared = declaredTables();
    /* The exact set, not a count. A count of 18 also passes when one table is
       dropped and another added in the same change, which is precisely when
       somebody should be made to look. GPT Sol's second review, finding 4.

       `article_visibility_changes` arrived 2026-08-28 with the sharing switch
       (drizzle/0024, docs/plans/260827ai-public-read-only-access.md) — and this line
       going red is the mechanism working rather than a chore: a table added to
       the schema and not to a migration is exactly what the drift guard exists
       to make somebody look at. `checkpoints` arrived 2026-08-29 (drizzle/0028,
       docs/plans/260827aa-delete-the-importer.md § B3) and did exactly that: it went red
       here, and red in `is green on a fully migrated database`, before the
       migration had been applied anywhere. `realtime_sessions` arrived
       2026-09-02 (drizzle/20260902150952_realtime_sessions_and_usage.sql,
       docs/plans/260902g-cost-tracking-that-can-set-a-price.md § Stage 2A) and
       did the same. `billing_accounts` and `ingest_events` arrived 2026-09-02
       (drizzle/20260902172813_billing_quota.sql,
       docs/plans/260902i-stripe-payments-and-subscription-tiers.md) and did it
       a third time, which is three for three. `link_previews` and
       `rate_limit_events` arrived 2026-09-05
       (drizzle/20260905172612_link_previews_and_rate_limit_events.sql,
       docs/plans/260905f-external-link-panel-add-to-spideryarn-and-server-side-preview.md
       § Stage 2) and made it four. `link_summaries` arrived the same day
       (drizzle/20260905190941_link_summaries_and_excerpt.sql, § Stage 3) and
       made it five. */
    expect(declared.map((d) => d.table)).toEqual([
      "ai_calls",
      "article_open_times",
      "article_revision_parts",
      "article_revisions",
      "article_share_link_events",
      "article_tags",
      "article_visibility_changes",
      "articles",
      "author_gift_guidance",
      "author_gifts",
      "author_lookup_candidates",
      "author_lookups",
      "bibliographic_records",
      "bibliographic_service_slots",
      "bibliographic_services",
      "billing_accounts",
      "billing_tier_prices",
      "billing_tiers",
      "billing_voucher_emails",
      "billing_vouchers",
      "block_identities",
      "chat_mentions",
      "chat_messages",
      "chat_threads",
      "checkpoints",
      "citation_finds",
      "citation_index_citers",
      "citation_index_lookups",
      "citation_web_notes",
      "command_suggestion_dismissals",
      "comments",
      "feedback",
      "feedback_addenda",
      "feedback_question_answers",
      "feedback_question_deferrals",
      "feedback_questions",
      "feedback_shipped_emails",
      "glossary_hidden_entries",
      "glossary_lookups",
      "import_records",
      "ingest_events",
      "jobs",
      "link_previews",
      "link_summaries",
      "private_link_openers",
      "private_link_signed_out_opens",
      "queue_state",
      "quiz_attempts",
      "rate_limit_events",
      "raw_sources",
      "read_so_far_words",
      "reader_arrivals",
      "reader_profiles",
      "reading_place",
      "reading_time",
      "realtime_sessions",
      "referee_criteria",
      "referee_hidden_checks",
      "referee_promises",
      "related_work_searches",
      "revision_blocks",
      "revision_phrase_runs",
      "revision_step_runs",
      "search_runs",
      "shelf_topic_scores",
      "shelf_topic_sets",
      "skim_briefs",
      "sources_claim_checks",
      "stale_notice_dismissals",
      "upload_source_guesses",
      "uploads",
      "view_as_sessions",
    ]);

    const revisions = declared.find((d) => d.table === "article_revisions");
    /* The trap GPT Sol caught: `getTableColumns()` keys by `rawSourceSha256`.
       Using those keys would report 21 of this table's 39 columns as missing
       from a perfectly healthy database. */
    const names = revisions?.columns.map((c) => c.name) ?? [];
    expect(names).toContain("raw_source_sha256");
    expect(names).not.toContain("rawSourceSha256");
  });

  it("includes the generated fts column, which is an ordinary column to this check", () => {
    const blocks = declaredTables().find((d) => d.table === "revision_blocks");
    expect(blocks?.columns.map((c) => c.name)).toContain("fts");
  });
});

/* ------------------------------------------------------------------ */
/* 2. The query, against a real Postgres                               */
/* ------------------------------------------------------------------ */

const url = process.env.DATABASE_URL;

/* Was on a **two-second** connect timeout, which is the drift the helper
   exists to stop. `keepPool` because the DDL half drops a real column through
   this pool and rolls it back. */
const { pool } = await pgReady({
  suite: "tests/db-schema-drift.test.ts",
  tables: ["spideryarn.jobs"],
  keepPool: true,
});

afterAll(async () => {
  await pool.end();
});

describe("against a real database", () => {
  /**
   * Run `body` in a transaction and always roll back.
   *
   * **And refuse outright to do it anywhere but a local database.** This block
   * runs `alter table … drop column`, and the whole value of the guard is that
   * it is trustworthy — a test harness that could drop a production column
   * under a stray `DATABASE_URL` is a worse bug than the one being guarded
   * against. `isLocalDatabaseUrl` is the same test db-migrate.ts gates on.
   */
  async function inRollback(body: (c: PoolClient) => Promise<void>): Promise<void> {
    if (!isLocalDatabaseUrl(url!)) {
      throw new Error("refusing to run DDL against a non-local DATABASE_URL");
    }
    const client = await pool.connect();
    try {
      await client.query("begin");
      await body(client);
    } finally {
      await client.query("rollback").catch(() => {});
      client.release();
    }
  }

  async function reportFrom(c: PoolClient) {
    const rows = await c.query(ACTUAL_SCHEMA_SQL);
    return compareSchema(declaredTables(), readActualSchema(rows.rows));
  }

  it("is green on a fully migrated database", async () => {
    await inRollback(async (c) => {
      const report = await reportFrom(c);
      expect(report.schemaUsable).toBe(true);
      /* Forty-three since `feedback_shipped_emails`, 2026-10-02 (plan 261002f).
         Forty-two since `glossary_hidden_entries`, 2026-10-02 (plan 261002c).
         Forty-one since `billing_voucher_emails`, 2026-10-01 (plan 261001p).
         Thirty-nine since the three `bibliographic_*` tables, 2026-10-01 (plan
         261001a); thirty-six since `reader_arrivals` arrived, 2026-09-30 (thirty-five since
         `citation_investigations` the same day, thirty-four
         since `upload_source_guesses`, 2026-09-29, thirty-three
         since `shelf_topic_scores` the same day, thirty-two since
         `revision_phrase_runs`, 2026-09-28). A number here is
         a second copy of the list above and it is deliberate: it is what makes a
         table that reaches the *schema* and not the *database* say so, which is
         the whole of the drift guard. */
      /* Forty-five since `shelf_topic_sets`, 2026-10-03 (plan 261003f); forty-seven
         since `citation_index_lookups` and `citation_index_citers`, 2026-10-04
         (plan 261004h); forty-eight since `quiz_attempts`, 2026-10-05 (plan
         261005b); forty-nine since `article_share_link_events` the same day
         (plan 261005e); fifty since `feedback_question_answers`, 2026-10-07
         (plan 261007d); fifty-one since `feedback_question_deferrals`, 2026-10-08
         (plan 261008i); fifty-two since `import_records` the same day (plan
         261008j); fifty-three since `referee_hidden_checks`, 2026-10-09 (plan
         261009a); fifty-four since `debate_claim_checks` the same day (plan
         261008i § 3; `sources_claim_checks` since plan 261009w); fifty-six since `author_gifts` and `author_lookups`,
         2026-10-09 (plan 261010c); fifty-seven since `stale_notice_dismissals`,
         2026-10-10 (plan 261010a); fifty-eight since
         `command_suggestion_dismissals` the same day (plan 261010u); fifty-nine
         since `feedback_addenda` the same day (plan 261010o); sixty since
         `related_work_searches`, 2026-10-11 (plan 261011ac); sixty-one since
         `chat_mentions`, 2026-10-12 (plan 261012d); sixty-two since
         `citation_web_notes`, 2026-10-19 (plan 261018o stage 2); sixty-three
         since `article_open_times`, 2026-10-20 (plan 261020y); sixty-five
         since `private_link_openers` and `private_link_signed_out_opens`,
         2026-10-21 (plan 261021d); sixty-six since `view_as_sessions`,
         2026-10-21 (plan 261019n); sixty-seven since `feedback_questions`
         the same day (plan 261021h); sixty-eight since
         `author_gift_guidance`, 2026-10-24 (plan 261024f); sixty-nine since
         `author_lookup_candidates`, the same day (plan 261024j); seventy
         since `article_revision_parts`, the same day (plan 261024p);
         seventy-one since `read_so_far_words`, 2026-10-25 (plan 261025l); seventy-two
         since `skim_briefs`, 2026-10-27 (plan 261027d); seventy-three since
         `reading_place`, 2026-10-29 (plan 261029f); seventy-two again when
         `citation_investigations` was dropped, 2026-12-28 (plan 261228a). */
      expect(report.declaredTables).toBe(72);
      expect(driftWarnings(report)).toEqual([]);
    });
  });

  it("goes RED when a column is dropped, and names it", async () => {
    await inRollback(async (c) => {
      await c.query('alter table spideryarn.jobs drop column "profile"');
      const report = await reportFrom(c);
      expect(report.missingOrInaccessible).toContain("jobs.profile");
      expect(driftWarnings(report).join(" ")).toContain("jobs.profile");
    });
  });

  it("goes RED when a required column is added that the code does not know about", async () => {
    await inRollback(async (c) => {
      /* Added WITH a default and then stripped of it, rather than added bare.
         A bare `not null` add fails outright once the table has any rows — as
         this one did the moment a job existed locally, which made the first
         version of this test pass for the incidental reason that the table
         happened to be empty. This reaches the shape being tested (`not null`,
         no default) whatever the table contains, and touches no rows. */
      await c.query("alter table spideryarn.jobs add column tenant_id text not null default 'x'");
      await c.query("alter table spideryarn.jobs alter column tenant_id drop default");
      const report = await reportFrom(c);
      expect(report.requiredButUndeclared).toContain("jobs.tenant_id");
    });
  });

  it("does not accept a VIEW standing where a table should be", async () => {
    await inRollback(async (c) => {
      /* The shape is right, the relation is wrong. `information_schema.columns`
         lists view columns too, so without the BASE TABLE join this passes. */
      await c.query("alter table spideryarn.jobs rename to jobs_real");
      await c.query("create view spideryarn.jobs as select * from spideryarn.jobs_real");
      const report = await reportFrom(c);
      /* EVERY declared jobs column, not merely one. "at least one is missing"
         would also pass if the BASE TABLE join excluded a single column for an
         unrelated reason — which is the assertion passing for the wrong reason.
         GPT Sol's second review, finding 4. */
      const expected = declaredTables()
        .find((d) => d.table === "jobs")!
        .columns.map((col) => `jobs.${col.name}`)
        .sort();
      expect(report.missingOrInaccessible).toEqual(expected);
    });
  });

  it("goes RED when a default the code relies on is dropped", async () => {
    await inRollback(async (c) => {
      /* jobs.cancelling is `.notNull().default(false)` and tryEnqueue omits it.
         The column survives this statement; only the default goes. */
      await c.query("alter table spideryarn.jobs alter column cancelling drop default");
      const report = await reportFrom(c);
      expect(report.missingOrInaccessible).toEqual([]);
      expect(report.defaultLost).toContain("jobs.cancelling");
    });
  });

  it("recovers cleanly — the rollback really did put the column back", async () => {
    await inRollback(async (c) => {
      const report = await reportFrom(c);
      expect(driftWarnings(report)).toEqual([]);
    });
  });
});
