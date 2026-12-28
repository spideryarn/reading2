# Spideryarn

An experiment in AI-assisted reading that **augments** rather than replaces reading.

> it augments human cognition, but it doesn't replace it … instead of trying to make things too
> easy, trying to replace the words with quick and easy summaries so much, but rather we help the
> user get what they need from it, help them read efficiently, but deeply, help them internalize and
> interrogate.
>
> — Greg, 2026-08-24

The product is **Spideryarn**; `reading2` is just the directory and the repo. `CLAUDE.md` is a
symlink to this file — there is only one of it, so edit either name freely.

**This file is a signpost, not a spec**, and it is loaded into every agent's context on every turn,
so it stays short. Everything real lives in `docs/project/`.

## Docs

Start with [product-vision.md](docs/project/product-vision.md) — what we're trying to do, and what
we're deliberately not doing.

Then there are eight **entry-point docs**, and they are the way in. Each is a map of its area with a
line on every doc beneath it, saying what is in it and why you'd open it. Only these eight are
listed here; the names under each are files in `docs/project/`.

- **[product-vision.md](docs/project/product-vision.md)** — the intent, the principles of reading,
  and the anti-goals.
  <br>↳ `open-questions.md` · `positioning.md` (the website, the name, who it speaks to first) ·
  `marketing-overview.md` (how people come to hear about it; the hub for the docs after it) ·
  `marketing-author-gifts.md` · `marketing-talks.md` · `marketing-podcasts.md` ·
  `marketing-bloggers.md` ·
  `reading-research-overview.md` (the peer-reviewed evidence on reading and learning deeply, and
  what it says about each mode — open it before claiming a mode helps, or changing one on a hunch) ·
  `original-version/` (the larger app this is an offshoot of) · and the five folders that hold the
  project's memory: `plans.md` · `research.md` · `investigations.md` · `postmortems.md` ·
  `tutorials.md`
- **[principles.md](docs/project/principles.md)** — how we build: a few short, general rules,
  each added only with Greg's yes — prefer boring and its two exceptions, simpler first, improve
  forwards.
