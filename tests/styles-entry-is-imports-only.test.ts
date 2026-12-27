/**
 * **`src/web/styles.css` is a manifest, not a stylesheet.**
 *
 * It was 15,489 lines until 2026-09-06, when it became an ordered list of 37
 * `@import`s — one per semantic sheet under `src/web/styles/`, in the order the
 * rules were in before the split, because **the import order IS the cascade
 * order** (docs/plans/260906d-make-style-ownership-visible-and-a-new-mode-fail-to-compile.md).
 *
 * The file's whole value is that it says the load order at the top, in one
 * screen. A rule written into it takes that away: the reader can no longer see
 * the order without scrolling past whatever was added, and the next person adds
 * theirs below that.
 *
 * **This checks the top-level NODES, not "does it contain a style rule."** The
 * weaker version passes an `@media` or `@supports` block dropped between two
 * imports, which is exactly the shape somebody reaches for when they want "just
 * one small responsive tweak here" — and it carries rules inside it. GPT Sol,
 * reviewing the plan, 2026-09-06.
 *
 * ## What this is NOT about
 *
 * It is **not** portability to a plain, spec-conformant CSS pipeline, and an
 * earlier draft of the plan claimed it was. Under the CSS specification an
 * `@import` following any style rule is invalid and dropped — but Tailwind
 * inlines it *positionally* instead (measured 2026-09-06 against Tailwind's own
 * `compile()`), so under the pipeline we actually run, a late import is not a
 * correctness bug. And the tree is not portable anyway: `tailwind.css` already
 * places `@custom-variant` rules before its own `@import "./styles.css"`.
 *
 * So this guard is about **ownership and a visible load order**, which is worth
 * having on its own. Changing bundlers is a separate import-prelude review.
 */

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ENTRY = "src/web/styles.css";
const css = readFileSync(ENTRY, "utf8");

/**
 * The top-level nodes, with comments and whitespace removed.
 *
 * A hand scan rather than a CSS parser: the file is meant to be trivial, and a
 * parser dependency to check that a file stayed trivial is the wrong trade. If
 * this ever needs one, the file has stopped being a manifest.
 */
function topLevelNodes(source: string): string[] {
  const nodes: string[] = [];
  let buf = "";
  let depth = 0;
  let inComment = false;
  let inString: string | null = null;

  for (let i = 0; i < source.length; i++) {
    const two = source.slice(i, i + 2);
    if (inComment) {
      if (two === "*/") {
        inComment = false;
        i++;
      }
      continue;
    }
    const ch = source[i] as string;
    if (inString) {
      buf += ch;
      if (ch === "\\") {
        buf += source[i + 1] ?? "";
        i++;
      } else if (ch === inString) inString = null;
      continue;
    }
    if (two === "/*") {
      inComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      buf += ch;
      continue;
    }
    if (ch === "{") depth++;
    if (ch === "}") {
      depth--;
      if (depth === 0) {
        nodes.push(`${buf}{…}`.trim());
        buf = "";
        continue;
      }
    }
    if (ch === ";" && depth === 0) {
      nodes.push(buf.trim());
      buf = "";
      continue;
    }
    buf += ch;
  }
  const tail = buf.trim();
  if (tail !== "") nodes.push(tail);
  return nodes.filter((n) => n !== "");
}

/**
 * The brand palette, which has to be the first node in the file.
 *
 * `styles/tokens.css` (the brand palette, shared with nothing else) is a
 * different file from `styles/tokens.css` under `src/web/` (the semantic layer
 * over it). The brand one has to come first or the semantic layer reads names
 * nothing has defined yet.
 */
const BRAND_TOKENS = '@import "../../styles/tokens.css"';

/**
 * **The sheets, in the order they load — written out here, by hand, on
 * purpose.**
 *
 * This list is the expectation; `src/web/styles.css` is the implementation. It
 * used to be neither: the check read the directory and sorted both sides, so
 * **import order was not checked at all**. GPT Sol moved `glossary.css` below
 * `timeline.css` and `reception.css` on 2026-09-06 and every test here stayed
 * green — reversing the equal-specificity `.gloss-quiet` / `.tl-thin` /
 * `.rcp-empty` overrides and silently breaking the phone layout's padding.
 *
 * **The order IS the cascade**, so it needs an independent witness rather than
 * a restatement of the thing it is meant to witness. Sorted directory contents
 * agree with any permutation.
 *
 * Adding a sheet therefore means a deliberate edit here, at a chosen position.
 * That is the cost and it is the point: choosing where a sheet lands in the
 * cascade is a decision, and it should be made once, visibly, by a person.
 */
