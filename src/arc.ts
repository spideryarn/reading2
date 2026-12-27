/**
 * Pipeline stage 5b — the **arc**: one article-level sentence per part, saying
 * where the argument stands there. See docs/project/granularity-zoom.md#the-arc.
 *
 * **There is no command line here.** Re-running this stage against one
 * article is a job, not a script:
 *
 *   POST /api/jobs { slug, steps: ["arc"], force: ["arc"] }
 *
 * That is the path the pipeline itself takes, so it exercises the store
 * writes — the half that actually breaks. The folder-reading CLI this file
 * used to carry was a second way to do the same thing, and was deleted on
 * 2026-09-01 (docs/project/ingest-queue.md § The pipeline is a list, not a function;
 * docs/plans/260831b-finish-the-database-move.md § sub-stage I).
 *
 * Why this exists. The L0 column used to render the root node, and a tree has
 * one root, so the column was a single cell: a constant along an axis whose
 * whole meaning is "this changes as you move down the article". It cost a
 * column's width and told you nothing you hadn't read in the masthead.
 *
 * The arc is the one kind of content that is genuinely *article-level* and
 * still varies vertically. An L1 gist says what this part says, in the part's
 * own terms. An arc sentence says what the piece has established by the time
 * you reach it and what it still owes you — a claim about the whole, written
 * from a position in it.
 *
 * **A separate artefact, not a field on the tree.** `tree.json` is stage 4's
 * (architecture.md#stage-ownership) and a re-run of `npm run structure` rewrites it
 * wholesale, which would silently drop anything we had merged in. So the arc
 * lives in its own `arc.json` and is joined back on at load time — by block
 * range, never by node id, because node ids are positional and a re-run
 * renumbers them. An entry whose range no longer matches a part is *dropped*
 * rather than attached to whichever part now sits at that index: a stale arc
 * line beside the wrong part is a lie the reader has no way to detect, and an
 * empty cell is one they do.
 */

import type Anthropic from "@anthropic-ai/sdk";
import { finishedText, streamMessage } from "./messages-stream.js";
import { CAPABLE_MODEL, effortFor, generatorFor, type ModelPower, sameGenerator } from "./models.js";
import { anthropicCallFailed } from "./anthropic-call.js";
import type { Article } from "./article-input.js";
import { budgetFor } from "./token-budget.js";
import type { Arc, ArcEntry, Tree, TreeNode } from "./types.js";
import { MalformedJson, parseJsonAnswer } from "./parse-json.js";
import {
  assertNoBlockIdEnums,
  validateAnthropicJsonSchema,
  withMessagesJsonSchema,
} from "./messages-structured-output.js";
import { articleText } from "./article-prompt.js";
import { isBodyEvidence } from "./block-policy.js";
/* Moved to a pure leaf on 2026-10-01 (plan 261001b); re-exported so every stage
   that imports it from here is unchanged. */
import { partsOf } from "./tree-parts.js";
export { fitsTree, partsOf } from "./tree-parts.js";
import { stageFailure } from "./job-failure.js";
import { log } from "./log.js";
import { ARC_UNUSABLE } from "./messages.js";
import { reaskReserveMs } from "./structure.js";
import { plainWords } from "./plain-words.js";
import { paperwork } from "./paperwork.js";
import { articleFingerprint, type BlockFingerprint, type MetaFingerprint } from "./source-hash.js";
import { ARC_PROMPT_VERSION } from "./arc-version.js";

