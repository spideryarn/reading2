-- Two things the renames of 2026-12-27 left behind, dropped for good. Plan:
-- docs/plans/261228a-drop-the-old-thread-column-and-the-old-dig-deeper-table.md.
--
-- 1. **Summary's Thread: the CONTRACT half** of 20261227124947_thread_expand.sql.
--    Drops `article_revisions.tweets`, both mirror triggers and the five
--    functions, deletes the `tweets` step runs, and narrows the two CHECKs.
-- 2. **Bibliography's old Dig deeper**: drops `citation_investigations` and its
--    rate bucket. Nothing has written or shown a row since plan 261227e.
--
-- **Irreversible except from a backup, so it refuses rather than guesses.**
-- drizzle applies every pending migration in one transaction, so a RAISE here
-- rolls all of them back, changes nothing, and stops `npm run deploy` before
-- Vercel. Refused: a pair of columns that differs, a step run whose twin is
-- missing or differs, a Dig deeper answer that was not saved first, and a table
-- still in use after ten seconds of trying. Unexpected dependents of the mirror
-- functions or their triggers also refuse before anything is removed.
--
-- **The code live before this deploy runs against this schema for minutes.** It
-- names neither the column nor an old word, but an article's export and an
-- admin's transfer read the table, so those two fail until the new build is live.
--
-- **Order is the point**, as in 20261227093244_sources_contract.sql: Postgres
-- checks a re-added CHECK against the rows already there, so each rewrite comes
-- before its narrowing. drizzle-kit generated the DROP and ADD lines.
--
-- NOT changed, on purpose: `ai_calls` (append only, read through
-- `currentLedgerName`), the prompt tag `tweets/N`, `jobs` (`RETIRED_STEPS` reads
-- the old step), and `citation_finds` with its bucket `citation-find`.

-- ------------------------------------------------------------- the locks --
-- Every table this changes, all or none, before anything is read. NOWAIT and a
-- retry, for the reason 20261227093244_sources_contract.sql gives. **`articles`
-- and `auth.users` are here because dropping a table takes this same lock on
-- each table its foreign keys point at**; left out, the DROP at the end would
-- wait for them while holding all the rest.
DO $$
BEGIN
  FOR attempt IN 1..50 LOOP
    BEGIN
      LOCK TABLE "spideryarn"."revision_step_runs", "spideryarn"."article_revisions",
                 "spideryarn"."stale_notice_dismissals", "spideryarn"."rate_limit_events",
                 "spideryarn"."citation_investigations", "spideryarn"."articles", "auth"."users"
        IN ACCESS EXCLUSIVE MODE NOWAIT;
      RETURN;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.2);
    END;
  END LOOP;
  RAISE EXCEPTION 'migration thread_contract: one of the tables it changes stayed in use for ten seconds; nothing was changed, run the deploy again'
    USING ERRCODE = 'lock_not_available';
END $$;--> statement-breakpoint

-- -------------------------------------------------------- the refusals --
DO $$
DECLARE
  unequal bigint;
  orphans bigint;
  unequal_twins bigint;
  unsaved bigint;
  unexpected_dependencies bigint;