const MANIFEST = [
  "tokens.css",
  "shell.css",
  /* Shared close geometry before every component sheet, whose later rules own
     colour and shape but deliberately no width, height or padding. Plan 261002i. */
  "close.css",
  /* The finger's invisible 40px target for any small control, beside the close
     cross's; early, so a component's own `position` comes later and wins.
     Plan 261007h § F5a. */
  "tap-target.css",
  "crumbs.css",
  "table.css",
  "prose.css",
  "spine.css",
  "tooltip.css",
  /* SharePie's own rules, before quiz.css and shell.css's facts, which size
     it where each sits. Plan 261025j. */
  "share-pie.css",
  "annotations.css",
  "dock.css",
  "design-page.css",
  "mode-band.css",
  "glossary.css",
  "prose-hover-card.css",
  "footnotes.css",
  "dock-fit.css",
  "dock-quick-search.css",
  "search.css",
  "referee.css",
  "summary.css",
  "chat-actions.css",
  "profile.css",
  "diagram.css",
  "dialogs.css",
  "gutter.css",
  "ideas.css",
  "diagram-sketch.css",
  "diagram-illustrated.css",
  "diagram-drift.css",
  "narrow-window.css",
  "lightbox.css",
  "structure-list.css",
  /* Straight after Structure's list, and the position is a claim rather than a
     convenience: the two sheets share no selector — `.mode-band.struct` against
     `.mode-band.strl` — so the cascade cannot decide anything between them,
     and putting them adjacent is what says the pair is meant to be read
     together. Since 2026-09-10 they are the two faces of one mode, Structure —
     its list and its columns — so neither goes without the other.
     docs/plans/260910g-structure-mode-subsumes-outline.md. */
  "structure-mode.css",
  "quotes.css",
  "timeline.css",
  /* Before the two sheets that place its mark: `.origin-chat` is complete
     here, and reception.css and bibliography.css add placement only. */
  "origin-chat.css",
  "reception.css",
  /* After the two `.gloss`-with-a-class-beside-it sheets it borrows from, and
     setting nothing they set on the same element — bibliography.css's header. */
  "bibliography.css",
  /* After bibliography.css, and for its reason: `.faq` is `.gloss` with a class
     beside it, borrowing glossary.css and timeline.css, and setting nothing they
     set on the same element — faq.css's header. */
  "faq.css",
  /* After faq.css, and for its reason: `.expl` is `.gloss` with a class
     beside it, borrowing glossary.css, timeline.css and faq.css's shapes, and
     setting nothing they set on the same element — explanations.css's header. */
  "explanations.css",
  /* After faq.css, and for its reason: `.skim` is `.gloss` with a class
     beside it, and sets nothing the sheets it borrows from set on the same
     element — skim.css's header. */
  "skim.css",
  "quiz.css",
  /* Marginalia's column. Shares no selector with its neighbours, so its place
     is only "after the reader's own sheets": `.reader`'s padding-right here
     must win over shell.css's. */
  "marginalia.css",
  "feedback.css",
  "site.css",
  /* Indifferent to its position, unlike the sheet below it: two rules, both
     selecting `.changelog-release > summary`, which nothing else in the tree
     mentions. `/changelog` is chrome rather than reading view, so it sits beside
     the marketing sheet above it. docs/project/website-text.md § The open-source
     page is the neighbouring work; the sheet's own header says why two lines of
     CSS need a file at all (we import no preflight, so a `<summary>` still
     arrives with the browser's disclosure triangle).

     **It said "last" until it met `logo-animations.css` at a merge**, where both
     sheets had been appended to the end of the manifest on separate branches.
     Only one of them had a reason to be there, so this one moved — the whole
     value of writing this list by hand is that a position is a claim somebody
     made, and two sheets cannot both be last. */
  "changelog.css",
  /* **Late, and the position is the point.** The wordmark's hover animations
     have to beat `.logo`, `.logo-home` and `.dock-home`, which are set in
     dock.css and dock-fit.css far above — so loading this late is what lets a
     one-class animation rule win against them without an `!important` or a
     specificity war.

     It is also what made the base rule's first draft wrong, which is the
     "check what the sheets either side override" this message asks for:
     `.spya-anim { position: relative }` and `.logo-home { position: fixed }`
     have identical specificity, so loading second meant the corner wordmark
     left the corner for as long as a reader pointed at it. The rule is now
     `.spya-anim:not(.logo-home)`. docs/project/design-logo.md § The traps. */
  "logo-animations.css",
  /* Last so these document-wide attributes win over component sheets: the
     root size is the baseline for all rem type, and a top-layer dialog needs
     its dimming rule after the dialog's own appearance. Plan 261019g. */
  "reading-comfort.css",
  /* The bar a view-as tab draws, and the `--safe-top` it adds. Its own
     selectors (`.view-as-bar`, `:root[data-view-as]`) are named nowhere
     else, so its place in this list is free. Plan 261019n § Part 3. */
  "view-as.css",
];