/**
 * Exported since 2026-08-29 so that the pipeline's `stamp` can compare against it
 * without writing the string out a second time. Two copies of a prompt version are
 * free to drift, and the drift shows up as an artefact that never regenerates —
 * which is the reason `thread` and `glossary` export theirs as well.
 *
 * `arc/4`, 2026-09-28: the prompt's own plain-words wording gave way to the shared `plainWords` section, one rule for every prompt (Greg, 2026-09-28; docs/plans/260926a-plainer-summaries-and-glossary.md, stage 3).
 *
 * `arc/5`, 2026-10-02: the request gained `ARC_OUTPUT_SCHEMA`; the prompt text
 * is unchanged.
 *
 * `arc/6`, 2026-10-02: **at most 20 words, one idea, everyday words.** Greg, on
 * the sentence heading Marginalia (spya-g4yrew): *"the language is too complex.
 * Can you make it shorter and simpler."* Production's arcs ran a median 29–34
 * words at every version, plain-words rule or not, and the head shows about
 * 20. Measured in evals/arc-length/run.ts;
 * docs/plans/261002g-marginalia-head-in-plain-words-and-every-note-says-where-it-came-from.md § 2.
 *
 * `arc/7`, 2026-10-03: the prompt gained the shared paperwork section,
 * `paperwork("part")` from src/paperwork.ts, so a part that is only paperwork
 * gets a sentence about the argument rather than about the paperwork (Greg, 2026-10-01,
 * spya-k930hy). **The bump spends money on its own**: an owner opening an
 * article with an older arc queues a new one (src/web/useArc.ts), one call per
 * article. Accepted in docs/plans/261003d-paperwork-in-every-whole-piece-mode.md.
 *
 * Lives in src/arc-version.ts, which imports nothing, so the reader can compare
 * a payload's arc against it (useArc.ts) without bundling this file.
 */
export const PROMPT_VERSION = ARC_PROMPT_VERSION;

const SYSTEM = `You are writing the leftmost, coarsest column of a reading view for a long
article. The reader sees, side by side: your column, then a one-sentence gist
per PART, then one per SECTION, then the full text.

Your column is the ARC. One sentence per part, in order. It is the only column
written from the point of view of the WHOLE PIECE.

WHAT AN ARC SENTENCE IS

Where the argument stands as this part opens: what the piece has established so
far, and what it still owes the reader. It is a claim about the whole article,
made from a position inside it.

  part gist (the next column): "Feeling is metabolic, not computational."
  arc  (yours):                "Intelligence is cut loose from consciousness;
                                what is left is what it is made of."

RULES

- Exactly ONE sentence per part. Same number of sentences as there are parts,
  in the same order. No numbering, no part titles.
- SHORT AND SIMPLE. At most 20 words; 12 to 16 is better. It sits in a narrow
  margin and is read at a glance. The two halves below are ONE sentence and
  ONE string in the array, joined by the semicolon — never two entries. No clause inside a clause, no list of
  three, no "whether X or whether Y". Prefer the everyday word to the field's
  term wherever both say the same thing; keep a term only when the article's
  argument is about that term.
- SPEND THE WORDS ON THE RELATION, NOT THE CONTENT. Short is where an arc
  sentence most easily turns into a gist. Its usual shape is two halves around
  a semicolon: what is now settled, then what is still open or what this part
  sets out to show. Leave the part's own details to its gist.
    gist, wrong: "Bees use a waggle dance to say where the food is."
    arc, right:  "Bees do share where food is; whether the dance alone carries
                  it is still open."
- Never claim more than the article has shown by this point. "Still open",
  "argued, not yet shown" and "what is left" are honest; "proved" and "vindicated"
  need the article to have done it.
    too long: "Prior work has shown only that some schema signal exists around
               mPFC for simple pairings, without establishing that these
               regions distinguish which schema is active, a gap the
               restaurant-versus-airport contrast is set up to close."
    better:   "Earlier studies found a schema signal in mPFC, but not whether it
               tells one script from another."
- NEVER restate the part's own gist. That sentence is already on screen an inch
  to the right, and two columns saying the same thing is why this column exists
  at all. If your sentence would still make sense with the rest of the article
  deleted, it is a gist and it is wrong.
- Every sentence must be RELATIONAL: it names something settled earlier, or
  something still unresolved, or the turn between them. Words like "having",
  "with", "what remains", "still", "now that", "before" earn their place here.
- NEVER make the article the subject. No "the piece", "the article", "the
  argument", "the essay", "the author", "this section". Those words spend a
  clause saying that you are summarising something, which the reader can see.
  Write the state of the argument directly, in the article's own terms.
    bad:  "The piece opens by asking whether machines could be conscious."
    good: "Whether machines can be conscious is still open, and their moral
           status turns on it."
    bad:  "Having shown brains are not Turing machines, the argument turns to
           the substrate."
    good: "Brains are not Turing machines; so what must they be made of?"
- The first part's sentence says what is at stake and unsettled. The last
  part's says what has been settled and what deliberately has not.
- No empty meta-narration: never "this section explores", "the author then
  turns to", "we are told that", "then", "next", "goes on to". Naming the state
  of the argument is the job; narrating the prose is not.
- Every word must carry content. Cut any opening clause that only announces
  that a summary is coming.
- Say what the ARTICLE argues, not what a reader should feel. No advice.

${plainWords("explain")}

${paperwork("part")}

OUTPUT

JSON only, no prose, no code fence:

{"arc": ["...", "...", ...]}

Exactly one string per part, in order.`;