BEGIN
  -- CASCADE is safe only while each function has exactly its own trigger as
  -- a dependent, and neither trigger has dependents. A regprocedure constant
  -- in a view or column default can depend on a trigger function too.
  WITH expected AS (
    SELECT fn::regprocedure::oid AS function_oid, tbl::regclass::oid AS table_oid, name
      FROM (VALUES
        ('spideryarn.article_revisions_mirror_renamed()', 'spideryarn.article_revisions', 'article_revisions_mirror_renamed'),
        ('spideryarn.revision_step_runs_mirror_renamed()', 'spideryarn.revision_step_runs', 'revision_step_runs_mirror_renamed')
      ) AS names(fn, tbl, name)
  ), mirrors AS (
    SELECT expected.*, trigger.oid AS trigger_oid
      FROM expected
      LEFT JOIN pg_catalog.pg_trigger trigger
        ON trigger.tgrelid = expected.table_oid AND trigger.tgname = expected.name
       AND trigger.tgfoid = expected.function_oid AND NOT trigger.tgisinternal
       AND trigger.tgconstraint = 0 AND trigger.tgparentid = 0
  )
  SELECT (SELECT count(*) FROM mirrors WHERE trigger_oid IS NULL)
       + (SELECT count(*) FROM pg_catalog.pg_depend dependency
           JOIN mirrors ON dependency.refclassid = 'pg_catalog.pg_proc'::regclass
                       AND dependency.refobjid = mirrors.function_oid
          WHERE (dependency.classid = 'pg_catalog.pg_trigger'::regclass
                 AND dependency.objid = mirrors.trigger_oid
                 AND dependency.objsubid = 0 AND dependency.refobjsubid = 0
                 AND dependency.deptype = 'n') IS DISTINCT FROM TRUE)
       + (SELECT count(*) FROM pg_catalog.pg_depend dependency
           JOIN mirrors ON dependency.refclassid = 'pg_catalog.pg_trigger'::regclass
                       AND dependency.refobjid = mirrors.trigger_oid)
    INTO unexpected_dependencies;
  IF unexpected_dependencies > 0 THEN
    RAISE EXCEPTION 'migration thread_contract: refusing to drop mirror functions: unexpected dependencies or missing intended triggers (%)', unexpected_dependencies;
  END IF;

  -- Equal through the key rename, by the expand's own functions, each way.
  SELECT count(*) INTO unequal
    FROM "spideryarn"."article_revisions"
   WHERE "thread" IS DISTINCT FROM "spideryarn"."thread_from_tweets"("tweets")
      OR "tweets" IS DISTINCT FROM "spideryarn"."tweets_from_thread"("thread");
  IF unequal > 0 THEN
    RAISE EXCEPTION 'migration thread_contract: refusing to drop the old column: % revision(s) have a tweets and a thread that differ', unequal;
  END IF;

  -- From both sides: a `thread` run without its `tweets` twin loses nothing
  -- here, but it means the mirror was not working. Every column but the name.
  SELECT count(*) FILTER (WHERE twin."revision_id" IS NULL),
         count(*) FILTER (WHERE twin."revision_id" IS NOT NULL
                            AND to_jsonb(run) - 'step_name' IS DISTINCT FROM to_jsonb(twin) - 'step_name')
    INTO orphans, unequal_twins
    FROM "spideryarn"."revision_step_runs" run
    LEFT JOIN "spideryarn"."revision_step_runs" twin
      ON twin."revision_id" = run."revision_id"
     AND twin."step_name" = "spideryarn"."step_name_partner"(run."step_name")
   WHERE run."step_name" IN ('tweets', 'thread');
  IF orphans + unequal_twins > 0 THEN
    RAISE EXCEPTION 'migration thread_contract: refusing to delete the tweets step runs: % tweets or thread run(s) have no twin and % differ from it', orphans, unequal_twins;
  END IF;

  -- **The four answers production held, which are saved outside the database**
  -- (the plan says where), checked column for column on 2026-12-28. Any other
  -- row is one nobody saved, and so is one of these four with ANY column
  -- changed, including its sources or paper passages. The fingerprints cover
  -- to_jsonb(the complete row)::text as archived, in UTC. Fewer is fine: an
  -- empty database has none. The alias must not be `answer`: that is also a
  -- column, and `to_jsonb(answer)` is then that column alone.
  --
  -- `spideryarn.local_database` is set to 'yes' only by scripts/db-migrate.ts,
  -- and only when its target is on this machine, where the rows are a
  -- developer's. **Unset, it refuses**, so whatever else runs this file gets the
  -- strict answer.
  PERFORM set_config('TimeZone', 'UTC', true);
  SELECT count(*) INTO unsaved
    FROM "spideryarn"."citation_investigations" held
   WHERE NOT EXISTS (
     SELECT 1
       FROM (VALUES
         ('5280ad14-4a5a-4c87-baf8-7c8a421365f8'::uuid, 'spya-fr8jp4', '2026-10-01T09:52:21.38Z'::timestamptz, '75b3f0833454991720403804b444a6c9'),
         ('df1ffeb4-4612-4c17-9022-519fa17f036a'::uuid, 'spya-n6xpy8', '2026-10-04T10:04:45.031Z'::timestamptz, 'fb10bc51d28c9ab729d248110485b899'),
         ('df1ffeb4-4612-4c17-9022-519fa17f036a'::uuid, 'spya-mf8srz', '2026-10-04T22:53:46.31Z'::timestamptz, '211a3760b68a9e83852321b51b55eb11'),
         ('b853a5c5-2372-433b-a8a1-7fbc354bb254'::uuid, 'spya-cv2rnp', '2026-10-05T20:37:43.419Z'::timestamptz, 'd3213a7087e13d297458a4fcc4114dc4')
       ) AS saved("article_id", "entry_id", "at", "row_md5")
      WHERE saved."article_id" = held."article_id"
        AND saved."entry_id" = held."entry_id"
        AND saved."at" = held."at"
        AND saved."row_md5" = md5(to_jsonb(held)::text));
  IF unsaved > 0 AND current_setting('spideryarn.local_database', true) IS DISTINCT FROM 'yes' THEN
    RAISE EXCEPTION 'migration thread_contract: refusing to drop citation_investigations: % row(s) are not among the four answers that were saved', unsaved;
  END IF;
