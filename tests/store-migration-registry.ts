/**
 * **Three records about the test files, each with its own guard** in
 * [store-migration-registry.test.ts](store-migration-registry.test.ts):
 *
 * - `STORE_CONVERSIONS`: the suites converted from the filesystem store to
 *   Postgres, and how much mutation evidence each one carried.
 * - `TEST_LANES`, with `LANES_BEYOND_THE_SCAN`: which vitest project each
 *   Postgres suite runs in. `vitest.config.ts` imports this one.
 * - `OWNER_AUDIT`: every fixed owner uuid a Postgres suite names, and whether
 *   it needs an `auth.users` row.
 *
 * The guards prove each list is complete. **They cannot prove a verdict in it
 * is right**, so a green run is not coverage.
 *
 * The file is named for the migration it began with
 * (docs/plans/260903f-delete-the-spideryarn-store-flag-and-the-filesystem-store.md).
 * That inventory, `STORE_MIGRATION`, was deleted on 2026-12-24: the work it
 * listed was finished on 2026-09-06.
 */

/* ------------------------------------------------------------------------- */

/**
 * **What a conversion left behind, per file.**
 *
 * Historical and monotone: a conversion happened on a date, and no later stage
 * un-happens it.
 *
 * **`stage` rather than a field named for one stage**, because B, C and D all
 * converted files.
 *
 * ## What is recorded here, and what is deliberately not
 *
 * **This records only *that* the conversion happened, and how much evidence it
 * left.** Which mutation was run, what the run printed, what it does not cover
 * — all of that lives in the test file, beside the assertion it bears on, and
 * is deliberately not copied here: one fact, one home.
 *
 * ## The counts, which are the frozen cohort and not a threshold
 *
 * The plan's answer to the guard's third hole was *"the fix is not a fourth
 * threshold"*, and these are not one. A threshold is a number somebody picked;
 * these are a **measurement of each file taken at its conversion**, so the
 * guard compares a file against its own past rather than against a floor
 * somebody guessed. That is what makes each individual marker load-bearing: the
 * hole Sol reproduced was that renaming ten of eleven markers left the file
 * satisfying *"at least one of each, somewhere"*, and no rule of that shape can
 * see a marker go missing.
 *
 * Directions chosen so the honest edit is always the green one:
 *
 * - `mutations` / `blindSpots` are **floors**. Evidence is monotone, so adding
 *   a mutation is free and removing one is loud.
 * - `blocksWithoutJudgement` is a **ceiling**, and a ratchet. See below.
 */
export interface Conversion {
  /** ISO date the conversion landed. */
  readonly date: string;
  /** The plan stage that did it — `"B"`, `"B2"`, and later `"C"`, `"D"`, `"E"`. */
  readonly stage: string;
  /**
   * Anchored `**Mutation.**` markers the file carried when it converted.
   * A floor: the guard fails if the file now has fewer.
   */
  readonly mutations: number;
  /** Anchored `**Blind to.**` markers, same day, same rule. */
  readonly blindSpots: number;
  /**
   * **The arrears on stage B3's per-`describe` rule, and a ratchet.**
   *
   * The rule the plan states is *one mutation per store-touching `describe`,
   * and the blocks that need none say why in their own headers*. Measured
   * against the tree on 2026-09-04, **that convention is B2's, not B's**: of
   * `routes.test.ts`'s 18 top-level blocks, 15 carry a `**Mutation.**` or a
   * `**No mutation…**` judgement; of the other 25 files' 82 blocks, **9 do**.
   * The stage-B files write their evidence per *file* — often in the file's own
   * header docstring — rather than per block.
   *
   * So the rule cannot be switched on as an equality today without reddening
   * 25 suites at once, and this number is the honest way to hold it anyway: the
   * count of this file's top-level blocks carrying no judgement, frozen, and
   * checked as a **maximum**. A block added to a converted file without a
   * judgement pushes the count up and fails; writing a judgement for an
   * existing block pushes it down and the record is edited to match. **A new
   * conversion records `0`** and is therefore born under the full rule.
   *
   * The debt it names is 76 blocks across 26 files, measured 2026-09-04 by
   * running the guard. Paying it down is what turns this field into a line of
   * zeroes and the ratchet into the equality.
   */
  readonly blocksWithoutJudgement: number;
}

/**
 * Every file a stage of this plan converted onto Postgres, keyed by
 * repository-relative path, alphabetical.
 *
 * Twenty-six on 2026-09-04: stage B's twenty-five, plus `routes.test.ts`, which
 * was large enough to become its own stage B2.
 */
export const STORE_CONVERSIONS: Readonly<Record<string, Conversion>> = {
  "tests/all-skipped-publication-log.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 2, blindSpots: 2, blocksWithoutJudgement: 1 },
  "tests/article-cache-call-site.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 2, blindSpots: 2, blocksWithoutJudgement: 2 },
  /* Three blocks added on 2026-10-07 (seventh sweep, C4/B), each with its
     own mutation and its own blind spot, so the arrears stay at three. */
  "tests/chat-anchor-route.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 5, blindSpots: 5, blocksWithoutJudgement: 3 },
  "tests/chat-live-ticket-route.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 2, blindSpots: 3, blocksWithoutJudgement: 4 },
  "tests/chat-live-turn.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 2, blindSpots: 2, blocksWithoutJudgement: 3 },
  "tests/chat-spoken-route.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 4, blindSpots: 2, blocksWithoutJudgement: 4 },
  /**
   * **Stage C's whole cohort**, frozen before the work started from the dynamic
   * witness crossed with `TEST_LANES`: of the twenty-seven files that reached
   * `ai-calls-fs` at run time, this was the only one the redirect's removal
   * could break, because it is the only one that both pinned the flag to
   * `postgres` and lived in the lane where `DATABASE_URL` is poisoned.
   *
   * **The freeze was one file short, and the run is what said so.** With the
   * line removed, `tests/live-session-routes.test.ts` went red too — four cases
   * — because it read its ledger rows back out of a JSONL rather than out of the
   * store. It is recorded above under stage B and its entry is not amended: the
   * counts there are what that file carries, and this sentence is where the
   * stage-C edit to it is written down.
   */
  "tests/cost-store-under-test.test.ts":
    { date: "2026-09-05", stage: "C", mutations: 2, blindSpots: 2, blocksWithoutJudgement: 0 },
  /**
   * **Stage D's cohort, and its shape is different from B's and C's.**
   *
   * D's lever is not a set of files: it is one import in one helper.
   * [helpers/load-article.ts](helpers/load-article.ts) built a
   * `createFsArtifactStore` over the fixture root and handed it to
   * `copyArtefacts` as the **source**, and 56 test files executed
   * `createFsArtifactStore` at run time while only 14 named it — the other ~42
   * inherited it from that line, through `scratchArticleInPg`. So the entry
   * below for a *helper* is the largest single conversion in this plan, and the
   * ~42 files it frees are not listed here because **none of them was edited**.
   * `STORE_CONVERSIONS` records files that were changed and what evidence they
   * carry; a file freed by somebody else's change has nothing to show.
   *
   * The other six are the `store-agnostic-fake` rows that named the store
   * directly. Each was handed a filesystem store over a `mkdtemp` directory
   * because that was the cheapest store to construct, and each now takes
   * [helpers/memory-artefacts.ts](helpers/memory-artefacts.ts).
   */
  "tests/helpers/load-article.ts":
    { date: "2026-09-05", stage: "D", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 0 },
  "tests/illustrated-step-registration.test.ts":
    { date: "2026-09-05", stage: "D", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 0 },
  "tests/job-failure.test.ts":
    { date: "2026-09-05", stage: "D", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 0 },
  "tests/jobs-commit-path.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 1, blindSpots: 2, blocksWithoutJudgement: 2 },
  "tests/jobs-walk.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 2, blindSpots: 3, blocksWithoutJudgement: 2 },
  "tests/jobs.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 2, blindSpots: 4, blocksWithoutJudgement: 9 },
  "tests/late-step-on-a-cold-instance.test.ts":
    { date: "2026-09-05", stage: "D", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 0 },
  "tests/list-reconciles-expired.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 3, blindSpots: 2, blocksWithoutJudgement: 1 },
  "tests/live-session-routes.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 6 },
  "tests/one-article-for-one-address.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 2, blindSpots: 2, blocksWithoutJudgement: 2 },
  "tests/owner-jobs.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 2 },
  "tests/quiz-mark-route.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 4, blindSpots: 2, blocksWithoutJudgement: 4 },
  "tests/quiz-step-registration.test.ts":
    { date: "2026-09-05", stage: "D", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 0 },
  "tests/referee-promises-omitted.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 2 },
  "tests/referee-promises-routes.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 2, blindSpots: 2, blocksWithoutJudgement: 1 },
  "tests/referee-criteria-routes.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 4, blindSpots: 4, blocksWithoutJudgement: 1 },
  "tests/referee-mirror-route.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 1 },
  "tests/referee-scan-route.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 3 },
  "tests/retry-is-only-for-a-failed-job.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 1, blindSpots: 2, blocksWithoutJudgement: 2 },
  /**
   * **Stage B2, and the only file in the tree that writes evidence the way the
   * rule asks for it** — fifteen of its eighteen top-level blocks carry a
   * `**Mutation.**` or a `**No mutation…**` judgement, against nine of the
   * other twenty-five files' eighty-two. The three that do not are the store
   * self-check at the top and the two body-validation tables, whose headers
   * argue in prose that there is no store between the request and the refusal
   * but do not say `**No mutation…**`.
   *
   * Counted after B3 closed its two greens, 2026-09-04: the search store's
   * `remove` gained a second run, the thread's waiver became a real mutation and
   * the admin block a second one, so twelve rather than the ten it converted
   * with. Recorded at what the file carries now rather than at what it carried
   * first, because the floor is only worth what the last measurement was.
   */
  "tests/routes.test.ts":
    { date: "2026-09-04", stage: "B2", mutations: 12, blindSpots: 12, blocksWithoutJudgement: 3 },
  "tests/second-job-queues.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 2, blindSpots: 2, blocksWithoutJudgement: 2 },
  "tests/stage-stamp-agreement.test.ts":
    { date: "2026-09-05", stage: "D", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 0 },
  "tests/step-failure-seam.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 6 },
  "tests/term-lookup.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 3 },
  /* Recorded 2026-10-01 (plan 261001p) when its Metadata block gained the
     file's first mutation; it was a Postgres suite from birth, so "converted"
     here means "carries evidence", which is what this record checks. */
  "tests/store-article-thread-stale.test.ts":
    { date: "2026-10-01", stage: "261001p", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 2 },
  "tests/the-query-string-does-not-decide-the-route.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 2, blindSpots: 2, blocksWithoutJudgement: 2 },
  "tests/article-thread.test.ts":
    { date: "2026-09-05", stage: "D", mutations: 1, blindSpots: 1, blocksWithoutJudgement: 0 },
  "tests/upload-records.test.ts":
    { date: "2026-09-04", stage: "B", mutations: 3, blindSpots: 3, blocksWithoutJudgement: 5 },
};

/* ------------------------------------------------------------------------- */