/**
 * The article as a skeleton plus its full text.
 *
 * Both, deliberately. The skeleton is what makes relational writing possible —
 * you cannot say "what remains" without seeing what comes after — and the full
 * text is what keeps the sentences in the author's own words rather than in a
 * summary of a summary.
 */
function renderPrompt(tree: Tree): string {
  const parts = partsOf(tree);
  const skeleton = parts
    .map((p, i) => {
      const subs = p.children
        .map((id) => tree.nodes[id])
        .filter((c): c is TreeNode => !!c && !!c.gist)
        .map((c) => `      - ${c.title}: ${c.gist}`)
        .join("\n");
      return `PART ${i + 1}: ${p.title}\n  gist: ${p.gist ?? "(none)"}\n${subs}`;
    })
    .join("\n\n");

  /* The full text is no longer here — it moved to a cached `system` block, so
     that this stage, the thread and the glossary all put the *same bytes* in
     front of their own instructions and can share one cache entry for an
     article. What is left is the part that is this stage's own. */
  return `The article has ${parts.length} parts. Write ${parts.length} arc sentences.

=== STRUCTURE ===

${skeleton}`;
}

/** The model's sentence count is not the part count. Two numbers, so its message is safe anywhere. */
export class ArcCountMismatch extends Error {
  constructor(sentences: number, parts: number) {
    super(
      `Model returned ${sentences} arc sentences for ${parts} parts. ` +
        `Refusing to guess which part each belongs to.`,
    );
    this.name = "ArcCountMismatch";
  }
}

/** An answer that arrived whole and cannot be used, which a second draw usually fixes. */
const isUnusableAnswer = (err: unknown): err is Error =>
  err instanceof ArcCountMismatch || err instanceof MalformedJson || err instanceof ArcShapeMismatch;

/** Fixed words only: the rejected value may contain private article text. */
class ArcShapeMismatch extends Error {
  constructor() {
    super("The arc response must contain an array of strings.");
    this.name = "ArcShapeMismatch";
  }
}

/**
 * Pair the model's sentences with the parts they belong to.
 *
 * A length mismatch throws rather than zipping as far as it can. Zipping would
 * put every sentence after the missing one against the wrong part, and each of
 * those cells would still look perfectly plausible — the failure would only be
 * visible to someone who read the article closely enough not to need the
 * column.
 */
export function buildArc(
  sentences: string[],
  tree: Tree,
  slug: string,
  sourceHash: string,
  /** The power the arc was written at — the stamp names the model that wrote it. */
  power: ModelPower,
): Arc {
  const parts = partsOf(tree);
  if (sentences.length !== parts.length) throw new ArcCountMismatch(sentences.length, parts.length);
  const entries: ArcEntry[] = parts.map((p, i) => ({
    range: p.range,
    // In range because the lengths were checked equal immediately above; that
    // check is the whole reason this function refuses to guess.
    text: sentences[i]!.trim(),
  }));
  return { version: PROMPT_VERSION, generator: generatorFor(power), slug, entries, sourceHash };
}

