# Copy

Up: [reading-view-overview.md](reading-view-overview.md)

## In this doc

- [§ Who is reading this](#who-is-reading-this) — the design constraint
- [§ The four rules](#the-four-rules) — what happened, whose problem (`retry` / `ours` / `bug` / `blocked`), what next, never echo the provider
- [§ The bracketed code](#the-bracketed-code) — code prefixes, stability, and which families live outside `src/messages.ts` (`mic-`, import states, boundaries, picker)
- [§ Writing a new one](#writing-a-new-one) — adding a message: `CODE_KINDS` and `FROM_FACTORIES`
- [§ The seam between the two audiences](#the-seam-between-the-two-audiences) — why a thrown `Error.message` never reaches the reader (`stageFailure`, `sayToReader`)
- [§ The same seam in the browser](#the-same-seam-in-the-browser) — `describeFetchFailure`, `ReaderFacingError`, `PAGE_FAULT`
- [§ The one control that cannot be undone](#the-words-on-the-one-control-that-cannot-be-undone) — *Delete permanently* wording
- [§ What this does not cover yet](#what-this-does-not-cover-yet) — copy still written where it is used
- [§ See also](#see-also)

The words the reader sees, and the rules they follow. Mostly this is about
**error messages**, because those are where writing badly costs the most: an
empty state that reads oddly is a shrug, but a failure the reader misreads sends
them off doing the wrong thing.

The messages themselves live in one file — [`src/messages.ts`](../../src/messages.ts) — and
nowhere else.

**Its siblings are [website-text.md](website-text.md) and [privacy.md](privacy.md)**, and the split
is the reader's situation rather than the subject: this file is what somebody is told when something
goes wrong *while they are doing something*; those are what somebody is told when they come
looking — the landing page, the address they write to, and what we do with their data.

## Who is reading this

Someone who came here to read an article. They did not come to operate an AI
application, they are not necessarily technical, and they have no idea what
sits behind the button they pressed. That is the whole design constraint.

It follows from [product-vision.md](product-vision.md): a tool that *augments* reading has to be
legible to the person reading. A message that only a developer can act on has
handed them a problem they cannot hold.

## The four rules

**1. Say what happened, in words that assume nothing.**

> The AI service is busy right now.

not

> OpenRouter 429: rate limit exceeded

An HTTP status is not an explanation. Neither is a provider's name the reader has
never heard of, so **failures call it "the AI service"** — which company is
answering is our business and not theirs.

Note the limit of that rule, because an earlier draft of this line said
"throughout" and that was not true even on the day it was written: the *waiting*
copy says "the whole piece goes to the model". Two nouns for the same thing, and
nobody has decided which. Failures are the half that is settled.

**2. Say whose problem it is.** This is the rule that earns its keep, and the one
`messages.ts` encodes as a type. There are four kinds:

| Kind | Means | The reader should |
|---|---|---|
| `retry` | transient — busy, slow, a blip | try again |
| `ours` | this app's account or configuration — no credit, bad key | stop, and tell somebody |
| `bug` | a defect here | stop, and tell somebody |
| `blocked` | the service refused *this request* and will refuse it again unchanged — a safety filter, a size limit | ask for less, or accept the no |

`blocked` was added on 2026-08-26, after review found 403 being reported as a
broken API key. It is worth having as its own kind rather than folded into
`ours`, because it is the only one of the three non-retryable kinds where **the
reader can still get an answer** — by asking about a shorter stretch, or a
narrower question. Nothing is misconfigured and nothing is broken.

Its messages share a sentence pattern worth copying, because it states the
futility and the way out in one breath:

> Asking the same thing again will most likely get the same refusal; asking
> something narrower sometimes gets through.

Note the hedge. "Will get the same answer" is false for the one `blocked` case
that resets on its own — a spend limit at midnight — and a message that is wrong
by tomorrow morning is worse than one that is vaguer today.

Getting this wrong in the `ours` direction is the expensive mistake: **telling
someone to try again when retrying cannot possibly work**, so they do it, four or
five times, and conclude the app is broken rather than that it needs topping up.
Every message says which kind it is in plain words — *"trying again will not
help"*, *"nothing you can do from here"*, *"that is a bug in this app"*.

**3. Say what to do next**, when there is anything to do. "Waiting a few seconds
and trying again usually works" is better than "try again", because it says how
long and sets the expectation that it will probably work. Where the answer is
"nothing", say that too — it is information.

**4. Never repeat what the provider said.** Its error body is the one place an
upstream might echo the article back at us, so it does not reach the reader and
it does not reach a log. The full account is in
[logging.md](logging.md) and at `providerRefused` in
[`src/openrouter-stream.ts`](../../src/openrouter-stream.ts). This is a
**privacy rule, not a style rule**, and it is the reason none of these messages
can simply pass the upstream's own explanation through.

## The bracketed code

Every message ends with a short code in square brackets: `[ai-busy]`,
`[ai-no-credit]`, `[ai-stalled]`.

It is **last** so a reader who does not want it can stop at the full stop, and
**bracketed** so it reads as a reference rather than as part of the sentence. It
exists so that a person reporting a problem can quote a handful of characters
instead of paraphrasing a sentence, and so that whoever is helping them can find
the exact branch without guessing.

**The interface reads it too, and that is newer than the rest of this section.**
`kindOfMessage` in [`src/messages.ts`](../../src/messages.ts) recovers the
`kind` from the code, and `worthRetrying` uses it to decide whether to offer the
reader another go. So the code is no longer only a support reference — it is
parsed. That widening is deliberate and it is what makes the stability rule
below load-bearing rather than merely polite: renaming a code now changes which
buttons appear under errors already stored on disk.

The ingest queue reads it too, as a **fallback only**. A job is a struct, so it
carries a `failureKind` field of its own rather than a code parsed out of a
sentence — see
[ingest-queue.md § The failures Retry is not offered under](ingest-queue.md#the-failures-retry-is-not-offered-under).
The code is what `failureKindOf` ([`src/job-failure.ts`](../../src/job-failure.ts))
falls back to for a failure thrown by the model-call layer, which is the layer
with nowhere else to put it.

**Tests match on the code, not the prose.** That is the other reason it exists:
copy should be freely rewritable without turning a test suite red, and a test
that pins a sentence quietly makes the sentence permanent. If you are writing a
test about a failure, match `/\[ai-stalled\]/`.

**The prefix says which thing failed.** `ai-` is a model call. `mic-` is
dictation — the microphone, the recorder, or the transcription round trip; see
[dictation.md](dictation.md). `db-` is this app's own database, and there are two
of them: `[db-busy]` for a connection that
dropped or a deadlock that lost, `[db-failed]` for a database that answered "no"
and will answer "no" again. (A third, `[db-updating]`, is the minutes of a deploy
in which the database holds a kind of conversation the running code has no name
for yet: `CHAT_BEING_UPDATED`.) A reader quoting four characters, and whoever they
quote them to, can tell those apart without looking anything up — which was the
argument for not folding a failed write in with `[ai-unexpected]`.
`jb-` is a job. `gl-` is the glossary's *Dig deeper* (was *Check the web*) refusing —
`[gl-not-quoted]` because none of the names the glossary holds for the term appears in the article, `[gl-stale]` because the list was written for an
older version of the piece
([glossary.md § The two ways it refuses](glossary.md#the-two-ways-it-refuses-and-why-they-used-to-be-one)).
`up-` is the upload record — a file the server took delivery of and then refused — and `pick-` is
the file picker in the browser refusing before anything is sent, which is the distinction that
matters when somebody quotes one at you
([ingest-queue.md § Uploading a PDF](ingest-queue.md#uploading-a-pdf)). `fetch-` is a document
asked for by address that did not arrive: one code for each way the fetch can fail, from
`[fetch-not-found]` and `[fetch-login]`, which are `blocked` and say what to do instead, to
`[fetch-slow]` and `[fetch-unreachable]`, which are `retry`. The map is `fetchFailed` in
`src/messages.ts`, total over the fetcher's own codes, and no sentence in it names the address, the
host or the status
([ingest-queue.md § The failures Retry is not offered under](ingest-queue.md#the-failures-retry-is-not-offered-under)).
`[fetch-paper-missing]` is the one `fetch-` code outside that map: a paper source's PDF was not
where the source usually keeps it
([fetching.md § A paper that is not where the rule says](fetching.md#a-paper-that-is-not-where-the-rule-says)).
`pdf-` is a document the
pipeline could not read: too long, locked, or damaged. `web-` is the page in the reader's browser
failing on its own account — `[web-unexpected]`, below — and `net-` is the browser not reaching the
server at all (`[net-down]`, `COULD_NOT_REACH`). `cite-` is Bibliography's *Dig deeper* refusing
([bibliography.md](bibliography.md#dig-deeper-a-closer-look-at-one-work-on-demand)). `dig-` is *Dig deeper*'s shared half:
`[dig-no-search]` when the web search it promises did not run, in any of its three modes, and
`[dig-resting]` when the glossary's and comments' shared daily allowance is spent across every
reader — Bibliography's own is `[cite-investigate-resting]`
([glossary.md § Digging deeper into a term](glossary.md#digging-deeper-into-a-term)).

**The `mic-` family is the exception to the paragraph after next.** Its
sentences are not declared in `src/messages.ts`; they live beside the code that raises them —
[`dictation-errors.ts`](../../src/web/dictation-errors.ts) for what the browser's
recogniser reports, [`useDictation.ts`](../../src/web/useDictation.ts) and
[`dictation-upload.ts`](../../src/web/dictation-upload.ts) for the rest — because
`src/messages.ts` is about **failures a model call can return**, and most of
these are not that. A blocked microphone permission, a headset unplugged mid
sentence and a recorder that hit its cap have nothing to do with a model and
nothing to say to `worthRetrying`. What they take from this section is the part
that is about the reader: a code, last, in brackets, so somebody can quote four
characters. Added 2026-08-27 with the two-pass rewrite, when they were the one
family of reader-facing messages in the app without one.

The distinction between a declaration and the registry matters here. The four
`mic-` sentences that the server answers with a 502 or 503 are registered in
`CODE_KINDS`: `handleApi` uses that registry to distinguish words we wrote for
the reader from a provider's or runtime's words. Browser-only `mic-` codes still
live solely at their throw sites because no server boundary has to classify
them. The same narrow exception registers `[auth-down]` and
`[live-not-set-up]`, whose sentences also live at their server throw sites.

**The import-state sentences are the second exception**, and they differ from the
`mic-` family in the one way that matters: they carry **no bracketed code at
all**. They live in [`src/job-state.ts`](../../src/job-state.ts) —
`WAITING_TO_CONTINUE`, `TAKING_LONGER`, `STOPPING_AFTER_STEP`, `STOP_CAME_TOO_LATE`, `KEEP_A_TAB_OPEN`,
`DRIVER_STALLED`, `RUNNING_A_WHILE`, `STEP_USUALLY_ABOUT_A_MINUTE` and `ARTICLE_UNAFFECTED` —
beside `displayJob`, which is the one place that decides what state an import is in.
`ARTICLE_UNAFFECTED` is the one drawn under a failure, and it is still not one: it is the fact a
failed automatic-extra job's own message cannot state, that the article is as it was
([261024c](../plans/261024c-a-failed-optional-step-after-import-reads-as-optional-and-crossrefs-keeps-an-all-nearby-answer-as-empty.md)).

Not in `src/messages.ts` for the same reason as the `mic-` family: that file is
about **failures a model call can return**, and *"Waiting to continue."* is not a
failure. Nor is a step being slow, nor a Stop that is waiting for a step to
finish. They have nothing to say to `worthRetrying`.

And no codes, which is the part worth arguing rather than copying. A code exists
so somebody can quote four characters when reporting a problem. **None of these
is a problem** — they are an import doing exactly what an import does, described
honestly while the reader waits. A code on *"This step has been
running for a while"* would invite a bug report about a step that is working. The failures an
import can have already have codes, and they come from `src/messages.ts` through
`failureKind` as they always did.

**The unrecovered figure is the third exception**, and it is the import states' argument rather
than the boundaries'. `FIGURE_NOT_RECOVERED` in
[`PdfFigureNote.tsx`](../../src/web/PdfFigureNote.tsx) — *"We couldn't recover this figure from the
PDF."* — is the muted line a reader gets under the caption of a figure the pipeline could not get a
picture out of ([article-images.md](article-images.md)). No code, because **it is not a problem**: the
reader did not cause it, cannot act on it, and a re-run would not change it, so a code would invite a
bug report about a PDF whose figure is a vector drawing. Not in `src/messages.ts` for the `mic-`
family's reason — that file is about failures a model call can return, and this is a fact about a
document.

The harder half is that it **names no cause**. The extraction caps a decode and pdf.js answers a
refusal by dropping the image operation entirely, so *a figure too big to decode is
indistinguishable from a figure that was never a bitmap*
([the plan](../plans/260906a-figures-from-a-pdf-are-placeholders-with-no-image.md)). "This figure is
vector art" would be a confident guess. What we can say is that we looked and could not get it, and
that there is an original to open — so the sentence says that, and *view the original* sits beside
it.

**The paragraph-label sentences were the fourth exception, and are gone.** *"Paragraph labels are
still arriving."* / *"Paragraph labels aren't available."* followed the import-state family exactly
(no bracketed code, because neither was a problem the reader could act on) until 2026-09-29, when
they went with Hierarchy mode. The layer is now **withheld without a word**, by the one rule in
[`src/web/nav-labels.ts`](../../src/web/nav-labels.ts). What stays true is rule 4's half: a labels
run fails for whatever reason a provider gives, and none of that reaches the reader or the DTO —
the enum is the whole of what crosses.
[granularity-zoom.md § the paragraph outline](granularity-zoom.md#both-at-once-the-paragraph-outline-beside-the-prose).

**The three error boundaries are the fifth exception.** `[render]` is the whole
app failing to draw, `[chunk]` is a lazy route failing to arrive, and
`[mode-render]` is one mode failing while the article stays readable. In that order:
[`AppBoundary.tsx`](../../src/web/AppBoundary.tsx) (2026-08-27),
[`LazyPage.tsx`](../../src/web/LazyPage.tsx) § `ChunkBoundary` (2026-09-06) and
[`FeatureBoundary.tsx`](../../src/web/FeatureBoundary.tsx) (2026-09-05 —
[web-client.md § A mode that breaks](web-client.md#a-mode-that-breaks-does-not-take-the-article-with-it)).
They are the `mic-` argument again in a different place. All three sentences live in the component
rather than in `src/messages.ts`, because that file is about
**failures a model call can return** and a component that threw while being drawn is not one; and
none of them has anything to say to `worthRetrying`, which is why `[render]` says outright that
reloading will probably hit it again, `[chunk]` says reloading usually fixes it — the commonest
cause is a deploy replacing the assets under a copy of the app that was already open, which since
2026-10-03 reloads by itself where it can and otherwise offers a Reload button, because the app
opened from a home-screen icon has no other
([`stale-shell.ts`](../../src/web/stale-shell.ts)) — and `[mode-render]` offers a retry the
boundary itself performs. What
they take from this section is the part about the reader: a code, last, in brackets. And, like every
message here, **no `error.message`** — its text can be a provider's body, a model's output or the
article itself, and the boundary cannot know which.

**There was a `ARTICLE_IS_BUSY` in that family and it is worth saying why it went**, because the
argument it was used to test is still the argument. It was the 409 you got for asking for work on an
article that already had a job in flight — the first of the family the *server* raised, and the first
that was a refusal — and it carried no code, on the reasoning that **a 409 there was an answer, not a
fault**: the reader asked for something, the reply said why not and put a Stop button beside the job
in the way, and a code would have invited a bug report about the system working.

The refusal is gone. A second, different job on one article is queued now rather than turned away
([ingest-queue.md](ingest-queue.md)), so the sentence has nothing to be about and was deleted with
it on 2026-09-02, along with `WORKING_ON_THIS_ARTICLE`, the label its band borrowed. What survives is
the rule: **a refusal that is an answer gets no code**, and a server sentence says nothing about
*state* — the old one said "already running" of a job that might be idle in `queued`, and the client
has the job itself, so `displayJob` says *Building the structure · 2m 14s* or *Waiting to continue.*
live, from the one vocabulary. A state word baked into a server sentence is a second account, and it
arrives stale.

**The glossary's two refusals went the other way on 2026-09-04, and this is the record of it** —
`[gl-not-quoted]` and `[gl-stale]` are refusals that are answers, and they carry codes anyway.
The rule holds where it was argued: a code on *"already running"* invites a bug report about the
system working. It fails where a reader may reasonably think the refusal is *wrong*. One did, and
was right to, and had to paraphrase the sentence — which left three candidate branches to tell
apart from prose, and cost an afternoon that four characters would have ended in a minute
([the postmortem](../postmortems/260904c-the-glossary-said-the-term-was-not-there.md)). Whether
that is the rule needing a clause or this being its exception is Greg's to say; until he does, the
argument lives at `GLOSSARY_TERM_NOT_QUOTED` in [`src/messages.ts`](../../src/messages.ts).

**The file picker's three went the same way on the same day, and for the same reason.**
`[pick-pdf]`, `[pick-empty]` and `[pick-big]` in [`src/uploads.ts`](../../src/uploads.ts) are
raised in the browser over a filename and the OS's guess at a MIME type, before a byte is sent, and
they carried no code until 2026-09-04 on the argument that *nothing here involves a provider or a
request, so there is nothing to look up*. That tested the wrong thing: the `mic-` family already
settles that a failure the browser raises alone is worth naming. What settled it was a report that
read, in full, *"couldn't upload PDF"* — a sentence that fitted seven branches across four files, and
four characters would have picked one
([the postmortem](../postmortems/260904b-a-sentence-written-for-the-reader-was-thrown-away-at-the-seam.md)).
**`pick-` rather than `up-`, deliberately**: `up-` is the upload *record's* refusals, decided on the
server over the bytes that arrived, so the prefix itself tells whoever is helping whether anything
was ever sent. Like the browser-only `mic-` codes, they live beside the code that raises them and
are not in `CODE_KINDS` — nothing classifies them, and `kindOfMessage` answers `null` for a code it
does not know.

The `db-` pair also marks the **second widening of `src/messages.ts`**, after
`UNEXPECTED_FAILURE`: these sentences exist because a failed Drizzle query puts
every bound parameter into `Error.message`, and the bound parameters are the
reader's quote and the model's answer. Rule 4 above, arriving from a direction
nobody was watching — the provider whose words must not be repeated turned out
to include the database. See
[260826p-error-boundary.md](../plans/260826p-error-boundary.md) and
[`src/store/db-errors.ts`](../../src/store/db-errors.ts).

**A code names a branch, not a status.** 500, 502 and 503 all answer to
`[ai-upstream]`, because there is one thing to say about all three. What must
never happen is two *different* sentences sharing a code, which
[`tests/messages.test.ts`](../../tests/messages.test.ts) checks.

Codes are stable once shipped. Reword the sentence as often as you like; changing
the code orphans every support conversation that quoted it.

## Writing a new one

Add it to `src/messages.ts`, give it a `kind`, give it a code, and then **two
steps that are not optional**. The first has a failure with no symptom; the
second had one until 2026-09-04 and is now a red compile:

1. **Register the code in `CODE_KINDS`.** Miss it and `kindOfMessage` returns
   null, `worthRetrying` says yes, and a permanent failure quietly grows a Retry
   button.
2. **If it is a *factory* — a function that takes an argument — add it to
   `FROM_FACTORIES` in [`tests/messages.test.ts`](../../tests/messages.test.ts),
   with arguments that reach each branch.** Miss the entry and `npm run
   typecheck` goes red: `FROM_FACTORIES` is keyed by `FactoryName`, a mapped
   type over the module's own exports, so a forgotten factory is a missing key
   rather than — as until 2026-09-04, when `placingFailed` had never been
   through a single invariant — a message that quietly skips every invariant in
   that file. What no type can check is the **arguments**: too few and a branch
   goes untested with nothing to say so, which is why each entry's comment names
   the branches it reaches. An exported `const` needs nothing: those are
   collected out of the module by `Object.values`, which is the half of this
   that used to be hand-maintained and is not any more.

Those two lists check each other — the test asserts the table's keys are exactly
the codes the messages carry — so doing one and forgetting the other is a red
test rather than a silent gap. Doing neither is not.

Then check it against the four rules. Two habits worth having:

- **Read it aloud as the reader.** "The AI service rejected this request as
  malformed" passes; "Request validation failed" does not.
- **Ask what they will do next.** If you cannot answer that, the message is not
  finished.

Avoid: "Oops", "Something went wrong" (says nothing), "Please try again later"
(how much later?), exclamation marks, and apologising. A failure that explains
itself does not need to apologise.

## The seam between the two audiences

A pipeline step's failure has two readers and they want different sentences.
Until 2026-09-03 it had one string for both, and that string was
`Error.message`: [`src/jobs.ts`](../../src/jobs.ts) copied it onto `step.error`
and `job.error`, which are persisted, read back unchanged, and rendered — the
job's on the band ([`JobProgress.tsx`](../../src/web/JobProgress.tsx)), the
step's on the shelf card ([`AddArticle.tsx`](../../src/web/AddArticle.tsx)).

**Whatever a step happened to put in an exception was published.** That is not a
risk, it is a count: six pipeline stages threw `Model refused: ${…stop_details}`
until 2026-08-26 (`MODEL_REFUSED` in [`src/messages.ts`](../../src/messages.ts));
`truncatedMessage` in [`src/token-budget.ts`](../../src/token-budget.ts) put two
token figures and *"see src/token-budget.ts"* on a reader's screen, and was
recorded here as *"the same string has two audiences"* and left; and on
2026-09-03 the quiz showed Greg a source-file reference and an instruction
addressed to whoever tunes its prompt. Three write-ups, one shape.

So the seam is split rather than the sentences reworded:

- **`Error.message` is the diagnostic.** It goes to the log. It may carry
  arithmetic, a file reference, a section name. It is still held to
  [logging.md](logging.md) — *safe to log* is not *anything at all*, and a
  provider's error body is out on both counts.
- **A `ReaderFacingFailure` is the reader's**, declared at the throw site with
  `stageFailure(failure, detail)` ([`src/job-failure.ts`](../../src/job-failure.ts)),
  and it is the only thing `src/jobs.ts` persists — from the step catch, from a
  refused publication, and from a run the reader stopped.
- **Anything undeclared gets generic copy** — `stepGaveUp` in `src/messages.ts`,
  one sentence per `FailureKind`, naming the step and nothing else. An allowlist
  of trusted steps was rejected: one new `throw` inside an approved step leaks
  immediately and nothing goes red. Type-level enforcement is not available at
  all — TypeScript has no checked throws, so `PipelineStep.run()` cannot
  constrain what comes through it.

The cost is real and was accepted knowingly: **an unmigrated failure says less
than its diagnostic did.** That is temporary and recoverable; publishing an
unaudited internal string is neither. Migrate a failure by declaring it, which
is one line at the throw site — and prefer the shared constructors, where one
line covers ten stages (`anthropicCallFailed`, `truncationFailure`).

There is a **second cost, and it is not the reader's**: a diagnostic reaches the
log and **not Sentry**. `authored` in
[`src/monitoring-scrub.ts`](../../src/monitoring-scrub.ts) forwards a message
only when it ends in a registered code, because a code is the one proof
available that we wrote every word — and a diagnostic is free text a step wrote.
The event still arrives with its exception name, its frames and a
`message_withheld` marker; the sentence does not.

**The tempting fix is the one that must not be taken.** Appending the reader
sentence's code to *every* diagnostic so it looks authored was in the tree for
six hours on 2026-09-03, and it lets *any* text buy that proof —
`stageFailure(MODEL_REFUSED, "<a stretch of the article>")` arrived at Sentry
intact. Found by GPT Sol, reproduced, and now pinned by a test that drives
`sanitise` itself.

**The channel that is allowed is an explicit claim**, not a suffix: a second
form of the argument, `stageFailure(failure, { authored: "…" })`, in which the
throw site says it wrote every character and none of it arrived from a provider,
a document or a reader. The code goes on and the sentence travels. Two places
have earned it — `anthropicCallFailed`, whose diagnostic is a fixed sentence and
a status the SDK handed over as a number, and the ten `MODEL_REFUSED` throw
sites — and there the split costs nothing. It is one word so that grepping
`authored:` returns every claim ever made; what it must never wrap is an
interpolation of anything from outside.

**The kind-only form makes the mirror-image claim**, and for the mirror-image
reason. `stageFailure(kind, { generic: "…" })` is a throw site saying *I know
the reader gets `stepGaveUp`'s copy here, and that is correct* — CLI misuse, a
broken invariant, a step run out of order, nothing true and useful to tell a
reader. It replaced a bare second string on 2026-09-04, after **eight throw
sites wrote a reader a real sentence and used the form that keeps only the
kind** — a 142-page PDF refused for its length among them
([260903k](../plans/260903k-pdf-page-cap-refused-with-no-reason-given.md)). The
compiler now refuses the bare string, so whoever writes the throw has to say
which audience they meant. It narrows the class rather than closing it: a bare
`throw new Error("…")` written for a reader still arrives as the generic
sentence, and no type can tell that string from a diagnostic.

That code is not only about Sentry. `tests/stop-details.test.ts` reads it off
the **log** line, because absence proves nothing on its own: a stage that died
before it ever reached a model contains no sentinel either, and the code is what
tells the two apart.

`tests/step-failure-seam.test.ts` is the guard. It inspects **both** persisted
fields — the band and the card deliberately render different ones — reads them
back off the file the queue wrote rather than off an in-memory clone, and covers
the two writers of `job.error` that are not the step catch: a refused
publication, and a run the reader stopped.

**A run the reader stopped and a run that ran out of time are two of those, not
one**, and telling them apart is the same rule as rule 2 — say whose it is. Stop
and the claimant's own 740 s deadline abort the *same* signal, so until
2026-09-04 an overrun was shown *"You stopped this before it finished"* to
somebody who had pressed nothing, watched happening on a 144-page PDF. The
deadline case says `INTERRUPTED` (`[jb-gone]`) now, on both fields; the
distinguishing fact is a typed abort reason rather than a matched sentence,
because copy stays freely rewritable and a message match would quietly stop
working when somebody rewrote one — [`src/jobs.ts`](../../src/jobs.ts) §
`DeadlineReached`.

### The same seam in the browser

The client has one place that turns a caught failure into the sentence a reader
sees — `describeFetchFailure` in [`lib/describe-failure.ts`](../../src/web/lib/describe-failure.ts),
used by comments, chat, search, criteria, claims, the mirror, the source scan and,
since 2026-10-04, the fourteen artefact read hooks (`tests/read-error-matrix.test.tsx`)
— and until 2026-09-24 it had the pipeline's old shape: any `Error`'s message
went through, on a comment's word that "an Error we threw ourselves already
carries a real message from the server". On 2026-09-12 React's own *"Minified
React error #185"* reached a reader that way as a chat answer's failure, after
the server had finished the answer
([the report](../user-feedback/260912_1120-question-answer-replaced-by-react-error-185.md)).

So it is split the same way, by **declaring at the throw site**, never by
recognising afterwards
([`lib/reader-facing.ts`](../../src/web/lib/reader-facing.ts)):

- **`ReaderFacingError`** is the claim that a reader was meant to read this.
  `HttpError` extends it — the server's own `{ error }` — and so does every
  sentence the client writes for a reader inside those flows ("The answer
  stopped arriving. Try again."). Constructing one around anybody else's text
  is the one way to break this.
- **A lost connection is marked where it happens** — the `fetch` in `apiFetch`,
  the body read in `readJson`, the stream read in `readEvents` — rather than
  inferred from `TypeError`, which is also what every JavaScript bug throws.
- **Anything else gets `PAGE_FAULT`** (`[web-unexpected]`, kind `bug`), which
  says the page is at fault, not necessarily the server, and that reloading
  shows what did get saved. The exception goes to the console and to Sentry with
  its message withheld whatever it ends in (`neverAuthored` on `sanitise`).

A bare `throw new Error("…")` written for a reader in one of those hooks now
reaches them as `PAGE_FAULT`. That is the cost, and the fix is one word at the
throw site; `tests/describe-fetch-failure.test.ts` refuses one in any file that
calls `describeFetchFailure`.

**Eleven more catches joined on 2026-10-07**
([261007a K4](../plans/261007a-ui-sweep-k4-failure-sentences-and-panel-states.md)): the four
kept-answer streams (Glossary's two, Bibliography's *Dig deeper*, the quiz's mark), Diagram's two
reads, Skim's purpose box, *View the original*, the bar's tag commands, the admin's cost read and
the export download. Three things that work settled:

- **`readAnswerStream` says who each throw is for**: the `error` frame and a body that ends early
  are `ReaderFacingError`s; a `done` frame its caller refuses is a `MalformedReply`, so the reader
  gets `PAGE_FAULT` and not an invitation to pay for a second answer when the first was kept.
- **A body read that is not `readJson` marks its own lost connection.** `res.blob()` dying
  part-way rejects with a bare `TypeError`; *View the original* and the export mark it where it
  happens, as `readJson` does.
- **One code, last.** A control that appends its own code (`[source-open]`, `[export-failed]`) does
  so only when the reason carries none, so a lost connection under Export ends `[net-down]`.

**And a save that rejected is not a save that failed.** The server answers a PATCH after the
write, so a reply lost on the way back rejects over a sentence that was stored. Skim's purpose box
reads what is stored before it says which (`storedPurpose` in
[`purpose.ts`](../../src/web/purpose.ts), a fresh server 200 only): there, it carries on; not
there, *These words are not what is saved for this article…* with the reason (what the read
showed, never "that was not saved": another tab can replace a save that landed); no answer,
*Couldn't tell whether that was saved…*, with no code, as the delete control below says it. The other purpose boxes still say
*Not saved — …* for every rejection.

**The server's half, for streams.** The client trusts the server's two reader
channels — the `{ error }` of a refused request and the `error` frame of a
stream — as sentences for a reader, because that is what they are for. Until
2026-09-24 the streaming routes in [`src/routes.ts`](../../src/routes.ts) put
`(err as Error).message` in their `error` frame and on the stored row, so an
unclassified exception after the headers — a bare `TypeError("fetch failed")` in
the mirror, say — reached a reader verbatim (GPT Sol, F5). Every one of them now
goes through `sayToReader` ([`src/reader-sentence.ts`](../../src/reader-sentence.ts)),
which reuses the two conventions the server already had — a declared
`stageFailure`, or a message ending in a registered code — and otherwise sends
`ANSWER_GAVE_UP` (`[ai-gave-up]`, kind `retry`, for `readerFailureOf`'s reason)
and logs the real error.

**And the JSON half, from 500 up.** `handleApi`'s own catch used to send
`(err as Error).message` for every status, so a 500 put a JS engine's *"URI
malformed"*, a store invariant's *"… See src/store/pg-source.ts."* or an SDK's
own words in front of the reader — `guardDbStore` lets any error with an
explicit `status` through, and eight store diagnostics carry `status: 500`.
Since 2026-09-24 a 5xx's message must pass the same `authoredSentence` test the
streams use, or the reader gets `UNEXPECTED_FAILURE`; the error is in
`logRequest`'s line either way. **Below 500 nothing changed**: a 4xx is a
refusal a route chose to send, and many of those are deliberate uncoded
sentences. The surviving deliberate uncoded 5xx sentence the audit found was given
`[jb-slot-held]`; the other went with the retired *Find it* route. A new one needs a code too, or it
arrives as the generic sentence.
[The plan](../plans/260924a-only-a-sentence-the-server-wrote-reaches-the-reader.md) § Stage 2c.

## The words on the one control that cannot be undone

**Delete permanently**, on the metadata page — `DeletePermanently` in
[`src/web/Metadata.tsx`](../../src/web/Metadata.tsx), the whole argument in
[260906h-delete-an-article-permanently.md](../plans/260906h-delete-an-article-permanently.md). This
is the only place in the app where the reader destroys something of theirs for good, so the copy is
recorded here rather than left to be rediscovered in a component.

**Not in `src/messages.ts`, and no bracketed codes**, which is the `mic-` family's argument in a
different place: that file is about failures a model call can return, none of these is one, and none
of them has anything to say to `worthRetrying`. The three failure sentences below could take codes
under the glossary's 2026-09-04 precedent — a reader who thinks a refusal is *wrong* should be able
to quote four characters — and they deliberately do not yet, because Fable settled this copy on
2026-09-06 without them and a code added late is a code nobody has argued for. **If a report ever
arrives that cannot be told apart from another branch, that is the moment to add them**, and it is
the same moment the picker's `pick-` family got theirs.

Four things about the wording are load-bearing:

1. **Never bare "Delete".** For nine days that word meant *archive*, here and on the shelf, and
   Greg filed a report asking for the feature he was already looking at
   ([the note](../user-feedback/260904_1722-archive-an-article.md)). The rest state says **Delete
   permanently** and the confirm says **Delete for ever**; the two are never shortened.
2. **The question names the article** — *Delete “{title}” for ever?* That is the cheap 90% of
   type-the-title-to-confirm: it costs the reader nothing, and it makes them read *which* one.
3. **It points at Archive rather than gating on it.** *If you only want it off the shelf, Archive
   above does that and can be reversed* is one sentence doing the job a structural gate was
   proposed for, and Greg overruled the gate on 2026-09-06.
4. **It says what we cannot take back.** *Anything already on a device stays there: the copy this
   browser saved so the article opens offline, and any export you have taken. We cannot recall
   those.* A "delete permanently" that quietly means "except the copies" is the kind of claim
   [privacy.md](privacy.md) exists to stop us making, and the same sentence is on that page.

And three failure sentences, which are rule 2 — *say whose problem it is* — applied to a case where
the honest answer is sometimes **we do not know**:

| When | What it says |
|---|---|
| A re-read confirms the article survived | *Couldn't delete it — {the server's sentence} The article is still here, untouched.* |
| The re-read settles nothing | *Couldn't tell whether that worked. Reload the page.* |
| An import is running (409) | the server's own sentence, unwrapped: *An import is running on this article, so it cannot be deleted yet. Stop it, or wait for it to finish, then delete.* |

**{the server's sentence} is sometimes ours.** The route answers `{ destroyed: slug }`, and a
success that does not name *this* slug — a `204`, a `{}`, a different article — is refused with
*The server did not confirm which article was deleted*, which then goes through the same re-read
as any other failure and reaches the reader inside the first row above. Written as a sentence for a
reader rather than a developer's assertion, because that is where it comes out.

The middle one is the interesting one and it is not padding. A failed request is not proof that
nothing was written, so the control asks again — but `apiFetch` answers a GET whose transport failed
out of the saved copy, with a real 200 (`src/web/lib/api.ts` § `attempt`), so only a **fresh server**
404 proves the delete landed and only a **fresh server** 200 proves it did not. Anything else has to
say so. Writing *"nothing changed"* there would be this control's one dishonest sentence, and it is
the same lesson `ArchiveArticle` learned from a cross-model review on 2026-08-27.

**And that sentence now stands on its own**, with no *Delete for ever* and no *Keep it* under it. A
message admitting we cannot say whether the article still exists, printed beside a live button that
would send a second delete for it, is the page contradicting itself in the one place it must not —
GPT Sol, reviewing the built control on 2026-09-08. The reader is told to reload, and a reload is
what re-establishes the state.

The 409 keeps the server's own words with no lead in front of them, for `ExportSection`'s reason
about the 413: that sentence already says what happened and what to do, and *"Couldn't delete it —"*
would only get in the way of it.

## What this does not cover yet

**One near-miss first**, because it is the kind of thing this section exists to
stop being invisible: `"Couldn't start the job."` lived in `ArticleThreadPanel.tsx`,
`useGlossary.ts` and `useSummaries.ts`, three times over; the copy is now one string in `useStepJob.ts`. It is a failure
message the reader sees, so by the rule above it belongs here — it says nothing
about what happened, nothing about whose problem it is, and has no code. It has
not moved yet.

Otherwise: only the model-call failures are written down here. The rest of the interface —
empty states, button labels, the panel headings — is still written wherever it is
used, and has not been through this. That is a gap rather than a decision; when
somebody rewrites a batch of it, the messages should move here too.

**One batch has moved, and it is worth knowing the shape it took.** The sharing inventory —
`ALWAYS_SHARED`, `NEVER_SHARED`, `OWNER_MODE_NOTE` and the three headings in
[`src/messages.ts`](../../src/messages.ts) — is a *table* of sentences rather than a sentence, and
none of them carries a code because none of them is a failure. The rule they keep instead is that
**a note describes what a thing is and never which list it is in**: which bucket a mode lands in is
decided by `sharedInventory` sweeping `visitorGap`
([shared-inventory.ts](../../src/web/shared-inventory.ts)), and a sentence that also claimed the
bucket would be a second answer in a file that cannot see it. Timeline is the live case — it is
withheld today and Greg has said he would like it public-readable — and when it moves, its row moves
and its wording does not.

Nothing here is about tone in the *documentation*, which is
[AGENTS.md § How we write docs here](../../AGENTS.md).

## See also

- [`src/messages.ts`](../../src/messages.ts) — every sentence, and the `kind` on each
- [logging.md](logging.md) — why the provider's own words reach neither the reader nor a log
- [product-vision.md](product-vision.md) — who this is for
