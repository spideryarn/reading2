No P0–P3 findings in S1. No edits or commits made.

Each safeguard checked:

- **SP1 — HTML logging:** All seven constructors receive silent consoles. The tests include a positive control that demonstrates the leak with JSDOM’s default console, then exercise each protected reader.
- **SP2 — Abnormal finishes:** Writer and checker now require `stop`, while preserving the distinct `length` result. Validation and prompt versions remain unchanged, and stored notes are not revalidated on display. Previously stored notes remain shown.
- **SP3 — Publication year:** Generation records the same `pieceFacts(...).year` used to validate findings. Queue, Metadata and GET comparisons use that helper with both publication fields available. New Year probes passed for both date formats: a future year becoming plausible correctly changes freshness. Legacy dossiers without `checkedYear` remain exempt, and their hashes are unchanged.
- **SP4 — All findings rejected:** A nonempty answer emptied by validation now fails; an honestly empty answer succeeds. The exception contains only authored wording and numeric counts. Readers receive the existing generic retryable failure through `readerFailureOf`, without article text or model prose. Retrying purchases the calls again, as decided.
- **SP5 — Cancellation:** Situate uses the existing bounded citer wrapper. Tests verify cancellation, timeout, rejection handling and timer/listener cleanup. Sources Digest retains the same wrapper behavior.
- **SP6 — Explicit force:** Context captures `stillForced(step)` before status changes. Citation blurbs are excluded from positional force cascades; import follow-ups are unforced; completed steps have spent their force. The supplied Postgres test covers repair after a completed partial run.

The revised shortlist test preserved its requirement: reject a source quote absent from the gathered evidence. Adding a valid finding lets that assertion survive the new all-rejected failure policy; separate tests cover that failure.

Validation: **221 tests passed** across the five changed unit suites, plus **31 boundary and force-cascade probes**. I relied on your reported passes for the two Postgres suites.

**W1 — P2, outside S1:** Full typechecking currently fails with two `TS2769` errors in concurrently added test code at [where-it-sits.test.tsx:509](/var/tmp/spideryarn-worktrees/improve-codebase-eighth-sweep/tests/where-it-sits.test.tsx:509) and line 510. That file is outside the candidate commit and was left untouched. All other TypeScript projects passed.

ship