/**
 * Which vitest project a Postgres-touching suite belongs in — 260903e's Stage
 * C, absorbed here as stage T-C.
 *
 * ## What a lane is
 *
 * `private-postgres` — the run mints its own database
 * ([`scripts/db-test-create.ts`](../scripts/db-test-create.ts)) and points
 * `DATABASE_URL` at it, so no dev server, no peer's suite and no residue from a
 * killed run can be inside it. This is where a Postgres suite belongs unless
 * something stops it.
 *
 * `shared-services` — the suite is about either a **Supabase service** or state
 * that exists only in the stack's own database. GoTrue, Storage, Realtime and
 * PostgREST all read `postgres` and cloning the SQL does not redirect them, so
 * a suite that joins their answers to app rows has to run where both halves
 * agree. The migration-ledger guard must read the one ledger every worktree
 * migrates; a fresh private clone would match the current files by construction.
 *
 * `unit` — no database at all, and the ordinary parallel lane. **It is the
 * default and it is not written down**: a file absent from the map below is a
 * unit-lane file, which is most of `tests/`. The variant exists because T-D's
 * third project needs a name. An explicit `unit` *entry* would mean the scan
 * calls a file Postgres-touching and it still needs no database — there is none
 * today, and the guard **refuses one**, deliberately: routing it needs a third
 * case wherever T-D derives its project globs, and a lane the projects cannot
 * route sends a file to a project that creates no database and then fails for a
 * reason nobody can place. Widen both together or neither.
 *
 * ## A file cannot be in two lanes, and that is the compiler's job
 *
 * This is a `Record`, so two entries for one file is TypeScript error 1117 —
 * *"an object literal cannot have multiple properties with the same name"* —
 * rather than something a test has to notice. Watched: duplicating
 * `"tests/store-comments.test.ts"` with the other lane makes `npm run
 * typecheck` refuse the file by name. So
 * [store-migration-registry.test.ts](store-migration-registry.test.ts) polices
 * only the two directions a `Record` cannot: a scanned file with no entry, and
 * an entry for a file the scan no longer finds.
 *
 * ## The five in `shared-services`, and why each
 *
 * - **`tests/auth-user-seeding.test.ts`** — its subject is that a row this repo
 *   writes into `auth.users` is one GoTrue can read back, and it proves it by
 *   calling `GET /auth/v1/admin/users`. The service answers about `postgres`,
 *   so a row seeded into a clone is invisible to the only oracle the file has.
 * - **`tests/seed-admin-signin.test.ts`** — signs in through the Auth service
 *   as `ADMIN_USER_ID_LOCAL`. Same service, same database, and the account it
 *   needs is one `db:seed-dev` put in the shared stack.
 * - **`tests/admin-store.test.ts`** — the one that has to be *reasoned* about
 *   rather than watched, because **it passes in the private lane while checking
 *   nothing**, which is this repo's chronic failure shape. Accounts come from
 *   GoTrue over HTTP (`postgres`, so still non-empty, so its
 *   `users.length > 0` control still fires) and every aggregate beside them is
 *   `?? 0` out of the clone (`src/store/pg-admin.ts`). Its claim is that the
 *   *types* of a real join survive the driver; against a clone the join has one
 *   real side and one empty one, and `typeof 0` is `"number"` however wrong the
 *   number is. Measured green on a private database on 2026-09-03 — which is
 *   the argument for moving it, not against.
 * - **`tests/db-test-create.test.ts`** — the factory's own suite, chosen **by
 *   contract rather than by a red**: it passes
 *   57/57 in the private lane too, because `dumpSharedSchema` hardcodes
 *   `-d postgres` and the host and port do not change. What is wrong is
 *   quieter. `baseUrl()`'s documented job is to mean *the shared database*, and
 *   under a private lane it silently means a clone — so the factory's own suite
 *   would mint siblings of a clone, and T-D's lane would create a database in
 *   order to create databases. The file whose job is to police the factory is
 *   the worst place to leave that ambiguity. Its integration half is
 *   additionally gated on `SPIDERYARN_TEST_DB_FACTORY=1`, and T-D decides
 *   whether the lane sets it.
 * - **`tests/migration-shared-ledger.test.ts`** — its subject is the shared
 *   database's migration ledger: it catches a file edited after any worktree
 *   ran it. A private database freshly migrated from this tree's files would
 *   match by construction and make the test prove nothing. Plan 261031e.
 *
 * **`tests/store-realtime-sessions.test.ts` is deliberately not here**, and
 * 260903e's first list was wrong to include it. Checked rather than inherited:
 * its Postgres half inserts its own two `auth.users` rows through
 * `seedAuthUser` — a database fixture written over the same connection as
 * everything else, **not** a call to the Auth service — and exercises
 * `pgRealtimeSessionStore` over Drizzle. The string `Realtime` in it is the
 * feature's name, and nothing in the file speaks to a Supabase service. It
 * passed in the private lane, first time, unchanged.
 *
 * ## Storage is **not** isolated, and nothing here changes that
 *
 * The private lane clones the SQL. The bucket does not move: `blobStore` talks
 * to the Storage service over HTTP and that service is bound to `postgres`, so
 * two runs share one bucket and `storage.objects` in a clone is permanently
 * empty. Acceptable, because every key this repo writes is content-addressed —
 * two runs writing the same bytes write the same object, and neither can
 * clobber the other's contents. But it is a **stated limitation**, not
 * something a reader should discover: a test that asserts on what the bucket
 * contains, or on it being empty, is not isolated by the private lane and will
 * race a peer.
 *
 * **Two files reach the real bucket, and getting to that number took three
 * goes.** Five suites mention `src/store/blobs.js` at all. Two of them —
 * `tests/illustrated-route.test.ts` and `tests/store-export-bundle.test.ts` —
 * `vi.mock` it, the first to a filesystem blob store over a temp directory and
 * the second to a store that *throws* on any read (`blob store touched: this
 * code path must not read the bucket`), so neither goes near Storage. A third,
 * `tests/store-export-raw.test.ts`, imports only a type. What is left:
 *
 * - `tests/helpers-load-article.test.ts` — calls `blobStore().head()` directly,
 *   to prove the loader *puts* the raw document in the bucket rather than
 *   assuming the backfill already did.
 * - `tests/source-store.test.ts` — calls `storeRawSource(bytes, kind)` with its
 *   default third argument, which is `blobStore()`. Nothing in the file says
 *   "bucket", which is why the first two counts of this list both missed it:
 *   one said three (counting the two mocked files), GPT Sol's review said one
 *   (spotting the mocks but not the default argument). Neither was right, and
 *   the way to see it is to follow what `blobStore()` is *called by*, not what
 *   the test file mentions.
 *
 * ## How the lanes were decided
 *
 * By running, not by reading — 260903e's own instruction, and the reason this
 * map could not be written in stage A. Every entry below was run against a
 * database minted by the factory, one file at a time, under `REQUIRE_POSTGRES=1`
 * so that a skip counted as a failure (no code reads that flag now; `pgReady`
 * throws instead). The results, the tail of suites that
 * assume seeded local state, and what was fixed against what was catalogued are
 * in
 * docs/plans/260903f-delete-the-spideryarn-store-flag-and-the-filesystem-store.md
 * § T-C.
 */
export type TestLane = "private-postgres" | "shared-services" | "unit";

/**
 * Keyed by repository-relative path, alphabetical within each lane.
 *
 * The set of keys is not a judgment: it is whatever
 * [store-migration-registry.test.ts](store-migration-registry.test.ts) § the
 * lane scan finds — every test file that calls `pgReady(`, builds its own `pg`
 * `Pool`/`Client`, or imports a helper that opens a connection. Adding a file
 * that touches Postgres therefore turns that guard red until it is given a lane
 * here.
 *
 * **That scan is a syntactic inventory guard and nothing more**, which is worth
 * knowing before you rely on this list being complete. It reads the text a file
 * contains, so it cannot see an aliased constructor (`new PgPool()`), a helper
 * of a file's own that connects somewhere else, a dynamic `import()`, or a
 * transitive `getDb()` inside application code. The guard's own docstring gives
 * the measurements and says why a transitive-import guard is the wrong answer.
 * **The semantic backstop is T-D's**: the unit project must delete or poison
 * `DATABASE_URL` after `.env.local` has loaded, so a database test that escaped
 * this list fails loudly rather than quietly reaching the shared database.
 */
