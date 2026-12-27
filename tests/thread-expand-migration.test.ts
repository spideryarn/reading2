/**
 * **The Thread expand migration, replayed against history, then written to by
 * the code before it and the code after it**:
 * drizzle/20261227124947_thread_expand.sql, plan
 * docs/plans/261227e-finish-three-renames-thread-dig-deeper-bibliography-tool.md.
 *
 * `npm run deploy` migrates and then waits for Vercel, so for those minutes the
 * code that says `tweets` runs on this schema. The private test database has
 * already run the file with no rows in it, the one state that cannot show a bad
 * copy. So each test puts the schema back a day, seeds rows in the old shape,
 * runs the file's own statements, and always rolls back
 * (tests/sources-contract-migration.test.ts is the pattern).
 *
 * The old code's statements are raw SQL, as src/store/pg-revisions.ts at
 * 86c7fb677 issues them (`beginStepRun`'s conditional upsert, `finishStepRun`'s
 * fenced update): that code is not in the tree to call.
 *
 * Goes with the plan's contract migration.
 */
import type { PoolClient } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { loadEnvLocal } from "../src/env.js";
import { currentOwnerId } from "../src/owner.js";
import { beforeThreadExpand, statementsOf, THREAD_EXPAND_FILE } from "./helpers/before-thread-expand.js";
import { pgReady } from "./helpers/pg-ready.js";
import { seedAuthUser } from "./helpers/seed-auth-user.js";

loadEnvLocal();

const { pool } = await pgReady({
  suite: "tests/thread-expand-migration.test.ts",
  columns: [{ table: "spideryarn.article_revisions", column: "thread" }],
  keepPool: true,
  max: 2,
});

afterAll(async () => {
  await pool.end();
});

const EXPAND = statementsOf(THREAD_EXPAND_FILE);

const A = "a0000000-0000-4000-8000-0000007b4ead";
const R1 = "a1000000-0000-4000-8000-0000007b4ead";
const R2 = "a2000000-0000-4000-8000-0000007b4ead";
const R3 = "a3000000-0000-4000-8000-0000007b4ead";
const T0 = "2026-10-09T10:00:00.000Z";
const OLD_ATTEMPT = "0a000000-0000-4000-8000-0000007b4ead";
const NEW_ATTEMPT = "0b000000-0000-4000-8000-0000007b4ead";

/** One thread, as the code before stores it and as the code after does. */
const POSTS = [{ text: "one", chars: 3, blocks: ["spya-aaaaaa"] }, { text: "two", chars: 3 }];
const oldShape = (who: string) => ({ version: "tweets/8", sourceHash: who, limit: 280, tweets: POSTS });
const newShape = (who: string) => ({ version: "tweets/8", sourceHash: who, limit: 280, posts: POSTS });

async function seed(c: PoolClient): Promise<void> {
  await c.query("insert into spideryarn.articles (id, owner_id, slug) values ($1, $2, 'thread-expand')", [A, currentOwnerId()]);
  for (const [id, value] of [[R1, oldShape("r1")], [R2, null]] as const) {
    await c.query("insert into spideryarn.article_revisions (id, article_id, status, tweets) values ($1, $2, 'draft', $3)", [id, A, value]);
  }
  for (const [step, status] of [["tweets", "done"], ["quotes", "done"]]) {
    await c.query(
      `insert into spideryarn.revision_step_runs
         (revision_id, step_name, input_hash, prompt_version, model, implementation_version, status, started_at, finished_at, attempt_id)
       values ($1, $2, 'h', 'tweets/8', 'm', 'v1', $3, $4, $4, $5)`,
      [R1, step, status, T0, OLD_ATTEMPT],
    );
  }
  await c.query(
    "insert into spideryarn.stale_notice_dismissals (article_id, mode, dismissed_for) values ($1, 'tweets', array['x'])",
    [A],
  );
}

/** The day before, seeded, then the migration; `body` on what it leaves. Always rolled back. */
async function afterExpand(body: (c: PoolClient) => Promise<void>, seedMore?: (c: PoolClient) => Promise<void>): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await beforeThreadExpand(c);
    await seed(c);
    await seedMore?.(c);
    for (const statement of EXPAND) await c.query(statement);
    await body(c);
  } finally {
    await c.query("rollback");
    c.release();
  }
}

async function pair(c: PoolClient, id: string): Promise<unknown> {
  return (await c.query("select tweets as old, thread as current from spideryarn.article_revisions where id = $1", [id])).rows[0];
}

/** Both spellings' run rows, which must be equal but for the name; answers one of them. */
async function mirroredRun(c: PoolClient, id = R1): Promise<Record<string, unknown> | undefined> {
  const { rows } = await c.query<{ step_name: string; rest: Record<string, unknown> }>(
    `select step_name, to_jsonb(r) - 'step_name' as rest from spideryarn.revision_step_runs r
      where revision_id = $1 and step_name in ('tweets', 'thread')`,
    [id],
  );
  const by = new Map(rows.map((r) => [r.step_name, r.rest]));
  expect(by.get("tweets"), "the two spellings disagree").toEqual(by.get("thread"));
  return by.get("thread");
}