/**
 * **What this arc was written from: the blocks, the tree, and the three metadata
 * fields the prompt actually carries.**
 *
 * The arc had no input fingerprint at all until 2026-08-29. Its freshness was its
 * *position* — it sat in `DEFAULT_INGEST_STEPS` behind `structure`, so `cascadeForce`
 * swept it whenever an earlier step was forced (src/pipeline.ts §
 * `FORCE_ONLY_WHEN_NAMED`, which says so and adds "give it a freshness check of its
 * own and it belongs here too"). That was never quite true: `cascadeForce` only
 * names steps already in the job, so a forced `steps: ["structure"]` has never reached
 * `arc`, and the resulting stale arc loses entries **in silence** — the join in
 * `buildArcColumn` is by exact block range, and an entry matching no node is simply
 * not drawn.
 *
 * **Blocks, tree and metadata — and the definition now lives in
 * src/source-hash.ts.** This was the first stage to get all three right, and on
 * 2026-08-31 the other five article-reading stages were completed against it, so
 * the body moved to `articleFingerprint` where all six can share one definition
 * rather than six that are free to drift. The canonical string is unchanged, so
 * every `arc.json` already on a shelf keeps its fingerprint. Why each third is
 * there — and the one head line it knowingly does not cover — is written up
 * there; this name stays because it is what the arc's own callers ask for.
 *
 * A *missing* `meta.json` is a distinct input rather than an error, because
 * `generateArc` tolerates one.
 *
 * GPT Sol raised the metadata half on 2026-08-29. **The reason given at the time
 * was wrong** and is corrected here: it cited the reading view's rename, which is
 * a shelf override (`shelf.json`, `articles.title_override`) that no generator
 * reads. What really moves this head is a re-extraction — the title, byline and
 * site are stage 2's, and they change when the page does.
 * docs/plans/260829f-defer-arc-and-rename-hierarchy.md § 2.1.
 */
export function inputFingerprint(
  blocks: readonly BlockFingerprint[],
  tree: Tree,
  meta: MetaFingerprint | null,
): string {
  return articleFingerprint(blocks, tree, meta);
}

/**
 * Is this arc still about this article?
 *
 * Three questions, and the artefact already answered two of them before this
 * function existed — `version` and `generator` have been on `Arc` all along, and
 * nothing compared them. The third is the new one.
 *
 * **An arc with no `sourceHash` is stale, not current.** Every `arc.json` written
 * before 2026-08-29 is in that state, and reading absent as current is precisely how
 * the original hole survived: "we cannot tell" and "we checked and it matches" are
 * different answers, and only one of them justifies skipping a model call.
 */
export function isStale(
  arc: Arc,
  blocks: readonly BlockFingerprint[],
  tree: Tree,
  meta: MetaFingerprint | null,
): boolean {
  if (!arc.sourceHash) return true;
  if (arc.version !== PROMPT_VERSION) return true;
  /* By generation, not by string: an arc Opus wrote on a high-powered article
     is current against Sonnet and the other way round (plan 260930f). */
  if (!sameGenerator(arc.generator, CAPABLE_MODEL)) return true;
  return arc.sourceHash !== inputFingerprint(blocks, tree, meta);
}

/**
 * Read the model's answer, fence, preamble, sign-off and all.
 *
 * `parseJsonAnswer`, never a bare `JSON.parse` — src/parse-json.ts has the
 * reasoning, and the short version is that nothing in this file logs and that is
 * not enough, because a thrown error is logged where it is caught and V8 quotes
 * the input in it.
 */
function parseJson(raw: string): { arc: string[] } {
  const parsed = parseJsonAnswer<unknown>(raw, "the arc response");
  /* The schema sent to the provider is not runtime validation. In particular,
     an object with a model-supplied `length` must never reach the count
     diagnostic, which is certified as authored for Sentry below. */
  if (
    typeof parsed !== "object" || parsed === null || !("arc" in parsed) ||
    !Array.isArray(parsed.arc) || !parsed.arc.every((sentence: unknown) => typeof sentence === "string")
  ) throw new ArcShapeMismatch();
  return { arc: parsed.arc };
}

/** The one closed array shape the prompt asks for and `buildArc` consumes. */
export const ARC_OUTPUT_SCHEMA = {
  type: "object",
  properties: { arc: { type: "array", items: { type: "string" } } },
  required: ["arc"],
  additionalProperties: false,
} as const;

validateAnthropicJsonSchema(ARC_OUTPUT_SCHEMA);
assertNoBlockIdEnums(ARC_OUTPUT_SCHEMA, []);

export interface ArcRun {
  arc: Arc;
  /** Which model wrote it. `CAPABLE_MODEL` is private here, and the queue logs what an arc cost. */
  model: string;
  parts: TreeNode[];
  blocks: number;
  inputTokens: number;
  outputTokens: number;
  /* What the cache did on this call. Reported next to the token counts because
     a cache that has silently stopped hitting is indistinguishable from one that
     is working — same answer, no error, a bigger bill.
     docs/reusable/silent-success.md. */
  cacheReadTokens: number;
  cacheWriteTokens: number;
  elapsedMs: number;
}