export const TEST_LANES: Readonly<Record<string, TestLane>> = {
  /* ---- shared-services: bound to the stack's own `postgres` -------------- */

  "tests/admin-store.test.ts": "shared-services",
  "tests/auth-user-seeding.test.ts": "shared-services",
  "tests/db-test-create.test.ts": "shared-services",
  /* Its subject IS the shared database: it reads the ledger every tree on the
     box migrates, to catch a migration file edited after that database ran it.
     On a private database, migrated fresh from the current files, it would
     match by construction. Read-only. docs/postmortems/261031a-…, plan 261031e. */
  "tests/migration-shared-ledger.test.ts": "shared-services",
  "tests/seed-admin-signin.test.ts": "shared-services",

  /* ---- private-postgres: everything else that touches a database --------- */

  "tests/a-claim-that-lost-its-draft.test.ts": "private-postgres",
  /* **Arrived from another worktree the same afternoon this lane was built**,
     and needed no exemption — it seeds an owner through `seed-auth-user`, which
     the scan's `CONNECTING_HELPERS` list now names precisely because of it.

     The order is worth keeping: the poisoned `DATABASE_URL` found it first, by
     failing its `insert into auth.users`, and the predicate was widened
     afterwards so that the *guard* catches the next one instead of a test
     failure. A syntactic manifest and a semantic backstop are not two ways of
     doing the same job — this file is what it looks like when the second one
     feeds the first. */
  "tests/a-long-pdf-is-refused-before-it-is-stored.test.ts": "private-postgres",
  /* The deploy window of plan 261005l: job rows seeded with the keys the build
     before the paper-source resolver wrote, then `enqueue`. The queue only. */
  "tests/a-paper-queued-before-the-resolver.test.ts": "private-postgres",
  /* Storage, not Postgres — see `an-upload-is-queued-…` below. Found by the
     Storage poison on its first full run, which is what a semantic backstop is
     for: Sol read four out of the lane map and running it found two more. */
  "tests/acquire-extract-blocks-end-to-end.test.ts": "private-postgres",
  /* The cost cube's query, 261005a: ledger rows in 2033 under two seeded owners. */
  "tests/admin-costs-store.test.ts": "private-postgres",
  "tests/admin-feedback-store.test.ts": "private-postgres",
  "tests/ai-calls-spend-pg.test.ts": "private-postgres",
  /* Plan 261029l. Its own throwaway article; sets the arc column and loads it. */
  "tests/arc-fits-tree-pg.test.ts": "private-postgres",
  /* Plan 261006i. Claims jobs through the real `claimSession` and reads
     `articles.asked_url` straight back; two cases assert a null stayed null. */
  "tests/asked-url-claim-session.test.ts": "private-postgres",
  /* The two asset routes, 2026-09-06. Postgres for the two seeded articles and
     their manifests; the bucket is a temp directory, mocked at the `blobStore()`
     selector exactly as `illustrated-route` mocks it, so nothing here touches
     Storage. */
  "tests/asset-route.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04. Its header used to say **"no database at
     all, deliberately"**; it now seeds one article and drives a real
     `claimSession` claim over it, so it writes an article, a revision, its
     blocks and a job row under one fixed slug. The private lane is what keeps
     two runs off that slug — the article's line would not fail the second, it
     would make it wait. No GoTrue and no bucket: the owner is the
     dev one the clone already seeds, and the article comes out of the committed
     corpus. */
  "tests/all-skipped-publication-log.test.ts": "private-postgres",
  "tests/all-skipped-publication-refusal.test.ts": "private-postgres",
  /* **Storage, not Postgres — and a lane all the same.** GPT Sol found four
     files in the unit lane reaching the real shared Supabase bucket over HTTP
     (2026-09-04). This one PUTs a staging object and has the route HEAD it
     back. `private-postgres` is the only lane that both leaves `SUPABASE_URL`
     alone and serialises, so two of these files cannot collide inside one run.
     `LANES_BEYOND_THE_SCAN` below carries the per-file reason. */
  "tests/an-upload-is-queued-only-once-its-bytes-arrive.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and it needs the private lane more than
     most: it seeds an article and then *publishes* three revisions of it
     through the real `claimSession`, so it writes articles, revisions, step
     runs and job rows under one fixed slug. Two concurrent runs would be two
     walks over one article's line — and `claim` refuses while an older active
     job holds the slug, so the second would not fail, it would hang until its
     bounded loop gave up. No GoTrue and no bucket: the owner is the dev one the
     clone already seeds, and the article comes out of the committed corpus. */
  "tests/article-cache-call-site.test.ts": "private-postgres",
  /* Stage C of the permanent-delete plan, 2026-09-06. It seeds its own owner,
     its own article, its own jobs and its own ledger rows, and one of its cases
     deliberately races a delete against an enqueue on a **third** connection it
     takes out of `pgReady`'s pool. Two concurrent runs of that against one
     database would contend on the same fixed slug and the same `billing_accounts`
     row, so the private lane is not a preference here — it is what makes the
     race the test is measuring the only race in it. No GoTrue and no bucket. */
  "tests/article-delete-pg.test.ts": "private-postgres",
  "tests/article-rows-snapshot.test.ts": "private-postgres",
  /* 261004h stage 2: the registry backfill's apply and dry run. It writes
     revision columns under `ADMIN_USER_ID_LOCAL`, holds a row lock in a second
     connection, and deletes its own slugs by prefix. No GoTrue and no bucket. */
  "tests/backfill-registry-facts-pg.test.ts": "private-postgres",
  /* 261001a stage 1: the bibliographic cache and its politeness rows. Those
     tables are ownerless and this file resets all three between cases, which a
     shared database must never have done to it mid-run. */
  "tests/bibliographic-pg.test.ts": "private-postgres",
  /* 261017h stage 3b: the notes on cited works — the successor a Bibliography's
     publication queues, and real jobs claimed, run and published. Its own
     owner and slug prefix, under the run lock. No GoTrue and no bucket. */
  "tests/citation-blurbs-pg.test.ts": "private-postgres",
  /* 261017h stage 3c: a note read back by the owner's `loadBibliography` and by
     a visitor's public query. One scratch article, the column written
     directly. No GoTrue and no bucket. */
  "tests/citation-blurbs-read-pg.test.ts": "private-postgres",
  /* 261018o stage 2: a web note on one cited work, kept and read back by
     the store and the owner's `loadBibliography`. One scratch article, its
     list written directly. No GoTrue and no bucket. */
  "tests/citation-web-notes-pg.test.ts": "private-postgres",
  "tests/citation-web-note-route.test.ts": "private-postgres",
  /* Plan 261227b: the migration that finishes the Sources rename, replayed against history. */
  "tests/sources-contract-migration.test.ts": "private-postgres",
  /* Plan 261227e: the migration that finishes the Thread rename and drops the old Dig deeper table (plan 261228a), replayed against history. */
  "tests/thread-contract-migration.test.ts": "private-postgres",
  /* Plan 261227e: a job queued as `tweets`, and the key it shares with a new one. */
  "tests/thread-old-names.test.ts": "private-postgres",
  /* Plan 261011g: the old Referee Claims store's statements through the `referee_claims` view. */
  "tests/referee-promises-expand-pg.test.ts": "private-postgres",
  "tests/billing-admission.test.ts": "private-postgres",
  "tests/billing-checkout.test.ts": "private-postgres",
  /* Stage 3b's, arriving from this worktree rather than from `dev`, and caught
     by the same guard for the same reason. It calls `pgReady`, seeds its own
     owner and its own two tiers, and its oracle is rows it writes itself — so
     the private lane is right and nothing in it needs the shared stack. */
  /* Stage 5's, 2026-09-05: a public article costs half a slot. It calls
     `pgReady`, seeds its own owner and writes its own articles and ledger rows,
     and its oracle is those rows — so the private lane is right and nothing in
     it needs the shared stack. */
  "tests/billing-points.test.ts": "private-postgres",
  /* 260930k: High-powered AI as a second charged row. `pgReady`, its own two
     seeded owners, its own articles, ledger rows and one inactive tier, and its
     oracle is those rows — the private lane, as billing-points. */
  "tests/billing-high-power.test.ts": "private-postgres",
  /* 261001m Stage 2: a minimal paper at a hundredth of an article. `pgReady`,
     its own two seeded owners, its own articles, ledger rows and jobs, and its
     oracle is those rows — the private lane, as billing-points. */
  "tests/billing-minimal.test.ts": "private-postgres",
  /* Plan 261020b: the long-PDF ledger, with its own seeded reader and barrier
     tests holding real rows; and the fetch step pricing an upload, Storage too. */
  "tests/billing-long-documents-db.test.ts": "private-postgres",
  "tests/long-pdf-fetch-step.test.ts": "private-postgres",
  "tests/long-pdf-fetch-matrix.test.ts": "private-postgres",
  /* Plan 261024p: the fetch step following a piece's pages, then the parts
     through the real adapter, the revision copy and the source scan — rows of
     its own and Storage too. */
  "tests/multi-page-fetch-step.test.ts": "private-postgres",
  /* 261001m Stage 3: the thin article. `pgReady`, its own two seeded readers,
     and uploads through the real routes — so Storage too, as
     `an-upload-is-queued-…` below — and its oracle is the rows it wrote. */
  "tests/minimal-paper.test.ts": "private-postgres",
  "tests/billing-quota-adjustment.test.ts": "private-postgres",
  "tests/billing-quota-race.test.ts": "private-postgres",
  "tests/billing-settlement.test.ts": "private-postgres",
  "tests/billing-tiers.test.ts": "private-postgres",
  /* 260930i: the sync announcing an upgrade. It calls `pgReady`, seeds its own
     owner and its own two tiers, and its oracle is what the real sync wrote. */
  "tests/billing-upgrade-notice.test.ts": "private-postgres",
  /* 260930i: the sign-up ledger. `pgReady`, its own two seeded accounts, and
     its oracle is the ledger's rows. */
  "tests/reader-arrivals.test.ts": "private-postgres",
  /* 261001m: the Learn fold migration, run statement by statement inside a
     transaction it always rolls back. `pgReady`, its own two articles. */
  "tests/learn-one-thread-migration.test.ts": "private-postgres",
  /* 261006a: the thread kind `remember` → `learn`, replayed the same way
     against the schema of the day before. `pgReady`, its own three articles. */
  "tests/learn-kind-migration.test.ts": "private-postgres",
  /* 261020m: Tutorial folded into Recall, replayed the same way against the
     schema of the day before. `pgReady`, its own three articles. */
  "tests/tutorial-fold-migration.test.ts": "private-postgres",
  /* 261002b: a job row written under a retired step name reads back under the new one. */
  "tests/retired-step-names.test.ts": "private-postgres",
  "tests/billing-usage-route.test.ts": "private-postgres",
  /* 261001m: gift vouchers. `pgReady`, its own seeded owners minted per run,
     and the Auth lookup replaced — nothing reaches GoTrue, so the private
     clone is enough. */
  "tests/billing-vouchers.test.ts": "private-postgres",
  /* 261001p: the voucher emails' outbox. The same shape as the file above, with
     a stem of its own; every send goes to an injected fetch, never Resend. */
  "tests/billing-voucher-emails.test.ts": "private-postgres",
  /* 261007j: a voucher's starter article. The same shape again, with its own
     stem and its own articles, minted per run; the Auth lookup replaced. */
  "tests/voucher-starter.test.ts": "private-postgres",
  /* 261010c: author gifts. The same shape as the file above — its own stem,
     its own articles minted per run, the Auth lookup replaced, every send to
     an injected fetch, and the after-response lookup replaced by a recorder. */
  "tests/author-gifts.test.ts": "private-postgres",
  /* 261021j: a gift's article prepared — the main-mode jobs queued and High-
     powered AI switched on. The author gifts' shape: its own stem, owner and
     articles minted per run, the Auth lookup replaced, no email sent, and the
     queued jobs swept by its slug prefix after every case. */
  "tests/gift-prep.test.ts": "private-postgres",
  /* Plan 261010c, stage 2: its own scratch article, a gift and lookups on it,
     and the ledger rows a fake call writes under the lookup's run id. */
  "tests/author-lookup-start.test.ts": "private-postgres",
  /* 261011n: an article passing between accounts. The author gifts' shape — its
     own stem, owners and articles minted per run, the Auth lookup and listing
     replaced — plus the `information_schema` scan, which reads only the schema. */
  "tests/article-transfer.test.ts": "private-postgres",
  /* 261019n § Part 3: view as. The same shape — its own stem, owners and
     articles minted per run, the Auth lookup replaced — plus writes refused by
     the read-only pool, counted on rows tagged with this run. */
  "tests/view-as-gate.test.ts": "private-postgres",
  /* 261011n § D3: a voucher's claim moving its starter. The same shape — its
     own stem, owners, articles and vouchers minted per run, the Auth lookup
     replaced, the creator's notice not queued. */
  "tests/claim-starter-article.test.ts": "private-postgres",
  "tests/blocks-baseline.test.ts": "private-postgres",
  "tests/candidates-route.test.ts": "private-postgres",
  "tests/chat-anchor.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the lane follows from what it now
     seeds rather than from what it asserts: `scratchArticleInPg` writes an
     article, a revision and its blocks under the throwaway slug, and the route
     writes conversations against them. Nothing here goes near GoTrue or the
     Storage bucket — the model is stubbed and the article comes out of the
     committed corpus — so the private clone is enough, and it is what keeps the
     `chat_threads` rows of two concurrent runs out of each other's `load()`. */
  "tests/chat-anchor-route.test.ts": "private-postgres",
  "tests/chat-library-exclusion.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and this one has a second writer the
     other chat route suites do not: the ticket journals a `realtime_sessions`
     row before the token leaves the server, owned by `TEST_OWNER` and so
     depending on that account existing in `auth.users`. The private lane's
     setup seeds exactly those accounts, and it writes the rows over SQL rather
     than through the Auth service — nothing here talks to GoTrue — so
     `shared-services` would buy nothing while the clone keeps a growing journal
     of stub sessions out of the shared stack's own. */
  "tests/chat-hint-opened-route.test.ts": "private-postgres",
  /* Its sibling's lane, for its reason: it seeds `SOMEBODY_ELSE` over SQL. */
  "tests/chat-delete-from-route.test.ts": "private-postgres",
  "tests/chat-live-ticket-route.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04. The lane is decided by what the cases do
     rather than by what they seed: each one leaves a model call hanging open
     and then aborts it, and the rows it is asserting about — a reply that must
     still be `pending`, and one that must have reached `done` — are read back
     while another case may be halfway through the same sequence. On a shared
     database a neighbour's answer under the same thread id would be
     indistinguishable from a regression. No GoTrue and no Storage: the article
     is the committed corpus and the provider is stubbed. */
  "tests/chat-live-turn.test.ts": "private-postgres",
  /* Written 2026-09-05 for `chat_messages.help`. Same shape and same reasons as
     `chat-anchor-route.test.ts` beside it: `postgres` pinned before any import,
     the article seeded through `scratchArticleInPg`, the model stubbed. It
     reads conversations back with `chatStore.load` after every post and asserts
     on the first thread in the list, which is an assertion a neighbouring run
     writing to the same `chat_threads` could falsify without touching this
     file. */
  "tests/chat-help-route.test.ts": "private-postgres",
  /* Plan 261020ac. chat-help-route's harness and its lane: it reads the first
     thread back with `chatStore.load`, and adds reading time to its own
     scratch article. */
  "tests/chat-reading-route.test.ts": "private-postgres",
  /* Plan 261011z. chat-help-route's harness and its lane: it reads the first
     thread back with `chatStore.load` after every post. */
  "tests/chat-modality-route.test.ts": "private-postgres",
  /* Plan 261012d. chat-help-route's harness and its lane: it reads the first
     thread back with `chatStore.load` and asserts on rows it wrote. */
  "tests/chat-mentions-route.test.ts": "private-postgres",
  /* Plan 261005i. The anchor route suite's harness and its lane: it reads
     conversations back with `chatStore.load` and asserts a refused request
     left none. */
  "tests/chat-origin-route.test.ts": "private-postgres",
  "tests/chat-visible-route.test.ts": "private-postgres",
  "tests/chat-route.test.ts": "private-postgres",
  /* Plan 261009 (high-powered chat ceiling). chat-route's harness: it reads the
     thread back with `chatStore.load` and asserts on the answer it wrote. */
  "tests/chat-truncated-stored.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the lane follows from the read-backs
     rather than from the writes: three cases go and look in the store, and two
     of them assert a `load()` is **empty**. An emptiness assertion is the one
     shape a neighbouring run can falsify without touching this file at all, so
     the private clone is not merely tidiness here — it is what makes those two
     refusals mean what they say. Nothing goes near GoTrue or the Storage
     bucket: no model is called and the article comes out of the committed
     corpus. */
  "tests/chat-spoken-route.test.ts": "private-postgres",
  /* Written 2026-09-08 for the chat slice of the `AUTH_ROUTES` migration
     (docs/plans/260908a-chat-and-live-sessions-join-the-route-table.md). It
     seeds two conversations under a slug of its own and asserts, after the
     route deletes one, that the store kept **exactly** the other — an exact
     list rather than a membership check, which a neighbouring run writing to
     `chat_threads` under the same slug could falsify. No model is called, so no
     ledger row — but it does reach the Storage bucket, through
     `scratchArticleInPg` → `loadArticleIntoPg` → `storeRawSource` for the
     fixture's `raw.json`. That does not change the lane: the write is
     content-addressed and nothing here asserts on bucket state. (An earlier
     draft of this comment said Storage was untouched, copied from the neighbour
     above without checking; GPT Sol, 260908a stage 1 review § F6.) */
  "tests/chat-thread-delete-route.test.ts": "private-postgres",
  "tests/checkpoints-durable-resume.test.ts": "private-postgres",
  "tests/claim-session-postgres.test.ts": "private-postgres",
  /* Written 2026-09-11 for the Comments slice of the `AUTH_ROUTES` migration
     (docs/plans/260911b-comments-join-the-route-table.md). It ages its own
     comment's lease and sweeps its own slug; no model is called. It reaches
     Storage the way its neighbour above does, through `scratchArticleInPg`. */
  "tests/comment-answer-stream-lifetime.test.ts": "private-postgres",
  "tests/comment-referee-mark.test.ts": "private-postgres",
  /* Plan 261003e. A highlight's colour through the route, the store, raw SQL
     and the rollback exporter, on its own scratch slug; no model is called. It
     reaches Storage the way its neighbours do, through `scratchArticleInPg`. */
  "tests/comment-colour.test.ts": "private-postgres",
  /* Plan 261011f. A note's major/minor sort through the route, the store, raw
     SQL and the rollback exporter, on its own scratch slug; no model is called. */
  "tests/comment-severity.test.ts": "private-postgres",
  /* Plan 261001p. Seeds one article and one answered comment, and reads the
     row back after a refused Dig deeper to show it was left alone — a read
     a neighbour answering the same slug could falsify. No model is called. */
  "tests/dig-deeper-comment.test.ts": "private-postgres",
  /* Plan 261008i stage 3. Claims' checks through the routes and the
     store: seeds its own scratch articles, writes the list onto the revision
     in SQL, and races two reservations on two connections, so it needs a
     database of its own. The allowance and the search are stubbed; no model
     is called. */
  "tests/sources-claim-checks-routes.test.ts": "private-postgres",
  "tests/comment-sweep.test.ts": "private-postgres",
  "tests/corpus-lock.test.ts": "private-postgres",
  /* 2026-09-05. Its second block drives a collector whose sink is `costStore`,
     so a settled call becomes a real row and a late one becomes nothing — which
     is the asymmetry `lateCalls` exists to report and cannot be shown against a
     store nothing selects. It was written against `fsCostStore` for a day and
     the import-graph guard is what said so. */
  /* The cost analysis's two reads, 261005a stage 3: ledger rows in July 2033
     under two seeded owners, like tests/admin-costs-store.test.ts. */
  "tests/cost-detail-store.test.ts": "private-postgres",
  "tests/cost-ledger-shortfall.test.ts": "private-postgres",
  /* Stage C, 2026-09-05. A `unit`-lane file until the redirect it asserted
     went away; what it asserts now is *which database* the ledger lands in,
     and that needs one. */
  "tests/cost-store-under-test.test.ts": "private-postgres",
  "tests/created-at-on-action-tables.test.ts": "private-postgres",
  "tests/db-error-scrub.test.ts": "private-postgres",
  "tests/db-referee-criteria.test.ts": "private-postgres",
  "tests/db-schema-drift.test.ts": "private-postgres",
  "tests/db-schema.test.ts": "private-postgres",
  "tests/db-transaction-errors.test.ts": "private-postgres",
  /* It deletes revisions, so the private lane is the only acceptable one: two
     fixed slugs whose articles it creates and whose drafts it sweeps, two
     concurrent transactions per race case, and a delete that must never be
     pointed at a database a dev server is using. */
  "tests/draft-sweep-on-step-start.test.ts": "private-postgres",
  "tests/enqueue-drives-what-it-queues.test.ts": "private-postgres",
  "tests/enqueue-owns-the-article.test.ts": "private-postgres",
  "tests/event-times.test.ts": "private-postgres",
  "tests/quiz-job-carries-the-reading-goal.test.ts": "private-postgres",
  "tests/export-route.test.ts": "private-postgres",
  "tests/feedback-store.test.ts": "private-postgres",
  /* Question ids minted per run, deleted after; no owner (plan 261021h). */
  "tests/feedback-questions-publish.test.ts": "private-postgres",
  /* Owners minted per run under its own stem; plan 261002f. */
  "tests/feedback-shipped-emails-ledger.test.ts": "private-postgres",
  /* The first inbound rate limiter, and the lane follows from what it
     counts: `rate_limit_events` rows per owner in a rolling hour. A peer
     run sharing the stack's database and the same seeded owner would add
     fills this file never made, and a cap suite that counts somebody
     else's traffic fails for a reason nobody can reproduce. It seeds two
     owners over SQL and needs neither GoTrue nor a bucket. */
  "tests/fetch-allowance.test.ts": "private-postgres",
  "tests/find-article.test.ts": "private-postgres",
  /* Seeds one corpus article under a per-run slug, owned by `DEV_OWNER_ID` (a
     row the private clone already seeds), then rewrites that revision's
     artefact columns and `revision_step_runs` rows over SQL and asks
     `stepIsDone` and `articleMetadata` about them. No model, no GoTrue, no
     bucket. */
  "tests/freshness-deciders-agree.test.ts": "private-postgres",
  /* Seeds one article and reads it; the provider is a stubbed `fetch`, so the
     only Postgres writes are the seed and the spend ledger's row per call. */
  "tests/glossary-asked-term-stream-route.test.ts": "private-postgres",
  /* Seeds two articles, writes lookups and deletes one article mid-stream;
     the provider is a stubbed `fetch`. */
  "tests/glossary-lookup-stream-route.test.ts": "private-postgres",
  /* Seeds one article, writes a bibliography artefact and find rows through the
     real find store, and reads the finds back through the bibliography GET. */
  "tests/citation-finds-read-back-pg.test.ts": "private-postgres",
  /* Reception's *Cited by* (261004h): seeds four articles for two owners, clears
     the ownerless `citation_index_lookups` and resets the limiter's rows between
     cases — which no shared database may have done to it mid-run — and drives
     `GET /api/citers/:slug` with the fetcher replaced. No model, no network. */
  "tests/citation-index-pg.test.ts": "private-postgres",
  /* Sources' Not cited (261011ac): seeds three articles for two owners, writes
     a Bibliography onto two, clears `related_work_searches`, the bucket's
     `rate_limit_events` and the limiter's rows between cases, and drives
     `GET` and `POST /api/related-work/:slug` with the fetcher replaced. No
     model, no network. */
  "tests/related-work-pg.test.ts": "private-postgres",
  /* Seeds six articles for two owners — private, public, archived, unreadable —
     and reads Citations' in-Spideryarn candidates back as each. No model is called. */
  "tests/cited-in-spideryarn-pg.test.ts": "private-postgres",
  /* Seeds three articles and drives the reading-time GET and POST through the
     route, reading rows back out of `reading_time`. No model is called. */
  "tests/reading-time-route.test.ts": "private-postgres",
  /* Seeds four articles and drives the place on reading time's POST and the
     owner's article GET, reading `reading_place` back. No model is called. */
  "tests/reading-place-route.test.ts": "private-postgres",
  /* Seeds one article, writes reading time, and checks the shelf pie's cached
     words against the masthead's own computation, and when they go stale. No
     model is called. */
  "tests/read-so-far-shelf.test.ts": "private-postgres",
  /* Seeds three articles, writes a two-entry glossary on each, and drives the
     glossary hide PUT and DELETE and the owner's GET through the route,
     reading rows back out of `glossary_hidden_entries`. No model is called. */
  "tests/glossary-hidden-route.test.ts": "private-postgres",
  /* Seeds three articles, writes a Skim route on two, and drives the profile
     notice's dismissal POST and the owner's GET through the route, reading the
     two `articles` columns back. No model is called. */
  "tests/skim-profile-notice-route.test.ts": "private-postgres",
  /* Seeds three articles and drives the stale-notice dismissal POST and GET
     through the route, reading rows back out of `stale_notice_dismissals`. No
     model is called. */
  "tests/stale-notices-route.test.ts": "private-postgres",
  /* Seeds three articles with a quiz each and drives the quiz mark POST and
     the owner's GET through the route, reading rows back out of
     `quiz_attempts`. The marker is a script; no model is called. */
  "tests/quiz-attempts-route.test.ts": "private-postgres",
  /* Seeds two articles, one without a quiz, and drives the quiz, crossrefs
     and citations GETs through the route, with and without the header that
     asks for `200 null`. No model is called. */
  "tests/none-yet-is-not-a-404-route.test.ts": "private-postgres",
  /* Seeds one article, writes its `situate` column, drives the owner's GET
     and takes the `situate` allowance against the real table. No model. */
  "tests/situate-pg.test.ts": "private-postgres",
  /* Seeds two articles, writes a purpose on each, and drives the command
     bar's suggest POST and the reader GET through the route. The model's
     address is stubbed; no model is called. */
  "tests/command-suggest-route.test.ts": "private-postgres",
  /* Seeds three articles, writes a glossary on each, and drives adding a
     looked-up term, hiding it, the owner's read and the public read, reading
     rows back out of `glossary_lookups`. No model is called. */
  "tests/glossary-added-term.test.ts": "private-postgres",
  /* Chat's `reader_notes` tool, 261003l. Seeds two articles under two owners,
     writes comments and a finished conversation on each through the stores, and
     runs the tool (and Live's tool endpoint) as one owner against the other's
     slug and thread id. No model is called. */
  "tests/reader-notes-owner-isolation.test.ts": "private-postgres",
  "tests/chat-gist-store.test.ts": "private-postgres",
  /* Explore's notes digest, 261003l stage 2. Seeds one article, a comment and
     finished conversations of several kinds, and posts chat turns through the
     route with `fetch` stubbed to keep the request and fail. No model is called. */
  "tests/explore-digest-route.test.ts": "private-postgres",
  /* The guide's turn, 261007j stage 1. Seeds one article and posts guide and
     other turns through the route with `fetch` stubbed to keep the request and
     fail, the experience count stubbed on the store. No model is called. */
  "tests/guide-route.test.ts": "private-postgres",
  /* The guide's prepare route and its once-a-conversation claim (plan 261019p § Stage 2b). */
  "tests/guide-prepare-route.test.ts": "private-postgres",
  /* The guide's experience count, 261007j stage 1. Seeds two private owners in
     `auth.users` and seven bare articles, one per rule the count keeps, and
     deletes them all afterwards. */
  "tests/guide-experience-pg.test.ts": "private-postgres",
  /* Claims and settles guessed web addresses on a bare article, seeds one more
     to read both payloads, and drives the route to its 409. No model is called. */
  "tests/source-guess-pg.test.ts": "private-postgres",
  /* The shelf's filter terms, 260928a stage 2. Seeds two owners and their
     articles by hand, fills `revision_phrase_runs` and drives
     `GET /api/library/terms` through the route. No model is called. */
  "tests/shelf-terms-pg.test.ts": "private-postgres",
  /* The shelf's topics named by a model, 261003f (it tested the phrase scores
     of 260929c stage 2 until then). Seeds one owner and fifteen articles,
     drives `GET /api/library/terms` through the route, and reads back
     `shelf_topic_sets`, `rate_limit_events` and `ai_calls`. The provider is a
     stubbed `fetch` with a fake key. */
  "tests/shelf-topics-route.test.ts": "private-postgres",
  "tests/public-shelf-topics-pg.test.ts": "private-postgres",
  "tests/site-account-pg.test.ts": "private-postgres",
  /* The model's topic set, 261003f. Seeds two owners and a handful of bare
     articles by hand, and reads and writes `shelf_topic_sets` through the
     store. No model is called. */
  "tests/shelf-topic-sets-pg.test.ts": "private-postgres",
  /* Written 2026-09-11 for the last slice of the `AUTH_ROUTES` migration. Seeds
     one article and deletes only its own entry's lookup row; no model is called. */
  "tests/glossary-stream-lifetime.test.ts": "private-postgres",
  "tests/glossary-delete-then-rebuild.test.ts": "private-postgres",
  "tests/glossary-ideas-baseline.test.ts": "private-postgres",
  /* **The scan could not see this one, and T-D's poisoned `DATABASE_URL` found
     it on its first full run** — 4 failures, `the migration ledger could not be
     read`. It called no `pgReady(` and built no pool: it drives the health
     handler, which reads the ledger through the application's own `getDb()`,
     and its own comment admitted the dependency (*"with a full environment and
     a populated shelf there is nothing left to complain about"*).

     **It is an ordinary scanned file again since 2026-09-04**, and the
     exemption it used to carry in `LANES_BEYOND_THE_SCAN` is gone. Giving it a
     lane fixed which database it uses; it did not make the no-database case
     skip, and Sol found it *failing* four ways with the stack off, against the
     stage's own promise. The gate it now has is a real `pgReady(` on the
     migration ledger — which the scan does see, so the exemption went stale the
     moment the fix landed and the guard said so before anybody had to. */
  "tests/health.test.ts": "private-postgres",
  "tests/helpers-load-article.test.ts": "private-postgres",
  "tests/helpers-seed-reader-state.test.ts": "private-postgres",
  /* High-powered AI's switch and every request-path route family, plan 260930f.
     Private: it writes `articles.high_power_since` on its own seeded rows. */
  "tests/high-power-routes.test.ts": "private-postgres",
  "tests/high-power-step.test.ts": "private-postgres",
  /* Storage, not Postgres — see `an-upload-is-queued-…` above. */
  "tests/illustrated-pg.test.ts": "private-postgres",
  "tests/illustrated-route.test.ts": "private-postgres",
  /* Plan 261008j: the `jobs_record_import` trigger, through plain SQL on
     `jobs` and once through `enqueue`, and Delete permanently taking the rows. */
  "tests/import-records-pg.test.ts": "private-postgres",
  /* Storage, not Postgres — see `an-upload-is-queued-…` above. */
  "tests/job-failure.test.ts": "private-postgres",
  /* Plan 261005j, stage C of the rest of 1a: a structure step whose slices run
     out of time hands its job back for another window, through the real
     `enqueue`, claim, walk, draft, publication and cost ledger. */
  "tests/job-hands-back-for-another-window.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the lane follows from what a single
     case writes: a seeded article, a `jobs` row against it, and then a **real
     `blocks` stage committing through `pgStoreSession`** — so one run of it
     touches `articles`, `article_revisions`, `revision_blocks`,
     `block_identities`, `revision_step_runs` and `jobs`, and ends by publishing
     a revision. Two copies of it on one database would queue behind each other
     on `jobs_active_slug` and then argue about which revision is current. It
     seeds a bucket object through `scratchArticleInPg`, so it wants the lane
     that leaves `SUPABASE_URL` alone as well as the one that serialises. */
  "tests/jobs-commit-path.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the lane is what keeps ten seeded
     articles from being eleven. Every case here seeds a throwaway article and
     walks a job that publishes over it, and one case deliberately puts **two**
     jobs on one article to watch the younger wait — which is `jobs_active_slug`
     arbitrating, so a peer's ingest or a second copy of this file in the same
     per-article line would turn a `busy` this file asserts into one it did not
     cause. Two of the cases also `vi.resetModules()` and re-import
     `src/store/pg-jobs.js`, which opens a second pool against the same
     database; the private clone is what makes that a second connection rather
     than a second contender for somebody else's dev server. `scratchArticleInPg`
     puts a bucket object in as well, so it wants the lane that leaves
     `SUPABASE_URL` alone as much as the one that serialises. */
  "tests/jobs-walk.test.ts": "private-postgres",
  /* A real claim, sweep and pause on a seeded article: plan 261009l. */
  "tests/jobs-paid-step-once.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the lane follows from two of its
     cases in particular. One puts a *second* job on a busy article and asserts
     that the queue appends rather than renames, which is `jobs_active_slug`
     arbitrating — a peer's real ingest of the same slug, or a second copy of
     this file, would sit in the same per-article line and turn that into a
     refusal nobody asked for. Another counts the running rows the cap sees. It
     also expires a lease on the database's own clock and then asserts what the
     sweep did, which is a statement about rows nobody else may be settling.
     `scratchArticleInPg` puts a bucket object in for the advance block, so it
     wants the lane that leaves `SUPABASE_URL` alone as well as the one that
     serialises. */
  "tests/jobs.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the lane is doing real work here
     rather than following a rule. Two of the cases count `list` and
     `settleExpired` calls and one asserts the sweep is *not* called, so the
     file's subject is how many statements a poll issues — and a peer's dev
     server sweeping the same table, or a second copy of this run's own two
     owners, is exactly the thing that makes those counts wrong. It seeds two
     `auth.users` rows over SQL and touches no Auth service, so `shared-services`
     would buy nothing while the private clone keeps the seeded pair out of the
     stack `tests/admin-store.test.ts` reports on. */
  /* Arrived in this lane in stage G, 2026-09-05, when the shelf it measures
     stopped being a walk of `data/`. It seeds 300 published revisions with no
     library scalars **under an owner of its own** and reads the one aggregated
     warning `scalarsForShelf` emits for them, in a child with
     `NODE_ENV=development` because the logger is silent under `test`. Nothing
     about it wants a Supabase service; it wants 300 rows nobody else can see,
     which is what this lane is. `tests/request-spend.test.ts` is the same
     child-plus-private-database arrangement. */
  /* Stage 2 of the labels split, 2026-09-06. It seeds one article and drives
     real `beginStep`/`write`/`finishStep` claims over it — writing articles,
     revisions, block rows, step runs and a job row under one fixed slug — so
     two concurrent runs would be two walks over one article's line. Everything
     it does is inside a transaction it rolls back; the article itself is
     suffixed per run and cleaned up in `afterAll`. */
  "tests/labels-land-after-the-shelf.test.ts": "private-postgres",
  "tests/labels-receipt-invalidation.test.ts": "private-postgres",
  "tests/library-log-volume.test.ts": "private-postgres",
  "tests/list-reconciles-expired.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the lane follows from a count: one
     case asserts that a ticket OpenAI refused journalled **nothing**, by
     counting `realtime_sessions` rows for this slug before and after. A
     neighbour's run under the same fixed slug would change that number without
     touching this file. It writes rows owned by `TEST_OWNER` — the account the
     private lane's setup seeds — over SQL rather than through GoTrue, and the
     article comes out of the committed corpus, so nothing here wants the shared
     stack. */
  "tests/live-session-routes.test.ts": "private-postgres",
  /* `link_previews` is the one **ownerless** table in this schema, so its
     rows are shared by construction and these two files clear the whole
     table between cases — which is exactly the thing a shared database
     must not have done to it while a peer is mid-run. The private lane is
     what makes "the cache is empty" a fact this file established rather
     than one it hopes for. The route file also seeds an article and a
     second owner; neither wants the shared stack. */
  "tests/link-preview-cache.test.ts": "private-postgres",
  "tests/link-preview-route.test.ts": "private-postgres",
  /* Stage 3's half of the same feature, and the private lane for the same two
     reasons: it clears `link_summaries` between cases, which is a thing no
     shared database may have done to it while a peer is mid-run, and it seeds an
     article under a second owner. */
  "tests/link-summary-cache.test.ts": "private-postgres",
  /* Written 2026-09-11 before the article slice of the `AUTH_ROUTES` migration
     (docs/plans/260911c-paid-single-flight-joins-the-route-table.md). The claim,
     the fill and the allowance are real rows; the model and the one preview it
     reads are stubbed. Storage through `scratchArticleInPg`, as its neighbours. */
  "tests/link-summary-stream-lifetime.test.ts": "private-postgres",
  "tests/load-article-serialisation.test.ts": "private-postgres",
  "tests/lock-lifecycle.test.ts": "private-postgres",
  /* New on 2026-09-12 (fb30 stage 1b). It seeds its own throwaway article with
     a TeX paragraph through `scratchArticleInPg` and writes a comment and a
     conversation against it; the model is stubbed. Nothing it asserts is state
     only the shared stack has. */
  "tests/maths-quote-route.test.ts": "private-postgres",
  "tests/migration-reconciliations.test.ts": "private-postgres",
  /* New on 2026-09-06. Nothing it asserts is about state the shared stack has:
     it seeds its own throwaway article per run and reads back one column. */
  "tests/nav-label-status-pg.test.ts": "private-postgres",
  /* New on 2026-10-07 (plan 261007f). Its own owner and throwaway articles,
     every survey scoped to that owner. */
  "tests/never-published-tidy.test.ts": "private-postgres",
  /* New on 2026-10-05 (plan 261005g). Its own throwaway article per run, and
     one column read back through four reads. */
  "tests/title-original-pg.test.ts": "private-postgres",
  /* New on 2026-10-18 (plan 261018j § Stage 3). Its own throwaway article per
     run, and one column read back through the owner's, the shelf's, a draft's
     and a visitor's reads. */
  "tests/saved-from-url-pg.test.ts": "private-postgres",
  /* New on 2026-10-05 (plan 261005j). Its own throwaway article per run, and
     five columns read back through six reads. */
  "tests/reading-difficulty-pg.test.ts": "private-postgres",
  /* New on 2026-10-06 (plan 261006j, cluster S5). Its own throwaway article per
     run, and three block rows read back through four reads. */
  "tests/block-row-mapper-pg.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04. The lane follows from what arbitrates:
     the refusal this file's repair handles is `jobs_active_source`, a partial
     unique index over *every* active reserving job for a URL — global on the
     address, not scoped to this run — so a peer's dev server holding the same
     address would change the answer. The addresses are minted per case
     (`anAddress`) and could not collide by accident, but the count in
     `activeSlugsFor` is over the owner's whole queue, and the owner is the
     shared dev one. No article, no GoTrue, no bucket. */
  "tests/one-article-for-one-address.test.ts": "private-postgres",
  /* Plan 261005j: an import that opens before its structure is built, through
     the real `enqueue`, claim, `structure` step and publication. */
  "tests/open-before-structure-queue.test.ts": "private-postgres",
  /* Plan 261007f: two accounts import one address, through the real `enqueue`,
     claim and publication. The bucket is a `Map` in the test's own process. */
  "tests/two-readers-one-article-pg.test.ts": "private-postgres",
  "tests/owner-isolation.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04. Its header's *jobs never reach Postgres*
     is what the conversion falsifies, and the lane follows from the two owners
     it now has to seed: `jobs.owner_id` is a foreign key into `auth.users`, so
     the file writes rows into a schema GoTrue also reads. It touches no Auth
     *service* — the rows go in over SQL — so `shared-services` would buy
     nothing, while the private clone is what keeps a seeded `auth.users` row
     out of the shared stack that `tests/admin-store.test.ts` reports on. */
  "tests/owner-jobs.test.ts": "private-postgres",
  /* Written 2026-09-11 for the paid single-flight slice of the `AUTH_ROUTES`
     migration (docs/plans/260911c-paid-single-flight-joins-the-route-table.md).
     `embedAll` is stubbed, so no provider is called; it reaches Storage through
     `scratchArticleInPg`, as the comment-answer oracle does. */
  "tests/paid-single-flight-lifetime.test.ts": "private-postgres",
  "tests/pg-ready.test.ts": "private-postgres",
  "tests/pg-session-exact-base.test.ts": "private-postgres",
  "tests/pg-session-real-step.test.ts": "private-postgres",
  /* 2026-09-29: two mode jobs on one seeded article, claimed together, and the
     rebase that publishes both. Jobs, drafts and publications under its own
     owner and slug prefix — the same shape as pg-session-exact-base. */
  "tests/pg-session-sharing-rebase.test.ts": "private-postgres",
  "tests/pipeline-slug-claim.test.ts": "private-postgres",
  "tests/plans-match-tiers.test.ts": "private-postgres",
  /* Stage 2b of 260906a: publication queues the free `labels` job. Postgres
     throughout — it publishes real revisions, claims a real job and inserts a
     real `ingest_events` row to prove the successor never settles one. */
  "tests/publication-enqueues-the-labels-successor.test.ts": "private-postgres",
  /* Plan 261005j: what a publication queues when its tree is the stand-in a
     first import opened with. The main-modes suite's harness. */
  "tests/publication-of-an-awaiting-tree.test.ts": "private-postgres",
  /* Plan 261004h: an import's first full publication queues the main-mode
     jobs. The same harness as the labels-successor suite above — real
     revisions, real job rows, a real `reader_profiles` row for the opt-out. */
  "tests/publication-queues-the-main-modes.test.ts": "private-postgres",
  /* The lane's own negative control, and it has to be *in* the lane to be one:
     it asks Postgres which database this worker landed in after a
     `vi.resetModules()`, which is a question only a worker with a minted
     database can ask. Watched failing before `PINNED` was added to
     tests/setup/private-db.ts. */
  "tests/private-lane-survives-a-module-reset.test.ts": "private-postgres",
  "tests/public-visibility-pg.test.ts": "private-postgres",
  /* The private link, plan 261005e: seven seeded articles, the owner's route
     and the public reads with a key. The bucket is a temp directory, mocked at
     the `blobStore()` selector as `asset-route` mocks it. */
  "tests/share-link-pg.test.ts": "private-postgres",
  /* Plan 261007p: the MCP tools at `POST /api/mcp`, through `handleApi` and
     the SDK's client, reading two seeded articles through the library route. */
  "tests/mcp-remote.test.ts": "private-postgres",
  /* Plan 261007f, E14 to E16: two seeded readers who hold the same article,
     through the real billing, upload, share-link and public routes. The bucket
     is a temp directory, mocked as `share-link-pg` mocks it, and the upload
     grant is mocked beside it, so nothing reaches Storage. */
  "tests/two-readers-one-article-billing-pg.test.ts": "private-postgres",
  /* A visitor before publication, plan 261005l § 2c: thirteen seeded articles
     and their jobs, read through the public route. The bucket is a temp
     directory, mocked as `share-link-pg` mocks it. */
  "tests/public-still-being-added-pg.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the lane is decided by the one case
     that publishes: *a revision landing between the two reads* is now a second
     real publication onto a seeded article, taken while a request is halfway
     through the handler. That mints a `jobs` row, opens a draft and moves
     `articles.current_revision_id`, and the article's line means a
     neighbouring run mid-ingest on the same slug turns it into somebody else's
     failure. No Auth service and no Storage beyond the corpus bytes the seeder
     dedups, so `shared-services` would buy nothing. */
  "tests/quiz-mark-route.test.ts": "private-postgres",
  /* Written 2026-09-11 for the last slice of the `AUTH_ROUTES` migration. Seeds
     one article with a quiz and only reads it; no model is called. */
  "tests/quiz-mark-stream-lifetime.test.ts": "private-postgres",
  /* Storage, not Postgres — see `an-upload-is-queued-…` above. This is the
     worst of the four: it removes and re-plants **one deterministic canonical
     key** with deliberately corrupt bytes, so two concurrent runs can destroy
     each other's oracle. */
  "tests/raw-source-store.test.ts": "private-postgres",
  /* The five referee suites below were converted together in stage B on
     2026-09-04, and they take the private lane for one reason between them:
     each seeds its own throwaway article through `scratchArticleInPg` and then
     writes reader state — a promises run, criteria, comments — against it. None
     goes near GoTrue, and the only Storage traffic is the corpus bytes the
     seeder dedups, except `referee-scan-route`, which stores four small raw
     documents of its own under content-addressed names nothing else can
     collide with. */
  "tests/referee-promises-omitted.test.ts": "private-postgres",
  "tests/referee-promises-routes.test.ts": "private-postgres",
  "tests/referee-criteria-routes.test.ts": "private-postgres",
  "tests/referee-criteria-store.test.ts": "private-postgres",
  "tests/referee-mirror-route.test.ts": "private-postgres",
  "tests/referee-routes-postgres.test.ts": "private-postgres",
  "tests/referee-scan-route.test.ts": "private-postgres",
  /* Hidden text's Opus check (plan 261007l): `referee-scan-route`'s seeding,
     four small raw documents under their own content-addressed names, and a
     stubbed `fetch`. Private for that suite's reasons. */
  "tests/referee-hidden-check-route.test.ts": "private-postgres",
  /* Three streaming referee routes held open mid-stream. Private rather than
     shared because it backdates `attempt_started_at` and `created_at` on this
     article's rows to reach the sweep's age branch, which a peer suite reading
     the same table at the same moment would see. */
  "tests/referee-stream-lifetime.test.ts": "private-postgres",
  /* Converted in the hinge, 2026-09-05: its child wrote a JSONL ledger through
     `fsCostStore`, which `costStore` chose because the flag was unset. The rows
     are `spideryarn.ai_calls` now, and the child reaches the private database
     because it inherits both `DATABASE_URL` and `SPIDERYARN_ENV_PINNED`. */
  "tests/request-spend.test.ts": "private-postgres",
  "tests/learn-route.test.ts": "private-postgres",
  /* The guarantee the Metadata page's "Generate it again" control sells: a
     re-run that fails leaves the reader on the artefact they already had
     (docs/plans/260907d-re-run-any-generated-mode-from-the-metadata-page.md).
     It publishes a revision, fails a draft over it, and reads back through
     `loadQuotes` — the reader's own path — so there is no honest version of it
     without a database. */
  "tests/rerun-failure-keeps-the-old-artefact.test.ts": "private-postgres",
  /* Plan 260928a stage 6: `loadSkim` judges a route on the `quotes` and
     `ideas` columns, the tree and the blocks rows beside it — the read path
     that has to agree with the pipeline's stamp, and there is no honest
     version of that without the rows. */
  "tests/skim-freshness-pg.test.ts": "private-postgres",
  /* Plan 261027d stage 2: added Skim briefs — their table, routes and the
     `skim` job that writes a brief's row, all on Postgres. */
  "tests/skim-briefs-pg.test.ts": "private-postgres",
  /* Landed 2026-09-04 with the reservation of `/read/public`
     (docs/plans/260904b-pricing-page-and-public-showcase.md § Stage 3a). Two of
     its three enforcers are pure functions and need nothing; the third is
     `lockOrCreateArticle`, and there is no honest way to observe a refusal
     inside an insert path without the row and the lock. Every case there runs
     in a transaction it then rolls back, so it leaves nothing behind — but it
     does briefly hold the article slug `public`, and two copies of that in one
     database would meet each other on `articles_slug_unique`. No GoTrue and no
     bucket: the owner is the dev one the clone already seeds, so no
     `OWNER_AUDIT` entry either. */
  "tests/reserved-article-address.test.ts": "private-postgres",
  /* Landed with stage 1 of 260928a (reset and regenerate), 2026-09-28. The
     first drives reset jobs through a real claim, session and publication
     and reads the successors back out of `jobs`; the second drives
     `POST /api/article/:slug/reset` through `handleApi` over scratch
     articles. Both are Postgres throughout, with their own owners and slugs,
     so the private lane. */
  /* *Replace it anyway* (plan 270102a): refused re-fetches and their replacements
     through the real claim, over its own owners and slugs. */
  "tests/replace-anyway.test.ts": "private-postgres",
  "tests/reset-and-regenerate.test.ts": "private-postgres",
  "tests/reset-route.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04. It seeds five throwaway articles and
     walks a job over each, so it writes articles, revisions, step runs and job
     rows under five fixed slugs — and two of its cases queue a **real** retry,
     whose pump takes the article's line. A second copy of this file in a shared
     database would meet its own slugs in `jobs_active_slug` and hang rather
     than fail. No GoTrue and no bucket beyond the loader's own: the owner is
     `DEV_OWNER_ID`, which the private clone already seeds, so no `OWNER_AUDIT`
     entry either. */
  "tests/retry-is-only-for-a-failed-job.test.ts": "private-postgres",
  /* Landed with stage 3 of 260903k on 2026-09-03 and was never given a lane —
     it drives the Postgres queue, and article identity is only expressible
     there. Filed here on 2026-09-04 by the stage that found the gate red, and
     independently by T-C when it arrived from `dev` and the lane guard refused
     to stay green — which is the whole point of a guard that re-derives the
     universe rather than reading a stored answer. Two identical entries were a
     duplicate key and a red typecheck; this is the surviving one, in the
     alphabetical run where a reader will look for it. It calls `pgReady` and
     its oracle is checkpoint rows it writes itself, so the private lane is
     right and nothing about it needs the shared stack. */
  "tests/retry-keeps-the-checkpoints.test.ts": "private-postgres",
  /* Converted in stage B2, 2026-09-04 — the whole HTTP surface, and the last
     file of stage B. Five seeded articles under fixed `test-routes-…` slugs,
     and reader state written on every one of them: comments, saved searches,
     shelf rows and the owner's single `reader_profiles` row. The private lane
     is what makes that safe twice over. A second copy of this file in a shared
     database would meet its own slugs in `articles_slug_unique`; and the
     reader-profile block writes the row keyed on `TEST_OWNER` — the local
     administrator — which on the shared database is Greg's own, so `npm test`
     would have been editing a real profile. It reaches GoTrue for
     `/api/admin/users`, which is the shared stack's Auth service in every lane
     and is read-only there. */
  "tests/routes.test.ts": "private-postgres",
  "tests/run-lock.test.ts": "private-postgres",
  "tests/running-slot.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the lane follows from the rows it
     writes rather than from the route it drives: the holder job and the two
     the route accepts are `spideryarn.jobs` rows under `TEST_SUB`, and the
     third case's *identical requests are one job* is `jobs_active_work`
     arbitrating between two inserts. A shared database would let a peer's real
     ingest of this file's slug — or a second copy of this file — sit in the
     same per-article line and turn a 202 into a queue position nobody asked
     about. Nothing here reaches GoTrue or the bucket: the owner row is one the
     private clone already seeds, and no article is loaded at all. */
  "tests/second-job-queues.test.ts": "private-postgres",
  /* Its slug carries a per-run uuid and its block ids are minted, so it
     collides with nothing; the private lane is still where it belongs, because
     it inserts an article, a revision and a (rolled-back) job and reads
     `revision_step_runs` directly. Its ambient owner is a row the private
     clone already seeds, no article is loaded from the corpus, and nothing
     goes near GoTrue or the bucket. */
  "tests/shared-site-run-row-gate.test.ts": "private-postgres",
  /* 2026-10-07 (plan 261007f, E10): `articles` rows under the ambient owner,
     which the private clone already seeds. Rolled back, bar one row it deletes. */
  "tests/short-id-collision.test.ts": "private-postgres",
  "tests/source-store.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the private lane is not optional
     here: six fixed slugs, each of which `lockOrCreateArticle` **creates** the
     `articles` row for on the first claim, and `articles_slug_unique` is
     global. Two concurrent runs would be two jobs on one article's line, and
     `claim` refuses while an older active job holds the slug — so the second
     would not fail, it would sit in `settle`'s poll until it gave up. Its
     ambient owner is the row the private lane's setup already seeds, no article
     is loaded from the corpus and nothing goes near GoTrue or the bucket. */
  "tests/step-failure-seam.test.ts": "private-postgres",
  "tests/store-ai-calls.test.ts": "private-postgres",
  "tests/store-artefacts-pg.test.ts": "private-postgres",
  "tests/store-block-roles-pg.test.ts": "private-postgres",
  "tests/store-carry-forward.test.ts": "private-postgres",
  "tests/store-chat-pg.test.ts": "private-postgres",
  "tests/store-checkpoints.test.ts": "private-postgres",
  "tests/store-comments.test.ts": "private-postgres",
  "tests/store-export-bundle.test.ts": "private-postgres",
  "tests/store-export-covers-tables.test.ts": "private-postgres",
  "tests/store-export-isolation.test.ts": "private-postgres",
  "tests/store-export-raw.test.ts": "private-postgres",
  "tests/store-export-referee.test.ts": "private-postgres",
  "tests/store-export-search-kind.test.ts": "private-postgres",
  "tests/store-export-thread-kind.test.ts": "private-postgres",
  "tests/store-glossary-delete-pg.test.ts": "private-postgres",
  "tests/store-glossary-run-kind-pg.test.ts": "private-postgres",
  "tests/store-job-draft.test.ts": "private-postgres",
  "tests/store-jobs-parity.test.ts": "private-postgres",
  "tests/store-lookups-pg.test.ts": "private-postgres",
  "tests/store-parity-referee.test.ts": "private-postgres",
  "tests/store-parity.test.ts": "private-postgres",
  "tests/store-pg-referee-promises.test.ts": "private-postgres",
  "tests/store-pg-session.test.ts": "private-postgres",
  "tests/store-publish-guards.test.ts": "private-postgres",
  "tests/store-raw-source-race.test.ts": "private-postgres",
  "tests/store-reader-parity.test.ts": "private-postgres",
  "tests/store-realtime-sessions.test.ts": "private-postgres",
  "tests/store-revision-policy.test.ts": "private-postgres",
  "tests/store-roundtrip.test.ts": "private-postgres",
  "tests/store-searches-pg.test.ts": "private-postgres",
  "tests/store-session-isolation.test.ts": "private-postgres",
  "tests/store-shelf-pg.test.ts": "private-postgres",
  "tests/store-shelf-reads.test.ts": "private-postgres",
  "tests/store-slug-guard.test.ts": "private-postgres",
  "tests/store-step-fence.test.ts": "private-postgres",
  "tests/store-tags-pg.test.ts": "private-postgres",
  "tests/store-transaction-isolation.test.ts": "private-postgres",
  /* Added 2026-09-29 with `tweets/5` (plan 260929f): `loadArticleThread` must select
     the final URL and judge a thread the way it was written. Its own
     `test-`-prefixed article, published through `beginRevision`. */
  "tests/store-article-thread-stale.test.ts": "private-postgres",
  "tests/store-uploads-parity.test.ts": "private-postgres",
  /* Converted in the hinge, 2026-09-05. It wraps whichever store `routes.ts`
     hands things to and asserts the call; that was the filesystem one because
     the flag was unset, and it is `pgChatStore`/`pgSearchStore` now. */
  "tests/store-wiring.test.ts": "private-postgres",
  "tests/store-writes-land-in-postgres.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04. It seeds one corpus article under a
     throwaway slug with an extra glossary entry the text never matches, and
     then asks `lookUpTerm` — built by `src/store/index.ts` out of whichever
     adapters are live — for four refusals. No GoTrue and no model; the private
     clone is what keeps a neighbour's article out of the two cases whose
     subject is a slug that resolves to nothing. */
  "tests/term-lookup.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the lane follows from the one thing
     the file needs to be true: a conversation that really exists. That is now
     an `articles` row, its published revision and a `chat_threads` row hanging
     off both, seeded by `scratchArticleInPg` under a throwaway slug. No Auth
     service, no Storage — the article comes out of the committed corpus and no
     model is called — so the private clone is enough, and it is what stops two
     concurrent runs seeing each other's single thread in a `load()` this file
     asserts the length of. */
  "tests/the-query-string-does-not-decide-the-route.test.ts": "private-postgres",
  /* Drops the `chat_threads_kind` CHECK, but only inside a transaction it
     always rolls back, so nothing a peer file can see changes. */
  "tests/unknown-stored-thread-kind.test.ts": "private-postgres",
  /* Its sibling, for what the refusal leaves behind. Drives `pgChatStore` and
     `handleApi` against a scratch article of its own and changes no schema: the
     unknown kind is put in the reader's hand, never in a row. */
  "tests/unknown-thread-kind-refuses-cleanly.test.ts": "private-postgres",
  /* Converted in stage B, 2026-09-04, and the lane follows from `spideryarn.
     uploads` rather than from the bucket: this file mints records and never
     issues a real grant — the issuer is a stand-in and no bytes are PUT — so
     `SUPABASE_URL` could stay poisoned for all it cares. What it does need is a
     database nobody else is minting into, because *exactly one of two
     simultaneous claimers wins* is a conditional `UPDATE` whose `rowCount` a
     peer's sweep could change, and the owner row it writes under goes into the
     `auth.users` of whichever database it lands in. */
  "tests/upload-records.test.ts": "private-postgres",
  /* Storage, not Postgres — see `an-upload-is-queued-…` above. */
  "tests/upload-acquire.test.ts": "private-postgres",
  "tests/an-uploaded-html-file-becomes-an-article.test.ts": "private-postgres",
  "tests/uploads-api.test.ts": "private-postgres",
  "tests/pdf-quality-pg.test.ts": "private-postgres",
  "tests/export-meta-abstract-pg.test.ts": "private-postgres",
  "tests/metadata-rerun-keeps-extract-pg.test.ts": "private-postgres",
  /* The owner's article read of `article_revisions.matter`, and the
     publication that queues the `matter` successor (plan 261018a). */
  "tests/matter-step-pg.test.ts": "private-postgres",
  /* Who opened a private link, and the admin's read of it (plan 261021d). */
  "tests/private-link-opens-pg.test.ts": "private-postgres",
};