describe("the copy", () => {
  it("gives each stored thread its new column, its posts under the new key, and leaves the old alone", async () => {
    await afterExpand(async (c) => {
      expect(await pair(c, R1)).toEqual({ old: oldShape("r1"), current: newShape("r1") });
      expect(await pair(c, R2)).toEqual({ old: null, current: null });
      expect(await mirroredRun(c)).toMatchObject({ status: "done", input_hash: "h", prompt_version: "tweets/8" });
      const others = await c.query("select step_name from spideryarn.revision_step_runs where revision_id = $1 order by 1", [R1]);
      expect(others.rows.map((r) => r.step_name)).toEqual(["quotes", "thread", "tweets"]);
      const dismissed = await c.query("select mode from spideryarn.stale_notice_dismissals where article_id = $1", [A]);
      expect(dismissed.rows).toEqual([{ mode: "tweets" }]);
    });
  });
});

describe("the column pair, written from either side", () => {
  const write = (c: PoolClient, id: string, column: "tweets" | "thread", value: unknown) =>
    c.query(`update spideryarn.article_revisions set "${column}" = $2 where id = $1`, [id, value]);

  it("shows the new code what the old code wrote, clearing included", async () => {
    await afterExpand(async (c) => {
      await write(c, R2, "tweets", oldShape("old"));
      expect(await pair(c, R2)).toEqual({ old: oldShape("old"), current: newShape("old") });
      await write(c, R2, "tweets", null);
      expect(await pair(c, R2)).toEqual({ old: null, current: null });
    });
  });

  it("shows the old code what the new code wrote, clearing included", async () => {
    await afterExpand(async (c) => {
      await write(c, R1, "thread", newShape("new"));
      expect(await pair(c, R1)).toEqual({ old: oldShape("new"), current: newShape("new") });
      await write(c, R1, "thread", null);
      expect(await pair(c, R1)).toEqual({ old: null, current: null });
    });
  });

  it("lets the new column win when one statement changes both", async () => {
    await afterExpand(async (c) => {
      await c.query("update spideryarn.article_revisions set tweets = $2, thread = $3 where id = $1", [R1, oldShape("loses"), newShape("wins")]);
      expect(await pair(c, R1)).toEqual({ old: oldShape("wins"), current: newShape("wins") });
    });
  });

  it("fills whichever one an insert leaves out, as a carried draft does", async () => {
    await afterExpand(async (c) => {
      for (const [column, value] of [["tweets", oldShape("in")], ["thread", newShape("in")]] as const) {
        await c.query(`insert into spideryarn.article_revisions (id, article_id, status, "${column}") values ($1, $2, 'draft', $3)`, [R3, A, value]);
        expect(await pair(c, R3), column).toEqual({ old: oldShape("in"), current: newShape("in") });
        await c.query("delete from spideryarn.article_revisions where id = $1", [R3]);
      }
    });
  });
});