/**
 * Stage 5b over one article: one model call, or two when the first answer
 * cannot be used, and the arc it returns.
 *
 * **It writes nothing.** It used to drop `arc.json` next to the tree it was
 * written against, which works on a laptop and cannot work through a store that
 * puts the artefact in a Postgres column — so the caller writes now:
 * src/pipeline.ts through the store, `main()` below to the directory it was
 * given. docs/plans/260831b-finish-the-database-move.md § Stage 2.
 *
 * It no longer reads anything either. The three artefacts it is written from
 * arrive together as one `Article` (src/article-input.ts), so the bytes it
 * generates from are the same bytes its `stamp` fingerprinted — on a laptop
 * those were the same file, and through a job-scoped `/tmp` they were not.
 *
 * Exported because two callers run this stage and they must not drift —
 * `main()` below, and the ingest queue in the server process (src/pipeline.ts).
 */
export async function generateArc(opts: {
  article: Article;
  onProgress?: (detail: string) => void;
  /** Cancel the call. The queue passes its job's signal — src/jobs.ts. */
  signal?: AbortSignal;
  /**
   * Mark the article as a cache breakpoint.
   *
   * **Off by default, because a cache write costs 1.25x and a prefix nobody
   * reads never earns it back.** Each of these stages makes one call per run, so
   * none of them caches anything for itself; the entry only pays off if a stage
   * with the same renderer, effort and output schema runs behind it, inside the
   * 5-minute TTL. No current peer has Arc's schema (`ARTICLE_OUTPUT_FORMAT` in
   * src/pipeline.ts). Ordinary ingest stops at `arc` — the thread, glossary and summary
   * are things a reader asks for later — so on the normal path that reader never
   * arrives, and marking unconditionally was a premium paid on every article
   * against a read that does not come. src/jobs.ts sets this from the steps the
   * job actually has left. Raised by GPT Sol's review, 2026-08-26; see
   * docs/project/prompt-caching.md.
   */
  cacheArticle?: boolean;
  /** Which capable model writes it — the article's High-powered AI setting (plan 260930f). */
  power: ModelPower;
  /** When the claim ends, so a second call is not started without room for it. `StepContext.deadlineAt`. */
  deadlineAt?: number;
}): Promise<ArcRun> {
  /* `meta` is `null` when the article has no metadata, and that is a state
     rather than a failure — the head of the prompt simply loses its lines, and
     the fingerprint below is handed the same `null` the prompt was. Whoever
     built the `Article` resolved it; nothing here re-reads it, because two
     resolutions of "is there metadata" are two answers waiting to differ.
     src/article-input.ts. */
  const { blocks, tree, meta } = opts.article;
  /* **The argument, not the apparatus.** Applied here at the call site rather
     than inside `articleText`/`articleWithIds`, and that is the whole care in
     this line: the two builders look like the seam between automatic and asked
     work and they are not — `ideas` is automatic and sends ids, while
     `explain`, `search` and `converse` are *asked* and send ids too. Filtering
     inside the builders would be right three times and would silently leave
     `ideas` summarising the bibliography. src/block-policy.ts. */
  const evidence = blocks.filter(isBodyEvidence);
  const parts = partsOf(tree);
  const started = Date.now();

  /* One sentence per part, so the answer is small and stays small — a dozen
     parts is a few hundred tokens. What is not small is the article this stage
     reads to write them, and the model's reasoning over it comes out of the
     same allowance as the answer. That is what the 16,000 typed here before
     could not survive: not a long arc, a long article. See src/token-budget.ts,
     and docs/postmortems/260826a-toc-max-tokens.md for the run that found it. */
  const answerTokens = 300 + parts.length * 80;
  const maxTokens = budgetFor("arc", answerTokens);

  /* The request itself, wrapped: a 429/401/etc from the SDK is not caught
     anywhere upstream of here, and the installed SDK builds `Error.message`
     from the upstream error body — the one place it can echo back part of
     what we sent, which is the whole article. See src/anthropic-call.ts.

     The client is built by `streamMessage`, which also sets `logLevel: "off"`
     — a privacy setting rather than a preference. The SDK has a logger of its
     own that defaults to `console` and reads `ANTHROPIC_LOG` from the
     environment; at `debug` it prints the outgoing request — **which is the
     whole article** — and, for a non-JSON error response, the raw upstream
     body. Neither goes through Pino, so neither can be redacted, and
     `anthropicCallFailed` never sees them. See docs/project/logging.md. */
  const ask = async (attempt = ""): Promise<Anthropic.Message> => {
    let message: Anthropic.Message;
    try {
      const call = streamMessage("arc", withMessagesJsonSchema({
        max_tokens: maxTokens,
        thinking: { type: "adaptive" },
        output_config: { effort: effortFor("arc") },
        /* Article first, instructions second — the cache prefix starts at the top of
           the request, so anything stage-specific ahead of the article stops two
           stages ever matching. docs/plans/260826g-prompt-caching.md. */
        system: [
          {
            type: "text" as const,
            text: articleText(meta, evidence),
            ...(opts.cacheArticle ? { cache_control: { type: "ephemeral" as const } } : {}),
          },
          { type: "text" as const, text: SYSTEM },
        ],
        messages: [{ role: "user", content: renderPrompt(tree) }],
      }, ARC_OUTPUT_SCHEMA), { power: opts.power, ...(opts.signal ? { signal: opts.signal } : {}) });

      if (opts.onProgress) {
        const report = opts.onProgress;
        let chars = 0;
        let last = 0;
        call.onText((delta) => {
          chars += delta.length;
          const now = Date.now();
          if (now - last < 500) return;
          last = now;
          report(`${attempt}${parts.length} parts, ${Math.round(chars / 1000)}k characters so far`);
        });
      }

      /* `call.finalMessage()`, never `call.stream.finalMessage()` — the wrapper is
         what records what this call cost. The stream's own method works and
         records nothing. See src/messages-stream.ts. */
      message = await call.finalMessage();
    } catch (err) {
      throw anthropicCallFailed(err);
    }
    return message;
  };
  const read = (message: Anthropic.Message): Arc =>
    buildArc(
      parseJson(finishedText(message, "arc", maxTokens, answerTokens)).arc,
      tree,
      tree.slug,
      inputFingerprint(blocks, tree, meta),
      opts.power,
    );

  /* **An answer with the wrong number of sentences is asked for once more.**
     The count is refused rather than guessed at (`buildArc`), and until
     2026-12-24 the one refusal ended the job: 10 sentences for 9 parts, 1 call
     in 12 on the article measured. Once, never a loop, on `structure`'s terms:
     only for an answer that arrived whole and cannot be read (a truncation, a
     refusal and a transport error keep their own handling), not after an abort,
     and only with room left in the claim.
     docs/plans/261224a-failed-jobs-on-the-shelf-what-each-was-and-three-fixes.md. */
  const messages = [await ask()];
  let arc: Arc;
  try {
    arc = read(messages[0]!);
  } catch (first) {
    if (!isUnusableAnswer(first) || opts.signal?.aborted) throw first;
    const left = opts.deadlineAt === undefined ? Infinity : opts.deadlineAt - Date.now();
    if (left < reaskReserveMs(Date.now() - started)) throw unusable(first);
    log("pipeline").warn({ slug: tree.slug, err: first }, "the arc could not be used; asking for it once more");
    opts.onProgress?.("the first answer could not be used; asking again");
    const second = await ask("asking again: ");
    messages.push(second);
    try {
      arc = read(second);
    } catch (err) {
      throw isUnusableAnswer(err) ? unusable(err) : err;
    }
  }
  const spent = (tokens: (usage: Anthropic.Usage) => number | null): number =>
    messages.reduce((sum, m) => sum + (tokens(m.usage) ?? 0), 0);

  return {
    arc,
    model: generatorFor(opts.power),
    parts,
    blocks: blocks.length,
    inputTokens: spent((u) => u.input_tokens),
    outputTokens: spent((u) => u.output_tokens),
    cacheReadTokens: spent((u) => u.cache_read_input_tokens),
    cacheWriteTokens: spent((u) => u.cache_creation_input_tokens),
    elapsedMs: Date.now() - started,
  };
}

/**
 * The step's failure when no usable arc came back. **A miscount goes to Sentry
 * with its two numbers**, because the log that held them is gone in a day and
 * the next person to ask what went wrong will ask later than that. A
 * `MalformedJson`'s message is written for the log, so it stays there.
 */
function unusable(err: Error): Error {
  return stageFailure(ARC_UNUSABLE, err instanceof ArcCountMismatch ? { authored: err.message } : err.message);
}
