/**
 * **The migration that drops the old `tweets` copy of each thread and
 * Bibliography's old Dig deeper table, replayed against history**: plan
 * docs/plans/261228a-drop-the-old-thread-column-and-the-old-dig-deeper-table.md.
 *
 * It is irreversible, and the private test database has already run it with no
 * rows there: the one state that cannot show an ordering mistake. So each test
 * puts the schema back a day, seeds what a database could hold, runs the file
 * statement by statement as the migrator would, and always rolls back
 * (tests/sources-contract-migration.test.ts is the pattern).
 */
import type { PoolClient } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { loadEnvLocal } from "../src/env.js";
import { currentOwnerId } from "../src/owner.js";
import { beforeThreadContract, statementsOf, THREAD_CONTRACT_FILE } from "./helpers/before-thread-contract.js";
import { pgReady } from "./helpers/pg-ready.js";
import { seedAuthUser } from "./helpers/seed-auth-user.js";

loadEnvLocal();

const { pool } = await pgReady({
  suite: "tests/thread-contract-migration.test.ts",
  columns: [{ table: "spideryarn.article_revisions", column: "thread" }],
  keepPool: true,
  max: 2,
});

afterAll(async () => {
  await pool.end();
});

const CONTRACT = statementsOf(THREAD_CONTRACT_FILE);

const A = "a0000000-0000-4000-8000-0000007bc047";
const B = "b0000000-0000-4000-8000-0000007bc047";
const R1 = "a1000000-0000-4000-8000-0000007bc047";
const R2 = "a2000000-0000-4000-8000-0000007bc047";
const R3 = "b1000000-0000-4000-8000-0000007bc047";
const ATTEMPT = "0a000000-0000-4000-8000-0000007bc047";
const OTHER_OWNER = "0b000000-0000-4000-8000-0000007bc047";
const T0 = "2026-12-27T10:00:00.000Z";
const T1 = "2026-12-27T11:00:00.000Z";

const POSTS = [{ text: "one", chars: 3, blocks: ["spya-aaaaaa"] }, { text: "two", chars: 3 }];
const THREAD = { version: "tweets/8", sourceHash: "s", limit: 280, posts: POSTS };
const OLD_THREAD = { version: "tweets/8", sourceHash: "s", limit: 280, tweets: POSTS };

/** What production could hold the day before, every kept and dropped kind once. */
async function seed(c: PoolClient): Promise<void> {
  const owner = currentOwnerId();
  for (const [id, slug] of [[A, "thread-contract-a"], [B, "thread-contract-b"]]) {
    await c.query("insert into spideryarn.articles (id, owner_id, slug) values ($1, $2, $3)", [id, owner, slug]);
  }
  /* R1 written under the old name, R3 under the new, R2 with no thread. */
  await c.query("insert into spideryarn.article_revisions (id, article_id, status, tweets) values ($1, $2, 'draft', $3)", [R1, A, OLD_THREAD]);
  await c.query("insert into spideryarn.article_revisions (id, article_id, status) values ($1, $2, 'draft')", [R2, A]);
  await c.query("insert into spideryarn.article_revisions (id, article_id, status, thread) values ($1, $2, 'draft', $3)", [R3, B, THREAD]);
  for (const [revision, step, status] of [[R1, "tweets", "done"], [R1, "quotes", "done"], [R3, "thread", "running"]]) {
    await c.query(
      `insert into spideryarn.revision_step_runs
         (revision_id, step_name, input_hash, prompt_version, model, implementation_version, status, started_at, attempt_id)
       values ($1, $2, 'h', 'tweets/8', 'm', 'v1', $3, $4, $5)`,
      [revision, step, status, T0, ATTEMPT],
    );
  }
  for (const bucket of ["citation-investigate", "citation-find", "dig-deeper"]) {
    await c.query("insert into spideryarn.rate_limit_events (owner_id, bucket, started_at) values ($1, $2, $3)", [owner, bucket, T0]);
  }
  await dismiss(c, B, "claims", T0, "x");
  /* Another feature's Dig deeper, and the finds, which stay. */
  await c.query(
    `insert into spideryarn.glossary_lookups (article_id, entry_id, owner_id, answer, searches, model, at, added_name)
     values ($1, 'spya-gkaa04', $2, 'an answer', 0, 'm', $3, 'my term')`,
    [A, owner, T0],
  );
  await c.query(
    `insert into spideryarn.citation_finds (article_id, entry_id, owner_id, url, host, model, found_at)
     values ($1, 'spya-gkaa04', $2, 'https://example.com/paper', 'example.com', 'm', $3)`,
    [A, owner, T0],
  );
}

