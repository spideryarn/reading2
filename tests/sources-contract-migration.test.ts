/**
 * **The migration that finishes the Sources rename, replayed against
 * history**: drizzle/20261227093244_sources_contract.sql, plan
 * docs/plans/261227b-finish-the-sources-rename-drop-the-old-columns.md.
 *
 * It is irreversible, and the private test database has already run it with no
 * rows there: the one state that cannot show an ordering mistake. So each test
 * first puts the schema back as it was the day before, from the earlier
 * migrations' own SQL rather than retyped, seeds what a database could hold,
 * and runs the file statement by statement as the migrator would, inside a
 * transaction that is always rolled back (tests/learn-kind-migration.test.ts is
 * the pattern).
 */
import { readFileSync, readdirSync } from "node:fs";

import type { PoolClient } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { loadEnvLocal } from "../src/env.js";
import { currentOwnerId } from "../src/owner.js";
import { beforeThreadExpand, THREAD_EXPAND_FILE } from "./helpers/before-thread-contract.js";
import { pgReady } from "./helpers/pg-ready.js";

loadEnvLocal();

const { pool } = await pgReady({
  suite: "tests/sources-contract-migration.test.ts",
  tables: ["spideryarn.sources_claim_checks", "spideryarn.revision_step_runs"],
  keepPool: true,
  max: 2,
});

afterAll(async () => {
  await pool.end();
});

const DRIZZLE = new URL("../drizzle/", import.meta.url);
const CONTRACT_FILE = "20261227093244_sources_contract.sql";

/** A migration's statements, split exactly where the migrator splits, leading comments stripped. */
function statementsOf(file: string): string[] {
  return readFileSync(new URL(file, DRIZZLE), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.replace(/^(?:\s*--.*\n)*/, "").trim())
    .filter((s) => s !== "");
}

const CONTRACT = statementsOf(CONTRACT_FILE);
const BIBLIOGRAPHY_EXPAND = statementsOf("20261010030345_bibliography_expand.sql");
const RECEPTION_EXPAND = statementsOf("20261010063350_reception_expand.sql");

/** The one statement in `statements` that starts with `prefix`. */
function the(statements: string[], prefix: string): string {
  const found = statements.filter((s) => s.startsWith(prefix));
  if (found.length !== 1) throw new Error(`expected one statement starting ${prefix}, found ${found.length}`);
  return found[0]!;
}

/** A constraint's definition as the last migration before the contract added it. */
function lastAdd(table: string, name: string): string {
  const before = readdirSync(DRIZZLE)
    .filter((f) => f.endsWith(".sql") && f < CONTRACT_FILE)
    .sort();
  let found: string | undefined;
  for (const file of before) {
    for (const s of statementsOf(file)) {
      if (s.startsWith(`ALTER TABLE "spideryarn"."${table}" ADD CONSTRAINT "${name}"`)) found = s;
    }
  }
  if (!found) throw new Error(`no migration before the contract adds ${name}`);
  return found;
}

/** The constraints this migration narrows or drops, as they stood the day before it. */
const WIDE_CHECKS: readonly (readonly [table: string, name: string, now: string])[] = [
  ["revision_step_runs", "revision_step_runs_step", "revision_step_runs_step"],
  ["chat_threads", "chat_threads_origin_mode", "chat_threads_origin_mode"],
  ["chat_threads", "chat_threads_origin_item", "chat_threads_origin_item"],
  ["chat_threads", "chat_threads_origin_debate", ""],
  ["chat_threads", "chat_threads_origin_lens_debate_only", "chat_threads_origin_lens_reception_only"],
  ["rate_limit_events", "rate_limit_events_bucket", "rate_limit_events_bucket"],
  ["stale_notice_dismissals", "stale_notice_dismissals_mode", "stale_notice_dismissals_mode"],
];

/** The claim-check table's names, new → old, as the expand left them. */
const CLAIM_CHECK_NAMES = [
  "article_id_id_pk",
  "article_id_articles_id_fk",
  "owner_fk",
  "id_format",
  "status",
  "attempt_while_pending",
  "results_only_done",
] as const;