/**
 * **Lanes the scan could not have worked out, and how each was found.**
 *
 * `TEST_LANES` is otherwise exactly the set of files the static scan finds, and
 * the guard checks that in **both** directions — an entry the scan does not see
 * is normally a rename or a deletion, and going red about it is the point.
 *
 * These are the exception, and they exist because the scan is syntactic and the
 * poison is not. A file here reaches Postgres through application code —
 * `getDb()` three modules down — with none of the syntax `opensAConnection`
 * looks for, so nothing but *running it* can find it. What runs it is stage
 * T-D's unit project, which poisons `DATABASE_URL`: an escapee that used to
 * borrow the shared database silently now fails, names itself, and is moved
 * here.
 *
 * **The guard covers the exemptions too**, or this would be a hole rather than
 * a door: every entry must name a file that exists, must have a lane in
 * `TEST_LANES`, must still be invisible to the scan — an entry that becomes
 * visible is a stale exemption and has to go — and must carry a reason long
 * enough to be one.
 *
 * Keep it short. A long list here means the scan has stopped being a useful
 * approximation, and the answer then is a better predicate, not more entries.
 */
export const LANES_BEYOND_THE_SCAN: Readonly<Record<string, string>> = {
  /* ---- Storage, which no DATABASE_URL poison could ever have found ------ */

  "tests/an-upload-is-queued-only-once-its-bytes-arrive.test.ts":
    "Reaches Supabase Storage, not Postgres, so no DATABASE_URL poison could ever " +
    "have found it: it PUTs a staging object with blobStore() and has POST /api/jobs " +
    "HEAD it back. Found by GPT Sol reading the lane map against src/store/blobs.ts, " +
    "2026-09-04, and confirmed by running it. Its own header already said so - `the " +
    "blob store here is the Supabase one, against the local stack`.",
  "tests/raw-source-store.test.ts":
    "Reaches Supabase Storage, not Postgres. The dangerous one of the five: it " +
    "removes and re-plants ONE deterministic canonical key with deliberately corrupt " +
    "bytes, so two concurrent runs on this box can destroy each other's oracle. GPT " +
    "Sol, 2026-09-04. Serialising it inside a run is what this lane buys; two " +
    "separate `npm test` invocations still share the bucket - see " +
    "docs/project/testing.md.",
  "tests/uploads-api.test.ts":
    "Reaches Supabase Storage, not Postgres. It writes staging objects through " +
    "blobStore() so that the readiness gate has something to find, and removes them " +
    "afterwards. GPT Sol, 2026-09-04.",

  /* ---- and the two the poison found the moment it covered Storage ------- */

  "tests/acquire-extract-blocks-end-to-end.test.ts":
    "Reaches Supabase Storage transitively, through the pipeline's own acquire step - " +
    "it names no store at all, which is why neither the scan nor a reading of the lane " +
    "map found it. The Storage poison did, on its first full run, 2026-09-04: five " +
    "failures, `TypeError: fetch failed / connect ECONNREFUSED 127.0.0.1:2`.",
  "tests/job-failure.test.ts":
    "Reaches Supabase Storage through storeRawSource(), planting a damaged source " +
    "document so the pipeline can refuse it. Found the same way and on the same run as " +
    "acquire-extract-blocks-end-to-end.test.ts, 2026-09-04 - three failures.",
};