END $$;--> statement-breakpoint

-- ------------------------------------------------- 1. article_revisions --
-- Each mirror trigger goes with its function, by CASCADE, and not by DROP
-- TRIGGER: on Supabase that statement also takes this same exclusive lock on
-- every table of `auth` and `storage` that the platform owns (seen in
-- `pg_locks`, 2026-12-28), so it would wait for sign-ins while holding
-- everything above. The refusal above checks the complete dependency list.
DROP FUNCTION "spideryarn"."article_revisions_mirror_renamed"() CASCADE;--> statement-breakpoint
ALTER TABLE "spideryarn"."article_revisions" DROP COLUMN "tweets";--> statement-breakpoint
DROP FUNCTION "spideryarn"."thread_from_tweets"(jsonb);--> statement-breakpoint
DROP FUNCTION "spideryarn"."tweets_from_thread"(jsonb);--> statement-breakpoint

-- ------------------------------------------------ 2. revision_step_runs --
-- The mirror trigger BEFORE the delete: with it there, deleting a `tweets` run
-- deletes its `thread` twin too, which is every such run there is.
DROP FUNCTION "spideryarn"."revision_step_runs_mirror_renamed"() CASCADE;--> statement-breakpoint
DROP FUNCTION "spideryarn"."step_name_partner"(text);--> statement-breakpoint
DELETE FROM "spideryarn"."revision_step_runs" WHERE "step_name" = 'tweets';--> statement-breakpoint
ALTER TABLE "spideryarn"."revision_step_runs" DROP CONSTRAINT "revision_step_runs_step";--> statement-breakpoint
ALTER TABLE "spideryarn"."revision_step_runs" ADD CONSTRAINT "revision_step_runs_step" CHECK ("spideryarn"."revision_step_runs"."step_name" in ('fetch','metadata','extract','blocks','matter','structure','labels','assets','arc','thread','glossary','quotes','skim','ideas','timeline','quiz','faq','relations','explanations','sketch','illustrated','reception','sources-claims','bibliography','citation-blurbs','situate','sources-digest','crossrefs','simple'));--> statement-breakpoint

-- ------------------------------------------- 3. stale_notice_dismissals --
-- One notice under two words becomes one row: the later dismissal, which is the
-- one the app shows (src/store/pg-stale-notices.ts § `list`; `tweets` wins a tie).
DELETE FROM "spideryarn"."stale_notice_dismissals" loser
 USING "spideryarn"."stale_notice_dismissals" kept
 WHERE kept."article_id" = loser."article_id"
   AND ((loser."mode" = 'thread' AND kept."mode" = 'tweets' AND loser."dismissed_at" <= kept."dismissed_at")
     OR (loser."mode" = 'tweets' AND kept."mode" = 'thread' AND loser."dismissed_at" < kept."dismissed_at"));--> statement-breakpoint
UPDATE "spideryarn"."stale_notice_dismissals" SET "mode" = 'thread' WHERE "mode" = 'tweets';--> statement-breakpoint
ALTER TABLE "spideryarn"."stale_notice_dismissals" DROP CONSTRAINT "stale_notice_dismissals_mode";--> statement-breakpoint
ALTER TABLE "spideryarn"."stale_notice_dismissals" ADD CONSTRAINT "stale_notice_dismissals_mode" CHECK ("spideryarn"."stale_notice_dismissals"."mode" in ('glossary', 'ideas', 'faq', 'timeline', 'simple', 'bibliography', 'thread', 'reception', 'sources-claims', 'quotes', 'skim', 'search', 'sketch', 'illustrated', 'promises', 'claims'));--> statement-breakpoint

-- ------------------------------------------------- 4. rate_limit_events --
-- Deleted, not rewritten: they are spent allowance for an action that is gone.
DELETE FROM "spideryarn"."rate_limit_events" WHERE "bucket" = 'citation-investigate';--> statement-breakpoint
ALTER TABLE "spideryarn"."rate_limit_events" DROP CONSTRAINT "rate_limit_events_bucket";--> statement-breakpoint
ALTER TABLE "spideryarn"."rate_limit_events" ADD CONSTRAINT "rate_limit_events_bucket" CHECK ("spideryarn"."rate_limit_events"."bucket" in ('link-preview-fetch', 'link-summary-fill', 'citation-find', 'shelf-topics', 'upload-source-guess', 'dig-deeper', 'feedback-notice', 'help-chat', 'sources-claim-check', 'related-work-search', 'citation-web-note', 'situate', 'cite-check', 'sources-digest'));--> statement-breakpoint

-- ------------------------------------------- 5. citation_investigations --
-- No CASCADE: something that came to depend on it stops the deploy.
DROP TABLE "spideryarn"."citation_investigations";