/** Put the schema back to the expand state, inside `c`'s transaction. */
async function expandState(c: PoolClient): Promise<void> {
  /* First undo the later rename that reuses these trigger names (plan 261227e). */
  await beforeThreadExpand(c);
  /* The three old columns, equal to their new twins as the expand left every
     row — the suites before this one wrote only the new columns. */
  await c.query(`alter table "spideryarn"."article_revisions"
    add column "citations" jsonb, add column "debate" jsonb, add column "debate_claims" jsonb`);
  await c.query(`update "spideryarn"."article_revisions"
    set "citations" = "bibliography", "debate" = "reception", "debate_claims" = "sources_claims"`);
  /* The functions and triggers, as the expand files define them (Stage 3's
     recreated the column trigger and the pair list; Stage 2's step-run mirror
     stands). */
  for (const prefix of [
    'CREATE OR REPLACE FUNCTION "spideryarn"."article_revisions_mirror_renamed"',
    'DROP TRIGGER IF EXISTS "article_revisions_mirror_renamed"',
    'CREATE TRIGGER "article_revisions_mirror_renamed"',
    'CREATE OR REPLACE FUNCTION "spideryarn"."step_name_partner"',
  ]) {
    await c.query(the(RECEPTION_EXPAND, prefix));
  }
  for (const prefix of [
    'CREATE OR REPLACE FUNCTION "spideryarn"."revision_step_runs_mirror_renamed"',
    'DROP TRIGGER IF EXISTS "revision_step_runs_mirror_renamed"',
    'CREATE TRIGGER "revision_step_runs_mirror_renamed"',
  ]) {
    await c.query(the(BIBLIOGRAPHY_EXPAND, prefix));
  }
  for (const [table, name, now] of WIDE_CHECKS) {
    if (now) await c.query(`alter table "spideryarn"."${table}" drop constraint "${now}"`);
    await c.query(lastAdd(table, name));
  }
  for (const suffix of CLAIM_CHECK_NAMES) {
    await c.query(`alter table "spideryarn"."sources_claim_checks"
      rename constraint "sources_claim_checks_${suffix}" to "debate_claim_checks_${suffix}"`);
  }
  await c.query(`alter index "spideryarn"."sources_claim_checks_one_pending" rename to "debate_claim_checks_one_pending"`);
  await c.query(the(RECEPTION_EXPAND, 'CREATE VIEW "spideryarn"."debate_claim_checks"'));
}

/** Run `body` with the schema in the expand state, and always roll back. */
async function inRolledBack(body: (c: PoolClient) => Promise<void>): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await expandState(c);
    await body(c);
  } finally {
    await c.query("rollback");
    c.release();
  }
}

async function contract(c: PoolClient): Promise<void> {
  for (const statement of CONTRACT) await c.query(statement);
}

const A = "a0000000-0000-4000-8000-00000c047ac1";
const B = "b0000000-0000-4000-8000-00000c047ac1";
const RA = "a1000000-0000-4000-8000-00000c047ac1";
const RB = "b1000000-0000-4000-8000-00000c047ac1";
const BLOCK = "spya-bkcc04";
const T0 = "2026-10-09T10:00:00.000Z";
const T1 = "2026-10-10T10:00:00.000Z";

const BIB = { version: "citations/6", citations: [], capped: false };
const REC = { version: "debate/7", searchedAt: T0 };
const CLAIMS = { version: "debate-claims/1", claims: [] };