/**
 * **Every fixed owner uuid a Postgres-touching suite names, and what it does
 * about the `auth.users` row behind it** — one entry per *(file, owner)* pair.
 *
 * ## Why pairs and not files, which is the whole of GPT Sol's blocking finding
 *
 * The first version of this was keyed by file, and treated a `seedAuthUser(`
 * call anywhere in a file as covering **every** owner in it. Sol found the
 * witness already in the tree: `tests/store-jobs-parity.test.ts` declares
 * `STRANGER` and seeds only `OWNER` and `OWNER_B`. It is safe today because
 * `STRANGER` is never written under — and **the file-keyed guard would have
 * stayed green on the day that stopped being true**, which is this repo's
 * chronic failure shape. The pairs number a couple of dozen across a couple of
 * dozen files — small enough to audit per owner, so it is audited per owner.
 * **No total is written here on purpose.** Four counts in this plan drifted
 * within one day, and the entries below are the list; a number beside them is
 * a second claim that can be wrong on its own
 * (docs/plans/260903f-delete-the-spideryarn-store-flag-and-the-filesystem-store.md
 * § Counts are perishable here).
 *
 * ## Keyed by uuid, and the reason names the constant
 *
 * The uuid is the identity the foreign key cares about; the constant's name is
 * what a reader recognises. So the key is the uuid — a changed one goes stale
 * and the guard says so — and the reason says `OUTSIDER` or `STRANGER` out
 * loud. Lower-case, because Postgres compares `uuid` by value and two spellings
 * of one owner would otherwise read as two owners.
 *
 * ## The two verdicts
 *
 * `seeded` — the file puts a row in `auth.users` for this owner. **Mostly
 * checked rather than promised**: the scan resolves the arguments of every
 * `seedAuthUser`/`seedLocalAccounts` call, and where it can see the owner
 * there, no `why` is required. Where it *cannot* — `tests/feedback-store.test.ts`
 * seeds through a local `seedOwner()` wrapper, one level of indirection past
 * anything a regex should chase — a `why` is required and the guard enforces
 * that. A `seeded` verdict in a file with no seed call at all is refused
 * outright.
 *
 * `no-row-needed` — a foreign key is checked on **write**, and this owner is
 * never on the writing side of one. Always with a reason, because the reason is
 * the part that can go out of date: it has to say what the owner is used for
 * *and* what would change if that stopped being true.
 *
 * ## What this cannot do, said plainly
 *
 * It cannot tell you the verdict is *still* true. Nothing statically observable
 * changes when a suite starts writing rows under its outsider — the scan sees
 * the same uuid on the same line. What catches that is running the suite
 * against a private database, which is what stage T-C did and what T-D makes
 * routine. This map's job is narrower and worth having on its own: **a new
 * owner cannot arrive unnoticed.**
 */
