# Quiet background checks: scripts check, models act

Status: built, 2026-12-27; the scheduled jobs are the Overseer's to delete. Session `quiet-background-checks`, dispatched by the Overseer.

> For the background checks, is there a way in which we can do more of the work with scripts and
> deterministic code? And they should only notify you or inject stuff into your context if there's an
> action you need to take. If they're just saying nothing to report, then they wouldn't need to tell
> you, tell you to do anything. […] hopefully we can do more of that kind of automated checking with
> scripting, and then that'll reduce the volume of kind of everything's fine messages in your context.
>
> — Greg, 2026-12-27, in the Overseer's terminal

## What it costs now

On 2026-12-26, a day with no new feedback, the Overseer measured about $56 at list price: $39 for the
six-hourly feedback sweep (each run loads every connected tool, about 590,000 tokens, for a Sentry step that
has needed signing in since 24 December) and $17 for the Overseer's own hourly and six-hourly prompts.
Nearly every one of them said "nothing to do".

## The shape

```
overseer-watchdog.timer (10 min) ─ scripts/overseer-watchdog.ts
     its daemon and session checks, then overseer-needs.ts ── an action? ──▶ one message to the Overseer
     writes ~/.overseer/pacer-heartbeat when it finishes

box-health.timer (20 min) ─ scripts/box-health.ts
     + the heartbeat is old, or the watchdog unit failed ──────────────────▶ one message to the Overseer

feedback-sweep.timer (6 h) ─ feedback-sweep-once.sh
     overseer-feedback-gate.ts ─ nothing: exit 0, no model
                               ─ work: start Claude, told what was found
                               ─ could not look: the unit fails ─▶ box-health tells the Overseer
```

No unit file changes: all three timers already run these scripts from the primary checkout.

### 1. The feedback gate

`scripts/overseer-feedback-gate.ts`, run first by `feedback-sweep-once.sh`. Exit 0 start Claude, 10 nothing
to do, anything else a failure of the unit. It reads two documents from the app and the Overseer's queue:

- `feedback-unswept.ts --json --since 90d` (exists). 90 days, because the sweep's own rule is to widen
  before saying "none".
- `feedback-questions.ts --json` (new): what the plain listing and `--answers` print, as ids. No reply text.

Work is any of:

| Work | Why a script can tell |
|---|---|
| a report or addendum no note and no queue item names | what `overseer-feedback.ts` lists |
| a report, addendum or reply with no record whose queue item is over, or went to a session that no longer exists | the check the model has been making by hand each run (`qi-mjsefc8v`) |
| the same, whose queue item was added and never authorised | a sweep that died half way |
| a queue item about feedback that is ready to dispatch | the prompt's step 3 |
| a reply two hours old that nobody acted on or queued | § 2 tells the Overseer within minutes; the sweep is the backstop, and two hours keeps them from both starting |
| a report waiting on Greg with no question; a split report with a part missing; a question file unpublished or different from its published copy | already computed |
| a note header that does not parse, or addenda that cannot be read | a partial reading is never "none" |

It keeps no memory of earlier sweeps: work one of them left is work again six hours later. Each kind
ends when a note, a question, an `acted:` line or a running session says so.

The prompt loses the Sentry step and tools, and `--mcp`. It gains the list the gate found, as ids.

