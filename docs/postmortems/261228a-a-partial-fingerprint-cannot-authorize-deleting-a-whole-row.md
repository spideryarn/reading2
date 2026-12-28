# A partial fingerprint cannot authorize deleting a whole row

Caught in review of `5c5af200a`, before the Thread contract migration was deployed. No production
incident was observed, and this review changed no production data. The migration could authorize
deleting a changed Dig deeper row whose complete current contents had not been archived. Its two
`DROP FUNCTION … CASCADE` statements also relied on an incorrect claim about what could depend on
a trigger function.

The authorized deletion and the deployment trade-off are in
[plan 261228a](../plans/261228a-drop-the-old-thread-column-and-the-old-dig-deeper-table.md).
The defects and their fixes are in
[the migration](../../drizzle/20261228002808_thread_contract.sql) and
[its regression tests](../../tests/thread-contract-migration.test.ts).

## The class: a lossy projection used as permission to destroy its source

The archive contained every column of four rows. The migration's runtime guard compared only
`article_id`, `entry_id`, `at` and `md5(answer)`. A row with unchanged answer text but changed
`sources`, paper evidence, owner or other metadata still passed. That is a narrower promise than
the deletion required: every value being removed must already be saved.

The mistake was treating an earlier manual comparison of the complete rows as a property enforced
at deployment. The runtime check recognized the answer, but recognition did not establish that the
whole current row was the archived row. The original tests changed keys, dates and answer text;
they kept the unexamined metadata fixed, so the tests shared the guard's projection.

Both the guard and that test shape were introduced by `5c5af200a`, whose purpose was to complete
the Thread rename and remove Bibliography's retired Dig deeper table. `git blame` attributes the
partial predicate and the dependency claim below to that commit.

## The sibling: an invocation restriction mistaken for dependency closure

The migration said, “Only a trigger can depend on a trigger function.” A function returning
`trigger` has restrictions on direct invocation, but a view or column default can contain a
`regprocedure` constant identifying it. Another table's trigger can also use the same function.
`CASCADE` follows these dependencies; it does not limit itself to the intended mirror trigger.
It could remove another object or require a lock on a relation outside the migration's initial
lock set.

The original lock rehearsal exercised the intended schema. It could establish which locks that
schema required, but could not establish that an unexpected dependent would be refused. This is
the same evidence mismatch: a successful check of a narrower state was used to support a broader
destructive permission.

## Countermeasures, ranked by ease against value

1. **Fingerprint the complete value being removed.** Implemented: each saved-row fingerprint
   covers `to_jsonb(answer)::text`, with the migration setting the transaction's time zone to UTC.
   This includes future columns automatically; an unarchived schema or value change refuses the
   deletion. The public migration holds fingerprints, not private answer text or owner identifiers.
2. **Mutate what the old check ignored.** Added regression cases retain the saved keys and answer
   text while changing sources, model, context, prompt version, search count or creation time.
   The stand-in fingerprints are captured before those mutations. These cases distinguish a
   complete-row guard from the original projection without publishing the archive.
3. **Check the small dependency closure before `CASCADE`.** Implemented: the preflight permits
   only each mirror function's exact intended trigger on its already locked table, requires those
   triggers to exist, and rejects dependents of those triggers. Added cases introduce an extra
   trigger, a view and a column default. The checks concern the existing catalog graph; they are
   not a general framework for concurrent administrator DDL.
4. **Build a general dependency-management framework** — rejected. Two known functions need a
   narrow refusal, and PostgreSQL already records the dependency graph. A new framework would
   cost more to maintain without improving this migration's decision.
5. **Reopen the accepted two-release deployment choice** — rejected as a response to these
   defects. That choice addresses the old build's compatibility window, documented in the plan.
   It does not repair either destructive guard, and this review retains the accepted scope.

## Evidence and what remains

An independent offline canonicalization of the private archive matched all four new complete-row
fingerprints. It preserved timestamp precision and reproduced JSONB key ordering and spacing;
no private contents were printed or committed. This verifies the constants independently of the
stand-in fixtures, which deliberately calculate their own hashes in PostgreSQL.

No PostgreSQL test could run in the review's sandbox. **Run afterwards, the first fix had the same
defect**: it wrote `to_jsonb(answer)` over a table aliased `answer`, which is also a column of it, so
Postgres hashed the answer text alone. The regression test computed its stand-in hash with the same
expression, and so agreed. Two things caught it: the cases that change another column went red, and the
real archived rows, hashed outside that expression, were refused. With the alias renamed, both pass.
A fixture that computes its expected value with the code's own expression cannot test that expression.

The long-term fix is the implemented boundary check: permission to remove a complete value must
cover that complete value, and permission to cascade must enumerate the allowed dependency
closure. The regression mutations are how those promises become observable rather than prose.

---

Up: [Postmortems](../project/postmortems.md)
