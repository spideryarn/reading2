/**
 * **Is this document a site's bot check, rather than the page behind it?** — a
 * registry of pages that say so themselves, in machine-readable markup.
 *
 * This is **C1** of
 * docs/plans/260904e-extraction-repair-evals-and-llm-post-processing.md, built by
 * docs/plans/261006c-a-bot-check-page-is-refused-by-its-own-markup.md. Stage 2
 * already had a floor on *how much* text a page has (src/extract.ts §
 * `capabilityFloor`), and for a month that floor stood in for this: both walls
 * in the corpus happened to be short. hal.science's is not. Its check explains
 * itself in 1,034 characters of well-formed prose, so it was published as an
 * article titled *"Making sure you're not a bot!"*, and a published article
 * spends a reader's slot. No number separates that page from a short real one;
 * what separates them is *what the page is*, and that is this file's question.
 * docs/postmortems/261006c-a-size-floor-stood-in-for-a-recogniser-of-kind.md.
 *
 * **An entry reads markup, never wording.** Every entry is an element the
 * challenge's own software writes for its own script to read. Visible text is
 * not evidence: `acx.html` says *"just a moment"* twice, and an article about
 * these checks quotes all of their sentences. So nothing here looks at a title,
 * a phrase or a length, and nothing here is a regex over the bytes — a page
 * that shows the markup in a code sample has it as *text*, and the parsed DOM
 * is what knows the difference. tests/extract-challenge-page.test.ts holds one
 * negative control per way of getting this wrong.
 *
 * **What a match claims, said narrowly**: *this page is one the provider
 * generated, or one built to look like it.* Not that no other page could ever
 * carry the element (GPT Sol, 2026-10-06).
 *
 * **Adding an entry**: when a challenge page is seen that clears the floor, or
 * one under it that a reader is shown the wrong sentence for, and with its
 * fixture. An entry written without a captured page is a guess about
 * somebody else's markup. **AWS WAF's and the "Client Challenge" are the
 * second kind** (2026-10-17): both were refused already, by Readability or the
 * floor, with sentences that send the reader back to the address; named here,
 * they get `[jb-bot-check]` and the Upload button —
 * docs/plans/261017b-a-refused-site-the-free-copy-and-the-bookmarklet-after-greg-s-reply.md.
 * **LiteSpeed's and OpenReview's are too** (2026-12-24, plan 261224a): both
 * sat on Greg's shelf for a month as "not enough on the page".
 * The rest of this paragraph is 2026-10-06's measurement. Cloudflare's, reCAPTCHA's, hCaptcha's and the
 * *"enable JavaScript"* shells have no entry because none was seen clearing
 * the floor: of 109 walled addresses fetched on 2026-10-06, 61 never passed
 * stage 1 (mostly a 403), and every bot check among the rest was unreadable,
 * under the floor (the largest at 306 characters), or Anubis. One machine, one
 * User-Agent —
 * docs/investigations/261006c-which-bot-check-walls-clear-the-floor-through-our-fetcher.md.
 *
 * **An entry is fitted to the pages it was written from, and a provider's
 * software has versions.** The one page that run found over the floor and
 * unrecognised was Anubis again, an older version whose page lacks the element
 * the entry read. So an entry may hold more than one shape, each with its own
 * captured page.
 * docs/postmortems/261006j-a-recogniser-fitted-to-one-sample-of-a-versioned-page.md.
 */

/** Whose check it is. For the log and the eval; the reader's sentence does not name it. */
export type ChallengeProvider = "anubis" | "aws-waf" | "client-challenge" | "litespeed" | "openreview";

/**
 * **The document is a bot check** — stage 2's third typed refusal, beside
 * `ReadabilityRefused` and `TooLittleTextToRead` (src/extract.ts).
 *
 * A type and not a sentence, for the reason `ReadabilityRefused`'s docstring
 * records: src/pipeline.ts classifies on `instanceof`. The message is the
 * log's. What the reader is shown is `documentIsABotCheck` in src/messages.ts.
 */