const dismiss = (c: PoolClient, article: string, mode: string, at: string, identity: string) =>
  c.query(
    "insert into spideryarn.stale_notice_dismissals (article_id, mode, dismissed_for, created_at, dismissed_at) values ($1, $2, $3, $4, $4)",
    [article, mode, [identity], at],
  );

async function answer(c: PoolClient, row: { article: string; entry: string; at: string; text: string }): Promise<void> {
  await c.query("insert into spideryarn.articles (id, owner_id, slug) values ($1, $2, $3) on conflict (id) do nothing", [
    row.article, currentOwnerId(), `thread-contract-${row.article}`,
  ]);
  await c.query(
    `insert into spideryarn.citation_investigations
       (article_id, entry_id, owner_id, answer, extracts_read, longest_extract_words, searches_from, model, context_hash, prompt_version, at)
     values ($1, $2, $3, $4, 1, 10, 'title', 'm', 'h', 'v1', $5)`,
    [row.article, row.entry, currentOwnerId(), row.text, row.at],
  );
}

/** Seeded history the day before the contract; `body` decides what runs. Always rolled back. */
async function dayBefore(body: (c: PoolClient) => Promise<void>): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local time zone 'UTC'");
    await beforeThreadContract(c);
    await seed(c);
    await body(c);
  } finally {
    await c.query("rollback");
    c.release();
  }
}

async function contract(c: PoolClient, statements = CONTRACT): Promise<void> {
  for (const statement of statements) await c.query(statement);
}

const asLocal = (c: PoolClient, value = "yes") => c.query("select set_config('spideryarn.local_database', $1, true)", [value]);

/** Every row this must not change, in every table it touches, whoever wrote it. */
async function kept(c: PoolClient): Promise<unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, query] of Object.entries({
    revisions: "select to_jsonb(r) - 'tweets' as row from spideryarn.article_revisions r order by id",
    runs: "select to_jsonb(r) as row from spideryarn.revision_step_runs r where step_name <> 'tweets' order by revision_id, step_name",
    notices: "select to_jsonb(n) as row from spideryarn.stale_notice_dismissals n where mode not in ('tweets', 'thread') order by article_id, mode",
    rates: "select to_jsonb(e) as row from spideryarn.rate_limit_events e where bucket <> 'citation-investigate' order by id",
    finds: "select to_jsonb(f) as row from spideryarn.citation_finds f order by article_id, entry_id",
    lookups: "select to_jsonb(l) as row from spideryarn.glossary_lookups l order by article_id, entry_id",
    articles: "select to_jsonb(a) as row from spideryarn.articles a order by id",
  })) {
    out[name] = (await c.query(query)).rows;
  }
  return out;
}

/** What this drops, so a refusal can be seen to have dropped none of it. */
async function dropped(c: PoolClient): Promise<unknown> {
  return (
    await c.query(`select
      (select jsonb_agg(jsonb_build_array(id, tweets) order by id) from spideryarn.article_revisions) as tweets,
      (select jsonb_agg(to_jsonb(r) order by revision_id) from spideryarn.revision_step_runs r where step_name = 'tweets') as runs,
      (select jsonb_agg(to_jsonb(n) order by article_id, mode) from spideryarn.stale_notice_dismissals n) as notices,
      (select count(*)::int from spideryarn.rate_limit_events where bucket = 'citation-investigate') as rates,
      (select jsonb_agg(to_jsonb(i) order by article_id, entry_id) from spideryarn.citation_investigations i) as answers`)
  ).rows[0];
}

const UNSAVED = /refusing to drop citation_investigations: 1 row\(s\)/;

const MIRROR_NAMES = [
  "article_revisions_mirror_renamed", "revision_step_runs_mirror_renamed", "step_name_partner", "thread_from_tweets", "tweets_from_thread",
];