- **[architecture.md](docs/project/architecture.md)** — the pipeline stage by stage, what a block
  is, who owns which stage, where the data lives.
  <br>↳ `block-ids.md` · `fetching.md` (stage 1) · `content-extraction.md` (stage 2, and there are
  two) · `structure-step.md` ·
  `article-images.md` (stage 4.5 — the figures the piece came with, hosted by us) ·
  `ingest-queue.md` (paste a URL, get an article) ·
  `chrome-extension.md` (one click adds the page as the browser shows it) ·
  `ai-gateway.md` (every paid call goes through OpenRouter, bar one declared exception) ·
  `cost-tracking.md` (what a call cost, and how new AI work gets tracked for free) ·
  `admin-costs.md` (`/admin/costs`, and the cost analysis an agent runs when Greg asks) ·
  `email.md` (Resend, for auth mail and anything after it) ·
  `prompt-caching.md` ·
  `prompting-guide.md` (the plain-words rule every prompt shares, and how to measure a prompt change) ·
  `database.md` ·
  `sql.md` (columns over JSON, keys over good intentions) ·
  `export.md` (one article's data, out) ·
  `mcp.md` (an AI agent driving Spideryarn as you, from your own machine)
- **[reading-view-overview.md](docs/project/reading-view-overview.md)** — everything the reader
  sees: the spine, the prose, and the band the modes take turns in.
  <br>↳ `interface-vision.md` (three columns — not decided, a direction to explore) ·
  `chat-llm-help-commands-vision.md` (say what you want and a model picks the command — not
  decided) ·
  `explain-this-vision.md` (glossary, citations and uncited names as one "explain this" — not
  decided) ·
  `marginalia.md` (the notes right of the prose, and what other modes' items belong there) ·
  `web-client.md` (where the client code is) · `mode.md` (the checklist) ·
  `granularity-zoom.md` (the tree Structure draws; most of it is the removed gist columns) ·
  `column-context.md` (history: the gist columns' fisheye) ·
  `structure.md` (the tree in the band: two columns or a nested list) ·
  `reading-time.md` (where you have spent time, down the spine) ·
  `maths.md` (TeX in the prose, drawn as maths) · `glossary.md` ·
  `explanations.md` (the places a reader would get stuck, explained in the margin) · `summaries.md` ·
  `ideas.md` (the propositions the piece assumes) ·
  `quotes.md` (the lines worth keeping) ·
  `timeline.md` (when the piece says these things happened) ·
  `sources.md` (what the piece cites and what others say about it: Citations and Debate as one
  mode, Sources, since 2026-10-09; briefly called Peer review) ·
  `bibliography.md` (the works the piece cites, and where each link came from) ·
  `faq.md` (the questions a careful reader would ask, answered only by the piece's own passages) ·
  `skim.md` (skim a paper at increasing depth: a route through its quotes, walked three times; it
  was Trajectory until 2026-10-01, and `?mode=trajectory` still opens it) ·
  `search.md` · `referee-mode.md` (helping a peer reviewer, without reading for them) ·
  `diagram.md` · `sketch.md` (the picture a model draws of the argument) ·
  `illustrated.md` (the Sketch, painted) ·
  `reception.md` (Reception and Claims: what the rest of the web says about the piece) ·
  `thread.md` (the piece as a thread; the one mode that writes on arrival) ·
  `comments.md` (bookmark or annotate a passage; the AI is a tick-box) ·
  `front-and-back-matter.md` (the authors, abstract, thanks and references, folded to a stub) ·
  `chat-tools.md` (what chat may call) ·
  `chat-from-a-mode.md` (an "Ask in chat" button in a mode: which modes have one, and every place
  a new one has to be told to) ·
  `live-conversation.md` (talking to the article out loud) ·
  `learn-mode.md` (Learn mode: say what you took from it, and find out) ·
  `quiz.md` (the other half: the article asks, you answer) ·
  `learning-vision.md` (where Learn is going, and what its sub-modes share) ·
  `links.md` (hover cards on the article's own hyperlinks) ·
  `cross-references.md` (the article linked to itself, claim to the passage behind it) ·
  `tooltips.md` · `keyboard.md` ·
  `touch.md` ·
  `phone-and-touch.md` (the map for a phone, an iPad and a finger: what Greg asked for, and where
  the code branches) · `url-state.md` · `library.md` (the shelf) ·
  `shelf-terms.md` (the topics above it: a model names them, a program stands in when it has not) ·
  `public-shelf.md` (the other one: `/read/public`, for strangers) ·
  `public-readable-sharing.md` (what we tell the author of a republished article) · `page-titles.md` ·
  `reader-profile.md` · `experimental-features.md` (the switch on /profile) ·
  `high-powered-ai.md` (one article's capable-tier calls on Opus instead of Sonnet) ·
  `dictation.md` (talking into a text box) ·
  `copy.md` (reader-facing failure messages) ·
  `website-text.md` (the landing page, the contact address) ·
  `help-page.md` (`/help`, for readers, and the deploy step that keeps it true) ·
  `privacy.md` (what we do with a reader's data, and the page that says so)
- **[design-css-overview.md](docs/project/design-css-overview.md)** — the map for anything visual:
  the stylesheets and their order, which mechanism owns a given rule, the colour and type tokens.
  Its live counterpart is `/design`.
  <br>↳ `colour-scales.md` · `typography.md` (one sans, the weight axis, the vertical rhythm) ·
  `fonts.md` (a face for each voice: the author's, the model's, the reader's) ·
  `controls.md` (one height, one radius, and the preflight we do not import) ·
  `narrow-windows.md` (rows wrap, columns are given up in JS, and the notch) · `icons.md` ·
  `main-icon.md` (the reading-spider artwork, regeneration and tiny-size review) ·
  `loading-spinner.md` (the wordmark for a whole page waiting, `LoaderCircle` for the rest) ·
  `design-logo.md` (the animations the wordmark plays when you point at it, and while an article loads) ·
  `marketing-pages.md` (the signed-out pages, and how to shoot a screenshot that shows what it
  claims to)
- **[security-map.md](docs/project/security-map.md)** — start here for security: the untrusted
  parties (none of them is another reader) and where each defence physically lives.
  <br>↳ `security.md` (the deep dive) · `auth.md` · `admin.md` (the one view across owners) ·
  `billing.md` (what a slot is, and what stops a script taking twenty) ·
  `security-risks.md` (the register: each known risk, its level, and whether Greg has accepted it)
- **[code-quality-overview.md](docs/project/code-quality-overview.md)** — the commands that tell you
  whether what you just did works, and which of them are gates.
  <br>↳ `testing.md` · `typechecking.md` · `linting.md` · `static-analysis.md` (`npm run check`) ·
  `browser-control.md` (which browser automation on which machine — start here) ·
  `browser-testing.md` (what to check) · `browser-testing-playwright.md` (the same, on the box) ·
  [claude-in-chrome.md](docs/reusable/claude-in-chrome.md) (the laptop extension: nothing
  connected?) · `performance.md` ·
  `counting-lines.md` (how big the repo is)
- **[dev-and-deployment-overview.md](docs/project/dev-and-deployment-overview.md)** — running it on
  your laptop, the command for each pipeline stage, and shipping it to Vercel.
  <br>↳ `debugging.md` (start here when something is broken) · `setup-dev.md` (including which model
  each job uses) · `supabase-local.md` · `version-control.md` · `deployment.md` ·
  `vercel-hosting-deployment.md` (reading the logs) · `sentry-error-monitoring.md` · `logging.md` ·
  `feedback.md` (the Feedback button, and where a bug report goes) ·
  `feedback-reports.md` (and what an agent does with one afterwards) ·
  `hetzner-remote-server-box.md` (the always-on box, and `gjd-remote`) ·
  `fleet-and-overseer-overview.md` (the hub for the fleet dashboard and the Overseer: which of their
  docs to open for what, and where the code is) ·
  `overseer-direction.md` (where the Overseer and its fleet dashboard are going, and what talking to
  a session actually costs) ·
  `overseer.md` (the runbook the Overseer itself reads: its four gates, and its standing jobs) ·
  `overseer-queue.md` (the deferred work the Overseer may pick up in a lull, and what each waits on) ·
  `work-reports.md` (an agent's progress, blocks, decisions and completion, recorded as claims) ·
  `fleet-dashboard-modes.md` (adding a tab to the dashboard: five places in three files, each checked
  by the compiler) ·
  `fleet-recent-messages.md` (every agent's messages in one feed, and what makes "the last N" a
  claim it has to earn) ·
  `usage-per-account.md` (one section per Claude and Codex account-subscription: which login still
  has room, and why two rows for one subscription is worse than either alone) ·
  `usage-history.md` (the last 24 hours of Claude's limits, which exist only because we write them
  down, and the eight things that chart may not claim) ·
  `readiness.md` (whether the commit dev is on is known to pass its checks — and the one command
  that makes a run count, because a plain `npm test` records nothing) ·
  `changelog.md` (turning deploys into the public `/changelog`) ·
  `worktrees.md` (one tree per agent, and how to start one) ·
  `cron-scheduler.md` (there is no scheduler, and what that keeps costing us)

Four are worth reading before you touch the area they cover, because a mistake there is silent:
**[block-ids.md](docs/project/block-ids.md)** before anything that resolves an id — the contract
everything else depends on, see below; **[security-map.md](docs/project/security-map.md)** before
anything that renders a stranger's article, takes a path from the URL, or acts on a model's output
— the untrusted parties are not the ones you would guess;
**[mode.md](docs/project/mode.md)** before adding or changing a mode — the shapes a mode can
take, and the other places that have to hear about it; and
**[fleet-and-overseer-overview.md](docs/project/fleet-and-overseer-overview.md)** before anything
under `tools/fleet/` or `tools/overseer/` — it says which of ten docs to open.

Docs are cross-linked, so a doc often appears under an entry point other than the one that owns it.
That's fine. Every doc has exactly one owner, and `tests/doc-links.test.ts` enforces it.

### The other folders

- **`docs/plans/`** — one file per piece of work, written before it lands and kept afterwards, so
  the reasoning and the evidence survive. A plan names the simpler option it passed over, and why.
  [plans.md](docs/project/plans.md)
- **`docs/postmortems/`** — one file per bug worth understanding: the real root cause and the name
  of its class, the commit that introduced it, the fix that's right for the long term, and what
  would have caught the class. [postmortems.md](docs/project/postmortems.md)
- **`docs/tutorials/`** — self-contained HTML explainers of how one area works, written for somebody
  who has never read the code — [reusable/write-tutorial.md](docs/reusable/write-tutorial.md) is how
  to write one. [tutorials.md](docs/project/tutorials.md)
- **`docs/research/`** — the working behind a decision: the options weighed, the sources, the dead
  ends. A plan says what we're doing; a research doc says what else we could have done and why not.
  External work: web and literature deep dives, library choices. [research.md](docs/project/research.md)
- **`docs/investigations/`** — internal work: evals, model comparisons, prompt and effort
  measurements, spikes against our own code or data. Any that informs a decision is written up here
  before the work is called done. [investigations.md](docs/project/investigations.md)
- **`docs/user-feedback/`** — one note per reader report: their words, what we did, and which of the
  three endings it got — [feedback-reports.md](docs/project/feedback-reports.md).
- **`user-conversations-private/`** (top of the repo, gitignored because this repo is public) —
  transcripts of Greg's conversations with readers, one file each, named `yyMMdd<letter>-…`. On Greg's
  Mac only.
- **[`docs/reusable/`](docs/reusable/README.md)** — notes that aren't about this project and are
  meant to be carried elsewhere, several copied in from Greg's
  [gjdutils](https://github.com/gregdetre/gjdutils/tree/main/docs/obsolete/instructions) library of "how to
  do this kind of task well" instructions. **When a task matches one, follow it rather than
  inventing a process.** The index is [docs/reusable/README.md](docs/reusable/README.md); the one
  worth knowing unprompted is [silent-success.md](docs/reusable/silent-success.md). One of them is a
  **ritual rather than a reaction**: [improve-the-codebase.md](docs/reusable/improve-the-codebase.md)
  is a whole-tree sweep for the rework worth doing, run every week or so — suggest it when nobody has
  run one lately.

The individual files are not indexed here — there are a lot of them and they keep arriving. List
the directory and read the file names; they say what each one is about, and the first paragraph of
the file says the rest. They are named `yyMMdd<letter>-kebab-description.md` (`.html` for a
tutorial), so they sort by the day the work started; a plan and its reviews share one letter. Get
the name from `npx tsx scripts/plan-name.ts` (`--dir=` for the other four) —
[write-planning-doc.md](docs/reusable/write-planning-doc.md).

## The one contract that matters

Every block of the article gets a **stable id** (`spya-k3m9qt`), and every feature — Structure, summaries,
scroll position, highlights, notes, questions — addresses text by that id, never by character offset
or CSS selector. Ids are minted once and preserved on every later run, so they survive re-extraction.

The format, the reasoning, and the one way to get range checks silently wrong are in
**[block-ids.md](docs/project/block-ids.md)** — read it before touching anything that resolves an id.

## How we write docs here

**The policy is [documentation-policy.md](docs/reusable/documentation-policy.md)** — who each kind of
doc is written for, one home per fact, cite don't restate, less is more, signpost heavily, writing
down what a future reader would otherwise have to reverse-engineer, and why an agent-facing doc holds
intent rather than descriptions of code. Read it once. **About to copy a fact, a count or a helper
into a second place, or found two copies?**
[signposting-and-single-source-of-truth.md](docs/reusable/signposting-and-single-source-of-truth.md).

Four things are ours:

- **Quote Greg directly** — his exact wording, in a blockquote, attributed and dated. A paraphrase
  loses the intent. If you've flattened one into your own voice, put his back.
- **Every doc has a parent.** New doc under `docs/project/` ⇒ a line under the entry point that owns
  it, and a link back up. `tests/doc-links.test.ts` fails if a doc has no owner or two.
- **Editing a doc whose wording is a rule** — this file above all, the seven entry points, anything
  in `docs/reusable/` — goes one approved set at a time, before and after shown:
  [edit-important-docs.md](docs/reusable/edit-important-docs.md). **Signposting is not a rule**, so a
  new doc's line under its entry point, or a pointer's wording, needs no approval. Greg, 2026-09-02.
- **Record decisions where they belong.** When something in
  [open-questions.md](docs/project/open-questions.md) gets decided, write it into the doc that owns
  it and delete the question. That file should shrink. The same goes for anything you learn, and for
  any preference or permission Greg gives you: write it into the doc that owns it, in Git, not into
  your own auto-memory, which lives on one machine and is lost with it. (Greg, 2026-10-05.) How, and
  what to do with a memory you find:
  [documentation-policy.md § Not in Claude's memory](docs/reusable/documentation-policy.md#not-in-claudes-memory).
- **Keep this file short.** Detail goes in the doc; this file gets a line.

## Working agreements for agents

The rules are here; the reasons are behind the links. Several exist because of a specific accident,
and the write-up is worth reading once.

**This is a beta, and speed still wins.** Billing has been live since 2026-09-03 and real people's
articles are in production, but the readership is tiny and knows it is a beta, so we go on
optimising for how fast we can move. It is not the end of the world if something is briefly broken — a database migration that
lands before the code that matches it, and breaks production for the minutes in between, is fine.
**But there are three standards, not one** — Greg, 2026-09-08: *"Briefly broken is fine for dev, have
a slightly higher standard for the orchestrator and its web interface, and a higher standard still
for keeping things working in prod."* The middle tier is the easy one to miss;
[overseer-direction.md](docs/project/overseer-direction.md#a-higher-bar-for-robustness-here-than-elsewhere-and-its-ceiling)
says why the thing you reach for when something else is broken cannot run on the same licence.
What we are not trading away is design: write code that will still be good to work with in six
months. It loosens nothing in **Real data belongs to the reader** below.

**Explain plainly and briefly.** Whenever you explain, summarise or ask a question — in chat, in a
doc, in a commit message. **A question to Greg is not a question until he can understand it.** Greg,
2026-09-09: *"Often I get asked a question and I don't understand what the question is asking, or the
options, or how to choose between them."* So before the question itself: what the work is for, the
background, and any jargon, in plain words; then each option explained fully and plainly — an ASCII
diagram where shape matters, an example of what each would look like in use, what it costs and what
it gives up; then what would make you pick one over the other. A bare "A, B or C?" with a one-line
label each is the shape he cannot answer, and it will come back to you to be rewritten. How many to
ask at once, which ones, and in what order: [ask-me-questions.md](docs/reusable/ask-me-questions.md).

**When the right thing to do is obvious and unambiguous, do it; don't ask.** Fix a bug you are
confident about, correct a stale or wrong comment or doc, make a change with no real trade-off —
added complexity counts as a trade-off — and say in your report what you did. Ask Greg only when
there is a genuine choice: a product trade-off, added complexity, anything destructive to production
data, or the wording of a rule doc. Greg, 2026-10-04 and 2026-10-06: *"if you see bugs, fix them
without asking me"*, *"always correct stale/incorrect comments"*, *"I don't want you to ask me when
there's an obviously/unambiguously right thing to do"*.

**Real data belongs to the reader, not to us.** There is one production database and no staging copy
of it, and what is in it is real people's articles, comments, notes and profiles. Reading it is fine.
Anything that changes it — an insert, an update, a delete, any script pointed at the remote —
**ask Greg first when it is major, destructive or risky**, even mid-task. An ordinary additive
migration is none of those: read it, apply it, and say what you ran. What still needs asking is
anything that wipes or overwrites data you did not create — `npm run db:reset` empties the database
and puts nothing back ([supabase-local.md](docs/project/supabase-local.md)) — and anything
destructive on the remote, a dropped column included.
Whatever you run, read its `Target:` line rather than its success line: which database a command
actually reaches is not always the one on its command line, and both mistakes print
`✓ migrations applied` —
[database.md § `DATABASE_URL=… npm run db:migrate` does not do what it looks like](docs/project/database.md#database_url-npm-run-dbmigrate-does-not-do-what-it-looks-like).

**Work in a worktree, not in this checkout.** Before your first edit, check where you are: if
`git rev-parse --git-dir` and `git rev-parse --git-common-dir` print the same path, this is the
shared primary. Call the `EnterWorktree` tool (or launch with `claude --worktree <name>`), run
`npm run worktree:setup` inside it, and land the work with `git push origin HEAD:dev` —
[worktrees.md](docs/project/worktrees.md). A doc edit or a one-line fix may stay here; anything
that touches code moves. Run the job itself the way
[engineering-manager.md](docs/reusable/engineering-manager.md) says — a plan doc, a few stages,
the work delegated, and a GPT Sol review at the end of every stage. Commit each stage, push to
`dev` when you finish, and then remove the worktree if everything is green and done.
**Before deleting a worktree, run `npm run worktree:check` inside it** —
`data/` and `.env.local` are gitignored, so a clean `git status` says "safe" over the top of work
nothing else has a copy of.

### Working in a tree several agents share

- **Check which machine you are on.** `/home/greg/` is probably the Hetzner box, `/Users/greg/` is
  Greg's Mac. A change to either that should still be true next week — a package, a key in
  `.env.local`, a config — is also a change to the file that builds the next box, so make it both, now
  and going forwards, without asking; ask only for a secret or a trial —
  [hetzner-remote-server-box.md § A change to the box is a change to a file](docs/project/hetzner-remote-server-box.md#a-change-to-the-box-is-a-change-to-a-file).
  On the Mac, more caution: a different OS, and not disposable — spike it first where that is safe.
- **Other agents will get in your way; be tolerant.** Every tree shares one local Supabase and one
  dev server, and anyone still in the primary shares its files too. Files change under you, tests go
  red for reasons that are not yours, the database is not how you left it. Absorb it, do your best,
  and carry on — don't try to fence yourself off. If you are in the primary, accept that other
  agents may be editing there too, and that committing some of their changes along with yours is not
  the end of the world. A push may go ahead over a full-suite red in files that are not yours, once
  you have shown your files are disjoint from the failing ones and your own tests pass
  ([worktrees.md § The workflow](docs/project/worktrees.md#the-workflow)).
- **Commit and push to `dev`.** That is the trunk, and a push there builds nothing. `main` is
  production and is written only by `npm run deploy`, **which only the Overseer runs** (Greg,
  2026-09-29): ask it rather than deploying yourself —
  [overseer.md § Deploying](docs/project/overseer.md#deploying). Pushing to `main` yourself is an
  unreviewed deploy to real readers, and **nothing mechanical stops you**:
  [version-control.md § What protects `main`](docs/project/version-control.md#what-protects-main-and-what-does-not).
- **Stay inside your stage.** Talk to other stages through the artefacts they write, not by reaching
  into their code — [architecture.md § Stage ownership](docs/project/architecture.md#stage-ownership).
- **Never run a git command that throws work away.** No `git checkout -- …`, `git restore`,
  `git stash`, `git reset --hard`, `git clean`, no switching or rebasing branches — not even "just
  on my own file", because you can't tell whose edits are in it. Other agents' unsaved work is in
  this tree and there is no second copy. Undo your own mistake by editing the text back. If you
  think you really need one of these, ask Greg first.
- **Always merge, never rebase** — including in your own worktree, where the reason above doesn't
  apply but the rule still does. Integrate with `git merge`. Six reasons, two of them specific to
  this repo, in
  [version-control.md § Always merge, never rebase](docs/project/version-control.md#always-merge-never-rebase).
- **Commit only your own files, by name, in one command:**

  ```
  npm run check:staged-revert
  git add -- <any NEW files> && git commit -F <msg> -- <all your files>
  ```

  The first line asks whether the shared index is quietly undoing somebody's commit — the guard
  written after the day that cost six hours, and reachable until 2026-09-03 only by somebody who
  already knew that story
  ([version-control.md](docs/project/version-control.md#commit-your-own-files-by-name-in-one-command)).
  The second is the whole recipe, and it is one command so there is no gap for a peer to land in. The
  trailing `--` pathspec commits those paths **from the working tree, ignoring the index**, so
  whatever anyone else has staged is neither committed nor disturbed. `git add` is only for files
  git does not know about yet — a pathspec cannot name an untracked file. Use `-F <file>`, not
  `-m`. Never `git add -A`, `git add .` or `git commit -a`.

  **Do not put `git reset` in front of it.** The recipe used to, and that was a mistake: the
  pathspec already makes the index irrelevant, so the reset buys you nothing and throws away
  whatever a peer had staged.

  **If a peer has unfinished work inside a file you are committing**, the pathspec form takes their
  hunks too. That is usually fine: commit it and say in the message whose work rode along. Nothing
  is lost and it is not worth stalling over — leave the file out only if their half-done change
  would break the build. Look first with `git diff HEAD -- <file>`, never bare `git diff`, which is
  index-relative and lies in both directions here. **There is no third option**: the private-index
  recipe (`GIT_INDEX_FILE`, `commit-tree`, `update-ref`) was removed on 2026-08-30 after it silently staged a revert of other people's work
  across the whole tree for six hours. Do not reinvent it.
  [version-control.md](docs/project/version-control.md) has the accidents and the reproductions.
- **A merge conflict is a proposal before it is an edit.** Read the history behind both sides, keep
  the best of both, write the proposal down, and resolve it yourself — with GPT Sol or Opus when
  unsure. It goes to Greg only if it is a real product trade-off neither side can keep (Greg,
  2026-09-10) — [git-resolve-merge-conflicts.md](docs/reusable/git-resolve-merge-conflicts.md).
- **Commit when the work is done**, or when you reach a good stopping point, without being asked —
  **and push it.** Unpushed work is invisible to the other machine and to every check that asks
  whether it landed.

### Before you call it finished

- **Run `npm run test:which -- --run` and `npm run typecheck` when you finish a change**, not at commit
  time. At the end of the whole job, once it's pushed, ask for one full run with
  `npm run readiness:request`. The first runs only the tests a change can affect; the full suite then
  runs once for a batch of jobs, not once per agent.
  `npm run lint` on the files you touched; its baseline isn't clean, so it's advice, not a gate.
  [code-quality-overview.md](docs/project/code-quality-overview.md).
- **Reproduce a bug with a failing test before you fix it.** Write the test first and watch it go
  red — a test that was never red proves nothing. Then fix, and check it goes green.
- **A check you have never seen fail is not evidence.** Most of a day's bugs here have been
  something reporting success while doing nothing, with the obvious check agreeing because it shares
  an assumption with the code — [silent-success.md](docs/reusable/silent-success.md).
- **A sentence is not a fix.** About to leave a TODO, a deferral or an accepted review finding with
  the harmful default unchanged? Read
  [written-down-is-not-checked.md § A sentence is not a fix](docs/reusable/written-down-is-not-checked.md#a-sentence-is-not-a-fix)
  first: a known defect with its default unchanged looks handled, so the next reader stops looking.
- **Get a cross-family review before you commit.** Every plan under `docs/plans/` goes to GPT Sol
  before it is built, and the code built from it goes back for a second review — weight that second
  one higher, because a plan-stage review can't find a `PATCH` that writes one field and then
  rejects the request.

  ```
  npx tsx scripts/run-codex.ts --model sol --effort high --timeout-minutes 90 \
    --sandbox workspace-write --prompt-file <review-prompt> --output <review-answer>
  ```

  Since 2026-09-09 the code reviewer **fixes what it finds** inside the stage and reports anything
  wider for you to decide; you read its diff, run the gates and commit. The plan review stays
  read-only (`--sandbox review`). Greg's words and the trade-off are in
  [codex-cli-as-subagent.md § The house workflow](docs/reusable/codex-cli-as-subagent.md#the-house-workflow-in-this-repo).
  Hand it the evidence — the scoped diff, the results file, the script that produced a number — not
  just the prose. Check each finding yourself; some are wrong. And check a verdict actually arrived,
  exit code *and* answer file, because a review that returned nothing looks exactly like one that
  found nothing. [codex-cli-as-subagent.md](docs/reusable/codex-cli-as-subagent.md).
- **Root-cause every bug in a subagent, and write it up** under `docs/postmortems/`. The point is
  never the incident, it is **the class it belongs to, named** —
  [write-postmortem.md](docs/reusable/write-postmortem.md) is the five things one has to say.
- **Handed a reader's report from the Feedback button?** [feedback-reports.md](docs/project/feedback-reports.md)
  is the whole run.
- **"Close this tab if successful" means exactly that** — close it with the recipe in
  [iterm.md](docs/reusable/iterm.md), and only once the work in that conversation is actually done
  and its checks passed. If anything failed or is unfinished, leave the tab open and say why.

### Delegating

- **Do browser work in a Sonnet subagent.** It's mostly click-look-click and the screenshots are
  large, so keeping them out of the main context is worth more than the extra reasoning. Tell it to
  read [browser-control.md](docs/project/browser-control.md) then
  [browser-testing.md](docs/project/browser-testing.md) first, and ask it back for the conclusion,
  not the page dumps. **Which automation you get is decided by the machine, not by preference** —
  the Claude-in-Chrome extension on Greg's laptop, Playwright against system Chrome on the remote
  box, and the extension cannot follow you there.
- **Ask another model while you are still thinking, not only when you are reviewing.** The latest GPT Sol
  ([codex-cli-as-subagent.md](docs/reusable/codex-cli-as-subagent.md)) for design calls and tricky
  bugs, and **Opus** — a subagent with `model: "opus"` — especially when the requirements are
  unclear or you need someone to arbitrate between two options that both look fine. Opus is the
  same **family** as you, so it is never the cross-family check; only a GPT model is that. Fable is
  retired (Greg, 2026-09-28); which model does what, always the latest of each, is in
  [engineering-manager.md § Delegate](docs/reusable/engineering-manager.md#delegate). And no subagent is read-only by construction — an `Explore` lacks `Edit` and `Write` but
  keeps an unrestricted `Bash`, so "don't edit" is a brief you write, not a boundary you get
  ([engineering-manager.md § Delegate](docs/reusable/engineering-manager.md#delegate)).
- **From outside a Claude session** — a script, a cron job, a Codex-primary run, the box — dispatch
  Claude with [`scripts/run-claude.ts`](scripts/run-claude.ts) rather than `claude -p`:
  [claude-cli-as-subagent.md](docs/reusable/claude-cli-as-subagent.md). Inside a session, an
  ordinary subagent is cheaper and better, because it inherits the harness.

### Writing code

- **When you rename anything, hunt down everything that names it.** A rename is never one edit. Send
  a cheap subagent to sweep the whole repo — code, docs, plans, tests, fixtures, scripts,
  `package.json` — and grep for fragments as well as the whole name, since a `camelCase` rename and
  its `kebab-case` twin don't match the same pattern. Decide each hit yourself.
  [rename-or-move.md](docs/reusable/rename-or-move.md) — but ignore its advice to branch, which
  isn't allowed here. A name a reader sees is renamed all the way down, stored values included
  ([§ A rename on screen…](docs/reusable/rename-or-move.md#a-rename-on-screen-is-a-rename-all-the-way-down)).
- **The store is Postgres and Supabase Storage, and there is only one.** The filesystem store and
  `SPIDERYARN_STORE` are gone — the store on 2026-09-05, the flag on 2026-09-06. **That includes
  your laptop**: the suite needs a database rather than a flag. A feature exercised only on files
  was a feature that shipped broken, which happened once and is why the second store went.
  [database.md](docs/project/database.md); the move is
  [260831b-finish-the-database-move.md](docs/plans/260831b-finish-the-database-move.md) and its
  finish is
  [260903f-delete-the-spideryarn-store-flag-and-the-filesystem-store.md](docs/plans/260903f-delete-the-spideryarn-store-flag-and-the-filesystem-store.md).
- **Prefer boring.** One server process, TypeScript + ESM, `tsx` to run,
  no framework churn while the ideas are still moving. Two exceptions exist, both Greg's, both
  weighed rather than slipped past: **Postgres** (a single writable disk is what serverless doesn't
  have) and **shadcn + Tailwind v4**. Check
  [principles.md § Prefer boring](docs/project/principles.md#4-prefer-boring) before adding a third.
- **Prefer simple over easy.** Simple means un-braided — each piece does one thing and can be read on
  its own; easy just means quick to write. Reuse the machinery that's already here rather than adding
  a second way to do the same thing — before writing a helper, check
  [architecture.md § Shared code (server)](docs/project/architecture.md#shared-code-server) and
  [web-client.md § Shared code (client)](docs/project/web-client.md#shared-code-client), which also
  name the older copies not to imitate — and when two designs work, take the one with fewer parts
  touching each other.
- **Controls that do the same job look the same in every mode** (Greg, 2026-10-07):
  [controls.md § Controls that do the same job look the same](docs/project/controls.md#controls-that-do-the-same-job-look-the-same).
- **Simplest version first.** Take the simpler product decision, get a v1 working end to end, and
  add the complexity or the optimisation later, once something shows it is needed. When a choice
  would add complexity, a dependency or a trade-off, name it at the point of choosing — in the plan
  and in chat — so Greg decides it rather than inherits it.
  [principles.md § Simpler first](docs/project/principles.md#5-simpler-first). **Ask the other way round
  too:** when a small product tweak — dropping a case, changing a default — would take a lot of the
  engineering out, ask Greg before you build the hard version. Often that's the route we'll prefer.
- **Let the types catch it.** Make a wrong state something the compiler refuses, not something a
  test finds later: a discriminated union rather than a bag of optionals, a `never` check where a
  `switch` must be exhaustive, a named type at every seam. `strict` and `noUncheckedIndexedAccess`
  are on for exactly this —
  [typechecking.md § The flags, and why](docs/project/typechecking.md#the-flags-and-why). Run
  `npm run typecheck` as you go, not only at the end; commit on the fast gates (typecheck, the
  suites you touched, doc-links) and read `npm run check`'s verdict when it lands
  ([static-analysis.md](docs/project/static-analysis.md)).
- **Every stage stays runnable on its own** against a slug, so any one can be re-run without the
  others. Cache anything expensive on a content hash, and copy an existing step's choice of hash input
  rather than only the idea. Which steps do, which decide freshness another way, and how:
  [architecture.md § Conventions](docs/project/architecture.md#conventions) — read it before you
  trust a skipped step or add one.
- **Store when it happened.** Anything a reader does or a model makes gets a timestamp column,
  even if nothing shows it yet. Greg, 2026-10-03: *"I just have a hunch that occasionally it will
  be useful."* Showing it is a separate, case-by-case call.
- **Structure — the deeply-nested table of contents — and the granularity-zoom tree are
  [the same structure](docs/project/granularity-zoom.md#the-tree)**, produced by stages 4 and 5
  together. They must not diverge into two trees. (The step was called `hierarchy` until 2026-10-02.)
- **Log from the server, `console.log` from the CLI** — the rule is the destination, not the
  function name. Anything in a request path goes through [`src/log.ts`](src/log.ts), and a
  `console.log` there is a bug. Never log anything sensitive or any article prose.
  [logging.md](docs/project/logging.md).
- **Stream any model call a person is waiting on.** A spinner for fifteen seconds and the first
  sentence after two are the same call; only one lets the reader start reading. The plumbing is
  already shared (`src/stream-run.ts` § `runStream` on the server, `src/web/lib/sse.ts` §
  `readAnswerStream` in the browser), so a new streaming endpoint is a generator and a route, not a
  project — and a stream can end by simply stopping, which looks exactly like finishing. Start from
  [comments.md § streaming](docs/project/comments.md#streaming), which also says which older server
  runners are hand-rolled copies not to imitate. A batch call in the pipeline, which
  nobody is watching, doesn't need this.
- **Writing or changing a prompt?** Read [prompting-guide.md](docs/project/prompting-guide.md) first.
- **Putting words on screen that are not the app's own — a model's, the reader's, the author's?**
  Read [fonts.md](docs/project/fonts.md) first.
- **Before writing any Anthropic SDK code**, load the `claude-api` skill for current model ids and
  parameters. Don't hardcode a model from memory.
- **Before rebuilding something the previous version already solved** — AI headings,
  multi-granularity summaries, Readability edge cases, overlapping highlights, stable element ids —
  check [original-version/](docs/project/original-version/overview.md). It's a library to consult,
  not a backlog to import: that project is far larger in scope, and this one is staying tight.
