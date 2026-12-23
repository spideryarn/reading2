# Tutorials

`docs/tutorials/` holds **self-contained HTML explainers of how one area works**, written for
somebody who understands the product and has never opened the repository. One file, no build step,
inline CSS and hand-authored SVG — you open it in a browser and read it.

**How to write one is [write-tutorial.md](../reusable/write-tutorial.md)**, and it is worth following
closely: mental models before mechanics, one worked example threaded all the way through, and every
diagram actually looked at in a browser rather than trusted from the markup.

## What's there

- [architecture.html](../tutorials/architecture.html) — the shape of Spideryarn, end to end.
- [import-pipeline-and-database.html](../tutorials/import-pipeline-and-database.html) — a URL going
  in and becoming blocks.
- [revisions-and-the-schema.html](../tutorials/revisions-and-the-schema.html) — how re-extraction
  keeps everything that was anchored to the old text.
- [260906a-deployment-and-infrastructure.html](../tutorials/260906a-deployment-and-infrastructure.html)
  — a commit becoming `www.spideryarn.com`: the four machines, the seven steps of `npm run deploy`,
  what a serverless host takes away, and the failures that reported success.
- [260906b-beads-issue-tracker-for-coding-agents.html](../tutorials/260906b-beads-issue-tracker-for-coding-agents.html)
  — the odd one out: it explains **somebody else's tool**, not ours. `beads` gives coding agents a
  dependency graph instead of a markdown plan, and its one real query is "what can start now". Read
  it for the idea, and for the section on what an 80/20 version of it would be — we do not use it.
- [260907a-agent-communication-and-orchestration.html](../tutorials/260907a-agent-communication-and-orchestration.html)
  — the other odd one out: **not about Spideryarn at all**, but about the machine we build it on.
  How Claude Code sessions discover, message, watch, wake and stop each other, measured live rather
  than recalled — the registry and sockets underneath it, the three ways addressing fails silently,
  reading a peer's context use straight off disk, and what all that means for an Orchestrator.
  **Updated 2026-10-12** with § 13, the Overseer fleet that was built from it (the routes between
  workers, Overseers, boxes and Greg; the trust rules; landing), and how each recommendation fared.
- [260908a-two-claude-subscriptions-on-one-machine.html](../tutorials/260908a-two-claude-subscriptions-on-one-machine.html)
  — also about the machine rather than the product: how Claude Code decides which subscription to
  bill, why the answer turns out to be a *directory*, and how to pin one repo to one account. The
  interesting half is the failure modes, all of which are silent — a shell function that only the
  person typing can see, a settings key that is ignored, a tilde that hashes to a different Keychain
  box. The rules are in
  [claude-subscriptions.md](../reusable/claude-subscriptions.md).
- [260929a-decorated-mode.html](../tutorials/260929a-decorated-mode.html) — Decorated mode: the
  whole article word for word, decorated so the argument is easier to follow. The research (six
  passes, 168 ideas, the reading-science case against the obvious ones), the rules, the playground
  in `experiments/decorated/`, one paragraph where the skim path highlights the view the essay
  rejects, and the five decisions still open.
- [261007a-harness-of-harness-and-the-overseer.html](../tutorials/261007a-harness-of-harness-and-the-overseer.html)
  — a paper set beside our own machinery: arXiv 2609.01481's planner → developer → tester loop,
  matched to one of our jobs (plan → build → GPT Sol review), and the Overseer as the layer above it
  the paper has no counterpart for. Also Mindstone's relatives: CHIEF_ENGINEER (closest to the paper:
  read-only reviewers from several families), the remote agent fleet, and the landing board (our
  Overseer, copied on 2026-09-10). One feedback report followed through both, and what we might
  borrow — chiefly running the loop more than once on one piece of work, and checking that Sol's own
  fixes really do get a second review.
- [261010a-reading-and-learning-evidence.html](../tutorials/261010a-reading-and-learning-evidence.html)
  — what the research on reading and learning says about each Spideryarn mode: twenty-one questions,
  from retrieval practice to voice to AI summaries, each given a verdict, with the counter-evidence
  as prominent as the support. The library behind it is
  [reading-research-overview.md](reading-research-overview.md).

## Naming

`yyMMdd<letter>-kebab-topic.html`, from
`npx tsx scripts/plan-name.ts --dir=tutorials "<topic>"` — the planning-doc convention with a
different extension, so the directory sorts by day and you can see at a glance how old an explainer
is. The three above predate the convention and have no prefix; they are left alone, exactly as the
unprefixed plans are.

## A few principles

- **The audience is judgment, not navigation.** The reader is deciding what to build next and what is
  fragile. Explain consequences and options; file paths are signposts for later, not the content.
- **Simplify the language, never the system.** If a mechanism has three cases, say there are three
  cases.
- **A tutorial goes stale quietly**, and nothing in the repo will tell you. It carries the date it was
  written in an HTML comment for exactly that reason — check it against the code before you trust it,
  and say so in the doc if you find it has drifted.
- **Open it for the reader when you're done.** A tutorial is a thing to look at, and a file path in a
  chat message is not.

## See also

- [architecture.md](architecture.md) — the doc the architecture tutorial explains, and where the
  authoritative version of anything they disagree about lives.
- [plans.md](plans.md) · [research.md](research.md) · [postmortems.md](postmortems.md)

---

Up: [product-vision.md](product-vision.md)