/**
 * The one shape a sheet import may take: bare, relative, `./styles/`, `.css`.
 *
 * **No trailing qualifier, and that is the whole of it.** `@import` takes a
 * media query, a `layer()`, a `supports()` — and every one of them is a way to
 * make a whole sheet apply somewhere it was never meant to, from a line that
 * still reads as an ordinary import. Sol added `@import "./styles/table.css"
 * print;` and every guard here stayed green while **every table rule in the app
 * became print-only**.
 *
 * The layer is inherited from `tailwind.css`'s single `@import "./styles.css"
 * layer(app)` (see that file's header); a second one written here would be the
 * bug, not the fix.
 */
const SHEET_IMPORT = /^@import "\.\/styles\/([a-z0-9-]+\.css)"$/;

describe("the stylesheet entry point is an import manifest", () => {
  const nodes = topLevelNodes(css);

  it("has nodes to check", () => {
    /* The vacuity guard. A scanner that finds nothing agrees with every
       assertion below, and would do so most loudly on the day somebody empties
       this file. */
    expect(nodes.length, `no top-level nodes parsed out of ${ENTRY} — the scanner is broken`)
      .toBeGreaterThan(30);
  });

  it("contains nothing but the two shapes of import it is allowed", () => {
    /* `startsWith("@import")` was the check until 2026-09-06, and it is not one:
       it accepts a typo (`@important;` starts with `@import`), an external
       `@import "https://…"`, a path outside `src/web/styles/` that no
       `readerCss()` test would ever read, and any qualifier at all. Sol landed
       all four at once and nothing here noticed. Exact shapes instead — an
       allowlist, so the failure mode of a new syntax is a red test rather than
       a silent hole. */
    const strays = nodes.filter(
      (n, i) => !(i === 0 ? n === BRAND_TOKENS : SHEET_IMPORT.test(n)),
    );
    expect(
      strays,
      `${ENTRY} is the map of the cascade and must stay readable in one screen. Every node ` +
        `after the first has to be exactly \`@import "./styles/<sheet>.css";\` — no media ` +
        "query, no layer(), no supports(), no other path — and the first has to be " +
        `\`${BRAND_TOKENS};\`. Put the rule in the sheet that owns it under src/web/styles/, ` +
        "or add a new sheet, import it at the right position and name it in MANIFEST above — " +
        "the position IS the cascade order. See docs/project/design-css-overview.md.",
    ).toEqual([]);
  });

  it("imports the brand tokens before any of the reading-view sheets", () => {
    expect(nodes[0], "the first import is no longer the brand palette").toBe(BRAND_TOKENS);
  });

  it("loads the sheets in exactly the order MANIFEST gives", () => {
    const imported = nodes
      .map((n) => SHEET_IMPORT.exec(n)?.[1])
      .filter((v): v is string => v !== undefined);

    expect(
      imported,
      "the load order in styles.css no longer matches MANIFEST in this file. The order IS the " +
        "cascade: two sheets of equal specificity are decided by which loaded second. If the " +
        "move was deliberate, say so by editing MANIFEST — and check what the sheets either " +
        "side of the new position override.",
    ).toEqual(MANIFEST);
  });

  it("imports every sheet that exists under src/web/styles/, and nothing that does not", () => {
    /* The other direction, and the one MANIFEST cannot give on its own: read the
       directory, because a sheet added to the folder and never imported is dead
       CSS that nobody notices. Sorted, deliberately — order is the assertion
       above's job, and this one is about existence. */
    const present = readdirSync("src/web/styles")
      .filter((f) => f.endsWith(".css"))
      .sort();

    expect(
      [...MANIFEST].sort(),
      "every .css under src/web/styles/ must be named by MANIFEST exactly once — an " +
        "unimported sheet is dead, and an import with no file behind it fails the build",
    ).toEqual(present);
  });
});