describe("the mirror functions have only their intended dependent triggers", () => {
  it.each([
    ["another trigger", `create trigger another_mirror before insert on spideryarn.contract_dependency_probe
      for each row execute function spideryarn.article_revisions_mirror_renamed()`],
    ["a view", `create view spideryarn.contract_dependency_view as
      select 'spideryarn.article_revisions_mirror_renamed()'::regprocedure as mirror`],
    ["a column default", `alter table spideryarn.contract_dependency_probe add column mirror regprocedure
      default 'spideryarn.revision_step_runs_mirror_renamed()'::regprocedure`],
  ])("refuses %s that CASCADE would otherwise remove", async (_what, dependency) => {
    await dayBefore(async (c) => {
      await c.query("create table spideryarn.contract_dependency_probe (id integer)");
      await c.query(dependency);
      const before = [await kept(c), await dropped(c)];
      await c.query("savepoint before_contract");
      await expect(contract(c)).rejects.toThrow(/refusing to drop mirror functions: unexpected dependenc/);
      await c.query("rollback to savepoint before_contract");
      expect([await kept(c), await dropped(c)]).toEqual(before);
    });
  });
});

describe("the Thread contract, replayed against history", () => {
  it("drops every old copy and what kept them, and changes nothing else", async () => {
    await dayBefore(async (c) => {
      /* The controls: the mirrors did put both spellings there. */
      const twins = await c.query("select step_name from spideryarn.revision_step_runs where revision_id in ($1, $2) order by 1", [R1, R3]);
      expect(twins.rows.map((r) => r.step_name)).toEqual(["quotes", "thread", "thread", "tweets", "tweets"]);
      const before = await kept(c);

      await contract(c);

      expect(await kept(c)).toEqual(before);
      const threads = await c.query("select id, thread from spideryarn.article_revisions where id in ($1, $2, $3) order by id", [R1, R2, R3]);
      expect(threads.rows).toEqual([{ id: R1, thread: THREAD }, { id: R2, thread: null }, { id: R3, thread: THREAD }]);
      const runs = await c.query("select revision_id, step_name, status from spideryarn.revision_step_runs where revision_id in ($1, $2) order by 1, 2", [R1, R3]);
      expect(runs.rows).toEqual([
        { revision_id: R1, step_name: "quotes", status: "done" },
        { revision_id: R1, step_name: "thread", status: "done" },
        { revision_id: R3, step_name: "thread", status: "running" },
      ]);
      const gone = await c.query(
        `select to_regclass('spideryarn.citation_investigations') as table,
                (select count(*)::int from information_schema.columns
                  where table_schema = 'spideryarn' and table_name = 'article_revisions' and column_name = 'tweets') as columns,
                (select count(*)::int from pg_proc where proname = any($1)) as functions,
                (select count(*)::int from pg_trigger where tgname = any($1)) as triggers,
                (select count(*)::int from spideryarn.rate_limit_events where bucket = 'citation-investigate') as rates`,
        [MIRROR_NAMES],
      );
      expect(gone.rows[0]).toEqual({ table: null, columns: 0, functions: 0, triggers: 0, rates: 0 });
      /* And a thread can still be written, cleared and deleted without them. */
      await c.query("update spideryarn.article_revisions set thread = null where id = $1", [R1]);
      await c.query("delete from spideryarn.revision_step_runs where revision_id = $1 and step_name = 'thread'", [R1]);
      await c.query("delete from spideryarn.articles where id = $1", [A]);
    });
  });

  it.each([
    ["the step", `update spideryarn.revision_step_runs set step_name = 'tweets' where revision_id = '${R1}' and step_name = 'quotes'`],
    ["the notice", `update spideryarn.stale_notice_dismissals set mode = 'tweets' where article_id = '${B}'`],
    ["the rate bucket", "update spideryarn.rate_limit_events set bucket = 'citation-investigate' where bucket = 'dig-deeper'"],
  ])("leaves a CHECK that refuses the old word: %s", async (_what, statement) => {
    await dayBefore(async (c) => {
      await contract(c);
      await expect(c.query(statement)).rejects.toMatchObject({ code: "23514" });
    });
  });

  it.each([
    ["the old word alone", [["tweets", T0]], "tweets"],
    ["both, the old one later", [["thread", T0], ["tweets", T1]], "tweets"],
    ["both, the new one later", [["tweets", T0], ["thread", T1]], "thread"],
    ["both at once, which the app reads as the old one", [["thread", T0], ["tweets", T0]], "tweets"],
  ] as const)("keeps the dismissal the app shows today: %s", async (_what, rows, wins) => {
    await dayBefore(async (c) => {
      for (const [mode, at] of rows) await dismiss(c, A, mode, at, `of-${mode}`);
      await contract(c);
      const left = await c.query("select mode, dismissed_for from spideryarn.stale_notice_dismissals where article_id = $1", [A]);
      expect(left.rows).toEqual([{ mode: "thread", dismissed_for: [`of-${wins}`] }]);
    });
  });
});

