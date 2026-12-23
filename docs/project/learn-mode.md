# Learn mode — say what you took from it, and find out

Up: [reading-view-overview.md](reading-view-overview.md)

**Built 2026-08-27, and named *Remember* from 2026-09-01 to 2026-10-05, *Learn* since; Recall and Quiz since 2026-10-02, Explore since 2026-10-03, and Tutorial from 2026-10-02 until 2026-10-20, when Recall took it in** — the Review → Remember rename and its reasoning are in
[260901d](../plans/260901d-rename-review-mode-to-remember-mode-everywhere.md). The reader talks — or
types — about what they remember of the article, and the model corrects briefly where their account
and the piece come apart, links the passage, and **nudges them to remember a little more** — filling
the gap when they are stuck. One voice since 2026-10-02; until then four **stances** (Balanced,
Respond, Socratic, Signposts) were picked per turn. A reader who has not read the piece is welcome
too: Recall starts them from zero and teaches it a cited piece at a time. Where the three sub-modes
are going:
[learning-vision.md](learning-vision.md).

**It has been called Learn since 2026-10-05** (Greg, report `spya-mvmpks`;
[261005l](../plans/261005l-remember-becomes-learn-and-explore-covers-critiques.md)); until then it
was Remember. **The identifiers said `remember` until 2026-10-06**
([261006a](../plans/261006a-remember-identifiers-become-learn-all-the-way-down.md)); `?mode=remember` still
opens the mode, but the old `?remember=` and `?chatfrom=remember` words do not carry over.

Greg, 2026-08-27, when it was still called Review:

> I want to add a Review mode where the user types or talks … about what they've taken from the doc,
> and then the agent responds plainly but concisely with any corrections/misunderstandings/
> refinements/gaps. The prompt for this should be delicately written, because we don't want to be
> annoying/patronising/superior, but at the same time the user is earnestly looking to deepen/correct
> their understanding.

Code: [`src/converse.ts`](../../src/converse.ts) § `LEARN_SYSTEM`, `systemFor` (the prompt and
where each piece of it lands), [`src/chat.ts`](../../src/chat.ts) (`withTurn`, `withRetry`,
`withEdit`), [`src/routes.ts`](../../src/routes.ts) § `streamChat`
(validation, the 409, `MAX_LEARN_CHARS`), [`src/web/ChatPanel.tsx`](../../src/web/ChatPanel.tsx)
(one panel, parameterised by kind),
[`src/web/modes/conversation/ConversationModes.tsx`](../../src/web/modes/conversation/ConversationModes.tsx)
§ `ConversationBand`.
Tests: [`learn-prompt.test.ts`](../../tests/learn-prompt.test.ts),
[`learn-store.test.ts`](../../tests/learn-store.test.ts),
[`learn-route.test.ts`](../../tests/learn-route.test.ts),
[`learn-panel.test.tsx`](../../tests/learn-panel.test.tsx).
Eval: [`evals/learn-recall.ts`](../../evals/learn-recall.ts) — **read this before editing
the prompt.**
The plan, the reasoning and the cross-family review:
[260827ah-review-mode.md](../plans/260827ah-review-mode.md).

```
   CHAT                                 LEARN
   ────                                 ─────

   reader ──── question ────►           reader ──── what I think ────►
                                                                       model
   reader ◄─── answer + ────── model    reader ◄─── where to look ─────
               block ids                            + block ids

   the article answers the reader       the reader answers, and finds out
                                        where they were off

   can be used to avoid reading         a reader who has not read it is
                                        taught a cited piece at a time,
                                        and sent into each passage
```

## In this doc