/**
 * **tailwind.css's own local imports: exactly three, each in its own layer.**
 *
 * `styles.css` into `app`; `voices.css` into `voices`, after `app` and before
 * `utilities`, so a voice beats every component rule and a `tw:font-*` still
 * beats a voice (plan 261025k § 2); and `button-tone.css` into `tone`, the one
 * layer declared after `utilities` (plan 261020z). A rule in `tone` beats every
 * `tw:` utility on whatever it matches, and a rule in `voices` every app rule,
 * so a fourth sheet slipped into either, or a layer moved, would change the
 * whole app's cascade from one line.
 */
describe("tailwind.css layers the reading view under the utilities, and the tone over them", () => {
  const tailwind = readFileSync("src/web/tailwind.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  it("declares the layers in the order the cascade needs", () => {
    expect(tailwind.match(/^@layer [^{;]+;/gm)).toEqual([
      "@layer theme, base, app, voices, utilities, tone;",
    ]);
  });

  it("imports exactly styles.css into app, voices.css into voices and button-tone.css into tone", () => {
    expect(tailwind.match(/^@import "\.[^"]*"[^;]*;/gm)).toEqual([
      '@import "./styles.css" layer(app);',
      '@import "./voices.css" layer(voices);',
      '@import "./button-tone.css" layer(tone);',
    ]);
  });
});

/**
 * **The other way in, which the CSS-side rules could never see.**
 *
 * Everything above walks `@import` edges, so it reasons only about sheets that
 * `styles.css` already reaches. A component can load a sheet without going
 * through any of it — `import "./styles/table.css";` in a `.tsx` — and GPT
 * Sol's F24 is that nothing stopped it: `tests/client-imports.test.ts` allows
 * any specifier that resolves inside `src/web`, which that one does.
 *
 * What it costs is not a duplicate but a **layer**. `tailwind.css` names the
 * cascade layers in order and pulls the reading view in as
 * `@import "./styles.css" layer(app)`; a sheet imported straight from a
 * component arrives **unlayered**, and unlayered rules beat every layered one
 * whatever their specificity. So Table's rules would quietly start winning
 * against things written to override them, and nothing would look wrong until
 * a page did.
 *
 * The rule is therefore flat, and the tree already obeys it: **the only
 * stylesheet a TypeScript file may import is `src/web/tailwind.css`**, the one
 * entry point that establishes the layers. One file does (`main.tsx`; the eleven
 * preview entries that also did were deleted on 2026-09-11); no other spelling is
 * legal.
 */
describe("no component loads a stylesheet behind the entry point's back", () => {
  const ALLOWED = "./tailwind.css";

  it("imports no CSS from TypeScript except the layered entry point", () => {
    const files = execFileSync(
      "git",
      ["ls-files", "src", "--", "*.ts", "*.tsx"],
      { encoding: "utf8" },
    )
      .split("\n")
      .filter(Boolean);

    const offenders: string[] = [];
    let seen = 0;
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/(?:^|\n)\s*import\s*["']([^"']+\.css)["']/g)) {
        const spec = m[1];
        if (spec === undefined) continue;
        seen++;
        if (spec !== ALLOWED) offenders.push(`${file} → ${spec}`);
      }
    }

    /* The scanner first. If the import spelling ever changes, this finds
       nothing and the assertion below passes over a tree full of offenders —
       the shape this whole file exists to refuse. */
    /* The floor was 5 while the eleven preview entries each imported it; they
       were deleted on 2026-09-11 (599904a5) and `main.tsx` is the one legal
       importer left, so the floor is the one import that must always exist. */
    expect(seen, "no CSS imports found at all, so the scan is not working").toBeGreaterThan(0);

    expect(
      offenders,
      `only ${ALLOWED} may be imported from TypeScript. It is the file that declares the ` +
        "cascade layers and pulls the reading view in as layer(app); a sheet imported " +
        "straight from a component arrives UNLAYERED, and unlayered rules beat every " +
        "layered one whatever their specificity. Add the sheet to src/web/styles.css at " +
        "the position it belongs in the cascade instead.",
    ).toEqual([]);
  });
});