describe("refuses, and changes nothing", () => {
  /** Break one guarantee with the mirrors off, and expect `message` with everything still there. */
  async function refusal(breakIt: (c: PoolClient) => Promise<unknown>, message: RegExp): Promise<void> {
    await dayBefore(async (c) => {
      await dismiss(c, A, "tweets", T0, "x");
      const mirrors = async (state: "enable" | "disable") => {
        await c.query(`alter table spideryarn.article_revisions ${state} trigger article_revisions_mirror_renamed`);
        await c.query(`alter table spideryarn.revision_step_runs ${state} trigger revision_step_runs_mirror_renamed`);
      };
      await mirrors("disable");
      await breakIt(c);
      await mirrors("enable");
      const before = [await kept(c), await dropped(c)];
      await c.query("savepoint before_contract");
      await expect(contract(c)).rejects.toThrow(message);
      await c.query("rollback to savepoint before_contract");
      expect([await kept(c), await dropped(c)]).toEqual(before);
    });
  }

  it.each([
    ["different posts in the old", "tweets", { ...OLD_THREAD, tweets: [] }],
    ["different posts in the new", "thread", { ...THREAD, posts: [] }],
    ["nothing in the old", "tweets", null],
    ["nothing in the new", "thread", null],
    ["the old key in the new", "thread", OLD_THREAD],
  ])("a revision with %s", async (_what, column, value) => {
    await refusal(
      (c) => c.query(`update spideryarn.article_revisions set "${column}" = $2 where id = $1`, [R1, value]),
      /1 revision\(s\) have a tweets and a thread that differ/,
    );
  });

  it.each(["tweets", "thread"])("a step run whose `%s` twin is missing", async (step) => {
    await refusal(
      (c) => c.query("delete from spideryarn.revision_step_runs where revision_id = $1 and step_name = $2", [R1, step]),
      /1 tweets or thread run\(s\) have no twin and 0 differ/,
    );
  });

  it.each([
    ["status", "error"], ["input_hash", "other"], ["prompt_version", null], ["model", null],
    ["started_at", null], ["finished_at", T1], ["attempt_id", null],
  ])("twins that differ in `%s`", async (column, value) => {
    /* Counted from both sides, so one bad pair is two. */
    await refusal(
      (c) => c.query(`update spideryarn.revision_step_runs set "${column}" = $2 where revision_id = $1 and step_name = 'tweets'`, [R1, value]),
      /0 tweets or thread run\(s\) have no twin and 2 differ/,
    );
  });

  describe("a Dig deeper answer that was not saved", () => {
    const other = { article: A, entry: "spya-wkaa04", at: T0, text: "an answer nobody saved" };

    it("any other row, unless the migrator said this database is local", async () => {
      await refusal((c) => answer(c, other), UNSAVED);
      await dayBefore(async (c) => {
        await answer(c, other);
        await asLocal(c);
        await contract(c);
        expect((await c.query("select to_regclass('spideryarn.citation_investigations') as t")).rows).toEqual([{ t: null }]);
      });
    });

    it.each(["", "no", "on", "YES", "true"])("any other row, when the setting is `%s`", async (value) => {
      await refusal(async (c) => {
        await answer(c, other);
        await asLocal(c, value);
      }, UNSAVED);
    });

    it.each(savedKeys().map((k) => [k.entry, k] as const))("one of the four with other words: %s", async (_entry, key) => {
      await refusal((c) => answer(c, { ...key, text: "not what was saved" }), UNSAVED);
    });
  });

  /* The archived rows are private. Hash the complete stand-in rows in Postgres,
     then change them only AFTER recording what was saved. */
  describe("the four that were saved", () => {
    const text = (entry: string) => `a stand-in for ${entry}`;
    const statements = async (c: PoolClient) => {
      let refuse = CONTRACT[1] ?? "";
      for (const k of savedKeys()) {
        expect(refuse).toContain(k.md5);
        const { rows } = await c.query<{ hash: string }>(
          "select md5(to_jsonb(held)::text) as hash from spideryarn.citation_investigations held where held.answer = $1",
          [text(k.entry)],
        );
        expect(rows).toHaveLength(1);
        refuse = refuse.replace(k.md5, rows[0]!.hash);
      }
      return CONTRACT.map((s, i) => (i === 1 ? refuse : s));
    };

    it("go, with no setting", async () => {
      await dayBefore(async (c) => {
        for (const k of savedKeys()) await answer(c, { ...k, text: text(k.entry) });
        await contract(c, await statements(c));
        expect((await c.query("select to_regclass('spideryarn.citation_investigations') as t")).rows).toEqual([{ t: null }]);
      });
    });

    it("compares the saved UTC fingerprints even when the session used another time zone", async () => {
      await dayBefore(async (c) => {
        for (const k of savedKeys()) await answer(c, { ...k, text: text(k.entry) });
        const saved = await statements(c);
        await c.query("set local time zone 'Asia/Kathmandu'");
        await contract(c, saved);
        expect((await c.query("select to_regclass('spideryarn.citation_investigations') as t")).rows).toEqual([{ t: null }]);
      });
    });

    it.each(savedKeys().map((k) => [k.entry, k] as const))("but not with one of them under another key: %s", async (_entry, key) => {
      for (const change of [{ at: T0 }, { entry: "spya-wkaa04" }, { article: A }]) {
        await dayBefore(async (c) => {
          for (const k of savedKeys()) await answer(c, { ...k, ...(k.entry === key.entry ? change : {}), text: text(k.entry) });
          await expect(contract(c, await statements(c))).rejects.toThrow(UNSAVED);
        });
      }
    });

    it("but not with a fifth beside them", async () => {
      await dayBefore(async (c) => {
        for (const k of savedKeys()) await answer(c, { ...k, text: text(k.entry) });
        await answer(c, { article: A, entry: "spya-wkaa04", at: T0, text: "a fifth" });
        await expect(contract(c, await statements(c))).rejects.toThrow(UNSAVED);
      });
    });

    it.each([
      ["sources", `'[{"url":"https://example.com/new-evidence","title":"Evidence not in the archive"}]'::jsonb`],
      ["model", "'another model'"],
      ["context_hash", "'a new context'"],
      ["owner_id", `'${OTHER_OWNER}'::uuid`],
      ["matched_host", "'example.com'"],
      ["prompt_version", "'another version'"],
      ["searches", "2"],
      ["created_at", `'${T1}'::timestamptz`],
      ["influence", `0.8, influence_quote = 'New evidence', influence_source_url = 'https://example.com/new-evidence', influence_version = 'v1'`],
      ["paper_state", `'read', paper_read_at = '${T1}', paper_requested_url = 'https://example.com/paper',
        paper_final_url = 'https://example.com/paper', paper_host = 'example.com', paper_words = 1,
        paper_sent_words = 1, paper_chunks = array['c1'], paper_matched_by = 'arxiv',
        paper_evidence_sha = '${"a".repeat(64)}', paper_selection_version = 'v1',
        paper_passages = '[{"chunk":"c1","page":1,"text":"New passage","bears":"supports"}]'::jsonb`],
    ])("refuses an archived answer whose text is unchanged but %s changed", async (column, value) => {
      await dayBefore(async (c) => {
        for (const k of savedKeys()) await answer(c, { ...k, text: text(k.entry) });
        const saved = await statements(c);
        if (column === "owner_id") {
          await seedAuthUser(c, { id: OTHER_OWNER, email: "thread-contract-other-owner@example.invalid" });
        }
        await c.query(`update spideryarn.citation_investigations set ${column} = ${value} where entry_id = $1`, [savedKeys()[0]!.entry]);
        const before = [await kept(c), await dropped(c)];
        await c.query("savepoint before_contract");
        await expect(contract(c, saved)).rejects.toThrow(UNSAVED);
        await c.query("rollback to savepoint before_contract");
        expect([await kept(c), await dropped(c)]).toEqual(before);
      });
    });
  });
});

