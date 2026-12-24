/**
 * **Europe PMC's JATS, turned into a page stage 2 reads.**
 *
 * docs/plans/261018j-a-refused-paper-read-from-europe-pmc-and-a-saved-page-keeps-its-address.md
 * § Stage 1, GPT Sol's S5 (what is refused before parsing), S7 (the head) and
 * S8 (what the six real papers need). The fixtures are the six papers of the
 * 261017a sample that have a free copy, as Europe PMC served them on
 * 2026-10-18, whole: tests/fixtures/europe-pmc/. `hand-written.xml` there is
 * not a real paper: it holds shapes those six do not (plan 261224h, J1).
 */
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readArticle, runExtract } from "../src/extract.js";
import { JatsRefused, jatsToHtml } from "../src/jats.js";

const MATHML = "http://www.w3.org/1998/Math/MathML";
const PAPERS = ["PMC4595480", "PMC5828643", "PMC7357184", "PMC10393405", "PMC10767750", "PMC8005924"] as const;
const xmlOf = (pmcid: string) => readFileSync(new URL(`./fixtures/europe-pmc/${pmcid}.xml`, import.meta.url), "utf8");

/** The source, parsed the way the converter parses it, and the page it made, parsed as a browser would. */
function both(pmcid: string) {
  const xml = xmlOf(pmcid);
  const source = new JSDOM(xml, { contentType: "application/xml" }).window.document;
  const html = jatsToHtml(xml, pmcid);
  const page = new JSDOM(html).window.document;
  return { source, html, page };
}

const squash = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "");

/** What the converter leaves out on purpose: nothing inside these is the article's prose. */
const LEFT_OUT = ["supplementary-material", "journal-meta", "processing-meta", "permissions", "author-notes", "media"];

