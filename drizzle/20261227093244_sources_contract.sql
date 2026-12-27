-- Bibliography's, Reception's and Claims' stored names: the CONTRACT half of
-- the rename of 2026-10-09 (plan 261009w). Plan:
-- docs/plans/261227b-finish-the-sources-rename-drop-the-old-columns.md.
--
-- It drops what the three expand migrations added so that the code before and
-- after the rename both worked: the columns `citations`, `debate` and
-- `debate_claims`, the triggers that kept each equal to its new name, the
-- old-named twin of each step run, and the `debate_claim_checks` view.
--
-- **Irreversible except from a backup, so it refuses rather than guesses.**
-- drizzle applies every pending migration in one transaction, so a RAISE here
-- rolls all of them back, changes nothing, and stops `npm run deploy` before
-- Vercel. Refused: a pair of columns that differs, an old-named step run whose
-- new-named twin is missing or differs, and a table still in use after ten
-- seconds of trying.
--
-- **The code live before this deploy runs against this schema for minutes.** It
-- writes only the new names and names no dropped column (its first-draft insert
-- was fixed for this in 42a8d8761).
--
-- **Order is the point.** Postgres checks a re-added CHECK against the rows
-- already there, so each rewrite comes before its narrowing. drizzle-kit
-- generated the DROP and ADD lines; they are reordered here, and its drop and
-- re-add of the claim-check constraints is replaced by renames.
--
-- NOT changed, on purpose: `ai_calls` (append only, read through
-- `currentLedgerName`), the prompt version tags (`citations/6`, `debate/7`, ...),
-- `jobs` (no row in an old word in production on 2026-12-27, and `RETIRED_STEPS`
-- still reads one), and the stale-notice word `claims` (plan 261011g's rename).

-- ------------------------------------------------------------- the locks --
-- Every table this alters and the view it drops, all or none, before anything is read, so nothing can
-- make a pair unequal between the check and the drop.
--
-- NOWAIT, because the app takes these tables in both orders (an artefact write
-- locks its step run, then the revision; a reset the other way round), so a
-- migration that waited for one table while holding another could deadlock with
-- a reader's write, and Postgres might abort the reader's. Each failed try is a
-- subtransaction, which gives back whatever it had got.
DO $$
BEGIN
  FOR attempt IN 1..50 LOOP
    BEGIN
      LOCK TABLE "spideryarn"."revision_step_runs", "spideryarn"."article_revisions",
                 "spideryarn"."chat_threads", "spideryarn"."debate_claim_checks",
                 "spideryarn"."sources_claim_checks", "spideryarn"."rate_limit_events",
                 "spideryarn"."stale_notice_dismissals"
        IN ACCESS EXCLUSIVE MODE NOWAIT;
      RETURN;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.2);
    END;
  END LOOP;
  RAISE EXCEPTION 'migration sources_contract: one of the tables it changes stayed in use for ten seconds; nothing was changed, run the deploy again'
    USING ERRCODE = 'lock_not_available';
END $$;--> statement-breakpoint

-- -------------------------------------------------------- the refusals --
DO $$
DECLARE
  unequal_bibliography bigint;
  unequal_reception bigint;
  unequal_claims bigint;
  orphans bigint;
  unequal_twins bigint;
BEGIN
  SELECT count(*) FILTER (WHERE "citations" IS DISTINCT FROM "bibliography"),
         count(*) FILTER (WHERE "debate" IS DISTINCT FROM "reception"),
         count(*) FILTER (WHERE "debate_claims" IS DISTINCT FROM "sources_claims")
    INTO unequal_bibliography, unequal_reception, unequal_claims
    FROM "spideryarn"."article_revisions";
  IF unequal_bibliography + unequal_reception + unequal_claims > 0 THEN
    RAISE EXCEPTION
      'migration sources_contract: refusing to drop the old columns: % revision(s) have citations <> bibliography, % debate <> reception, % debate_claims <> sources_claims',
      unequal_bibliography, unequal_reception, unequal_claims;
  END IF;

  -- Every column but the name, compared whole, so one added later is too.
  SELECT count(*) FILTER (WHERE current."revision_id" IS NULL),
         count(*) FILTER (WHERE current."revision_id" IS NOT NULL
                            AND to_jsonb(old) - 'step_name' IS DISTINCT FROM to_jsonb(current) - 'step_name')
    INTO orphans, unequal_twins
    FROM "spideryarn"."revision_step_runs" old
    LEFT JOIN "spideryarn"."revision_step_runs" current
      ON current."revision_id" = old."revision_id"
     AND current."step_name" = CASE old."step_name"
                                 WHEN 'citations' THEN 'bibliography'
                                 WHEN 'debate' THEN 'reception'
                                 ELSE 'sources-claims' END
   WHERE old."step_name" IN ('citations', 'debate', 'debate-claims');
  IF orphans + unequal_twins > 0 THEN
    RAISE EXCEPTION
      'migration sources_contract: refusing to delete the old-named step runs: % have no new-named twin and % differ from it',
      orphans, unequal_twins;
  END IF;