/** The four keys the migration names, read out of it. A function, so the `it.each`s above can call it. */
function savedKeys(): { article: string; entry: string; at: string; md5: string }[] {
  const found = [...(CONTRACT[1] ?? "").matchAll(/\('([0-9a-f-]{36})'::uuid, '(spya-[a-z0-9]{6})', '([^']+)'::timestamptz, '([0-9a-f]{32})'\)/g)];
  if (found.length !== 4) throw new Error(`expected the migration to name four saved answers, found ${found.length}`);
  return found.map(([, article = "", entry = "", at = "", md5 = ""]) => ({ article, entry, at, md5 }));
}

describe("takes its locks all at once, without waiting for one while holding another", () => {
  const LOCKED = [
    "spideryarn.revision_step_runs", "spideryarn.article_revisions", "spideryarn.stale_notice_dismissals",
    "spideryarn.rate_limit_events", "spideryarn.articles", "auth.users",
  ];

  /** The lock statement alone, with `table` written to by another connection and not committed. */
  async function whileInUse(table: string, tries: number, body: (lock: string, blocker: PoolClient, c: PoolClient) => Promise<void>) {
    const lock = CONTRACT[0] ?? "";
    expect(lock).toContain("NOWAIT");
    expect(lock).toContain("IN 1..50 LOOP");
    const blocker = await pool.connect();
    const c = await pool.connect();
    try {
      await blocker.query("begin");
      await blocker.query(`lock table ${table} in row exclusive mode`);
      await c.query("begin");
      /* Named in the lock, and this database has already dropped it. */
      await c.query("create table spideryarn.citation_investigations ()");
      await body(lock.replace("IN 1..50 LOOP", `IN 1..${tries} LOOP`), blocker, c);
    } finally {
      await c.query("rollback");
      await blocker.query("rollback");
      c.release();
      blocker.release();
    }
  }

  it.each(LOCKED)("gives up, naming why, while %s stays in use", async (table) => {
    await whileInUse(table, 1, async (lock, _blocker, c) => {
      await expect(c.query(lock)).rejects.toMatchObject({ code: "55P03", message: expect.stringContaining("stayed in use") });
    });
  });

  it("has kept no lock between tries", async () => {
    await whileInUse("auth.users", 5, async (lock, blocker, c) => {
      const { rows } = await c.query("select pg_backend_pid() as pid");
      const tried = expect(c.query(lock)).rejects.toMatchObject({ code: "55P03" });
      await expect.poll(async () => {
        await blocker.query("select pg_stat_clear_snapshot()");
        return (await blocker.query("select wait_event from pg_stat_activity where pid = $1", [rows[0].pid])).rows[0]?.wait_event;
      }, { timeout: 900, interval: 10 }).toBe("PgSleep");
      await blocker.query("set local lock_timeout = '900ms'");
      await blocker.query("lock table spideryarn.article_revisions in row exclusive mode");
      await tried;
    });
  });

  it("goes ahead once the table is free, and then needs no lock it does not hold", async () => {
    await dayBefore(async (c) => {
      const locks = async () =>
        (await c.query(`select distinct relation::regclass::text as name from pg_locks
           where pid = pg_backend_pid() and mode = 'AccessExclusiveLock' and granted
             and relation in (select oid from pg_class where relkind = 'r' and relnamespace in ('spideryarn'::regnamespace, 'auth'::regnamespace))`))
          .rows.map((r) => r.name as string);
      await c.query(CONTRACT[0] ?? "");
      const held = new Set(await locks());
      for (const table of LOCKED) expect(held, table).toContain(table);
      await contract(c, CONTRACT.slice(1));
      expect((await locks()).filter((name) => !held.has(name))).toEqual([]);
    });
  });
});
