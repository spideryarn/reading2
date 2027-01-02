**F8 is fixed. No P0–P3 findings in this read-only review.** Both *Replace it anyway* and ordinary Retry preserve the forced fetch. Once either publishes successfully, retirement dismisses every open refusal for that owner and slug, even across different work keys.

Both publication paths lock the article before the job and hold that lock through retirement and commit. A refusal recorded later must wait for that lock, so it survives. Retry and replacement enqueue take the same locks in the same order. I found no new failure or deadlock path in the callers reviewed.

Ordinary failures still require a matching work key. Resets still retire nothing. The new test covers both F8 scenarios, though it doesn’t explicitly assert that the second attempt was refused. I reviewed it without running it.

ship