END $$;--> statement-breakpoint

-- ------------------------------------------------- 1. article_revisions --
DROP TRIGGER "article_revisions_mirror_renamed" ON "spideryarn"."article_revisions";--> statement-breakpoint
DROP FUNCTION "spideryarn"."article_revisions_mirror_renamed"();--> statement-breakpoint
ALTER TABLE "spideryarn"."article_revisions" DROP COLUMN "citations";--> statement-breakpoint
ALTER TABLE "spideryarn"."article_revisions" DROP COLUMN "debate";--> statement-breakpoint
ALTER TABLE "spideryarn"."article_revisions" DROP COLUMN "debate_claims";--> statement-breakpoint

-- ------------------------------------------------ 2. revision_step_runs --
-- The mirror trigger BEFORE the delete: with it there, deleting an old-named
-- row deletes its new-named twin too, which is every such run there is.
DROP TRIGGER "revision_step_runs_mirror_renamed" ON "spideryarn"."revision_step_runs";--> statement-breakpoint
DROP FUNCTION "spideryarn"."revision_step_runs_mirror_renamed"();--> statement-breakpoint
DROP FUNCTION "spideryarn"."step_name_partner"(text);--> statement-breakpoint
DELETE FROM "spideryarn"."revision_step_runs" WHERE "step_name" IN ('citations', 'debate', 'debate-claims');--> statement-breakpoint
ALTER TABLE "spideryarn"."revision_step_runs" DROP CONSTRAINT "revision_step_runs_step";--> statement-breakpoint
ALTER TABLE "spideryarn"."revision_step_runs" ADD CONSTRAINT "revision_step_runs_step" CHECK ("spideryarn"."revision_step_runs"."step_name" in ('fetch','metadata','extract','blocks','matter','structure','labels','assets','arc','tweets','glossary','quotes','skim','ideas','timeline','quiz','faq','relations','explanations','sketch','illustrated','reception','sources-claims','bibliography','citation-blurbs','situate','sources-digest','crossrefs','simple'));--> statement-breakpoint

-- ------------------------------------------------------ 3. chat_threads --
-- `chat_threads_origin_debate` held an old `debate` origin to one of two
-- shapes: a lens, now Reception's, or a block and its words, now Claims'. The
-- two checks that stay, `_origin_reception` and `_origin_sources_claims`, hold
-- each rewritten row to its shape as it is written.
ALTER TABLE "spideryarn"."chat_threads" DROP CONSTRAINT "chat_threads_origin_debate";--> statement-breakpoint
ALTER TABLE "spideryarn"."chat_threads" DROP CONSTRAINT "chat_threads_origin_lens_debate_only";--> statement-breakpoint
ALTER TABLE "spideryarn"."chat_threads" DROP CONSTRAINT "chat_threads_origin_mode";--> statement-breakpoint
ALTER TABLE "spideryarn"."chat_threads" DROP CONSTRAINT "chat_threads_origin_item";--> statement-breakpoint
UPDATE "spideryarn"."chat_threads" SET "origin_mode" = CASE
    WHEN "origin_mode" = 'citations' THEN 'bibliography'
    WHEN "origin_lens" IS NOT NULL THEN 'reception'
    ELSE 'sources-claims' END
 WHERE "origin_mode" IN ('citations', 'debate');--> statement-breakpoint