describe("the step runs, written from either side", () => {
  const lease = (c: PoolClient, step: string, attempt: string) =>
    c.query(
      `insert into spideryarn.revision_step_runs
         (revision_id, step_name, input_hash, prompt_version, model, implementation_version, status, started_at, finished_at, attempt_id)
       values ($1, $2, 'unstamped', null, null, 'pipeline', 'running', now(), null, $3)
       on conflict (revision_id, step_name) do update set
         input_hash = excluded.input_hash, prompt_version = excluded.prompt_version, model = excluded.model,
         implementation_version = excluded.implementation_version, status = excluded.status,
         started_at = excluded.started_at, finished_at = excluded.finished_at, attempt_id = excluded.attempt_id
       where spideryarn.revision_step_runs.status = 'running'
          or spideryarn.revision_step_runs.attempt_id is distinct from $3`,
      [R1, step, attempt],
    );
  const finish = (c: PoolClient, step: string, attempt: string) =>
    c.query(
      `update spideryarn.revision_step_runs set status = 'done', finished_at = now(), input_hash = 'finished'
        where revision_id = $1 and step_name = $2 and attempt_id = $3 and status = 'running'`,
      [R1, step, attempt],
    );

  it.each([["tweets", "thread"], ["thread", "tweets"]])("a lease taken as `%s` is the same lease as `%s`", async (mine, theirs) => {
    await afterExpand(async (c) => {
      await lease(c, mine, NEW_ATTEMPT);
      expect(await mirroredRun(c)).toMatchObject({ status: "running", attempt_id: NEW_ATTEMPT });
      /* The other version, holding another attempt, finishes nothing. */
      expect((await finish(c, theirs, OLD_ATTEMPT)).rowCount).toBe(0);
      /* And `finishStepRun` refuses anything but one row: the mirror's own
         writes must not be counted. */
      expect((await finish(c, mine, NEW_ATTEMPT)).rowCount).toBe(1);
      expect(await mirroredRun(c)).toMatchObject({ status: "done", input_hash: "finished" });
      await c.query("delete from spideryarn.revision_step_runs where revision_id = $1 and step_name = $2", [R1, theirs]);
      expect(await mirroredRun(c)).toBeUndefined();
    });
  });

  it("copies both spellings into a new draft in one statement, as `beginDraftIn` does", async () => {
    await afterExpand(async (c) => {
      await c.query(
        `insert into spideryarn.revision_step_runs (revision_id, step_name, input_hash, implementation_version, status, started_at)
         select $2, step_name, input_hash, implementation_version, status, started_at
           from spideryarn.revision_step_runs where revision_id = $1`,
        [R1, R2],
      );
      expect(await mirroredRun(c, R2)).toMatchObject({ status: "done", input_hash: "h" });
    });
  });

  it("keeps both spellings through a bulk update, then deletes both without resurrecting either", async () => {
    await afterExpand(async (c) => {
      const updated = await c.query(
        "update spideryarn.revision_step_runs set status = 'error' where revision_id = $1 and step_name in ('tweets', 'thread')",
        [R1],
      );
      expect(updated.rowCount).toBe(2);
      expect(await mirroredRun(c)).toMatchObject({ status: "error" });
      const deleted = await c.query("delete from spideryarn.revision_step_runs where revision_id = $1", [R1]);
      expect(deleted.rowCount).toBe(3);
      expect(await mirroredRun(c)).toBeUndefined();
    });
  });

  it("cascades both spellings when a draft or an article is deleted", async () => {
    await afterExpand(async (c) => {
      await c.query(
        `insert into spideryarn.revision_step_runs (revision_id, step_name, input_hash, implementation_version, status)
         select $2, step_name, input_hash, implementation_version, status
           from spideryarn.revision_step_runs where revision_id = $1`,
        [R1, R2],
      );
      await c.query("delete from spideryarn.article_revisions where id = $1", [R2]);
      expect(await mirroredRun(c, R2)).toBeUndefined();
      expect(await mirroredRun(c, R1)).toMatchObject({ status: "done" });
      await c.query("delete from spideryarn.articles where id = $1", [A]);
      expect(await mirroredRun(c, R1)).toBeUndefined();
    });
  });

  it("cascades both spellings when the owning account is deleted", async () => {
    await afterExpand(async (c) => {
      const owner = "a4000000-0000-4000-8000-0000007b4ead";
      const article = "a5000000-0000-4000-8000-0000007b4ead";
      await seedAuthUser(c, { id: owner, email: "thread-expand-cascade@example.invalid" });
      await c.query("insert into spideryarn.articles (id, owner_id, slug) values ($1, $2, 'thread-expand-cascade')", [article, owner]);
      await c.query("insert into spideryarn.article_revisions (id, article_id, status, thread) values ($1, $2, 'draft', $3)", [R3, article, newShape("account")]);
      await c.query(
        `insert into spideryarn.revision_step_runs (revision_id, step_name, input_hash, implementation_version, status)
         values ($1, 'thread', 'h', 'v1', 'done')`,
        [R3],
      );
      expect(await mirroredRun(c, R3)).toMatchObject({ status: "done" });
      await c.query("delete from auth.users where id = $1", [owner]);
      expect(await pair(c, R3)).toBeUndefined();
      expect(await mirroredRun(c, R3)).toBeUndefined();
    });
  });
});

describe("the stale-notice check", () => {
  it("admits both words, one per code version", async () => {
    await afterExpand(async (c) => {
      await c.query("insert into spideryarn.stale_notice_dismissals (article_id, mode, dismissed_for) values ($1, 'thread', array['y'])", [A]);
      const { rows } = await c.query("select mode from spideryarn.stale_notice_dismissals where article_id = $1 order by 1", [A]);
      expect(rows.map((r) => r.mode)).toEqual(["thread", "tweets"]);
    });
  });
});

describe("the postcondition", () => {
  it("stops the deploy when a pair differs", async () => {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await beforeThreadExpand(c);
      await seed(c);
      /* The check reads the whole table, and in a full run earlier files leave
         threads in this database: the bad copy spoils theirs too. */
      const { rows } = await c.query<{ n: string }>("select count(*) as n from spideryarn.article_revisions where tweets is not null");
      const spoiled = Number(rows[0]?.n);
      expect(spoiled).toBeGreaterThan(0);
      for (const statement of EXPAND) {
        /* A copy that kept the old key, which is the mistake worth catching. */
        await c.query(
          statement.startsWith("UPDATE") ? `update spideryarn.article_revisions set thread = tweets where tweets is not null` : statement,
        ).then(
          () => expect(statement, "the check passed a bad copy").not.toBe(EXPAND.at(-1)),
          (e: Error) => {
            expect(statement).toBe(EXPAND.at(-1));
            expect(e.message).toContain(
              `: ${spoiled} revision(s) whose tweets and thread differ, ${spoiled} whose thread still has the key tweets`,
            );
          },
        );
      }
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
});