/** What production could hold the day before the contract, every case once. */
async function seed(c: PoolClient): Promise<void> {
  const owner = currentOwnerId();
  for (const [id, slug] of [
    [A, "sources-contract-a"],
    [B, "sources-contract-b"],
  ] as const) {
    await c.query("insert into spideryarn.articles (id, owner_id, slug) values ($1, $2, $3)", [id, owner, slug]);
    await c.query("insert into spideryarn.block_identities (article_id, block_id) values ($1, $2)", [id, BLOCK]);
  }
  /* RA written by the old code (old columns), RB by the new (new columns);
     the trigger fills the other side of each. */
  await c.query(
    `insert into spideryarn.article_revisions (id, article_id, status, citations, debate, debate_claims)
     values ($1, $2, 'draft', $3, $4, $5)`,
    [RA, A, BIB, REC, CLAIMS],
  );
  await c.query(
    `insert into spideryarn.article_revisions (id, article_id, status, bibliography, reception, sources_claims)
     values ($1, $2, 'draft', $3, $4, $5)`,
    [RB, B, BIB, REC, CLAIMS],
  );
  /* Step runs under both spellings, written from either side; the mirror
     makes the twin. */
  const run = (revision: string, step: string, status: string) =>
    c.query(
      `insert into spideryarn.revision_step_runs (revision_id, step_name, input_hash, implementation_version, status, started_at)
       values ($1, $2, 'h', 'v1', $3, $4)`,
      [revision, step, status, T0],
    );
  await run(RA, "citations", "done");
  await run(RA, "debate", "running");
  await run(RA, "debate-claims", "done");
  await run(RB, "bibliography", "done");
  await run(RB, "quotes", "done");
  /* Chat origins: a cited work, a lens and a claim, each in the old word. */
  const thread = (id: string, mode: string, item: string | null, block: string | null, quote: string | null, lens: string | null) =>
    c.query(
      `insert into spideryarn.chat_threads (article_id, id, owner_id, title, kind, origin_mode, origin_item_id, origin_block_id, origin_quote, origin_lens)
       values ($1, $2, $3, 't', 'chat', $4, $5, $6, $7, $8)`,
      [A, id, owner, mode, item, block, quote, lens],
    );
  await thread("spya-thaa04", "citations", "spya-wkaa04", null, "A Work", null);
  await thread("spya-thbb04", "debate", null, null, null, "its critics");
  await thread("spya-thcc04", "debate", null, BLOCK, "the words", null);
  await thread("spya-thdd04", "glossary", "spya-gtaa04", null, "a term", null);
  /* The old rate bucket. */
  await c.query(`insert into spideryarn.rate_limit_events (owner_id, bucket, started_at) values ($1, 'debate-check', $2)`, [owner, T1]);
  /* A stale notice in today's word, and Referee's `claims`, which is another
     rename's and must survive. */
  for (const mode of ["bibliography", "claims"]) {
    await c.query(
      `insert into spideryarn.stale_notice_dismissals (article_id, mode, dismissed_for) values ($1, $2, array['x'])`,
      [A, mode],
    );
  }
  /* Actual reader history under the renamed table, not just its empty schema. */
  for (const [article, id, status, attempt] of [
    [A, "spya-ckaa04", "pending", "attempt"],
    [B, "spya-ckbb04", "done", null],
  ]) {
    await c.query(
      `insert into spideryarn.sources_claim_checks
        (article_id, id, owner_id, status, attempt_id, list_source_hash, prompt_version, targets, created_at)
       values ($1, $2, $3, $4, $5, 'list-hash', 'debate-check/1', '[]', $6)`,
      [article, id, owner, status, attempt, T0],
    );
  }
  await c.query(`update spideryarn.sources_claim_checks
    set targets = $1, results = $2, model = 'saved-model', web_searches = 2, finished_at = $3
    where article_id = $4 and id = 'spya-ckbb04'`, [
    JSON.stringify([{ kind: "own", claimId: "spya-claa04", text: "A saved claim" }]),
    JSON.stringify([{ claimId: "spya-claa04", outcome: "answered", rows: [] }]),
    T1, B,
  ]);
}