ALTER TABLE "spideryarn"."chat_threads" ADD CONSTRAINT "chat_threads_origin_lens_reception_only" CHECK ("spideryarn"."chat_threads"."origin_lens" is null or "spideryarn"."chat_threads"."origin_mode" = 'reception');--> statement-breakpoint
ALTER TABLE "spideryarn"."chat_threads" ADD CONSTRAINT "chat_threads_origin_mode" CHECK ("spideryarn"."chat_threads"."origin_mode" is null or "spideryarn"."chat_threads"."origin_mode" in ('reception','sources-claims','summary','glossary','bibliography','ideas','quiz','cite-check','situate','sources-digest'));--> statement-breakpoint
ALTER TABLE "spideryarn"."chat_threads" ADD CONSTRAINT "chat_threads_origin_item" CHECK ("spideryarn"."chat_threads"."origin_mode" is null or "spideryarn"."chat_threads"."origin_mode" not in ('glossary','bibliography','ideas','situate','sources-digest','summary') or ("spideryarn"."chat_threads"."origin_item_id" is not null and "spideryarn"."chat_threads"."origin_quote" is not null and "spideryarn"."chat_threads"."origin_block_id" is null and "spideryarn"."chat_threads"."origin_lens" is null));--> statement-breakpoint

-- ---------------------------------------------- 4. sources_claim_checks --
-- The view of the old name, then each constraint and the index renamed in
-- place. The primary key's index is renamed with it. `_owner_fk` is the
-- hand-written one (drizzle/20261009020028_debate_claim_checks.sql).
DROP VIEW "spideryarn"."debate_claim_checks";--> statement-breakpoint
ALTER TABLE "spideryarn"."sources_claim_checks" RENAME CONSTRAINT "debate_claim_checks_article_id_id_pk" TO "sources_claim_checks_article_id_id_pk";--> statement-breakpoint
ALTER TABLE "spideryarn"."sources_claim_checks" RENAME CONSTRAINT "debate_claim_checks_article_id_articles_id_fk" TO "sources_claim_checks_article_id_articles_id_fk";--> statement-breakpoint
ALTER TABLE "spideryarn"."sources_claim_checks" RENAME CONSTRAINT "debate_claim_checks_owner_fk" TO "sources_claim_checks_owner_fk";--> statement-breakpoint
ALTER TABLE "spideryarn"."sources_claim_checks" RENAME CONSTRAINT "debate_claim_checks_id_format" TO "sources_claim_checks_id_format";--> statement-breakpoint
ALTER TABLE "spideryarn"."sources_claim_checks" RENAME CONSTRAINT "debate_claim_checks_status" TO "sources_claim_checks_status";--> statement-breakpoint
ALTER TABLE "spideryarn"."sources_claim_checks" RENAME CONSTRAINT "debate_claim_checks_attempt_while_pending" TO "sources_claim_checks_attempt_while_pending";--> statement-breakpoint
ALTER TABLE "spideryarn"."sources_claim_checks" RENAME CONSTRAINT "debate_claim_checks_results_only_done" TO "sources_claim_checks_results_only_done";--> statement-breakpoint
ALTER INDEX "spideryarn"."debate_claim_checks_one_pending" RENAME TO "sources_claim_checks_one_pending";--> statement-breakpoint

-- ------------------------------------------------- 5. rate_limit_events --
-- Rewritten, not deleted: the limiter counted both words against one allowance.
ALTER TABLE "spideryarn"."rate_limit_events" DROP CONSTRAINT "rate_limit_events_bucket";--> statement-breakpoint
UPDATE "spideryarn"."rate_limit_events" SET "bucket" = 'sources-claim-check' WHERE "bucket" = 'debate-check';--> statement-breakpoint
ALTER TABLE "spideryarn"."rate_limit_events" ADD CONSTRAINT "rate_limit_events_bucket" CHECK ("spideryarn"."rate_limit_events"."bucket" in ('link-preview-fetch', 'link-summary-fill', 'citation-find', 'shelf-topics', 'upload-source-guess', 'citation-investigate', 'dig-deeper', 'feedback-notice', 'help-chat', 'sources-claim-check', 'related-work-search', 'citation-web-note', 'situate', 'cite-check', 'sources-digest'));--> statement-breakpoint

-- ------------------------------------------- 6. stale_notice_dismissals --
-- No rewrite. Production had no row in the three old words on 2026-12-27 and
-- nothing writes one, so if there is one the new CHECK refuses it and the whole
-- migration rolls back.
ALTER TABLE "spideryarn"."stale_notice_dismissals" DROP CONSTRAINT "stale_notice_dismissals_mode";--> statement-breakpoint
ALTER TABLE "spideryarn"."stale_notice_dismissals" ADD CONSTRAINT "stale_notice_dismissals_mode" CHECK ("spideryarn"."stale_notice_dismissals"."mode" in ('glossary', 'ideas', 'faq', 'timeline', 'simple', 'bibliography', 'tweets', 'reception', 'sources-claims', 'quotes', 'skim', 'search', 'sketch', 'illustrated', 'promises', 'claims'));