- [§ Why this one is not the anti-goal](#why-this-one-is-not-the-anti-goal) — why a model that talks to you is still reading-augmenting
- [§ One adaptive voice](#one-adaptive-voice) — how Recall decides what to say next
- [§ The prompt is the feature](#the-prompt-is-the-feature) — before editing Recall's prompt; evals
- [§ Tutorial, folded into Recall on 2026-10-20](#tutorial-folded-into-recall-on-2026-10-20) — what Tutorial was, and what moved where
- [§ Who sees which chip](#who-sees-which-chip) — three chips, for every owner
- [§ Explore](#explore) — Explore's remit, critiques, reader notes
- [§ A link after a quotation shows the quoted words](#a-link-after-a-quotation-shows-the-quoted-words) — the quote-then-link rendering
- [§ A Recall question links its passage, and has a Hint button](#a-recall-question-links-its-passage-and-has-a-hint-button) — passage links and hints
- [§ Recall's `learn` conversation IS a chat thread](#recalls-learn-conversation-is-a-chat-thread) — one thread per article, and why it is stored like chat
- [§ Where each piece lands in the prompt, and why it costs what it does](#where-each-piece-lands-in-the-prompt-and-why-it-costs-what-it-does) — prompt-cache layout
- [§ On screen](#on-screen) — the header, sub-mode chips, the UI
- [§ What is deliberately not here](#what-is-deliberately-not-here) — refused features
- [§ See also](#see-also)

## Why this one is not the anti-goal

[product-vision.md § Anti-goals](product-vision.md#anti-goals) names *"a chatbot with the article stuffed in the
context window"*, and [260826a-chat-mode.md § Say the awkward thing
first](../plans/260826a-chat-mode.md#say-the-awkward-thing-first) is a long apology for building one anyway.
Recall needs less of one. For a reader who has read the piece the reason is structural: they supply
the answer first, and the output is a set of paragraphs to go back to. product-vision.md's *recall* entry is
the nearest thing already written down; this is that idea with the direction reversed.

**Since 2026-10-20 that is not the whole of it.** Until then Recall was unusable without having read
the piece — there was nothing to say — and that was the guarantee. When Recall took Tutorial in
([261020m](../plans/261020m-recall-and-tutorial-become-one-recall.md)), it took in Tutorial's
exception too, which Greg made himself (*"it may be that the user says nothing. I haven't read it
yet"*, `spya-j0scgz`): a reader who has not read it is started from zero and taught it a piece at a
time. What keeps that on the right side of the anti-goal is a rule rather than a structure — every
piece taught is a short quotation or close paraphrase with its block id, and the reader is sent into
that passage rather than told the piece instead of it (*"This is guided reading, never a replacement
for it"*, in `LEARN_SYSTEM`). That is a promise the prompt makes and the eval checks
([`evals/learn-recall-turns.ts`](../../evals/learn-recall-turns.ts), whose `notRead` reader is that
case), which is weaker than the structure was, and it is the thing to watch.

## One adaptive voice

Greg, 2026-10-01, three reports in one sitting (`spya-cjquu6`, `spya-kqynj5`, `spya-c8x66d`):

> I think basically I want to get to the point where actually there's really only one recall mode,
> which is fairly brief, simple language makes use of block links and tries to keep nudging me with
> hints and questions so that I'm constantly remembering a bit more and a bit more because the act of
> recollection is what helps learning. … And you know what, if it's clear that they are struggling,
> then don't make them suffer or feel bad or fail. In that case, maybe you do just provide more. So I
> guess you're being a bit adaptive. And that's why we only need one mode.

So the four stances went, and the per-point triage Balanced did became the whole prompt. Each reply:

1. **At most one correction**, only where *what you are entitled to say* (below) allows it, quoted
   and cited. Often none, and that is normal.
2. **Then a nudge**: a cue that names *where* in the piece and *what it was about*, never what it
   said — often offering **two directions**, so a reader with nothing on one has the other (Greg:
   *"so that I've got a choice"*).
3. **Adaptive on evidence**: "I don't remember", "I'm lost", or a nudge that got nothing → the gap
   is **filled**, plainly and cited, and nobody is asked the same thing twice. A direct question or
   "just tell me" is answered first.
4. **Every substantive reply links a passage** (`spya-kqynj5`); a pure clarification may not need
   one, and an id attaches only to what the article says.
5. **Brief** — usually under 120 words before the hint, with one nudge at the end; the hint has its
   own 25-word ceiling. A long explanation becomes a pointer to the passage and a suggestion that
   Chat is the place to talk it through. (Greg also asked for a tool that starts that chat itself;
   there is none yet — [learning-vision.md](learning-vision.md).)

**Teach or cue, since 2026-10-20**, when Recall took Tutorial in: a cue names where and what, never
what it said, for a reader who has something to recall; for one who has not read it, remembers
nothing, is stuck, or got nothing from the last nudge, Recall **teaches** one small cited piece
instead and asks them to do something with it — say it back, say why the author needs it, give a
case, apply it, connect it to an earlier part — climbing when they succeed and stepping down when
they do not. Every three or four turns, and by the fourth reply at the latest, it reaches back to an
earlier point, and it adapts to who the reader is (an expert is taken to the passage their goal is
about; a newcomer gets plain words and small steps). § Tutorial, folded into Recall, below, has what
came from where.

The ranking that governed the stances survives, with the nudge in their place: **the entitlement
rules, then the reader's own words, then the nudge.** The research behind the nudges and the hint
ladder is [261002c](../research/261002c-recall-and-tutorial-pedagogy-for-remember-mode.md).

**What the stances left behind.** Old rows keep their stored `stance` (the column and its CHECK
stay; dropping them is destructive and buys nothing); nothing writes or shows one. The route still
accepts a `stance` on an ordinary Recall send, validated against the old four and then dropped, so
a tab open across the deploy does not 400 — kept indefinitely, because a tab can stay open for weeks.
[261002i](../plans/261002i-one-adaptive-recall-and-a-tutorial-sub-mode-for-remember.md).

## The prompt is the feature

Everything else here is plumbing around a page of instructions about tone, so
[`evals/learn-recall.ts`](../../evals/learn-recall.ts) came **first** and runs again after every
prompt change: thirteen readers against a real article, read by a person (eight readers × four
stances until 2026-10-02, when it was `remember-stances.ts`). Each is a way the prompt has
misbehaved rather than a spread of inputs. The original eight cover a reader who is right, one whose
reading the piece genuinely permits, one who understood it and disagrees, mangled dictation, being
lost, an incomplete account, a genuinely open question and *"just tell me"* after a nudge. The five
added for one voice cover a weak account, remembering almost nothing, a failed nudge, unclear
references and an expert account that needs a harder cue rather than praise.

The three faults that draft had are worth knowing before editing the prompt, because all three are
the obvious thing to write. They are recorded in full on `LEARN_SYSTEM` in
[`src/converse.ts`](../../src/converse.ts); in short:

1. **It treated the model's reading as ground truth.** Socratic makes that worse than Respond does —
   a leading question smuggles in a premise the reader cannot argue with. Hence the long
   *what you are and are not entitled to say* section, which is the one to leave alone.
2. **Balanced asked the model to infer a mental state** from one compressed spoken paragraph.
3. **It forbade grading and then listed the ingredients of a grade.**

A second review, of the built code and the eval's real output, found three more — all of them things
the prompt *said* correctly and the model did not do:

4. **A correction can be built out of the model's own inference.** The sharpest case: the article
   lists analogue and neuromorphic computing as things that "might yet be" up to the job, a reader
   said exactly that, and the model reasoned from a *different* argument to tell them they were
   wrong — contradicting the sentence it had just quoted. So the quoted sentence now has to
   contradict them **by itself**; anything reached by reasoning is offered as the model's own view
   or not at all.
5. **"Their words beat the stance" was contradicted** by Socratic's *"ask, do not tell"* and
   Signposts' *"and nothing else"*, both of which read as absolutes — and the model was visibly
   half-obeying both. The ranking survives in the one voice: **the entitlement rules, then the
   reader's own words, then the nudge.**
6. **Confirming and grading were not distinguished.** "Yes, that's his move" points at a claim;
   "that reading holds up well" is a verdict on the reader wearing a friendly face. The first is
   wanted, the second is the sentence to delete.

**The world is not the article** (2026-10-18). When the model knows the piece is wrong on the
point at hand, Recall now says so in one labelled sentence before the nudge (Tutorial did too,
before the task, until it was folded into Recall). That never counts against the reader's reading, which the entitlement section still judges
against the article alone. They may search to check a doubt they already have, but never to hunt
for an objection. Greg's `spya-h5mteu`;
[prompting-guide.md § The wider world](prompting-guide.md#the-wider-world-labelled-widerworld).

### What the one-voice runs showed (2026-10-02)

Three runs, Sonnet 5, 13 replies each: `evals/results/remember-recall.261002i-run-1.md`,
`…-run-2.md`, and `remember-recall.md`. The first draft pasted article sentences into its own prose unmarked and uncited (two replies
with no id at all), opened with verdicts ("that tracks", "exactly right") and twice asked two
questions in one reply. The second draft — quotation marks with the id straight after, those openers
banned, one nudge at the end, a word target — cited in every reply and kept all thirteen under 160
words; `lost`, `dontRemember` and `nudgeFailed` were told before anything was asked. It was not yet
the requested voice: six replies ran past the 120-word target, `correct` and `defensible` still opened
with verdicts on the reader, `unclear` was corrected after the model guessed what two vague phrases
referred to, `disagreement` asked two separate questions, and `nudgeFailed` asked for the implication
of the answer it had just supplied. The prompt now names vague references as clarification cases,
forbids a verdict as the opener, tells a failed nudge to move elsewhere, sets 120 as a ceiling and
permits exactly one interrogative sentence.

The third run, after those: every reply cited, ten of thirteen under 120 words (`lost` ran to 173,
explaining the section it had been lost in, which is what it should do), and the stuck readers told
before anything was asked. "That tracks" survived its ban as an opener in two replies, and `unclear`
was still corrected from the quoted sentence rather than asked — both mild. One real fault: `expert`
told the reader the free energy principle "doesn't actually appear anywhere in the piece", when it is
in a footnote the model is not shown. So the entitlement rules now forbid telling a reader the
article does not mention something. (Most of the eval's "actually" hits are inside quotations of the
article, and are not the model's.)

### What the first run showed

`evals/results/remember-stances.md`, 2026-08-27, Sonnet 5, 28 answers. The cases that were meant to be
hard came out right: the reader who disagreed was engaged with as an interlocutor rather than
corrected; the defensible reading was confirmed and then made more precise; the garbled dictation was
read straight through to its meaning with the mangled words never mentioned; and Balanced **told**
the reader who said they were lost rather than questioning them.

One real gap, and it is fixed: seven of the twenty-eight answers quoted the article and bracketed no
block id — the app's central contract, missed in exactly the place it matters most. One line
(*"every quotation carries the id of the block it came from"*) took that to two.

**The second review read the same transcript and found what the counters could not**, which is the
argument for a person reading it: the invented correction in the `defensible` case, the summative
openers, and a Socratic reply still asking a question of somebody who had said they were lost. The
prompt was revised against all three and re-run: the `defensible` reply now reports where the essay's
*weight* falls rather than asserting the reader is wrong, `lost` is explained in plain words before
anything is asked, and a new `justTellMe` case — a second turn saying only that, into a Socratic
conversation — is answered plainly by all four stances.

It also found two faults in the **eval itself**. It discarded `truncated`, so a reply that hit
`max_tokens` mid-word was reported as an ordinary answer and would have been scored for an ending the
model never wrote; that is now surfaced loudly. And the `ambiguous` case was not ambiguous — the
article settles it in the word "necessary" — so it tested the wrong thing and has been replaced.

The banned-phrase counter in the eval is deliberately over-broad and is **a prompt to look, not a
verdict**: the latest run's six hits are all the word *actually* in a quotation or a claim about the
article rather than a verdict on the reader. A green count with a patronising answer under it is the failure
[silent-success.md](../reusable/silent-success.md) is about, so the report prints every answer in
full and the pass condition is a person reading them.

## Tutorial, folded into Recall on 2026-10-20

Greg, report `spya-gtzeqm`:

> Can we collapse Recall and Tutorial to get the best of both worlds (and reduce the number of
> sub-modes)?
>
> — Greg, 2026-10-19

So Learn's chips went from Recall · Tutorial · Explore · Quiz to **Recall · Explore · Quiz**, and
Recall does what both did ([261020m](../plans/261020m-recall-and-tutorial-become-one-recall.md),
with GPT Sol's plan review). Recall kept its name because it is the default chip, the one with the
data, the Hint button and Live, and because the principle Greg keeps returning to is recall; the
one thing Tutorial's name said better — that a reader who has not read it is welcome — moved into
Recall's chip card and its empty-state invitation. What moved where:

- **The prompt.** `TUTORIAL_SYSTEM` is gone. What it had that Recall lacked is in `LEARN_SYSTEM`
  ([`src/converse.ts`](../../src/converse.ts)): HOW TO START (the not-read reader started from zero,
  a goal taken as a goal), the small cited piece and a task about it when there is nothing to recall
  (§ One adaptive voice, *Teach or cue*), the task ladder with own-view questions rationed, COME BACK
  TO EARLIER POINTS, ADAPT TO WHO THEY ARE, and the pointer to Explore. Tutorial's recency line in
  the final message became Recall's (`lengthLine`), and Tutorial's opening offer became Recall's
  (`readItFor`): *"It's fine if you haven't read it yet, or haven't finished."* The conflicts between
  the two (teach or cue, one length, which questions carry a hint) are settled in the plan.
- **The screen.** Tutorial's chip and card went; Recall's card and its empty state
  (`LearnInvitation` in [`src/web/ChatPanel.tsx`](../../src/web/ChatPanel.tsx)) say that it is fine
  not to have read it, and that Recall will take the reader through it a piece at a time.
- **Stored conversations.**
  [`drizzle/20261020063618_fold_tutorial_into_recall.sql`](../../drizzle/20261020063618_fold_tutorial_into_recall.sql)
  appended each article's Tutorial messages to its Recall thread (after Recall's last turn, in their
  own order; the Recall thread's id, Live sessions and comments kept or repointed; its gist cleared),
  renamed every other Tutorial thread to `learn`, and dropped `chat_threads_one_tutorial` and the
  kind from the CHECK. Nothing a reader wrote was deleted. A `chat.json` holding both is folded the
  same way on read (`foldRetiredTutorial` in [`src/chat.ts`](../../src/chat.ts)).
- **Old words.** `?learn=tutorial` opens Recall (`liftLegacyLearnTutorial` in
  [`src/web/router.ts`](../../src/web/router.ts), for a remembered last view too); a request with
  `kind: "tutorial"` from a tab open across the deploy is a Recall turn (`requestKind` in
  [`src/routes.ts`](../../src/routes.ts)); a cached thread list that still says `tutorial` is read
  as Recall ([`src/web/chat/retired-kinds.ts`](../../src/web/chat/retired-kinds.ts)); typing
  *tutorial* in the command bar finds Recall. A stored chat answer's `submode:learn:tutorial` chip
  is not aliased: the live door's check is a defence, and production had none.
- **The eval.** `evals/learn-tutorial.ts` became
  [`evals/learn-recall-turns.ts`](../../evals/learn-recall-turns.ts), Recall's multi-turn half, run
  against kind `learn`, counting hints (a hint after a say-it-back is a defect);
  [`evals/learn-recall.ts`](../../evals/learn-recall.ts) stays the single-turn half. Both were run
  on the old prompts and three drafts of the new one:
  [261020c](../investigations/261020c-merged-recall-prompt-against-recall-and-tutorial-evals.md).
  The draft that taught everybody a say-it-back is why that task is now kept for a reader who has
  not read the piece: for one who has, it gives up the act of recall.

### What Tutorial was (2026-10-02 to 2026-10-20)

**Built 2026-10-02**, from Greg's report `spya-j0scgz`:

> I guess what I want to do is alternate like you providing a brief summary and then asking me to
> say it back in my own words. … maybe it's more of a tutorial. Let's call it tutorial. … your
> responses should be fairly brief because we want this to be a quick back and forth. … Take into
> account anything from the user profile or the why are you reading this information. … lots of
> small increments is probably better than big, slow increments.

It had its own chip, between Recall and Explore (`?learn=tutorial`). **Each visible chip has its
own card** since 2026-10-04 (`LEARN_VIEW_HOW` in
[`src/web/QuizPanel.tsx`](../../src/web/QuizPanel.tsx)), and the band's (i) is two short sentences
and a list of the visible parts rather than one paragraph, because a chip's card never opens under a finger
([261004f](../plans/261004f-remember-header-profile-icon-only-and-a-card-on-each-sub-mode-chip.md)). Where Recall is closest to
testing — the reader brings what they have — Tutorial is closest to teaching: each turn is a brief
reaction, **one** small cited piece of the article, and **one** task (say it back, explain why, give
an example, apply it, push back), climbing as the reader succeeds and stepping down when they do
not. Every few turns it reaches back to an earlier point. A reader who has not read the piece is
started from zero with a question they can answer without it; an expert with a narrow reason for
reading is taken straight to it. The research is
[261002c](../research/261002c-recall-and-tutorial-pedagogy-for-remember-mode.md); the prompt is
`TUTORIAL_SYSTEM` in [`src/converse.ts`](../../src/converse.ts), sharing Recall's spoken-input and
citing sections by interpolation.

**Why a reader who has not read it was allowed.** § Why this one is not the anti-goal rested on
Learn being unusable without reading, and Tutorial was not. Greg decided the case himself —
*"it may be that the user says nothing. I haven't read it yet"* — so Tutorial was built as **guided
reading**: every piece it teaches is a short quotation or close paraphrase with its block id,
sent back into the article, never a summary standing in for it.

**The machinery was Recall's.** A fourth `ThreadKind`, `tutorial`, one per article
(`chat_threads_one_tutorial`, beside Learn's index; `SINGLE_THREAD_KINDS` in
[`src/types.ts`](../../src/types.ts) is the one list `targetOf` and `ConversationBand` read). Same
band, same panel, same tall dictation box, Start over, Learn's long length cap, chat's job and
model. **No Live yet**: Greg named voice as the ideal home and also said Live *"doesn't work very
well at the moment"*, so the band passes no Live controls and `SpokenKind` stays `chat | learn`.
The empty state asks the opening question, so the reader speaks first and the model never writes an
unprompted turn.

**Eval**: `evals/learn-tutorial.ts`, now [`evals/learn-recall-turns.ts`](../../evals/learn-recall-turns.ts) — three scripted readers
(has not read it, remembers some, an expert with a profile and a narrow goal), five turns each,
read in full. Five runs (`evals/results/remember-tutorial.261002i-run-1.md` … `-run-4.md`, then
`remember-tutorial.md`). The substance was right from the first: the reader who had not read it was
started from zero and asked a prediction, a stuck reader got a simpler explanation with a concrete
example, the expert was taken straight to the argument they named and asked where it was weak.
What needed work was length and links — 8 of 15 turns over 120 words at first, one expert turn of
208, and the opening turn of every reader citing nothing. A 100-word target with a 140 ceiling,
"harder questions, not longer turns" for experts, a reach-back by the fourth reply, and a one-line
reminder in the final user message (the recency lever chat's length line uses) brought run 4 to all
fifteen under 140 words and thirteen of fifteen cited. A browser pass then caught the not-read
reader's opening paraphrase with no link, so the start rule now names the opening claim's block id
and the reminder covers paraphrase too: run 5 had every opening turn linked, fourteen of fifteen
cited, and none over 112 words. Still imperfect: "that's exactly" survives as an opener twice, and
one opening turn asked a two-part question.

### It was about the author first (2026-10-03)

Greg, `spya-mtsf0y`, after a session on a paper he had read well:

> I would like to make just a tiny nudge towards tutorial mode focusing more on retention of the
> article rather than helping me explore my own thoughts. … that's not to say that tutorial mode
> shouldn't push me to think at all. It's great that it does, but just a bit less, or at least a bit
> more of a focus on retention. To say understanding the author's, what the author is trying to say,
> and internalizing it.

His thread showed why: the prompt said "when they answer well, move up", the top of its ladder was
*Doubt*, and a rich first account took it there at once — three turns running asked what *he*
thought. So "moving up" now means a harder question **about the article** (what a step needs, how
two parts fit, what the author would say to a case), and a task that asks for the reader's own view
is rationed: never in the first two tasks, never two running, about one turn in four. When the
reader sets off on a line of their own, the tutor answers briefly, points to Explore, and comes back
to the piece. Until 2026-10-11 it pointed to Chat (plan 261005l, PR-8), because Explore was behind
the experimental switch and most readers had no such chip; when Explore came out, the sentence
named it ([261011p](../plans/261011p-learn-explore-out-of-the-experimental-switch.md)). The
opening prediction for a reader who has not read it is not one of the rationed tasks.

Measured before and after on two articles with a blind judge: own-view tasks fell from 19 of 60
turns to 6 of 60, none in a first two turns —
[261003c](../investigations/261003c-tutorial-prompt-leans-to-retention.md). The eval's readers are
now per article (`--readers=noema|entropy`), each run prints a hash of its prompt, and `--out` keeps
one arm from overwriting another. The pointer (then to Chat) was not reliable, and one run still asked
for the reader's view two turns running.

**The invitation offers; it does not ask the reader to say so** (`spya-hw8mhz`): *"It's fine if you
haven't read it yet, or haven't finished."* A first message with nothing of the piece in it and no
request is started from zero without comment; a short one that names a goal is taken to the goal.

**What the reader thinks has its own sub-mode since the same day**: § Explore, below, which
starts from the reader's comments, highlights and conversations.

## Who sees which chip

Every owner sees all three chips, switch on or off. Learn came out of the experimental switch on
2026-10-05 with Recall, Tutorial and Quiz, Explore followed on 2026-10-11 (Greg, `spya-jm0nfg`:
*"because it's useful"*), and Tutorial went into Recall on 2026-10-20. The history is in
[experimental-features.md](experimental-features.md#what-is-behind-it-today).

<a id="explore-the-fourth-sub-mode"></a>

## Explore

**Built 2026-10-03**, stage 2 of
[261003l](../plans/261003l-reader-notes-chat-tool-and-explore-sub-mode-of-remember.md). Greg asked
for it in report `spya-mtsf0y`, straight after asking Tutorial to lean towards the author:

> why don't we create a new exploration submode alongside tutorial submode that is more for, like,
> what do I think? Now, it may be that I can just get that from the chat, but ideally the exploration
> submode would have access to my comments, my highlights, my chat threads, and so it would know what
> discussions I've had so far and try and push me to think further about the things that are
> interesting to me.
>
> — Greg, 2026-10-03

And before it was built he said what "push" should not mean:

> With regard to Explore sub-mode, I'm not sure that "pushier" is quite the right way to frame it.
> It's more that it's about helping me to think, explore & spark new ideas of my own and deepen my
> intuitions and apply to interesting cases of my own (if relevant, e.g. based on "Why you're reading
> this"), and a bit less about remembering specifically what's in the article. So it may also be that
> Explore submode also makes more web searches, to situate the article in terms of the wider world.
>
> — Greg, 2026-10-03

The chips read **Recall · Explore · Quiz** (`?learn=explore`; Tutorial sat between Recall and
Explore until 2026-10-20). Recall is about what the author says; Explore is about what the reader
thinks. It is where Recall's rationed own-view questions go — Tutorial's, before Recall took it in
(§ It was about the author first).

**Widened on 2026-10-05 to what may be wrong with the piece.** Greg, report `spya-mvmpks`:

> Let's slightly expand the remit of explore submode in remember mode to help us think about
> potential critiques of the piece. … explore mode also is about—it's not just about sort of
> exploring ideas; it's also about exploring potential problems and criticisms and concerns and
> everything else like that. So it's really just about kind of deepening your thinking around the
> piece, whereas tutorial submode is more about understanding and internalizing what the piece says
> and making sure you've got a firm grasp of the author's intent.
>
> — Greg, 2026-10-05

So a fifth move, a possible problem with the piece, and a section of the prompt, TESTING THE PIECE,
whose rules are there to keep the move fair
([261005l](../plans/261005l-remember-becomes-learn-and-explore-covers-critiques.md)):

- **The reader's own doubt first**, named as theirs, and sharpened.
- **Fair before it objects.** Before raising a problem, it searches the article for the author's
  strongest answer. The piece's claim or qualification gets its own sentence and block id; the
  objection follows as the model's marked, uncited view, and is dropped if nothing is left of it.
- **An absence is said of a passage or an argument, never of the whole piece.** The text the model
  is given may lack footnotes and captions (Recall's prompt has the same rule).
- **It says whose view it is**: the model's own, marked as such, or somebody's found by searching
  and linked.
- **Possible, not settled**: stated plainly, with what would settle it; no verdict on the piece as
  a whole.
- **One at a time**; at most three when the reader asks for several, in prose, never bullets.
- **Asked, it answers** with a problem, not a question back. Unasked, it is one move among five.

It is not Reception. Reception is a stored survey of what the web says about the piece; this is one turn
of a conversation, about the argument or the reader's own doubt. Tutorial was unchanged by it.

There are three chips for every owner (four until 2026-10-20), and in a narrow band head the group
tightens its side padding (`quiz.css`, an `@container learn-head` query around
`.learn-submode:has(> …:nth-child(3))`) so the chips and the start-over bin fit the 288px band on
an iPad. Anywhere wider, they take the part-switcher's own padding. Whether three would fit at full
padding was estimated, not measured; `quiz.css` says so.

**What a turn does.** One move, in under about 150 words, with one question at most and last:

```
   a question that opens their idea up     what follows, what it rests on, where it stops
   a case to try it on                     their own, when "Why you're reading this" gives one
   a connection they have not made         two of their marks, a note and a passage, another saved piece
   a possible problem with the piece       one, grounded in a cited claim, fair, and offered as a view (since 2026-10-05)
   the wider world                         who disagrees, what came after: searched for, and linked
```

The prompt is `EXPLORE_SYSTEM` in [`src/converse.ts`](../../src/converse.ts). Its rules, each from
the two quotations above or from [learning-vision.md](learning-vision.md):

- **Start from what is theirs, and name it**, so the reader can see it was read. One thing, never a
  tour of their notes. A highlight shows that they marked a passage, not what they thought of it.
- **Their own cases come from what they said**: the profile's reason for reading, their notes, this
  conversation. It never invents a case, a job or a note for them; asked to apply the piece to work
  it has not been told about, it asks.
- **It searches the web readily** to place the piece, and links what it used. The reader's own words
  never go into a search or a web address.
- **Four origins, kept apart**: the article's (a block id), the web's (a link), the reader's ("your
  note says…", "in your Recall conversation…") and its own view. The first two and the last are
  Chat's WHERE EACH CLAIM CAME FROM section, interpolated; the reader is the origin Explore adds.
- **No verdicts and no praise**, the family rule. Taking the idea up is the compliment.
- **A reader with nothing marked** is started from their message and their profile, and nothing is
  said about the absence.

It shares Recall's spoken-input section and the two citing parts that are not about correcting the
reader (`CITING_IDS`, `QUOTATION_IDS`), so a quotation still carries its block id; a turn does not
have to quote at all.

### The notes go with every turn

Explore is sent **the reader's notes digest in the final user message of every turn**: their
comments, highlights and bookmarks on this article and a list of their other conversations about
it, through the same bounded formatter the `reader_notes` tool uses
([chat-tools.md § The reader's notes](chat-tools.md#the-readers-notes-the-one-tool-not-every-conversation-gets)).
So the opening turn starts from what the reader marked without spending a tool round on it.

**Every turn, not only the first** (GPT Sol's plan review, PR-1). The plan first sent it once. Only
the reader's question is stored and history is rebuilt from the stored rows, so a digest sent with
the opening turn is gone by the second; a retry or an edit of the opening question would never have
had it; and after twenty turns the opening message is trimmed anyway. `exploreNotes` in
[`src/routes.ts`](../../src/routes.ts) builds it on send, retry and edit alike, from the **stored**
thread's kind and id, never the request's.

- **Below the cache breakpoint**, beside the profile (`notesSection`), so the article message is the
  same bytes with and without it, and a highlight made mid-conversation moves nothing above the line.
- **Bounded**: at most `READER_NOTES_CHARS` (8,000) characters, which is what "every turn" costs at
  the most.
- **Explore only, held in two places.** The route builds none for any other kind, and
  `buildConverseMessages` refuses to carry one for any other kind.
- **A failed load costs the digest, not the turn.** The answer still comes, and the log has counts
  only: never a note, a quote or a title.
- **The tool is offered too** (`toolsFor("explore")`), for one earlier conversation in full.
- **Not stored.** It is derived on each turn; the messages it rides with carry their own times.

Tests: [`explore-kind.test.ts`](../../tests/explore-kind.test.ts) (the prompt, where the digest
lands, the byte-identical prefix) and
[`explore-digest-route.test.ts`](../../tests/explore-digest-route.test.ts) (the request that goes
out on an opening send, a retry, an edit, a second turn and a trimmed history; none for Chat,
Recall or Candidates).

### How it opens, and what it does not have

The reader speaks first, as in Recall. The empty state says in two lines what Explore is for and
offers four starters as buttons, each sent as the reader's first message word for word: *Start
from what I've marked and discussed*, *Help me apply this to my own work*, *Where does this sit in
the wider world?*, and since 2026-10-05 *Where might this piece be wrong, or missing something?*
Recall's invitation refuses buttons because a Recall starter would be the reader's
account written by us; these are requests, and put no view in the reader's mouth.

**The machinery is Recall's**, as Tutorial's was: a fifth `ThreadKind`, `explore`, one per article
(`chat_threads_one_explore`), the same band, panel, tall dictation box, Start over and long length
cap, chat's job and model. **No Live**, as Tutorial had none: which kinds offer it is `OFFERS_LIVE` in
[`ConversationModes.tsx`](../../src/web/modes/conversation/ConversationModes.tsx), said for every
kind, where it was a `kind === "tutorial"` check that would have given Explore a button and a 400.
A spoken turn would also carry no digest. **No command buttons**, as Recall.

**The eval** (2026-10-03):
[`evals/learn-explore.ts`](../../evals/learn-explore.ts), written up in
[261003e](../investigations/261003e-explore-sub-mode-against-chat-with-the-notes-tool.md). Two
articles, three scripted readers each with fixture notes put through the production digest, five
turns, Explore against Chat with the tool (a comparison of two products, not of two prompts), a
blind judge, and nine numbers set before the run. After two prompt revisions Explore meets seven:
the first reply names something the reader marked for every reader with notes (4 of 4), it
searches when asked what others say (6 of 6) and links what it reports, the profile's reason is
applied (10 of 10 replies), a reader with nothing marked is never told so, and the median reply is
138 words. **It does not meet two.** One quoted heading had its id only in the next sentence, where the
rule is the same sentence. And the judge called 93% of Explore's replies "about the
reader's thinking" and 87% of Chat's, 7 points apart where the bar was 25: asked to be a thinking
partner, Chat is one. The difference a reader would see is the shape of a turn: half the length
(138 words against 288), nearly always one question handed back (29 of 30 replies), usually one note named and not a tour
of all five.
Still wrong, found by reading: the article's words sometimes run into a sentence unmarked and
uncited, and "actually", which the prompt bans, is in a third of replies. One sample of each
arm's final state, one judge of the same family, and fixture notes that are not a real reader's.

## A link after a quotation shows the quoted words

In every answer drawn by `Cited` — Chat, Recall, Explore — a block link whose sentence quotes the
article paints **those words** when pressed, not the whole paragraph. Greg, `spya-hzpf9b`: *"so
that the user can see the quote in situ."* His links were all to the right blocks; the blocks were
200 to 250 words long.

`quotesBefore` in [`src/web/citations.ts`](../../src/web/citations.ts) gives a chip every
double-quoted run in its own sentence; the click carries them to `flashBlock`
([`src/web/flash.ts`](../../src/web/flash.ts)), which finds each in the block's text and paints it
with the CSS Custom Highlight API for 2.4 seconds. Three rules:

- **Only words that are in the block are painted**, so a quotation attached to the wrong link can
  never mark the wrong words. Nothing found, or a browser without the API, washes the paragraph as
  before.
- **Footnote markers are stepped over by node**, never by a digit pattern: the page reads *Self² as
  a process* where the model quotes *Self as a process*, and `CO2` must stay `CO2`.
- **The scroll is unchanged**: the block is centred, and only the paint narrows.

Known limits: a quotation with emphasis inside it is split across Markdown nodes and falls back to
the paragraph wash; a quotation that cannot be matched gets that fallback too. Tests:
[`quote-flash.test.tsx`](../../tests/quote-flash.test.tsx).

## A Recall question links its passage, and has a Hint button

Greg, `spya-fryxrf`, 2026-10-04, on questions like "Do you remember what comes next?":

> I feel a kind of momentary anxiety. I wonder if it could include a block link. … And I guess the
> other thing that might help would be a little hint. So after a question, it could have a little
> hint button, which if clicked would expand to reveal something that will make it much easier for
> me to kind of perhaps fill in the gaps.

**What a reader sees.** The nudge question that ends most Recall replies carries the block link of
the passage that answers it, so they can go and look instead of remembering. Under a new answer is a
closed **Hint** button. Pressed, it opens one line that makes the answer much easier to reach without
being the answer. A pure clarification has neither link nor hint. Recall only: Explore and Chat have
no hint. Since Recall took Tutorial in (2026-10-20), four kinds of Recall question carry **no
hint**: the not-read reader's opening question, a question asking the reader's own view, a
say-it-back whose answer is the piece just taught, and an application to a case the article does
not discuss — `splitHint` fails open, so a reply without one is drawn as written.

**The model writes the hint in the same reply**, so the button opens at once and costs no second
call. The contract is one shape, and `LEARN_SYSTEM` asks for exactly it:

```
…Do you remember what he used the rainstorm to show [spya-k3m9qt]?

Hint: He sets it beside a real storm, which gets things wet [spya-k3m9qt].
```

The stored text is what the model wrote, hint and all. `splitHint` in
[`src/recall-hint.ts`](../../src/recall-hint.ts) is the one place that says which part is the hint,
shared by the server, the browser and the eval. It splits only when the **last** paragraph begins
exactly `Hint:` after a blank line, the hint is not empty, and the body before it **ends with a
question**.

**Every other shape fails open.** `**Hint:**`, `Hint -`, a hint in the middle, or a `Hint:` after a
reply that asks nothing are all drawn as written. A hint shown too early is a small loss; a
paragraph the reader can never see is not, so nothing the model wrote is ever hidden for good. The
split does not check that the question has a block id: hiding the hint only when the link is there
would punish the reader for the model's slip. The eval counts both.

**The press is recorded**, in `chat_messages.hint_opened_at`, once
(`POST /api/chat/:slug/:threadId/hint-opened`, `hintOpened` in `src/routes.ts`). It does two things
today: a hint the reader opened is still open after a reload, and `answerAsSeen` reads it (below).
The model is not told; whether Recall should ask differently after an opened hint is an open
question in the plan.

- **A retry reuses the answer's row**, so three things keep an old press off a new answer. The
  store nulls the column on retry. The request carries the hint's own text and the store stamps
  only if the stored answer, split, has that same hint, checked in the same transaction. And the
  panel keys its open state to the attempt.
- **What that fence guarantees, exactly:** a stamp lands only on an answer whose hint is word for
  word the one the reader pressed. It is a fence on the hint's text, not on the attempt. A press
  still on its way when a retry lands is refused while the row is empty or its new hint says
  anything else. If the retry writes the identical hint, the late press is accepted and the
  replacement shows open: the reader is shown words they had already opened, so nothing unseen is
  revealed, but the time recorded is of a press made on the earlier attempt. Telling the two apart
  needs an attempt generation carried through the stream and the request, which was judged not
  worth its protocol for this case (F16 in the
  [code review](../plans/261004h-recall-hint-code-review-sol.md)).
- **In the browser** the hint opens from the panel's own state whatever the write does. The write
  is a checked operation in the chat controller (`HintOperation` in
  [`src/web/chat/model.ts`](../../src/web/chat/model.ts)): on success the server's time is patched
  into the message, so leaving the conversation and coming back keeps it open; on failure nothing
  is written and nothing claims it was, and the next press that opens the hint asks again. Until a
  write succeeds, a hint opened here is closed again after leaving and coming back.
- **Copy** copies what is on screen: the body, and the hint only while it is open.
- **While an answer is arriving** the hint is hidden as soon as the complete `Hint:` marker and
  some hint text have arrived, and there is no button; the button appears, closed, when the answer
  has settled. The hint is the last paragraph, so that is about a second after it could first have
  been pressed. In
  exchange every press is on the final hint and is sent the moment it happens: the panel never
  holds a press waiting for the answer to land, where leaving the conversation would lose it (F12
  and F17 in the code review). A flash through the bare `Hint:` marker before the first hint word
  arrives is accepted.

**Who reads an answer's text.** Storage, export and Recall's own later turns get the raw text: the
model sees what it wrote, and its prompt says never to assume the hint was opened. Two readers were
not there and must not be told the reader was given a clue they never looked at, so they call
`answerAsSeen(message, kind)`, the body plus the hint only if it was opened: Live's seed
(`liveSeedItems` in `src/live.ts`, for both voice engines) and the `reader_notes` transcript
(`src/reader-notes.ts`).

Tests: [`recall-hint.test.ts`](../../tests/recall-hint.test.ts) (the split),
[`recall-hint-panel.test.tsx`](../../tests/recall-hint-panel.test.tsx),
[`recall-hint-reduce.test.ts`](../../tests/recall-hint-reduce.test.ts),
[`chat-hint-opened-route.test.ts`](../../tests/chat-hint-opened-route.test.ts) and the
`hint_opened_at` cases in [`event-times.test.ts`](../../tests/event-times.test.ts). The plan, with
the options passed over and what is deferred (Tutorial hints; telling the model about the press):
[261004h](../plans/261004h-recall-questions-link-the-passage-and-carry-a-hint-button.md).

## Recall's `learn` conversation IS a chat thread

Greg's own reading — *"this is effectively a Chat"* — taken literally, which is where nearly all of
the reuse comes from. Same table, same store, same streaming route, same citation contract, same
tools, same stop / retry / edit / recovery. Untouched: `converse`'s loop, the tool loop,
`openRouterStream`, the frame protocol, `useChat`'s optimistic rows and stream recovery,
`citations.ts`, `Turn`, `Answer`, `ToolStrip`, the sweep, `inTurnOrder`.

**But on screen it is its own thing, and there is one per article** — Greg, 2026-10-01, report
`spya-peszam`:

> The Remember mode should be its own single, special conversation thread (not visible from Chat,
> nor should other Chat threads be visible in Remember mode). It's a special kind of conversation
> thread just for helping the user to remember from the article, with its own special UI (e.g. for
> more Socratic responses, etc).

(He reversed *"not visible from Chat"* on 2026-10-04, in report `spya-hyfqkq`: Chat lists these
conversations since 2026-10-05. The rest stands. § On screen, below.)

He chose, of two designs, to keep the shared machinery and separate only the screen; rebuilding
Remember on its own storage was the option passed over. So the reuse above stands, and three things
make it one thread:

- **The database says so**: a partial unique index, `chat_threads_one_learn`, on `article_id`
  where `kind = 'learn'`. An article has one owner, so this is one per article per reader.
- **A second one cannot be started by accident.** The client mints thread ids, so a stale tab can
  ask to begin a new Recall thread. `withTurn` appends that typed turn to the existing one instead,
  and the `begin` frame names it; `withSpokenTurn` treats it as the existing one too, so the live
  tail guard refuses it rather than appending under turns it never saw.
- **Older articles' `remember` threads were folded into one** by the migration that added the index:
  messages moved whole, conversation by conversation, into the earliest thread.

[261001m](../plans/261001m-remember-is-its-own-single-thread.md) has the reasoning and the review.

Two fields were added, and both are the kind that goes wrong quietly.

### `kind` belongs to the thread

`ChatThread.kind` is **required**, not optional — an optional field means a `?? "chat"` at every read
site and one of them would eventually be missed, which is a Recall turn answered with chat's prompt
and nothing on screen disagreeing. A fixture file that predates the field is normalised to `"chat"` on
load (`normaliseKind` in [`src/chat.ts`](../../src/chat.ts)). A row from Postgres is not: its column
cannot be absent, and since 2026-10-06 a kind the code does not know is refused rather than read as
a chat (`storedThreadKind` in [`src/types.ts`](../../src/types.ts)). Making it required is what turned this from a
question of discipline into four compiler errors.

- **The prompt is chosen from `begun.thread.kind`**, never from the request body. Those agree only
  when the request was right, and it comes from a tab that may be several navigations out of date.
- **Written on insert only** — absent from `upsertThread`'s `onConflictDoUpdate.set`, beside
  `created_at` and the anchor columns.
- **A contradicting kind is refused**, in two places: the route answers 409 with a sentence a person
  can act on, and `withTurn` refuses it again inside the Postgres transaction, because the route
  reads under `inTurnOrder` and that is only per-process.
- **Retry and edit send no kind at all** — their thread already has one, and the route 400s one that
  arrives. That refusal happens *before* `settleThread`, because a request rejected after it has
  already aborted the answer another tab's reader was watching.
- **A `learn` thread cannot be anchored.** No gesture starts one from a selection, so an anchor
  with `kind: "learn"` is a 400. That is worth more than tidiness: it means every mark in the prose
  belongs to a chat, which is what lets the floating `ChatDialog` go on being chat's.
- **A stance on a chat is refused**, because the check constraint can only say "assistant rows
  only" and the invariant is "Learn threads only". An invariant the database cannot express is one
  the route has to.
- **The length cap resolves the thread's kind too.** Reading only the request's was a bug: an edit
  sends no kind, so every edit was measured against chat's 4,000 and a 4,001-character Recall
  message could be created and then never rewritten.

### The stance belonged to the turn, and is legacy now

Until 2026-10-02 `ChatMessage.stance` was written on the **pending** assistant row and carried by
name across a retry and an edit (from the answer being replaced). Nothing writes it now and nothing
carries it; a retry or an edit of an old answer is answered in the one voice. The help flag, which
lives on the **question** row, is a different rule and still crosses both
(`tests/learn-store.test.ts`).

## Where each piece lands in the prompt, and why it costs what it does

```
   ┌────────────────────────────────────────────────────────┐
   │  system:  SYSTEM, LEARN_SYSTEM, EXPLORE_SYSTEM,        │  ← the KIND
   │           CANDIDATES_SYSTEM or GUIDE_SYSTEM            │
   ├────────────────────────────────────────────────────────┤
   │  user:    the whole article, with block ids            │
   │           ▒▒▒▒▒ cache_control: ephemeral ▒▒▒▒▒         │  ← THE BREAKPOINT
   ├────────────────────────────────────────────────────────┤
   │  assistant: "I've read it. Tell me what you took…"     │
   │  … the last 20 turns …                                 │
   │  user:    position · profile · anchor                  │
   │           the reader's notes (Explore only)            │
   │           what the reader said                         │
   └────────────────────────────────────────────────────────┘
```

Everything above the breakpoint must stay byte-identical for the life of a conversation or the whole
article is written to the cache again every turn — the bug in
[260826h-chat-cache-automatic-breakpoint.md](../postmortems/260826h-chat-cache-automatic-breakpoint.md). So:

- **anything per-turn** goes below it. The stance did, until it went: switching it mid-conversation
  was the expected use, and in the system prompt that gesture would have cost a cold write of the
  article every time.
- the **kind** goes above it, because one prompt carrying both sets of rules would ask the model to
  hold two contradictory sets of instructions about tone. One more prompt is one more prefix, paid
  on entering the mode rather than per turn.
- the **canned assistant line** differs by kind and is free, because it sits below the breakpoint.
  "What would you like to know?" is the wrong sentence to put in the mouth of a conversation where
  the reader is the one about to talk.

"Two prefixes, paid once" is the normal path rather than an invariant: a cold first use earns nothing
back unless a second request lands inside the TTL, concurrent cold requests can both write, and a
change of model or tool set makes its own entry. `tests/learn-prompt.test.ts` proves the bytes are
identical and **cannot** prove the provider read them; the eval run above reported
`cacheReadTokens: 25226` against a 25k-token article, which is the half that costs money.

## On screen

The mode band, last in the dock's input group (after Search and Chat; only the margin button
follows) — the order runs outward from the article's own words to the conversation about it, and
Learn is one step further out again as the only mode whose content comes from the reader.

**Learn's conversational parts have no list; each opens its one conversation.** Until 2026-10-01
the list was shared — both
modes showed every thread, a Remember row carried a `remember` tag, and opening one from chat moved
`?mode=` with `?thread=`. Since `spya-peszam` (above) Recall shows its single thread directly,
with no list, no `+`, no rename and the header reading *Learn*; Explore uses the same
one-thread shape. **Chat's side of that rule
changed on 2026-10-05** (report `spya-hyfqkq`): Recall's and Explore's conversations
are listed in Chat again, each as a row with Learn's icon that leads back here. Chat cannot open,
rename or delete one —
[chat-tools.md § Chat's list shows every conversation about the article](chat-tools.md#chats-list-shows-every-conversation-about-the-article). The thread is **derived during render** — the stored one if there is one, else
one begun locally — and `?thread=` is only synced to it afterwards, so neither a stale `?thread=`
nor the first frame of a load ever shows a list. Delete stays, as **Start over**. An active Live
conversation finishes writing its last exchange before the DELETE starts, and the fresh thread is
not begun until that DELETE has finished: begun sooner, a spoken or typed turn could be appended to
the old thread a moment before the delete cascaded it away. **Start over is offered only once the
conversation is stored and settled** — it has a message, the server has named it, and nothing this
tab started for it (an answer, a spoken exchange) is still out (`settled` in `useChat.ts`). So its
DELETE always names a thread the server knows and never has to wait for one, and an empty, unnamed
or half-answered conversation simply has no button.

**What is typed and not sent stays in the box across a mode change**, since 2026-10-04, for Recall
and Explore alike — kept per kind rather than per thread, because the band picks the
thread and may pick a different one on the way back. In memory only, so a reload loses it. **Start
over does not clear the box**: a refused delete puts the conversation back, and the words should
still be under it. [`chat-draft.ts`](../../src/web/chat-draft.ts);
[261004j](../plans/261004j-chat-keeps-an-unsent-question-across-a-mode-change.md).

**The box is smaller on a short screen.** Six rows at rest on a desktop; on a viewport under 500px
tall — a landscape phone, where the band is about 338px — it is two rows at rest and grows with
what is said, up to 30% of the screen's height, so the transcript stays in view.

The floating `ChatDialog` opens only for a thread whose summary says it **is** a chat — a positive
test. `!== "remember"` was the first version and had its default backwards: an unknown thread (a
stale id, or summaries not yet fetched) came out as a chat, so a Remember URL flashed the chat dialog
on every load and a missing thread sat on "Starting…" forever.

**One panel, parameterised by kind, not two panels.** The transcript, the scroll-follow, the citation
chips, the tool strip, the retry, the editor and the stream recovery are identical in both; what
differs is an empty state and a box six rows tall instead of one. Likewise one
`ConversationBand` in `modes/conversation/ConversationModes.tsx` with one `useChat`, rather than a
second chat state machine.

**Live works in a Recall conversation too, and is saved as one** — including when it is the
first thing said in the empty conversation Recall opens with. Explore has none
(§ How it opens, and what it does not have). Spoken rows carry no stance.
[live-conversation.md](live-conversation.md) has the rule and the bug that prompted it.

The composer's microphone is **the existing** `useDictationField` ([dictation.md](dictation.md)) —
same hook, same two-pass transcription, same priming with this article's glossary — with a label
beside it and first place in the row. Greg:

> the input box should be much larger for Review mode, and probably emphasise the microphone UI,
> because talking will be much less annoying than typing.

Because talking is the expected input, a Recall or Explore turn has **its own length limit**
(`MAX_LEARN_CHARS`, 20,000) rather than sharing chat's 4,000: that number is a considered cap on a
typed question and an accident applied to a spoken paragraph, and a reader who talked for four
minutes would have hit it after paying for the transcription. Same mistake `MAX_QUOTE_CHARS` had to
be rescued from.


## What is deliberately not here

- **No no-spoilers rule keyed on `?at=`.** That parameter is where the reader is *now*, not how far
  they have read, and the likeliest reader here has finished the piece and scrolled back to the
  paragraph they want to talk about. Using it as a progress marker would suppress exactly the
  corrections the mode exists for. The prompt honours an *explicit* request instead.
- **No model-written title.** A thread is named from the reader's first 60 characters, which for
  speech will regularly be *"Um, so I suppose what I took from this was…"*. Since 2026-10-01 that
  title is shown nowhere — Learn's header just says *Learn* — so there is nothing to rename.
- **No list of Recall conversations**, and no second one (§ Recall's `learn` conversation IS a chat
  thread). Learn's own controls are still to come; Greg's report names more Socratic ones.

## See also

- [quiz.md](quiz.md) — the band's other half, where the questions come the other way. Not a
  conversation, and deliberately: *"it's just a question then answer"*
- [260826a-chat-mode.md](../plans/260826a-chat-mode.md) — the mode band, the citation contract, the panel this reuses
- [chat-tools.md](chat-tools.md) — the tools, and the rule about never claiming one you did not run
- [dictation.md](dictation.md) — the microphone
- [prompt-caching.md](prompt-caching.md) — the breakpoint this is careful about
- [product-vision.md](product-vision.md) — *recall*, the nearest thing already written down