/** All kept fields and row identities, with only the intended names normalised. */
async function keptHistory(c: PoolClient): Promise<unknown[]> {
  const queries = [
    `select to_jsonb(r) - array['citations', 'debate', 'debate_claims'] as row
       from spideryarn.article_revisions r where article_id in ($1, $2) order by id`,
    `select to_jsonb(r) as row from spideryarn.revision_step_runs r
       where revision_id in (select id from spideryarn.article_revisions where article_id in ($1, $2))
         and step_name not in ('citations', 'debate', 'debate-claims') order by revision_id, step_name`,
    `select to_jsonb(t) || jsonb_build_object('origin_mode', case
         when origin_mode = 'citations' then 'bibliography'
         when origin_mode = 'debate' then case when origin_lens is not null then 'reception' else 'sources-claims' end
         else origin_mode end) as row
       from spideryarn.chat_threads t where article_id in ($1, $2) order by article_id, id`,
    `select to_jsonb(c) as row from spideryarn.sources_claim_checks c
       where article_id in ($1, $2) order by article_id, id`,
    `select to_jsonb(n) as row from spideryarn.stale_notice_dismissals n
       where article_id in ($1, $2) order by article_id, mode`,
  ];
  const rows: unknown[] = [];
  for (const query of queries) rows.push((await c.query(query, [A, B])).rows);
  rows.push((await c.query(
    `select to_jsonb(e) || jsonb_build_object('bucket', case
         when bucket = 'debate-check' then 'sources-claim-check' else bucket end) as row
       from spideryarn.rate_limit_events e where started_at = $1 order by id`,
    [T1],
  )).rows);
  return rows;
}

