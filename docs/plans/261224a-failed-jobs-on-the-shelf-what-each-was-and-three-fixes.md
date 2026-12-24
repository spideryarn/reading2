# The failed jobs on Greg's shelf: what each one was, and three fixes

Report `spya-bnembp` (#750), Greg, admin, 2026-11-24 10:20 UTC, from the homepage: *"What are all
these failures? What went wrong? Investigate and fix"*. `spya-cxn87p` (#749), filed 34 seconds
earlier, asks for a new layout for the same list and has its own session: **no layout here**.

Status: **being built**. GPT Sol's plan review said not ready on stage 3 alone (F1, F2); both are answered below by comparing `work_key`, and F3 by its wording.

## What he was looking at

Read only, from production. The screenshot is #749's file again (same md5) and shows no failure:
every one of the 12 jobs run for "Working with AI" between 09:25 and 10:19 ended `done`. The only failures the page
could show him were the undismissed failed jobs, which sit under the "N earlier imports, N failed"
line. Of 11 failed jobs then kept for his account, seven were already dismissed. **Four were left**
(that he meant these is inferred, not said):

| job | when | what | cause | still happens? |
|---|---|---|---|---|
| `spya-jyb46e` | 26 Oct | import, `openreview.net/pdf?id=BZ5a1r-kVsf` | OpenReview redirects us to `/challenge`, its own page around Cloudflare Turnstile. 200, 146 characters | yes, refetched 24 Dec |
| `spya-bu62x4` | 31 Oct | import, `fleursdumal.org/poem/191` | the host's "Bot Verification" page (LiteSpeed's `/.lsrecap/recaptcha`, an ALTCHA widget). 200, 54 characters | yes, refetched 24 Dec |
| `spya-skg6ny` | 31 Oct | Sources digest | the planner wrote one lead where the code needs three | no: fixed that day, [261031b](261031b-sources-digest-planner-asks-for-a-floor-of-leads.md) |
| `spya-g6gmf9` | 20 Nov | Arc, `arxiv-2607-05808` | the model answered (344 tokens, `ok`) and the step threw the answer away: a sentence count that did not match the parts | yes: reproduced |

**The arc, reproduced.** Production's log line is gone (one day's retention), so the cause is
inferred from a rerun: `generateArc` on the same article's blocks and tree, 24 Dec, 12 calls: 11 returned 9
sentences for 9 parts, one returned 10 (*"Model returned 10 arc sentences for 9 parts"*). Eight calls
on a six-part article all matched. $0.54. In production 2 of about 85 arc runs ended this way
(`spya-ky7uyw`, 17 Oct, looks the same).

And the arc of `spya-g6gmf9` **was written nine hours later** by another job (`spya-vxzcxs`), yet
the failed card was still there four days on.

After the report, on 8 December, two more: `spya-e22cdh` (paragraph labels, one batch short twice)
and `spya-ncmpzz` (the AI account out of credit, 402). Recorded, not investigated here.

## Stage 1: the two bot checks say what they are

Both pages got `[jb-too-little-text]`: "usually a login wall, an error page, or…". The
sentence that is true, `[jb-bot-check]`, exists, and it also brings the Upload button and the
extension offer. The registry (`src/challenge-page.ts`) had no entry for either. Follow
content-extraction.md § Adding a provider. Two entries, each with its captured page as fixture:

- `litespeed`: an HTML `form#lsrecaptcha-form` whose `action` path is `/.lsrecap/recaptcha`.
- `openreview`: `div.cf-turnstile` with `data-callback="onSolve"`, a script from
  `challenges.cloudflare.com/turnstile/`, and a link to `/login` with a `redirect` query. **Not "any Turnstile"**: ordinary pages put that widget on a comment or contact form.

This does not get past either check. We never do.

## Stage 2: the arc asks once more

On a count mismatch or an answer that will not parse, `generateArc` asks once more, then fails. As `structure` does:
once, never a loop; not after an abort; only if the deadline admits it (`reaskReserveMs`). A
truncation, refusal or transport error keeps its own handling. Both calls' tokens are summed in what
the step reports. A second mismatch throws a declared, retryable sentence that says what happened
(`[ai-arc-unusable]`), with the counts as an `{ authored }` diagnostic, so Sentry keeps them after the log has gone.

Passed over: a schema with one required key per part, which would make a miscount impossible. It
changes the prompt, so every stored arc would be rewritten once at our cost, and the wording would
need measuring again. At 1 miss in 12, one more go leaves about 0.7% *if* the draws are independent, which is assumed and not measured (Sol's F3).
Take it if the new Sentry line shows misses continuing.

## Stage 3: a failure that a later run made good leaves the list

When a job ends `done`, failed jobs of the same owner and article **with the same `work_key`** are
stamped `dismissed_at`, in the same transaction, after `finishIn`. The key is what the queue already
means by "the same piece of work": steps, which are forced, profile, address or upload, the
Illustrated note, the Skim brief. The two arc jobs above carry the same key. A later run that was a
*different* request (unforced after a forced one, another note) leaves the failure alone. Resets are
left out, because one key covers every reset plan. The row stays, as with Dismiss, so a report's job
id still resolves. Only `error`, never `cancelled`.

The first draft compared step names. GPT Sol's F1 and F2 broke it: a skipped step would have hidden
a rebuild nobody did, and Illustrated with note B would have hidden the failure of note A.

Passed over: hiding it in the browser or in `list`, by looking for the later success. Successes are
trimmed from the job table (see `trimFinished`), so the failure would come back once its success was trimmed.

It does not scan existing successes. Greg's old cards are not cleared by this change; a future
matching success can retire them, or he can dismiss them. Production is not written to.

## Done when

Tests red first, then green; typecheck; the suites touched; GPT Sol on plan and code; a postmortem
per root cause (the registry gap; one draw and no second go; a failure nobody retires); the note.