**What a skipped run loses**, one by one: the queue-only check (in the gate); "Sentry status writes" (stopped,
and it has not worked since 24 December; Sentry's own list goes stale, which nothing reads); the count of
attempted-abuse lines, which is how Greg hears of one (moves to § 2); the restatement of open questions
(they are in the Feedback dialog).

### 2. What needs the Overseer

`scripts/overseer-needs.ts`, run at the end of each `overseer-watchdog` run. Each need has a key; a need is said
when its key is new, and again once a day while it lasts. All that are due go in one message, as many as fit; the
rest go ten minutes later.

| Key | Due when |
|---|---|
| `look:<conversation>` | a session launched with a brief has been idle, at a prompt, at a usage limit or without its Claude for 40 minutes, with no wake-up set; six hours if something still runs under it |
| `release:<session>` | a `--wait` session, fewer than 6 Claude sessions working, and the pacer's gates pass (memory ≥ 9 GB, swap < 24 GB, load < 20, `/home` ≥ 3 GB). At most two, soonest first; again every hour |
| `readiness:<run>` | the loop's last two full runs both ended without a pass |
| `deploy:<main commit>` | the oldest undeployed non-changelog commit is 6 hours old; again every 6 |
| `production` | `/api/health` is not ok, or the live commit is not `origin/main`, for 30 minutes |
| `reply:<id>` | Greg's reply is neither acted on nor queued |
| `abuse:<line>` | a line is under Attempted abuse |
| `sweep:<run>` | a sweep that ran Claude left a debrief; said once |
| `timer:<unit>`, `box-health` | one of the box's timers is not active; box-health has not finished a run for an hour |
| `lookup:<source>` | one of the readings above has failed for 15 minutes |

A session launched with a brief is one with a file in `~/gjd-remote/prompts` for its conversation, so Greg's own
sessions are not reported. A session whose gates have closed keeps its "said" mark, so a load hovering at
20 is one message an hour. **A reading that failed neither clears nor announces the needs that depend on it.**

**Delivery** is `box-notify.ts`, as box-health uses it: the envelope is saved before it is posted, and an uncertain post is
retried with the same envelope. A post that did not arrive is not queued: the next run looks again and says
what is true then.

**The message** names each action and points at a new section of `overseer.md` that holds what the pacer
and six-hourly prompts said about how to do it.

### 3. What notices when a checker stops

| What stops | What says so |
|---|---|
| one lookup | the needs script, as `lookup:<source>` |
| the needs script crashes, or cannot deliver for an hour | `overseer-watchdog` exits 1; box-health tells the Overseer |
| the watchdog's timer, or a run that hangs | the heartbeat is over 150 minutes old; **box-health** now reads it, from its own timer |
| box-health's timer, or box-health crashing on every run | `timer:box-health.timer`, or `box-health` from the age of its state file, both from the needs script |
| the feedback sweep | the unit fails (box-health), or `timer:feedback-sweep.timer` |
| the Overseer session is gone | the watchdog's session check, as now: no session holds the claim |
| the Overseer session is stuck | new: a message was delivered 45 minutes ago and its transcript has no model turn since, API errors not counted; or a message has been undeliverable for an hour |

The pacer's heartbeat used to prove the Overseer's session was alive every hour. Now that is checked only
when it has been asked to do something, which is when it matters.

Only the timer's own run sends anything: the script checks that it is inside `overseer-watchdog.service`,
and run by hand it prints what it would say.

The heartbeat keeps its file name, so there is no moment when nothing writes it. Until the Overseer deletes the old pacer
job both write it, and a dead needs script would be hidden for that time only.

**Still open, as before this change:** when the Overseer session is gone, or the dashboard that delivers
messages is down, the alarm reaches the journal and `systemctl --failed` and no person.

### 4. The scheduled Claude jobs

All three go: the pacer and the six-hourly check are § 2, and the renewal existed to keep them alive. Its
worktree-sweep fallback is for a box without `worktree-sweep.timer`, which this one has armed; `timer:` says if it stops.

## The simpler options passed over

- **Only gate the sweep, and make the Overseer's jobs less frequent.** Most of the saving for a fifth of
  the code. Passed over because each remaining tick still loads the Overseer's whole context to say
  nothing, which is what Greg asked to end, and a slower tick acts more slowly.
- **More alarm keys inside box-health.** One state file fewer. Passed over because its rules are for
  alarms: it says "all clear", it fails its unit while a key holds, and one clock covers every key.
- **Release waiting sessions from the script.** No model at all. Not built: which to release first is a
  judgement about value. Worth another look if those messages turn out to be a formality.

## The plan review

GPT Sol, one P0 and six P1s ([the review](261227a-plan-review-sol.md)). R1 (box-health crashing on every
run was unseen), R2 (dead sessions holding addenda and replies), R6, R7 and R8 taken as written. R3 (a
message cut at 1,500 characters lost its tail) settled by marking only what was sent, without a second file.
R4: the 24-hour hold is gone. R5 in part: two hours rather than none, so that the
Overseer and a sweep do not both start on a fresh reply.

## The code review

GPT Sol found ten, one P0 and six P1s, and fixed them ([the review](261227a-code-review-sol.md), of commit
b679f5291). Seven stand. Three were changed because each made ordinary trouble expensive. **Q1**, a message whose receipt has
expired: its fix stopped all messages until somebody edited the state file; now it is said again as a new
message, since hearing a reminder twice does no harm. **Q6**, a failed lookup: it failed the unit at once, which would wake
the Overseer for a network blip; now once it has lasted 15 minutes. **Q7**, a published question with
no file here: it refused every reply; a question published from a worktree looks like that until its file reaches
the primary, and its replies are listed anyway.

**Known and left:** the primary can be two hours behind `dev`. A note or `acted:` line that landed in
that time reads as missing, which can start one sweep, or send one message, for work already done. It
errs towards looking, and only on days with feedback.

## Stages

1. The app's documents: `feedback-questions.ts --json`, `readiness-report.ts last-runs`.
2. The feedback gate, the wrapper, the prompt.
3. The needs script, the watchdog and box-health changes.
4. Docs; dry runs against the box's real state; GPT Sol's code review.

Done when: a quiet run starts no model and sends nothing, shown on the real box; each need gives one message; an
unchanged one is not repeated; a failed lookup is said.

## Limits

`tools/fleet`, `tools/overseer`, `gjd-remote` and `infra/hetzner` are frozen for the server move, so nothing there
changes. Unit descriptions and `docs/project/hetzner-remote-server-box.md`'s table describe the timers; the doc is updated, the unit comments are not.
