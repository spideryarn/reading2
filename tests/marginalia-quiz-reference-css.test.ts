import { JSDOM } from "jsdom";
import { expect, it } from "vitest";
import { readerSheets } from "./helpers/stylesheets.js";

it("keeps space above reference evidence inside a real margin note", () => {
  /* The margin's paragraph reset competes with the shared Quiz styles.
     Preserve entry-point order and the actual ancestor that a bare QuizNote
     rendering omits. jsdom checks the cascade, not the 200px layout. */
  const css = readerSheets()
    .filter((sheet) => /\/(quiz|marginalia)\.css$/.test(sheet.path))
    .map((sheet) => sheet.css)
    .join("\n");
  const dom = new JSDOM(`<style>${css}</style>
    <div class="quiz-reference"><p class="quiz-evidence">Band evidence</p></div>
    <div class="marg-note"><div class="marg-quiz-answer"><div class="quiz-reference">
      <p class="quiz-reference-text">An answer from the article.</p>
      <p class="quiz-evidence">Where it comes from</p>
    </div></div></div>`);
  try {
    const [band, margin] = dom.window.document.querySelectorAll(".quiz-evidence");
    const bandGap = dom.window.getComputedStyle(band!).marginTop;
    expect(bandGap).toBe("0.45rem");
    expect(dom.window.getComputedStyle(margin!).marginTop).toBe(bandGap);
  } finally {
    dom.window.close();
  }
});