export type OwnerVerdict =
  | {
      readonly kind: "seeded";
      /** Required only when the scan cannot see the seed call's argument. */
      readonly why?: string;
    }
  | { readonly kind: "no-row-needed"; readonly why: string };

/** Keyed by repository-relative path, then by lower-case owner uuid. */
export const OWNER_AUDIT: Readonly<Record<string, Readonly<Record<string, OwnerVerdict>>>> = {
  /* ---- seeded, and the scan can see it -------------------------------- */

  /* Laned on 2026-09-04, and this guard asked for its verdict the moment it
     was — which is the two maps composing rather than overlapping: giving a
     file a lane puts it in this one's universe too, so a file cannot arrive
     with a database and no account of the rows it writes under a fixed owner.
     It seeds `…dd` itself through `seedAuthUser`. */
  "tests/a-long-pdf-is-refused-before-it-is-stored.test.ts": {
    "00000000-0000-4000-8000-0000000000dd": { kind: "seeded" },
  },
  /* Plan 261005l. `seedAuthUser` in `beforeAll`: its jobs spend real ingest
     reservations, which hang off the `auth.users` foreign key. */
  /* Plan 261007p. `seedAuthUser` in `beforeAll`: a second reader who owns an
     article the administrator's tools must not see, and who is refused at
     `/api/mcp` for not being the administrator. */
  "tests/mcp-remote.test.ts": {
    "00000000-0000-4000-8000-00000000b0b0": { kind: "seeded" },
  },
  /* Plan 261008i. `seedAuthUser` in `beforeAll`: a second reader who owns an
     article, so a check pressed on it by somebody else is refused. */
  "tests/sources-claim-checks-routes.test.ts": {
    "7c0de5a1-0000-4000-8000-00000000d1c5": { kind: "seeded" },
  },
  /* Plan 261228a. `seedAuthUser` in the case that changes an answer's owner, rolled back with it. */
  "tests/thread-contract-migration.test.ts": {
    "0b000000-0000-4000-8000-0000007bc047": { kind: "seeded" },
  },
  "tests/a-paper-queued-before-the-resolver.test.ts": {
    "0b111a99-0000-4000-8000-0000a2c51d01": { kind: "seeded" },
  },
  "tests/admin-costs-store.test.ts": {
    "00000000-0000-4000-8000-0000c0be0a01": { kind: "seeded" },
    "00000000-0000-4000-8000-0000c0be0a02": { kind: "seeded" },
  },
  "tests/cost-detail-store.test.ts": {
    "00000000-0000-4000-8000-0000de7a0a01": { kind: "seeded" },
    "00000000-0000-4000-8000-0000de7a0a02": { kind: "seeded" },
  },
  "tests/admin-feedback-store.test.ts": {
    "00000000-0000-4000-8000-00000000fc01": { kind: "seeded" },
    "00000000-0000-4000-8000-00000000fc02": { kind: "seeded" },
  },
  "tests/ai-calls-spend-pg.test.ts": {
    "00000000-0000-4000-8000-00000000ad01": { kind: "seeded" },
    "00000000-0000-4000-8000-00000000ad02": { kind: "seeded" },
  },
  /* Two readers, each owning private and public articles, so one's citations
     can be shown never to match the other's private one. 260930b. */
  /* A second reader who owns an article with the same DOI, so the route's
     refusal is the owner filter and not a missing slug. 261004h. */
  "tests/citation-index-pg.test.ts": {
    "00000000-0000-4000-8000-00000c17e4c1": { kind: "seeded" },
  },
  /* A second reader who owns an article with a Bibliography, so the route's
     refusal is the owner filter and not a missing slug. 261011ac. */
  "tests/related-work-pg.test.ts": {
    "00000000-0000-4000-8000-0000ca401e11": { kind: "seeded" },
  },
  /* A second reader, seeded, whose allowance spend shows the automatic
     cite-check start's global cap is everybody's. 261024m. */
  "tests/chat-origin-route.test.ts": {
    "00000000-0000-4000-8000-00000000c17e": { kind: "seeded" },
  },
  "tests/cited-in-spideryarn-pg.test.ts": {
    "00000000-0000-4000-8000-00000c17e0a1": { kind: "seeded" },
    "00000000-0000-4000-8000-00000c17e0b2": { kind: "seeded" },
  },
  /* Two readers, both owning articles, so one's request can be shown to
     leave the other's alone. 260928a stage 2. */
  "tests/shelf-terms-pg.test.ts": {
    "00000000-0000-4000-8000-0000000057a1": { kind: "seeded" },
    "00000000-0000-4000-8000-0000000057b2": { kind: "seeded" },
  },
  /* One reader with fifteen articles, a profile, a topic-set row and allowance
     rows — all of which reference `auth.users`. Its two other readers are
     minted per run. 260929c stage 2, rewritten for 261003f. */
  "tests/shelf-topics-route.test.ts": {
    "00000000-0000-4000-8000-00000000c7a1": { kind: "seeded" },
  },
  /* Two sharing readers, seeded; and the site account, which the migration
     drizzle/20261009022454_site_account.sql made, so it is in every database.
     Its rows here — the topic set, allowance and ai_calls — are deleted by the
     file. Plan 261008j. */
  "tests/public-shelf-topics-pg.test.ts": {
    "00000000-0000-4000-8000-0000000a7a11": { kind: "seeded", why: "seedAuthUser in beforeAll, over a [id, email] list the scan cannot read" },
    "00000000-0000-4000-8000-0000000a7b22": { kind: "seeded", why: "seedAuthUser in beforeAll, over a [id, email] list the scan cannot read" },
  },
  /* Two readers: `shelf_topic_sets.owner_id` references `auth.users`, both
     own articles, and one's claim id is tried in the other's hands. 261003f. */
  "tests/shelf-topic-sets-pg.test.ts": {
    "00000000-0000-4000-8000-0000000075a1": { kind: "seeded" },
    "00000000-0000-4000-8000-0000000075b2": { kind: "seeded" },
  },
  /* Two owners, both written under: `rate_limit_events.owner_id` really does
     reference `auth.users(id)` (drizzle/20260905172650), so a made-up uuid can
     spend no allowance at all — and the "not somebody else's allowance" case
     needs a *second* reader who can actually write. `seedAuthUser` at module
     scope, `onConflictDoNothing`. 2026-09-05. */
  "tests/fetch-allowance.test.ts": {
    "00000000-0000-4000-8000-00000000fd01": { kind: "seeded" },
    "00000000-0000-4000-8000-00000000fd02": { kind: "seeded" },
  },
  /* A second reader beside `TEST_OWNER`: the dossier must be no such article
     to them, and the allowance's rows must reference a real account.
     `seedAuthUser` at module scope, `onConflictDoNothing`. 2026-10-24. */
  "tests/situate-pg.test.ts": {
    "00000000-0000-4000-8000-0000005a7a7e": { kind: "seeded" },
  },
  /* One extra owner beside `TEST_OWNER`, and the case it exists for is the
     sharpest in the file: an article belonging to somebody else must be a 404
     rather than a fetch. Seeding a *real* second reader is what puts that in
     front of the Postgres owner filter instead of in front of a slug that
     simply does not exist. `seedAuthUser` in `beforeAll`. 2026-09-05. */
  "tests/link-preview-route.test.ts": {
    "00000000-0000-4000-8000-00000000fe01": { kind: "seeded" },
  },
  /* Arrived in the hinge, 2026-09-05, and the guard asked for it the moment it
     did. `mintUpload` wrote to the filesystem store while `SPIDERYARN_STORE` was
     unset — a directory has no foreign keys, so this uuid needed no row behind
     it. It writes through `pgUploadStore` now and `uploads_owner_fk` refuses
     without one; `seedAuthUser` in `beforeAll`, deleted again in `afterAll`. */
  "tests/upload-acquire.test.ts": {
    "33333333-3333-4333-8333-333333333333": { kind: "seeded" },
  },
  /* The HTML sibling of the file above, and its own uuid for the same reason:
     tests/fixture-ids.test.ts refuses two files sharing one, and vitest runs
     both against one database. `seedAuthUser` in `beforeAll`, deleted in
     `afterAll`, because `uploads_owner_fk` refuses a row without it. */
  "tests/an-uploaded-html-file-becomes-an-article.test.ts": {
    "33333333-3333-4333-8333-333333333344": { kind: "seeded" },
  },
  /* Stage 3b's own reader. `seedAuthUser` in `beforeAll`, and every row it
     writes — the billing account, the ingest events — hangs off the
     `auth.users` foreign key, so there is nothing here that would work without
     the row. */
  "tests/billing-quota-adjustment.test.ts": {
    "0b1113b0-0000-4000-8000-00000000e3b0": { kind: "seeded" },
  },
  /* Stage 5's reader. `seedAuthUser` in `beforeEach`, and every row it writes —
     the articles, the billing account, the ingest events — hangs off the
     `auth.users` foreign key. */
  "tests/billing-points.test.ts": {
    "0b110a1f-0000-4000-8000-0000000000a1": { kind: "seeded" },
  },
  /* 260930k's two owners: the one charged, and the one whose article it must
     not reach. `seedAuthUser` in `beforeEach`; articles, ledger rows and the
     billing anchor all hang off the `auth.users` foreign key. */
  /* 261001m Stage 2's two owners: the reader, and the stranger whose ingest
     may not pay for the reader's paper. `seedAuthUser` in `beforeEach`;
     articles, ledger rows, jobs and the billing anchor hang off the
     `auth.users` foreign key. */
  "tests/billing-minimal.test.ts": {
    "0b11a1a0-0000-4000-8000-0000000d0c01": { kind: "seeded" },
    "0b11a1a0-0000-4000-8000-0000000d0c02": { kind: "seeded" },
  },
  /* Plan 261020b's two files. `seedAuthUser` before any row, because every
     ledger row, job and upload hangs off the `auth.users` foreign key. */
  "tests/billing-long-documents-db.test.ts": {
    "0b11a1a0-0000-4000-8000-00000010ba01": { kind: "seeded" },
  },
  "tests/long-pdf-fetch-matrix.test.ts": {
    "0b11a1a0-0000-4000-8000-00000010ba02": { kind: "seeded" },
  },
  "tests/long-pdf-fetch-step.test.ts": {
    "33333333-3333-4333-8333-3333000ba5e5": { kind: "seeded" },
  },
  /* 261001m Stage 3's two readers: one who adds and reads papers, one whose
     duplicates are counted apart. `seedAuthUser` in `beforeAll`; uploads,
     articles, ledger rows and jobs all hang off the `auth.users` foreign key. */
  "tests/minimal-paper.test.ts": {
    "3e1ec7ed-0000-4000-8000-00000000ab01": { kind: "seeded" },
    "3e1ec7ed-0000-4000-8000-00000000ab02": { kind: "seeded" },
  },
  /* 261007f's two readers, A and B, who hold the same article. `seedAuthUser`
     in `beforeAll`; articles, uploads, ledger rows, jobs and the billing
     anchor all hang off the `auth.users` foreign key. */
  "tests/two-readers-one-article-billing-pg.test.ts": {
    "dbd38869-cc97-475e-b4d5-0d690338daad": { kind: "seeded" },
    "0ee81fe4-6630-450f-9d3a-97750838f812": { kind: "seeded" },
  },
  "tests/billing-high-power.test.ts": {
    "0b1f0a1e-0000-4000-8000-0000000c6c01": { kind: "seeded" },
    "0b1f0a1e-0000-4000-8000-0000000c6c02": { kind: "seeded" },
  },
  /* 260930k's reader, who switches their own article on and is charged for it.
     `seedAuthUser` in `beforeAll`; the ledger rows and the billing anchor hang
     off the `auth.users` foreign key. */
  "tests/high-power-routes.test.ts": {
    "0b1f0a1e-0000-4000-8000-00000000c6c2": { kind: "seeded" },
  },
  "tests/billing-quota-race.test.ts": {
    "0b111a99-0000-4000-8000-00000000c0da": { kind: "seeded" },
  },
  /* 260930i's reader. `seedAuthUser` in `beforeAll`; its billing account hangs
     off the `auth.users` foreign key. */
  "tests/billing-upgrade-notice.test.ts": {
    "6e7a11ce-0000-4000-8000-00000000b6f1": { kind: "seeded" },
  },
  /* 260930i's two accounts, both `seedAuthUser` in `beforeAll`; the ledger's
     owner key needs the rows. */
  "tests/reader-arrivals.test.ts": {
    "a441e0a1-0000-4000-8000-0000000000a1": { kind: "seeded" },
    "a441e0a1-0000-4000-8000-0000000000a2": { kind: "seeded" },
  },
  /* Stage C of the permanent-delete plan, 2026-09-06. `seedAuthUser` in
     `beforeEach`, deleted again in `afterAll`, and it needs the row three times
     over: the articles, the ingest events, and — the one that found this —
     `billing_accounts`, which `pgShelfStore.destroy` creates through
     `lockBillingAccount` before it deletes anything. */
  "tests/article-delete-pg.test.ts": {
    "de1e1e00-0000-4000-8000-0000000000a1": { kind: "seeded" },
  },
  /* Plan 261008j. Both seeded in `beforeEach`: OTHER owns the record that
     Delete permanently must leave alone. */
  "tests/import-records-pg.test.ts": {
    "1d0e7ec0-0000-4000-8000-0000000000a1": { kind: "seeded" },
    "1d0e7ec0-0000-4000-8000-0000000000a2": { kind: "seeded" },
  },
  /* Plan 261007f. `seedAuthUser` in `beforeEach`, deleted again in `afterAll`:
     the articles hang off it, and `destroy` creates its billing anchor. */
  "tests/never-published-tidy.test.ts": {
    "7e1d0000-0000-4000-8000-0000000000b1": { kind: "seeded" },
  },
  "tests/db-referee-criteria.test.ts": {
    "7ac042a4-7c19-44a6-ab6d-448acc5909b8": { kind: "seeded" },
  },
  "tests/db-schema.test.ts": {
    "11111111-1111-1111-1111-111111111111": { kind: "seeded" },
    "22222222-2222-2222-2222-222222222222": { kind: "seeded" },
  },
  /* Arrived in stage G, 2026-09-05, when the file moved from a walk of 300
     temporary directories to 300 rows. Written under, heavily: it inserts 300
     articles and their revisions, and the owner is its own rather than the
     ambient one precisely so that a peer's fixture article cannot join the shelf
     it counts. `seedAuthUser` in `beforeAll`; every row deleted again in
     `afterAll`. */
  "tests/library-log-volume.test.ts": {
    "00000000-0000-4000-8000-00000000106f": { kind: "seeded" },
  },
  /* Both arrived with the stage B conversion, 2026-09-04, and both are written
     under: each of them owns abandoned jobs, and the file's sharpest case is
     Bob's page load *not* settling Alice's. On the filesystem queue this pair
     was explicitly declared never to become `auth.users` rows; that sentence is
     what the conversion falsified. */
  "tests/list-reconciles-expired.test.ts": {
    "00000000-0000-4000-8000-00000000c3a1": { kind: "seeded" },
    "00000000-0000-4000-8000-00000000c3a2": { kind: "seeded" },
  },
  /* Both arrived with the stage B conversion, 2026-09-04, and both are written
     under: `enqueue` inserts Alice's job row and every refusal below is Bob
     being told `null` by a `where owner_id = $1`. On the filesystem queue
     neither needed a row at all, which is the change this pair records. */
  "tests/owner-jobs.test.ts": {
    "00000000-0000-4000-8000-0000000000a7": { kind: "seeded" },
    "00000000-0000-4000-8000-0000000000a8": { kind: "seeded" },
  },
  "tests/referee-criteria-store.test.ts": {
    "3f0a17c6-9d54-4b8e-9a2f-5c1b7e0d4a63": { kind: "seeded" },
  },
  "tests/store-reader-parity.test.ts": {
    "00000000-0000-4000-8000-000000005e11": { kind: "seeded" },
  },
  "tests/store-realtime-sessions.test.ts": {
    "00000000-0000-4000-8000-00000000ac0f": { kind: "seeded" },
    "00000000-0000-4000-8000-00000000ac2f": { kind: "seeded" },
  },

  /* ---- seeded, one level of indirection past the scan ------------------ */

  "tests/feedback-store.test.ts": {
    "00000000-0000-4000-8000-00000000fb01": {
      kind: "seeded",
      why:
        "`ALICE`, seeded in `beforeAll` through the file's own `seedOwner(id, email)` wrapper, " +
        "which is what calls `seedAuthUser`. The scan resolves a seed call's arguments and one " +
        "enclosing `for (… of […])`, and stops there rather than following a local function — so " +
        "this pair is declared rather than observed, and the declaration is the evidence.",
    },
    "00000000-0000-4000-8000-00000000fb02": {
      kind: "seeded",
      why:
        "`BOB`, the second owner, through the same `seedOwner` wrapper. Two owners because the " +
        "file's subject is that one reader's feedback is invisible to the other, and both sides " +
        "of that have to hold real rows for the reads to mean anything.",
    },
  },

  /* ---- no row needed, and why -------------------------------------------- */

  "tests/billing-tiers.test.ts": {
    "b1111111-0000-4000-8000-000000000001": {
      kind: "no-row-needed",
      why:
        "the owner id handed to `standingFor` and `tiersToOffer`, both pure — this file builds " +
        "billing rows and tier rows as plain objects and asserts what they are offered. Nothing " +
        "here opens a database, so the id is never on the writing side of the auth.users key. " +
        "If this file ever gains a Postgres lane, the same owner starts being written under and " +
        "this verdict has to become `seeded`.",
    },
  },

  "tests/export-route.test.ts": {
    "0e5c0001-0000-4000-8000-0000000000b9": {
      kind: "no-row-needed",
      why:
        "`OUTSIDER` is only ever the `sub` of a request, so the export must 404 for somebody who " +
        "does not own the article; nothing is written under it. **And the 404 is not the only " +
        "evidence** — the same suite runs the owner through the same path for a 200, and removing " +
        "the ownership predicate was observed to answer 200 for the outsider too. So seeding a " +
        "row would neither strengthen nor weaken the claim. It becomes wrong the moment the file " +
        "inserts anything owned by `OUTSIDER`.",
    },
  },
  "tests/find-article.test.ts": {
    "75dcc8e4-56a0-4f74-88e4-f92d1431abb8": {
      kind: "no-row-needed",
      why:
        "`OUTSIDER` reaches Postgres only through `setRequestOwner`, to show `ownedSlug` filters " +
        "on the owner and not on the slug. Every insert in the file belongs to " +
        "`currentOwnerId()`, which the private lane provides.",
    },
  },
  "tests/share-link-pg.test.ts": {
    "00000000-0000-4000-8000-0000005a11ec": {
      kind: "no-row-needed",
      why:
        "`OUTSIDER` is a request `sub` for the three share-link routes, which must answer 404 for " +
        "an article that is not the caller's. Each resolves the slug through `ownedSlug` before " +
        "it writes, so the id matches no row and is never put in a column: the same reason as " +
        "`public-visibility-pg`'s, and here there is not even a billing anchor to create.",
    },
  },
  "tests/asset-route.test.ts": {
    "0e5c0001-0000-4000-8000-0000000000a5": {
      kind: "no-row-needed",
      why:
        "`OUTSIDER` is a request `sub` and nothing else — the asset route must not serve another " +
        "reader's picture. The same shape as `illustrated-route`'s below, for the same reason: a " +
        "`where` clause needs no row.",
    },
  },
  "tests/illustrated-route.test.ts": {
    "0e5c0001-0000-4000-8000-0000000000c7": {
      kind: "no-row-needed",
      why:
        "`OUTSIDER` is a request `sub` and nothing else — the illustrated route must not serve " +
        "another reader's article. Its own comment says it is the same shape as `export-route`'s, " +
        "and it is: a `where` clause needs no row.",
    },
  },
  "tests/owner-isolation.test.ts": {
    "00000000-0000-4000-8000-0000000000a1": {
      kind: "no-row-needed",
      why:
        "**`ALICE` is a request-context identity, not the owner of anything persisted.** The file " +
        "has two separate jobs and this pair belongs to the first: that the `AsyncLocalStorage` " +
        "box hands back whoever the request set, nests correctly, and throws outside a scope. Its " +
        "persisted fixture is owned by the ambient owner, which the lane provides.",
    },
    "00000000-0000-4000-8000-0000000000b2": {
      kind: "no-row-needed",
      why:
        "`BOB`, the other half of the request-context pair above — used to prove the box changes " +
        "answer between two nested scopes and back again. Nothing is stored under it.",
    },
    "00000000-0000-4000-8000-0000000000b1": {
      kind: "no-row-needed",
      why:
        "`OUTSIDER` is the reader whose queries must find nothing: the file's second job is that " +
        "every path from a slug to an article carries an owner predicate. Reads only, so no " +
        "foreign key is reached.",
    },
  },
  "tests/pipeline-slug-claim.test.ts": {
    "00000000-0000-4000-8000-0000000000b3": {
      kind: "no-row-needed",
      why:
        "`OUTSIDER` is a request owner used to show that claiming a slug somebody else owns is " +
        "refused **before** any write happens. The refusal is the assertion, so there is nothing " +
        "under the foreign key to seed.",
    },
  },
  "tests/public-visibility-pg.test.ts": {
    "00000000-0000-4000-8000-0000000000ec": {
      kind: "no-row-needed",
      why:
        "**Not read-only, and the first version of this reason said it was.** `OUTSIDER` is the " +
        "`as:` of a `PUT /api/article/:slug/visibility` that must answer 404 rather than 403. " +
        "What makes it safe is not that it never writes but that the `UPDATE` carries " +
        "`owner_id = OUTSIDER` in its `WHERE`: it matches no row, writes nothing, and never puts " +
        "the id in a column. An `INSERT` under it would need a real row.",
    },
  },
  "tests/source-store.test.ts": {
    "00000000-0000-4000-8000-0000000000c8": {
      kind: "no-row-needed",
      why:
        "`OUTSIDER` appears once, inside a `setRequestOwner` around a read that must not find the " +
        "source. The store never writes a row owned by it.",
    },
  },
  "tests/store-ai-calls.test.ts": {
    "00000000-0000-4000-8000-00000000ac01": {
      kind: "no-row-needed",
      why:
        "**A false positive the scan cannot avoid, which is why it is declared here rather than " +
        "excused in a regex.** The literal on the `ownerId:` line is `row()`'s default, and " +
        "`row()` is shared by the file's two halves: the filesystem-ledger half writes it to a " +
        "JSONL file with no foreign key anywhere, and the Postgres half overrides it with " +
        "`currentOwnerId()` on every fixture. `ai_calls_owner_id_users_id_fk` is real, so the " +
        "constraint exists — nothing reaches it with this id.",
    },
  },
  "tests/referee-routes-postgres.test.ts": {
    "07852712-f444-4aec-bd4a-b70403c8c03d": {
      kind: "no-row-needed",
      why:
        "`outsider` is a request owner for the one case that asks whether somebody who does not " +
        "own the article is turned away before `comments_criterion_fk` is ever consulted. Both " +
        "calls made as him, `refereeCriteriaStore.remove` and `commentStore.create`, must reject " +
        "with a 404 from the article lookup, and the case then checks that no comment and no " +
        "criterion changed. If either call ever got as far as its write, the insert would name " +
        "him in `comments.owner_id` and this entry would have to become `seeded`.",
    },
  },
  "tests/store-jobs-parity.test.ts": {
    "00000000-0000-4000-8000-0000000000b5": {
      kind: "no-row-needed",
      why:
        "**The pair that made this map pair-keyed.** `STRANGER` is read-only: it is handed to " +
        "`claim` and to the owner-scoped reads to show that a job belonging to somebody else is " +
        "neither claimable nor visible, and every row the file writes belongs to `OWNER` or " +
        "`OWNER_B`, which it seeds per run. The file-keyed version of this guard called the whole " +
        "file covered because those two are seeded, and would have gone on saying so if " +
        "`STRANGER` started owning a row. If it ever does, this entry becomes `seeded` and the " +
        "seed goes in beside the other two.",
    },
  },
  "tests/store-pg-referee-promises.test.ts": {
    "00000000-0000-4000-8000-0000000000f4": {
      kind: "no-row-needed",
      why:
        "`OUTSIDER` is a request owner for the one case that asks whether a claim is visible to " +
        "somebody who did not make it. The claims themselves are written under " +
        "`currentOwnerId()`.",
    },
  },
  "tests/read-so-far-shelf.test.ts": {
    "00000000-0000-4000-8000-00000000a5f1": {
      kind: "no-row-needed",
      why:
        "the stranger only runs `refreshShelfWords` for a slug they do not own, which must answer " +
        "`fresh` and write nothing: its first read is scoped by `ownedSlug`, and its insert is an " +
        "`INSERT … SELECT` whose `WHERE` carries `owner_id = currentOwnerId()`. No row matches, " +
        "so the id never lands in a column. It becomes wrong if the test ever ingests an article " +
        "as the stranger.",
    },
  },
  "tests/store-uploads-parity.test.ts": {
    "00000000-0000-4000-8000-00000000d107": {
      kind: "no-row-needed",
      why:
        "`STRANGER` is passed to `read` and to `claim({ owner })`, both of which must answer as " +
        "though the upload did not exist. `claim` is an `UPDATE` and therefore a write, but " +
        "`eq(uploads.ownerId, options.owner)` is in its `WHERE` — no row matches, nothing is " +
        "written, and the id never lands in a column.",
    },
  },
  /* Both arrived with the stage B conversion, 2026-09-04, and the pair is here
     rather than split across the sections above because this map is keyed by
     file: one entry, two verdicts, which is the shape Sol's blocking finding
     asked for. */
  "tests/upload-records.test.ts": {
    "11111111-1111-4111-8111-111111111111": { kind: "seeded" },
    "22222222-2222-4222-8222-222222222222": {
      kind: "no-row-needed",
      why:
        "`SOMEBODY_ELSE` is only ever asked *as*, never written under: `readUpload(id, him)` must " +
        "answer null and `claimUpload(id, { owner: him })` must answer `unknown`. `claim` is an " +
        "`UPDATE` and so a write, but the owner is in its `WHERE` — the same argument " +
        "`store-uploads-parity`'s `STRANGER` carries above, and the same thing that makes it " +
        "wrong the moment this file mints an upload of his.",
    },
  },
};