describe.each(PAPERS)("%s", (pmcid) => {
  const { source, html, page } = both(pmcid);

  it("keeps the text of every paragraph it means to keep", () => {
    const text = squash(page.body.textContent);
    const article = source.documentElement;
    const kept = [...article.getElementsByTagName("p")].filter((p) => {
      for (let el: Element | null = p; el !== null; el = el.parentElement) {
        if (LEFT_OUT.includes(el.localName)) return false;
        if (el.localName === "front" && p.closest("abstract") === null) return false;
        if (el.localName === "abstract" && el.getAttribute("abstract-type") === "teaser") {
          return [...article.getElementsByTagName("abstract")].every((a) => a.getAttribute("abstract-type") === "teaser");
        }
      }
      return true;
    });
    expect(kept.length).toBeGreaterThan(10);
    const missing = kept.filter((p) => !text.includes(squash(p.textContent)));
    expect(missing.map((p) => (p.textContent ?? "").slice(0, 80))).toEqual([]);
  });

  it("nests its headings without skipping a level, under one h1", () => {
    const levels = [...page.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) => Number(h.localName.slice(1)));
    expect(levels[0]).toBe(1);
    expect(levels.filter((l) => l === 1)).toHaveLength(1);
    for (const [i, level] of levels.entries()) {
      if (i > 0) expect(level - (levels[i - 1] ?? 1), `heading ${i}`).toBeLessThanOrEqual(1);
    }
    expect([...page.querySelectorAll("h2")].length).toBeGreaterThan(2);
  });

  it("draws every figure from the open-data bucket, never the thumbnail", () => {
    const figs = source.getElementsByTagName("fig").length;
    const figures = [...page.querySelectorAll("figure")].filter((f) => f.querySelector("figcaption") !== null);
    expect(figures.length).toBeGreaterThanOrEqual(figs);
    const srcs = [...page.querySelectorAll("img")].map((img) => img.getAttribute("src") ?? "");
    expect(srcs.length).toBeGreaterThan(0);
    for (const src of srcs) {
      expect(src).toMatch(new RegExp(`^https://pmc-oa-opendata\\.s3\\.amazonaws\\.com/${pmcid}\\.\\d+/[^/]+$`));
      expect(src).not.toMatch(/\.gif$/);
    }
  });

  it("renders each reference once, where it stands, and every citation of one links to it", () => {
    const refs = [...source.getElementsByTagName("ref")];
    expect(refs.length).toBeGreaterThan(10);
    for (const ref of refs) {
      const id = ref.getAttribute("id") ?? "";
      expect(page.querySelectorAll(`li[id="${id}"]`), id).toHaveLength(1);
    }
    expect(source.getElementsByTagName("ref-list").length).toBeGreaterThan(0);
    const links = [...page.querySelectorAll('a[href^="#"]')];
    expect(links.length).toBeGreaterThan(0);
    for (const a of links) expect(page.getElementById((a.getAttribute("href") ?? "").slice(1)), a.outerHTML).not.toBeNull();
  });

  it("copies no markup and no attribute from the XML", () => {
    const allowed = new Set(["id", "href", "src", "alt", "colspan", "rowspan", "charset", "name", "content", "property", "display", "encoding", "mathvariant", "stretchy", "width", "displaystyle", "fence", "separator", "lspace", "rspace", "accent", "linethickness", "columnalign", "form", "movablelimits", "largeop", "symmetric"]);
    for (const el of page.querySelectorAll("*")) {
      for (const attr of el.attributes) expect(allowed, `${el.localName}[${attr.name}]`).toContain(attr.name);
    }
    expect(html).not.toMatch(/<script|\sxlink:|\son[a-z]+="/i);
  });

  it("is read by stage 2 with its own title, authors, date and journal", async () => {
    const url = `https://europepmc.org/article/PMC/${pmcid}`;
    const meta = source.getElementsByTagName("article-meta")[0];
    const title = squash(meta?.getElementsByTagName("article-title")[0]?.textContent);
    const result = await runExtract({ html, url, slug: `europepmc-${pmcid.toLowerCase()}` });
    expect(squash(result.meta.title)).toBe(title);
    expect(result.meta.authors?.length).toBeGreaterThan(0);
    expect(result.meta.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(result.meta.siteName).toBe(source.getElementsByTagName("journal-title")[0]?.textContent?.trim());
    const doi = [...(meta?.getElementsByTagName("article-id") ?? [])].find((a) => a.getAttribute("pub-id-type") === "doi");
    expect(result.ownIds).toContain(`doi:${doi?.textContent?.toLowerCase()}`);
  });
});

describe("the six papers' particulars (S8)", () => {
  it("finds the authors of a contrib-group whose contribs carry no type", () => {
    const { page } = both("PMC10393405");
    const authors = [...page.querySelectorAll('meta[name="citation_author"]')].map((m) => m.getAttribute("content"));
    expect(authors).toEqual(["Kaitlyn M L Cramb", "Dayne Beccano-Kelly", "Stephanie J Cragg", "Richard Wade-Martins"]);
    expect(page.querySelectorAll('meta[name="citation_author_institution"]').length).toBeGreaterThan(0);
  });

  it("dates the BMJ paper by its electronic date, not its collection's year", () => {
    const { page } = both("PMC8005924");
    expect(page.querySelector('meta[property="article:published_time"]')?.getAttribute("content")).toBe("2021-03-29");
  });

  it("gives a print date with no day its first", () => {
    const { page } = both("PMC4595480");
    expect(page.querySelector('meta[property="article:published_time"]')?.getAttribute("content")).toBe("2015-10-01");
  });

  it("rebuilds bare MathML in its namespace, all 17 formulas", () => {
    const { page } = both("PMC7357184");
    const maths = [...page.getElementsByTagNameNS(MATHML, "math")];
    expect(maths).toHaveLength(17);
    for (const math of maths) {
      expect(math.querySelector("*")?.namespaceURI).toBe(MATHML);
      expect((math.textContent ?? "").trim()).not.toBe("");
    }
  });

  it("draws a table that is only a picture as a figure", () => {
    const { page } = both("PMC10767750");
    const table3 = page.getElementById("tbl3");
    expect(table3?.localName).toBe("figure");
    expect(table3?.querySelector("img")?.getAttribute("src")).toMatch(/^https:\/\/pmc-oa-opendata\.s3\.amazonaws\.com\/PMC10767750\.1\//);
    expect(page.querySelectorAll("table").length).toBeGreaterThan(0);
  });

  it("keeps a table's spans", () => {
    const { page } = both("PMC7357184");
    expect(page.querySelector('th[colspan="2"]')).not.toBeNull();
  });

  it("places a floats-group's figures in the text and the version's directory from pmcid-ver", () => {
    const { page } = both("PMC4595480");
    const figure = page.getElementById("fig0005");
    expect(figure?.querySelector("img")?.getAttribute("src")).toBe("https://pmc-oa-opendata.s3.amazonaws.com/PMC4595480.1/gr1.jpg");
    /* After the paragraph that cites it, not at the end. */
    expect(figure?.previousElementSibling?.querySelector('a[href="#fig0005"]')).not.toBeNull();
  });
});

/* ------------------------------------------------------------------ *
 * Built, never copied
 * ------------------------------------------------------------------ */

const article = (body: string, front = "") =>
  `<?xml version="1.0"?><article xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:mml="http://www.w3.org/1998/Math/MathML"><front><article-meta><title-group><article-title>T</article-title></title-group>${front}</article-meta></front><body>${body}</body></article>`;

describe("what the converter builds", () => {
  it("escapes text, and carries no element or attribute of the source's own", () => {
    const html = jatsToHtml(
      article(
        '<p onclick="x()" style="x">&lt;script&gt;alert(1)&lt;/script&gt; <ext-link xlink:href="javascript:alert(1)">bad</ext-link> <ext-link xlink:href="https://ok.example/a">good</ext-link> <script>no</script></p>',
      ),
      "PMC1",
    );
    const page = new JSDOM(html).window.document;
    expect(page.querySelector("script")).toBeNull();
    expect(page.querySelector("[onclick], [style]")).toBeNull();
    expect([...page.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["https://ok.example/a"]);
    expect(page.body.textContent).toContain("<script>alert(1)</script>");
  });

  it("treats a figure's file name as one opaque, encoded path segment, extension or none", () => {
    const html = jatsToHtml(
      article('<fig id="f1"><label>Figure 1</label><graphic xlink:href="fig one"/></fig><fig id="f2"><graphic xlink:href="../../x?y#z"/></fig>'),
      "PMC1",
    );
    const srcs = [...new JSDOM(html).window.document.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    expect(srcs).toEqual([
      "https://pmc-oa-opendata.s3.amazonaws.com/PMC1.1/fig%20one",
      "https://pmc-oa-opendata.s3.amazonaws.com/PMC1.1/..%2F..%2Fx%3Fy%23z",
    ]);
  });

  it("splits a paragraph around a block it holds", () => {
    const html = jatsToHtml(article("<p>before<list><list-item><p>item</p></list-item></list>after</p>"), "PMC1");
    const body = new JSDOM(html).window.document.querySelector("article");
    expect([...(body?.children ?? [])].slice(1).map((c) => `${c.localName}:${c.textContent}`)).toEqual(["p:before", "ul:item", "p:after"]);
  });

  it("drops MathML attributes outside its allowlist and an annotation-xml", () => {
    const html = jatsToHtml(
      article('<p><inline-formula><mml:math><mml:mi mathvariant="bold" href="javascript:x" onclick="y">x</mml:mi><mml:annotation-xml encoding="text/html"><b>no</b></mml:annotation-xml></mml:math></inline-formula></p>'),
      "PMC1",
    );
    const mi = new JSDOM(html).window.document.getElementsByTagNameNS(MATHML, "mi")[0];
    expect(mi?.getAttribute("mathvariant")).toBe("bold");
    expect(mi?.attributes).toHaveLength(1);
    expect(html).not.toContain("annotation-xml");
  });

  it("carries TeX where the JATS has it, without the LaTeX document around it", () => {
    const html = jatsToHtml(
      article(
        "<p>See <inline-formula><alternatives><tex-math>\\documentclass{article}\\begin{document}$x^2$\\end{document}</tex-math><mml:math><mml:msup><mml:mi>x</mml:mi><mml:mn>2</mml:mn></mml:msup></mml:math></alternatives></inline-formula>.</p>",
      ),
      "PMC1",
    );
    const annotation = new JSDOM(html).window.document.getElementsByTagNameNS(MATHML, "annotation")[0];
    expect(annotation?.getAttribute("encoding")).toBe("application/x-tex");
    expect(annotation?.textContent).toBe("x^2");
  });

  it("refuses pathological nesting before the recursive converter sees it", () => {
    const nested = `${"<unknown>".repeat(2_000)}words${"</unknown>".repeat(2_000)}`;
    expect(() => jatsToHtml(article(`<p>${nested}</p>`), "PMC1")).toThrowError(
      expect.objectContaining({ reason: "too-large" }),
    );
  });
});

/* ------------------------------------------------------------------ *
 * Shapes the six papers do not hold (plan 261224h, J1)
 * ------------------------------------------------------------------ */

describe("the hand-written paper", () => {
  const html = jatsToHtml(xmlOf("hand-written"), "PMC1");
  const page = new JSDOM(html).window.document;
  const described = (front: string) =>
    new JSDOM(jatsToHtml(article("<p>x</p>", front), "PMC1")).window.document
      .querySelector('meta[name="description"]')
      ?.getAttribute("content");

  it("describes itself by its abstract's opening sentences, and stage 2 takes that as the excerpt", async () => {
    /* Not the web summary, the picture's caption or a heading; the formula
       once; whole sentences, and `E.` is not the end of one. */
    const opening =
      "Moss is often said to grow on the north side of walls, but the claim is seldom tested by anybody with a ruler. We measured moss cover on 412 walls in E. Anglia, with depth d2 recorded for each.";
    const { meta } = await runExtract({ html, url: "https://europepmc.org/article/PMC/PMC1", slug: "x" });
    expect(meta.excerpt).toBe(opening);
  });

  it("cuts an opening sentence that is too long at a word, and says so", () => {
    const cut = described(`<abstract><p>${"moss ".repeat(200)}ends.</p></abstract>`);
    expect(cut).toMatch(/^(moss )+moss…$/);
    expect(cut?.length).toBeLessThanOrEqual(300);
    expect(cut?.length).toBeGreaterThan(250);
    expect(described(`<abstract><p>${"壁".repeat(900)}</p></abstract>`)).toBe(`${"壁".repeat(299)}…`);
  });

  it("does not take an initial or `et al.` for a sentence's end", () => {
    const long = "and then a good deal more about the walls ".repeat(7);
    expect(described(`<abstract><p>Short one. We follow Lee et al. The ${long}.</p></abstract>`)).toBe("Short one.");
    expect(described(`<abstract><p>Short one. We went to E. Anglia ${long}.</p></abstract>`)).toBe("Short one.");
  });

  it("writes no description for a paper with no abstract", () => {
    expect(described("")).toBeUndefined();
  });

  it("leaves registry numbers out of an affiliation, and a group's members out of its name", async () => {
    const { meta } = await runExtract({ html, url: "https://europepmc.org/article/PMC/PMC1", slug: "x" });
    expect(meta.authors).toEqual([
      {
        name: "Ada Example",
        affiliations: ["Department of Bryology, University of Nowhere, Nowhere, UK", "Institute of Walls, Nowhere, UK"],
      },
      { name: "The Wall Survey Consortium", affiliations: [] },
    ]);
  });

  it("gives each of a table's footnotes its own paragraph, its label first", () => {
    const wrapper = page.getElementById("t1")?.parentElement;
    expect([...(wrapper?.children ?? [])].slice(1).map((p) => `${p.localName}:${p.textContent}`)).toEqual([
      "p:Cover is the mean of three readings.",
      "p:CI = confidence interval.",
      "p:a Serbia and Montenegro were visited twice.",
      "p:Both visits are included.",
      "p:b One wall fell down.",
    ]);
  });

  it("does not split a paragraph around the footnote inside it", () => {
    expect(page.getElementById("p1")?.textContent).toMatch(/^Walls stand.*for generations.*and it is printed.*without a source\.$/);
  });

  it("keeps every id of a reference, apart from the one before it", () => {
    const words = (id: string) => page.getElementById(id)?.textContent;
    expect(words("r1")).toMatch(/ 10\.5555\/damp\.2013 23746901 PMC7159289$/);
    expect(words("r2")).toMatch(/ 10\.5555\/dry\.2014 23746902 \(PMC7159290\)$/);
  });
});

describe("J1 review regressions", () => {
  const converted = (front: string, body = "<p>Body prose.</p>") =>
    new JSDOM(jatsToHtml(article(body, front), "PMC1")).window.document;
  const description = (page: Document) => page.querySelector('meta[name="description"]')?.getAttribute("content");

  it("keeps translated abstracts and chooses the main abstract for its description", () => {
    const page = converted('<trans-abstract xml:lang="fr"><title>Résumé</title><p>Texte français.</p></trans-abstract><abstract><p>Main abstract.</p></abstract>');
    expect(page.body.textContent).toContain("Texte français.");
    expect(description(page)).toBe("Main abstract.");
    expect(description(converted('<trans-abstract xml:lang="en"><p>Only abstract.</p></trans-abstract>'))).toBe("Only abstract.");
  });

  it.each(["en", "en-GB", "EN"])("uses the article's language (%s) when repeated abstracts put the translation first", (lang) => {
    const xml = article("<p>Body.</p>", '<abstract xml:lang="fr"><p>Texte français.</p></abstract><abstract xml:lang="en"><p>English opening.</p></abstract>')
      .replace("<article xmlns:", `<article xml:lang="${lang}" xmlns:`);
    const page = new JSDOM(jatsToHtml(xml, "PMC1")).window.document;
    expect(description(page)).toBe("English opening.");
    expect(page.body.textContent).toContain("Texte français.");
  });

  it("keeps graphical abstracts without taking their captions as the prose blurb", () => {
    const picture = '<abstract abstract-type="graphical"><p><inline-graphic xlink:href="ga.jpg"/>Picture caption.</p></abstract>';
    const page = converted(`${picture}<abstract><p>Prose opening.</p></abstract>`);
    expect(page.querySelectorAll("img")).toHaveLength(1);
    expect(description(page)).toBe("Prose opening.");
    const teaser = converted(`${picture}<abstract abstract-type="teaser"><p>Only prose opening.</p></abstract>`);
    expect(teaser.body.textContent).toContain("Only prose opening.");
    expect(description(teaser)).toBe("Only prose opening.");
  });

  it("places a shared float after the first visible abstract citation in source order", () => {
    const xml = article("<p>Body.</p>", '<abstract abstract-type="teaser"><p>First <xref rid="f">figure</xref>.</p></abstract><abstract abstract-type="graphical"><p>Later <xref rid="f">figure</xref>.</p></abstract>')
      .replace("</article>", '<floats-group><fig id="f"><label>Figure 1</label><caption><p>Figure caption.</p></caption></fig></floats-group></article>');
    const page = new JSDOM(jatsToHtml(xml, "PMC1")).window.document;
    const abstracts = page.querySelectorAll("article > section");
    expect(abstracts[0]?.querySelector("#f")).not.toBeNull();
    expect(abstracts[1]?.querySelector("#f")).toBeNull();
    expect(page.querySelectorAll("#f")).toHaveLength(1);
    expect([...abstracts].map((a) => a.querySelector("p")?.textContent)).toEqual(["First figure.", "Later figure."]);
  });

  it("renders an abstract label once and excludes it from the description", () => {
    const page = converted('<abstract><label>A</label><title>Abstract</title><sec><title>Methods</title><p>Opening.</p></sec></abstract>');
    expect(page.querySelector("article > section")?.textContent).toBe("A AbstractMethodsOpening.");
    expect(description(page)).toBe("Opening.");
  });

  it("does not leave a link targeting a suppressed teaser", () => {
    const page = converted('<abstract abstract-type="teaser" id="teaser"><p>Short version.</p></abstract><abstract><p>Full abstract.</p></abstract>', '<p>See <xref rid="teaser">the teaser</xref>.</p>');
    expect(page.body.textContent).not.toContain("Short version.");
    expect(page.querySelector('a[href="#teaser"]') === null).toBe(true);
  });

  it("keeps TeX in the article but only presentation maths in a plain text description", () => {
    const page = converted('<abstract><p>Compute <inline-formula><tex-math>\\frac{x}{y}</tex-math></inline-formula> for <italic>every</italic> wall.</p></abstract>');
    expect(page.querySelector("annotation")?.textContent).toBe("\\frac{x}{y}");
    expect(description(page)).toBe("Compute [formula] for every wall.");
    expect(description(converted('<abstract><p>We use &lt;italic&gt;moss&lt;/italic&gt;.</p></abstract>'))).toBe("We use moss.");
  });

  it("does not stop at an honorific or figure abbreviation", () => {
    const long = "about the walls ".repeat(40);
    for (const opening of ["We consulted Dr. Smith", "We show Fig. 1"]) {
      const cut = description(converted(`<abstract><p>${opening} ${long}.</p></abstract>`));
      expect(cut).toContain(opening);
      expect(cut).toMatch(/…$/);
      expect(cut?.length).toBeLessThanOrEqual(300);
    }
  });

  it.each(["Next sentence.", "🕷 Next sentence."])("keeps a complete sentence at the description limit before %s", (next) => {
    const first = `${"A".repeat(299)}.`;
    expect(description(converted(`<abstract><p>${first} ${next}</p></abstract>`))).toBe(first);
  });

  it("keeps nested empty-maths placeholders in their original preorder", () => {
    const tex = '<mml:annotation encoding="application/x-tex">source</mml:annotation>';
    const page = converted(`<abstract><p>A <mml:math><mml:math>${tex}</mml:math><mml:math>${tex}</mml:math></mml:math> B <mml:math><mml:mi>x</mml:mi><mml:math>${tex}</mml:math></mml:math>.</p></abstract>`);
    expect(description(page)).toBe("A [formula] B x[formula].");
    expect(page.querySelectorAll("annotation")).toHaveLength(3);
  });

  it("bounds sentence segmentation even for a hostile long opening", () => {
    const segment = vi.spyOn(Intl.Segmenter.prototype, "segment");
    try {
      const cut = description(converted(`<abstract><p>${"x".repeat(100_000)}</p></abstract>`));
      expect(cut).toBe(`${"x".repeat(299)}…`);
      expect(segment.mock.calls.length).toBeGreaterThan(0);
      expect(Math.max(...segment.mock.calls.map(([input]) => input.length))).toBeLessThanOrEqual(303);
      const astral = description(converted(`<abstract><p>${"🕷".repeat(900)}</p></abstract>`));
      expect(astral).toMatch(/…$/);
      expect(astral).not.toMatch(/[\uD800-\uDFFF]/u);
    } finally {
      segment.mockRestore();
    }
  });

  it.each([false, true])("keeps table footnote labels and targets, grouped=%s", (grouped) => {
    const notes = '<fn id="ta"><label><sup>a</sup></label><p>First note.</p><p>Continuation.</p></fn><fn id="tb"><label>†</label><p>Second note.</p></fn>';
    const page = converted("", `<table-wrap id="t"><table><tr><td>1<xref ref-type="table-fn" rid="ta">a</xref><xref ref-type="table-fn" rid="tb">†</xref></td></tr></table><table-wrap-foot><title>Table notes</title>${grouped ? `<fn-group>${notes}</fn-group>` : notes}</table-wrap-foot></table-wrap>`);
    expect(page.body.textContent).toContain("Table notes");
    expect(page.getElementById("ta")?.textContent).toBe("a First note.");
    expect(page.getElementById("tb")?.textContent).toBe("† Second note.");
    expect(page.querySelectorAll('a[href="#ta"], a[href="#tb"]')).toHaveLength(2);
    expect(page.body.textContent?.match(/First note\./g)).toHaveLength(1);
    expect(page.body.textContent).toContain("Continuation.");
    expect(page.querySelectorAll("ol")).toHaveLength(0);
  });

  it("keeps table notes when the table itself is a picture", () => {
    const page = converted("", '<table-wrap><graphic xlink:href="table.jpg"/><table-wrap-foot><fn><label>*</label><p>Picture table note.</p></fn></table-wrap-foot></table-wrap>');
    expect(page.querySelectorAll("img")).toHaveLength(1);
    expect(page.body.textContent).toContain("* Picture table note.");
  });

  it("takes a collab's own affiliations out of its name without taking its members' affiliations", () => {
    const page = converted('<contrib-group><contrib><collab>Wall Consortium<xref ref-type="aff" rid="a1">1</xref><aff>Direct Institute</aff><contrib-group><contrib><name><surname>Jones</surname><given-names>Bob</given-names></name><aff>Member Institute</aff></contrib></contrib-group></collab></contrib><aff id="a1"><label>1</label><institution-id>registry-id</institution-id>Shared Institute</aff></contrib-group>');
    expect(page.querySelector('meta[name="citation_author"]')?.getAttribute("content")).toBe("Wall Consortium");
    expect([...page.querySelectorAll('meta[name="citation_author_institution"]')].map((m) => m.getAttribute("content"))).toEqual(["Direct Institute", "Shared Institute"]);
  });

  it("preserves every word around and inside an inline footnote through extraction", async () => {
    const prose = "Walls grow moss slowly, so the survey needs many years of patient observation. ".repeat(10);
    const html = jatsToHtml(article(`<p id="p1">${prose}Before<fn><p>Inside the note.</p></fn>after. ${prose}</p>`), "PMC1");
    const { extractedHtml } = await runExtract({ html, url: "https://example.test/a", slug: "x" });
    const text = new JSDOM(extractedHtml).window.document.body.textContent;
    expect(text).toContain("BeforeInside the note.after.");
    expect(text?.match(/Inside the note\./g)).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ *
 * S5: refused before parsing, and nothing fetched
 * ------------------------------------------------------------------ */

describe("what is refused before it is parsed (S5)", () => {
  let server: Server;
  let base = "";
  const hits: string[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      hits.push(req.url ?? "");
      res.end("<!ENTITY leak 'LEAKED'>");
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((done) => server.close(() => done()));
  });

  const refusal = (xml: string) => {
    try {
      jatsToHtml(xml, "PMC1");
      return null;
    } catch (err) {
      return err instanceof JatsRefused ? err.reason : err;
    }
  };
  const BODY = "<article><front/><body><p>x &e; y</p></body></article>";

  it("refuses an internal entity, which jsdom would otherwise expand", () => {
    expect(refusal(`<!DOCTYPE article [<!ENTITY e "boom">]>${BODY}`)).toBe("declarations");
    expect(refusal(`\uFEFF<!DoCtYpE article [\n<!EnTiTy % e "boom">\n]>${BODY}`)).toBe("declarations");
    expect(refusal(`<!DOCTYPE article PUBLIC "a" "b" [<!ENTITY e "boom">]>${BODY}`)).toBe("declarations");
  });

  it("refuses an external entity and an external parameter entity, and asks for neither", async () => {
    expect(refusal(`<!DOCTYPE article [<!ENTITY e SYSTEM "${base}/e">]>${BODY}`)).toBe("declarations");
    expect(refusal(`<!DOCTYPE article [<!ENTITY % p SYSTEM "${base}/p"> %p;]>${BODY}`)).toBe("declarations");
    expect(refusal(`<!DOCTYPE article SYSTEM "${base}/dtd">${BODY.replace("&e;", "")}`)).toBe("declarations");
    await new Promise((done) => setTimeout(done, 50));
    expect(hits).toEqual([]);
  });

  it("lets JATS's own PUBLIC doctype through, and fetches no DTD for it", async () => {
    const xml = `<!DOCTYPE article PUBLIC "-//NLM//DTD JATS (Z39.96) Journal Archiving and Interchange DTD v1.4//EN" "${base}/JATS.dtd">${article("<p>Fine.</p>").replace('<?xml version="1.0"?>', "")}`;
    expect(jatsToHtml(xml, "PMC1")).toContain("Fine.");
    await new Promise((done) => setTimeout(done, 50));
    expect(hits).toEqual([]);
  });

  it("refuses a second DOCTYPE, malformed XML, another root, and a body with no text", () => {
    const pub = '<!DOCTYPE article PUBLIC "a" "b">';
    expect(refusal(`${pub}${pub}${BODY}`)).toBe("declarations");
    expect(refusal("<article><body><p>x</body></article>")).toBe("parse");
    expect(refusal("<article><body><p>&nbsp;</p></body></article>")).toBe("parse");
    expect(refusal("<html><body><p>x</p></body></html>")).toBe("not-an-article");
    expect(refusal("<article><front/><body> </body></article>")).toBe("no-body");
    expect(refusal("<article><front/></article>")).toBe("no-body");
  });

  it("refuses a document past its element bound", () => {
    expect(refusal(`<article><body><p>x</p>${"<x/>".repeat(200_001)}</body></article>`)).toBe("too-large");
  });

  it("names nothing from the document in its message", () => {
    const err = new JatsRefused("parse");
    expect(err.message).toBe("The JATS document was refused: parse.");
  });
});

describe("readArticle over a converted page", () => {
  it("is not taken for a bot check or a short page", () => {
    const { html } = both("PMC5828643");
    const read = readArticle(html, "https://europepmc.org/article/PMC/PMC5828643");
    expect(read.refusal).toBeNull();
    expect(read.article?.title).toBe("Normal aging induces A1-like astrocyte reactivity");
  });
});