describe("the Sources contract, replayed against history", () => {
  /* Production had neither on 2026-12-27, so one deploy runs both, and drizzle
     puts every pending migration in one transaction. */
  it("lets the Thread expand (plan 261227e) run after it in the same transaction", async () => {
    await inRolledBack(async (c) => {
      await seed(c);
      await c.query("update spideryarn.article_revisions set tweets = $2 where id = $1", [RA, { tweets: [] }]);
      await c.query(
        `insert into spideryarn.revision_step_runs (revision_id, step_name, input_hash, implementation_version, status, started_at)
         values ($1, 'tweets', 'h', 'v1', 'done', $2)`,
        [RA, T0],
      );
      await contract(c);
      for (const statement of statementsOf(THREAD_EXPAND_FILE)) await c.query(statement);
      const { rows } = await c.query("select thread from spideryarn.article_revisions where id = $1", [RA]);
      expect(rows).toEqual([{ thread: { posts: [] } }]);
      const runs = await c.query("select step_name from spideryarn.revision_step_runs where revision_id = $1 order by 1", [RA]);
      expect(runs.rows.map((r) => r.step_name)).toEqual(["bibliography", "reception", "sources-claims", "thread", "tweets"]);
    });
  });

  it("drops the columns, the mirrors and the view, and rewrites every old spelling", async () => {
    await inRolledBack(async (c) => {
      await seed(c);
      /* The controls: the seed and the mirrors did put both spellings there. */
      const twins = await c.query(
        `select step_name from spideryarn.revision_step_runs where revision_id in ($1, $2) order by 1`,
        [RA, RB],
      );
      expect(twins.rows.map((r) => r.step_name)).toEqual([
        "bibliography", "bibliography", "citations", "citations", "debate", "debate-claims", "quotes", "reception", "sources-claims",
      ]);

      const before = await keptHistory(c);
      await contract(c);
      expect(await keptHistory(c)).toEqual(before);

      const columns = await c.query(
        `select column_name from information_schema.columns
          where table_schema = 'spideryarn' and table_name = 'article_revisions'
            and column_name in ('citations', 'debate', 'debate_claims', 'bibliography', 'reception', 'sources_claims')
          order by 1`,
      );
      expect(columns.rows.map((r) => r.column_name)).toEqual(["bibliography", "reception", "sources_claims"]);
      const revisions = await c.query(
        `select id, bibliography, reception, sources_claims from spideryarn.article_revisions where id in ($1, $2) order by id`,
        [RA, RB],
      );
      for (const row of revisions.rows) {
        expect(row).toMatchObject({ bibliography: BIB, reception: REC, sources_claims: CLAIMS });
      }

      /* Only the new-named runs are left, with what they held. */
      const runs = await c.query(
        `select revision_id, step_name, status from spideryarn.revision_step_runs where revision_id in ($1, $2) order by 1, 2`,
        [RA, RB],
      );
      expect(runs.rows).toEqual([
        { revision_id: RA, step_name: "bibliography", status: "done" },
        { revision_id: RA, step_name: "reception", status: "running" },
        { revision_id: RA, step_name: "sources-claims", status: "done" },
        { revision_id: RB, step_name: "bibliography", status: "done" },
        { revision_id: RB, step_name: "quotes", status: "done" },
      ]);
      /* A delete of a renamed step must work without the old mirror function. */
      await c.query(`delete from spideryarn.revision_step_runs where revision_id = $1 and step_name = 'bibliography'`, [RB]);
      expect((await c.query(`select step_name from spideryarn.revision_step_runs where revision_id = $1`, [RB])).rows).toEqual([{ step_name: "quotes" }]);
      const mirrors = await c.query(`select tgname from pg_trigger
        where tgrelid in ('spideryarn.article_revisions'::regclass, 'spideryarn.revision_step_runs'::regclass)
          and tgname in ('article_revisions_mirror_renamed', 'revision_step_runs_mirror_renamed')`);
      expect(mirrors.rows).toEqual([]);

      const threads = await c.query(
        `select id, origin_mode, origin_item_id, origin_block_id, origin_lens from spideryarn.chat_threads where article_id = $1 order by id`,
        [A],
      );
      expect(threads.rows.map((r) => [r.id, r.origin_mode])).toEqual([
        ["spya-thaa04", "bibliography"],
        ["spya-thbb04", "reception"],
        ["spya-thcc04", "sources-claims"],
        ["spya-thdd04", "glossary"],
      ]);

      const buckets = await c.query(`select bucket from spideryarn.rate_limit_events where started_at = $1`, [T1]);
      expect(buckets.rows.map((r) => r.bucket)).toContain("sources-claim-check");
      expect(buckets.rows.map((r) => r.bucket)).not.toContain("debate-check");

      const notices = await c.query(
        `select mode from spideryarn.stale_notice_dismissals where article_id = $1 order by 1`,
        [A],
      );
      expect(notices.rows.map((n) => n.mode)).toEqual(["bibliography", "claims"]);

      const names = await c.query(
        `select conname as name from pg_constraint where conrelid = 'spideryarn.sources_claim_checks'::regclass
         union all select indexname from pg_indexes where schemaname = 'spideryarn' and tablename = 'sources_claim_checks'
         order by 1`,
      );
      expect(names.rows.map((r) => r.name).every((n: string) => n.startsWith("sources_claim_checks_"))).toBe(true);
      expect(names.rows.map((r) => r.name)).toContain("sources_claim_checks_one_pending");
      expect(names.rows.map((r) => r.name)).toContain("sources_claim_checks_owner_fk");
      const view = await c.query(`select to_regclass('spideryarn.debate_claim_checks') as v`);
      expect(view.rows[0].v).toBeNull();
    });
  });

  it("leaves CHECKs that refuse every old spelling", async () => {
    const refused = [
      ...["citations", "debate", "debate-claims"].map((step) =>
        `update spideryarn.revision_step_runs set step_name = '${step}' where revision_id = '${RB}' and step_name = 'bibliography'`),
      `update spideryarn.chat_threads set origin_mode = 'debate' where id = 'spya-thbb04'`,
      `update spideryarn.chat_threads set origin_mode = 'citations' where id = 'spya-thaa04'`,
      `update spideryarn.rate_limit_events set bucket = 'debate-check' where bucket = 'sources-claim-check'`,
      ...["citations", "debate", "debate-claims"].map((mode) =>
        `update spideryarn.stale_notice_dismissals set mode = '${mode}' where mode = 'bibliography'`),
    ];
    for (const statement of refused) {
      await inRolledBack(async (c) => {
        await seed(c);
        await contract(c);
        await expect(c.query(statement), statement).rejects.toMatchObject({ code: "23514" });
      });
    }
  });

  it("keeps equal SQL NULLs and current runs without an old twin", async () => {
    await inRolledBack(async (c) => {
      await seed(c);
      await c.query(`update spideryarn.article_revisions
        set bibliography = null, reception = null, sources_claims = null where id = $1`, [RB]);
      await c.query("alter table spideryarn.revision_step_runs disable trigger revision_step_runs_mirror_renamed");
      await c.query(`delete from spideryarn.revision_step_runs where revision_id = $1 and step_name = 'citations'`, [RB]);
      await c.query("alter table spideryarn.revision_step_runs enable trigger revision_step_runs_mirror_renamed");
      const before = await keptHistory(c);
      await contract(c);
      expect(await keptHistory(c)).toEqual(before);
    });
  });

  describe("refuses, and changes nothing, where history is not what the expand guarantees", () => {
    /** Seed, break one guarantee with the mirror off, and expect the contract to raise `message`. */
    async function refusal(breakIt: (c: PoolClient) => Promise<unknown>, message: RegExp): Promise<void> {
      await inRolledBack(async (c) => {
        await seed(c);
        await c.query("alter table spideryarn.article_revisions disable trigger article_revisions_mirror_renamed");
        await c.query("alter table spideryarn.revision_step_runs disable trigger revision_step_runs_mirror_renamed");
        await breakIt(c);
        await c.query("alter table spideryarn.article_revisions enable trigger article_revisions_mirror_renamed");
        await c.query("alter table spideryarn.revision_step_runs enable trigger revision_step_runs_mirror_renamed");
        const before = await keptHistory(c);
        await c.query("savepoint before_contract");
        await expect(contract(c)).rejects.toThrow(message);
        await c.query("rollback to savepoint before_contract");
        /* Nothing moved: the old column, the old runs and the view are all still there. */
        const still = await c.query(
          `select (select count(*)::int from spideryarn.revision_step_runs where step_name = 'citations') as runs,
                  to_regclass('spideryarn.debate_claim_checks') is not null as view,
                  (select count(*)::int from information_schema.columns
                    where table_schema = 'spideryarn' and table_name = 'article_revisions' and column_name = 'citations') as col`,
        );
        expect(still.rows[0]).toMatchObject({ view: true, col: 1 });
        expect(still.rows[0].runs).toBeGreaterThanOrEqual(1);
        expect(await keptHistory(c)).toEqual(before);
      });
    }

    it.each([
      ["citations", /1 revision\(s\) have citations <> bibliography, 0 debate <> reception, 0 debate_claims/],
      ["debate", /0 revision\(s\) have citations <> bibliography, 1 debate <> reception, 0 debate_claims/],
      ["debate_claims", /0 revision\(s\) have citations <> bibliography, 0 debate <> reception, 1 debate_claims/],
    ])("a revision whose `%s` differs from its new name", async (column, message) => {
      await refusal(
        (c) => c.query(`update spideryarn.article_revisions set "${column}" = '{"version":"other"}' where id = $1`, [RA]),
        message,
      );
    });

    it.each(["citations", "debate", "debate_claims"])("a revision with only `%s`, and nothing under its new name", async (column) => {
      const current = { citations: "bibliography", debate: "reception", debate_claims: "sources_claims" }[column];
      await refusal(
        (c) => c.query(`update spideryarn.article_revisions set "${current}" = null where id = $1`, [RA]),
        /refusing to drop the old columns/,
      );
    });

    it.each(["citations", "debate", "debate_claims"])("a revision with `%s` NULL and a non-NULL new value", async (column) => {
      await refusal(
        (c) => c.query(`update spideryarn.article_revisions set "${column}" = null where id = $1`, [RA]),
        /refusing to drop the old columns/,
      );
    });

    it("a stale notice in an old word, which the narrowed CHECK refuses", async () => {
      await refusal(
        (c) => c.query(`insert into spideryarn.stale_notice_dismissals (article_id, mode, dismissed_for) values ($1, 'debate', array['x'])`, [B]),
        /stale_notice_dismissals_mode/,
      );
    });

    it("an old step run with no new-named twin", async () => {
      await refusal(
        (c) => c.query(`delete from spideryarn.revision_step_runs where revision_id = $1 and step_name = 'reception'`, [RA]),
        /1 have no new-named twin and 0 differ/,
      );
    });

    it("an old step run that differs from its twin", async () => {
      await refusal(
        (c) => c.query(`update spideryarn.revision_step_runs set status = 'error' where revision_id = $1 and step_name = 'debate'`, [RA]),
        /0 have no new-named twin and 1 differ/,
      );
    });

    it.each(["prompt_version", "model", "started_at", "finished_at", "attempt_id"])("step-run twins that differ only in nullable `%s`", async (column) => {
      const value = column.endsWith("_at") ? T1 : column === "attempt_id" ? RA : "different";
      await refusal(
        (c) => c.query(`update spideryarn.revision_step_runs set "${column}" = $1 where revision_id = $2 and step_name = 'debate'`,
          [column === "started_at" ? null : value, RA]),
        /0 have no new-named twin and 1 differ/,
      );
    });
  });

  describe("takes its locks all at once, without waiting for one while holding another", () => {
    /** The lock statement alone, on a table another connection has written to and not committed. */
    async function whileInUse(tries: number, body: (lock: string, blocker: PoolClient, c: PoolClient, pid: number) => Promise<void>) {
      const lock = CONTRACT[0] ?? "";
      expect(lock).toContain("NOWAIT");
      expect(lock).toContain("IN 1..50 LOOP");
      const blocker = await pool.connect();
      const c = await pool.connect();
      try {
        await blocker.query("begin");
        await blocker.query(`lock table spideryarn.stale_notice_dismissals in row exclusive mode`);
        await c.query("begin");
        /* The lock names the view too, which this database has already dropped. */
        await c.query(the(RECEPTION_EXPAND, 'CREATE VIEW "spideryarn"."debate_claim_checks"'));
        const { rows } = await c.query("select pg_backend_pid() as pid");
        await body(lock.replace("IN 1..50 LOOP", `IN 1..${tries} LOOP`), blocker, c, rows[0].pid);
      } finally {
        await c.query("rollback");
        await blocker.query("rollback");
        c.release();
        blocker.release();
      }
    }

    it("gives up, naming why, when a table stays in use, and has kept no lock meanwhile", async () => {
      await whileInUse(5, async (lock, blocker, c, pid) => {
        const tried = expect(c.query(lock)).rejects.toMatchObject({ code: "55P03", message: expect.stringContaining("stayed in use") });
        /* Observe a failed attempt before probing. Without this, the blocker
           can acquire its second lock before the migration has even started. */
        await expect.poll(async () => {
          await blocker.query("select pg_stat_clear_snapshot()");
          return (await blocker.query(`select wait_event = 'PgSleep' and not exists (
            select 1 from pg_locks where pid = $1
              and relation = 'spideryarn.article_revisions'::regclass and granted
          ) as released from pg_stat_activity where pid = $1`, [pid])).rows[0]?.released;
        }, { timeout: 900, interval: 10 }).toBe(true);
        /* Between tries it holds nothing, so a reader's write to another of the
           tables goes through rather than waiting. */
        await blocker.query(`set local lock_timeout = '900ms'`);
        await blocker.query(`lock table spideryarn.article_revisions in row exclusive mode`);
        await tried;
      });
    });

    it("goes ahead once the table is free", async () => {
      await whileInUse(50, async (lock, blocker, c) => {
        const locked = c.query(lock);
        await new Promise((resolve) => setTimeout(resolve, 300));
        await blocker.query("rollback");
        await locked;
        const { rows } = await c.query(
          `select count(*)::int as n from pg_locks where pid = pg_backend_pid() and mode = 'AccessExclusiveLock' and relation = 'spideryarn.article_revisions'::regclass`,
        );
        expect(rows[0].n).toBe(1);
      });
    });
  });
});