export class ChallengePage extends Error {
  readonly provider: ChallengeProvider;
  constructor(provider: ChallengeProvider) {
    super(`The document is a bot check (${provider}), not the page it stands in front of.`);
    this.name = "ChallengePage";
    this.provider = provider;
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * **Is there a `<script id=… type="application/json">` whose parsed text passes?**
 *
 * *Is there one*, not *is the first one*: ids are not unique in pages as they
 * are found, and `getElementById` answers with the first element of that id,
 * so an unrelated element in front would hide the real one —
 * docs/postmortems/261006k-a-first-id-match-hid-a-later-valid-script.md.
 */
function hasJsonScript(doc: Document, id: string, passes: (payload: unknown) => boolean): boolean {
  for (const el of doc.querySelectorAll(`[id="${id}"]`)) {
    /* Preserve the old element predicate: CSS's script selector also matches
       SVG and MathML scripts, whose tagName is lowercase in parsed HTML. */
    if (el.tagName !== "SCRIPT") continue;
    if ((el.getAttribute("type") ?? "").trim().toLowerCase() !== "application/json") continue;
    let payload: unknown;
    try {
      payload = JSON.parse(el.textContent ?? "");
    } catch {
      continue;
    }
    if (passes(payload)) return true;
  }
  return false;
}

/**
 * **Anubis, the challenge in the page** (v1.26, v1.27 and `devel`, as seen).
 *
 * The page carries the challenge it is setting as
 * `<script id="anubis_challenge" type="application/json">`, a JSON object with
 * a `rules` object and a `challenge` object, which its own script reads. All
 * of that is required: the element, the type that makes it data rather than
 * code, and the two fields — a script of that id holding `{}` is not a
 * challenge. Captured from hal.science on 2026-10-06:
 * evals/extraction/fixtures/hal_anubis.html.
 */
function isAnubisWithItsChallenge(doc: Document): boolean {
  return hasJsonScript(
    doc,
    "anubis_challenge",
    (payload) => isObject(payload) && isObject(payload["rules"]) && isObject(payload["challenge"]),
  );
}

/** Where every Anubis install serves the script that solves its check, after whatever prefix the install sits under. */
const ANUBIS_SOLVER_PATH = "/.within.website/x/cmd/anubis/static/js/main.mjs";

/**
 * **Anubis, the challenge fetched afterwards** (v1.15, as seen).
 *
 * The older page has no `anubis_challenge` element: its script asks the server
 * for the challenge once it is running. What the page does carry, and both are
 * required:
 *
 * - `<script id="anubis_version" type="application/json">` holding a non-empty
 *   JSON string. It says *Anubis wrote this page*.
 * - a `<script type="module">` whose `src` has a path ending
 *   `ANUBIS_SOLVER_PATH`. It is the script that solves the check, so it says
 *   *and this page is a challenge*, not some other page Anubis writes.
 *
 * **The path is matched by its ending**, because an install may sit under a
 * prefix (sourceware.org serves it from `/git/.within.website/…`), and the
 * query string (`?cacheBuster=…`) is not part of it.
 *
 * **The `src` is read as the attribute and never resolved against the
 * document.** An uploaded copy has no address, so its base is `about:blank`,
 * and a root-relative path does not resolve against that; the copy a reader is
 * told to save and upload would be the one missed (GPT Sol, 2026-10-06).
 * `attributeUrl`, below, reads it that way for every entry since 2026-10-17.
 *
 * Captured from bugs.winehq.org on 2026-10-06:
 * evals/extraction/fixtures/winehq_anubis.html. Versions between v1.15 and
 * v1.26 were not seen.
 */
function isAnubisFetchingItsChallenge(doc: Document): boolean {
  if (!hasJsonScript(doc, "anubis_version", (version) => typeof version === "string" && version !== "")) return false;
  for (const el of doc.querySelectorAll("script[src]")) {
    if ((el.getAttribute("type") ?? "").trim().toLowerCase() !== "module") continue;
    if (attributeUrl(el, "src")?.pathname.endsWith(ANUBIS_SOLVER_PATH)) return true;
  }
  return false;
}

/**
 * **Anubis** (a proof-of-work check a browser's script has to solve): either
 * of the two shapes its page has been seen in. Every newer page captured
 * carries both; the older one carries only the second.
 */
function isAnubis(doc: Document): boolean {
  return isAnubisWithItsChallenge(doc) || isAnubisFetchingItsChallenge(doc);
}

/**
 * **The path and host of a URL attribute, read off the attribute and never
 * resolved against the document** — the rule 261006f's F1 set for the Anubis
 * solver, here shared. An uploaded copy has `about:blank` as its base, so
 * resolving would miss exactly the copy a reader is told to upload; the
 * made-up base is there only so `URL` will split host, path and query. A
 * relative attribute gets the made-up host, which no entry asks for. An
 * attribute it cannot parse is `null`, a non-match.
 */
function attributeUrl(el: Element, name: string): { hostname: string; pathname: string } | null {
  try {
    const { hostname, pathname } = new URL(el.getAttribute(name) ?? "", "https://challenge.invalid/");
    return { hostname, pathname };
  } catch {
    return null;
  }
}

/** Is there an HTML element of this tag (uppercase, so SVG and MathML are out) with this exact id that passes? */
function hasElementWithId(doc: Document, tagName: string, id: string, passes: (el: Element) => boolean = () => true): boolean {
  for (const el of doc.querySelectorAll(`[id="${id}"]`)) {
    if (el.tagName === tagName && passes(el)) return true;
  }
  return false;
}

/**
 * **AWS WAF's challenge page** (seen at ieeexplore.ieee.org).
 *
 * The page loads the WAF's own `challenge.js` and renders the check into an
 * empty `<div id="challenge-container">`. Both are required, and both are read
 * from the parsed DOM:
 *
 * - an HTML `<script>` whose `src` has a host ending `.token.awswaf.com` and a
 *   path ending `/challenge.js`. **Alone it is not a challenge page**: a site
 *   that integrates the WAF's JavaScript SDK loads the same script on its real
 *   pages to get a token. So it says *the WAF's code is here*, and
 * - a `<div id="challenge-container">`, which says *and this page is the
 *   check*.
 *
 * The host is the evidence, so a root-relative `src` (which has none) does not
 * match; the path is matched by its ending because the directories before it
 * are per-install ids. `window.gokuProps = …` is script text, so not read.
 *
 * Captured 2026-10-17, through `fetchDocument`, which IEEE answers with a 202
 * and this 2,058-byte `text/html` page (3 of 3 with its HTML `Accept` header;
 * only a request with no `Accept` header gets an empty 202 body —
 * docs/investigations/261017a-evidence/ieee-status.txt):
 * evals/extraction/fixtures/ieee_aws_waf.html. Under the floor,
 * and declined by Readability, so it was refused before, but with a sentence
 * that sent the reader back to the address — docs/plans/261017b-a-refused-site-the-free-copy-and-the-bookmarklet-after-greg-s-reply.md.
 */
function isAwsWafChallenge(doc: Document): boolean {
  if (!hasElementWithId(doc, "DIV", "challenge-container")) return false;
  for (const el of doc.querySelectorAll("script[src]")) {
    if (el.tagName !== "SCRIPT") continue;
    const src = attributeUrl(el, "src");
    if (src && src.hostname.endsWith(".token.awswaf.com") && src.pathname.endsWith("/challenge.js")) return true;
  }
  return false;
}

/** The stylesheet in the Client Challenge's asset directory: `/_fs-ch-<token>/assets/styles.css`, the whole path. */
const CLIENT_CHALLENGE_STYLES = /^\/_fs-ch-[A-Za-z0-9]+\/assets\/styles\.css$/;

/**
 * **The page titled "Client Challenge"** (seen at link.springer.com and
 * www.jstor.org, byte-identical, the same token in both). **Its vendor is not
 * confirmed**: nothing on the page names one, and the `fs` in its asset
 * directory is a guess at best, so the provider is named after the page.
 *
 * Its scripts are added by its own inline script, so they are not in the
 * markup; what is, and both are required:
 *
 * - an HTML `<link>` whose `rel` includes `stylesheet` and whose `href` has the
 *   path `/_fs-ch-<token>/assets/styles.css`, all of it (`CLIENT_CHALLENGE_STYLES`;
 *   the token was 16 letters and digits). It says *this page is the
 *   challenge's own*;
 * - a `<div id="loading-error" role="alert">`, the element that script shows
 *   when its code fails to load. It says *and it is the check*.
 *
 * Captured 2026-10-17 through `fetchDocument`:
 * evals/extraction/fixtures/springer_client_challenge.html. 209 characters of
 * article text, so the floor refused it before, with a sentence that sent the
 * reader back to the address — docs/plans/261017b-a-refused-site-the-free-copy-and-the-bookmarklet-after-greg-s-reply.md.
 */
function isClientChallenge(doc: Document): boolean {
  const isAlert = (el: Element): boolean => (el.getAttribute("role") ?? "").trim().toLowerCase() === "alert";
  if (!hasElementWithId(doc, "DIV", "loading-error", isAlert)) return false;
  for (const el of doc.querySelectorAll("link[href]")) {
    if (el.tagName !== "LINK") continue;
    const rel = (el.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
    if (!rel.includes("stylesheet")) continue;
    const href = attributeUrl(el, "href");
    if (href && CLIENT_CHALLENGE_STYLES.test(href.pathname)) return true;
  }
  return false;
}

/**
 * **LiteSpeed's "Bot Verification" page** (seen at fleursdumal.org).
 *
 * The web server answers for the site with a form that posts to its own
 * address. Both are required, on one element: an HTML `<form
 * id="lsrecaptcha-form">` whose `action` has the path `/.lsrecap/recaptcha`.
 * The widget inside is not read, because the server can be set to several
 * (this page carried an ALTCHA one).
 *
 * Captured 2026-12-24 through `fetchDocument`:
 * evals/extraction/fixtures/fleursdumal_litespeed.html. 54 characters of
 * article text, so the floor refused it before, with a sentence that sent the
 * reader back to the address —
 * docs/plans/261224a-failed-jobs-on-the-shelf-what-each-was-and-three-fixes.md.
 */
function isLiteSpeedCheck(doc: Document): boolean {
  return hasElementWithId(
    doc,
    "FORM",
    "lsrecaptcha-form",
    (form) => attributeUrl(form, "action")?.pathname === "/.lsrecap/recaptcha",
  );
}

/**
 * **OpenReview's own page around Cloudflare Turnstile**, which every
 * `openreview.net` address redirects us to (`/challenge?redirect=…`).
 *
 * **Turnstile alone is not a bot-check page**: ordinary pages put the widget
 * on a comment or contact form. So all three are required:
 *
 * - an HTML `<script>` from `challenges.cloudflare.com` under `/turnstile/`;
 * - a `<div class="cf-turnstile">` whose `data-callback` is `onSolve`, the
 *   function this page's own script defines to carry the reader onwards;
 * - a link to `/login` with a `redirect` in its query, the page's other way
 *   past itself.
 *
 * Captured 2026-12-24 through `fetchDocument`:
 * evals/extraction/fixtures/openreview_challenge.html. 146 characters of
 * article text, refused by the floor before, as LiteSpeed's was.
 */
function isOpenReviewCheck(doc: Document): boolean {
  const some = (selector: string, passes: (el: Element) => boolean): boolean =>
    [...doc.querySelectorAll(selector)].some(passes);
  return (
    some("script[src]", (el) => {
      const src = attributeUrl(el, "src");
      return el.tagName === "SCRIPT" && src?.hostname === "challenges.cloudflare.com" && src.pathname.startsWith("/turnstile/");
    }) &&
    some('.cf-turnstile[data-callback="onSolve"]', (el) => el.tagName === "DIV") &&
    some('a[href^="/login?redirect="]', (el) => el.tagName === "A")
  );
}

/** The registry. A `Record` over the union, so a new provider cannot be named and left out. */
const RECOGNISERS: Record<ChallengeProvider, (doc: Document) => boolean> = {
  anubis: isAnubis,
  "aws-waf": isAwsWafChallenge,
  "client-challenge": isClientChallenge,
  litespeed: isLiteSpeedCheck,
  openreview: isOpenReviewCheck,
};

/**
 * The refusal for this document, or `null` when it is not a challenge page any
 * entry knows.
 *
 * **Hand it the source as it arrived**, before `prepareDocument` and before
 * Readability: both rewrite the document, and Readability removes every
 * `<script>`. src/extract.ts § `readingArm` and `provenanceArm` both do.
 */
export function challengeIn(doc: Document): ChallengePage | null {
  for (const provider of Object.keys(RECOGNISERS) as ChallengeProvider[]) {
    if (RECOGNISERS[provider](doc)) return new ChallengePage(provider);
  }
  return null;
}
