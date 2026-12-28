# The marketing pages, and how to shoot them

Up: [design-css-overview.md](design-css-overview.md)

`/`, `/features` and — since 2026-09-04 — `/pricing`: the pages a stranger sees before they sign in.
This doc is the **how**: how the visual language works, how to take a screenshot that shows what it
is meant to show, and how to photograph the pages themselves without a lying picture.

**`/pricing` was the odd one out until then**, and it is worth knowing why it joined rather than
being left alone. It was a bare `<main class="max-w-3xl">` with a *← Back* link and no navigation,
so its content column started at x=360 where the other two start at x=168 — and because every
`--site-*` custom property is declared on `.site`, none of the language below was even available on
it. Joining the family is `className="site"`, `SiteNav here="pricing"`, a hero and
a `SiteFooter`; [website-text.md § The pricing page](website-text.md#the-pricing-page)
has the copy side of the same change.

The **what** lives elsewhere and is not repeated here. [positioning.md](positioning.md) is who the
pages speak to and whose words they use; [website-text.md](website-text.md) is the copy and the
contact address; [design-css-overview.md](design-css-overview.md) is the app-wide visual map that
this sits under.

## The pieces

| File | What's in it |
|---|---|
| [`src/web/LandingPage.tsx`](../../src/web/LandingPage.tsx) | `/` — the hero, the pictures, the bento, the plans, and a panel at the foot linking to `/login` |
| [`src/web/FeaturesPage.tsx`](../../src/web/FeaturesPage.tsx) | `/features` — every mode, grouped |
| [`src/web/PricingPage.tsx`](../../src/web/PricingPage.tsx) | `/pricing` — the plans, the buttons that buy them (a stranger's go to `/login`, the tier riding in `buy-intent.ts`), the FAQ |
| [`src/web/SignInPage.tsx`](../../src/web/SignInPage.tsx) | `/login` — the sign-in page, in the same `.site` shell since 2026-10-01 ([261001m](../plans/261001m-a-sign-in-page-of-its-own-signposted-from-the-signed-out-pages.md)); [auth.md](auth.md) owns what is in it |
| [`src/web/SiteBits.tsx`](../../src/web/SiteBits.tsx) | the furniture all three pages share, so they cannot drift into three — including the Experimental tag, which `Tile`, `Portrait` and `Showcase` draw from `MODE_CATALOG` when given a `mode` |
| [`src/web/DocumentPage.tsx`](../../src/web/DocumentPage.tsx) | not a marketing page: the shell of `/help`, `/changelog`, `/privacy`, `/contact` and `/opensource`, which borrows `SiteNav` (inside a `display: contents` `.site`) for a signed-out reader since 2026-10-07, and draws nothing above the page signed in, where the corner logo is |
| [`src/web/reveal-once.ts`](../../src/web/reveal-once.ts) | the `.site-reveal` fade-ins: marks a section shown the first time it enters, and is the only thing that ever hides one |
| [`src/web/SiteFooter.tsx`](../../src/web/SiteFooter.tsx) | the footer row, which these three pages share with every other page that mounts it — `tests/site-footer.test.tsx` § *the pages that mount it* holds the inventory, and is the only place it is written down. This cell used to put a count beside a list it does not own, which went stale exactly as this repo keeps finding. A wordmark, the caller's sentence and a colophon at one end, the links at the other. **One spacing measure since 2026-09-08**, when the `variant="marketing"` knob went — the redesigned row has mass of its own and no longer reads as a page cut off |
| [`src/web/PlanCards.tsx`](../../src/web/PlanCards.tsx) | the three plans, on all three pages — and, since 2026-09-04, the buttons that buy them on `/pricing` and `/profile` |
| [`src/web/PublicShowcase.tsx`](../../src/web/PublicShowcase.tsx) | the block on `/` and `/features` that sends a stranger to a real shared article — every link in it derived from `/read/public`'s own listing, so an unshared article leaves none behind ([public-shelf.md](public-shelf.md)) |
| [`src/web/shots.ts`](../../src/web/shots.ts) | every screenshot: file, pixel size, alt text |
| [`src/web/styles/site.css`](../../src/web/styles/site.css) § the site | the `site-*` classes — the whole visual language, in one file |

The 2026-09-03 redesign, including the posture Greg chose and the advice he chose it against, is
[260903g-redesign-the-signed-out-marketing-pages.md](../plans/260903g-redesign-the-signed-out-marketing-pages.md).

## Shooting a screenshot of the product

This is the part that goes wrong, and it went wrong in a way worth naming. Greg, 2026-09-03:

> Try and make sure each screenshot shows exactly what we're trying to show (e.g. I saw one
> screenshot that was about the Glossary, but it included an image above in the text, which might
> confuse the reader).

### One shot, one idea

**If anything in the frame is more eye-catching than the feature being named, the shot has failed.**
That is the whole rule; the rest is consequences of it.

- **No article figures, images, diagrams, tables or code blocks in the frame.** On a near-black
  screenshot a white box is the brightest thing on the page and the eye goes straight to it. This is
  the specific failure Greg named: four of the site's shots were of one essay at one scroll
  position, and a neuron diagram sat in every one of them — including the glossary card, which was
  *on top of* the white box it was competing with. Scroll to pure prose.
- **The feature must be unmissable and unambiguous.** A glossary shot needs the card open over dark
  prose with underlined terms visibly around it. A search shot needs several hits marked. A zoom
  shot needs columns that visibly differ in detail.
- **Nothing half-cut.** A panel sliced by the frame edge reads as a rendering bug.
- **Crop the dead space**, especially at the bottom. These are drawn at the full width of the page,
  so 100px of image height is 80px of scrolling for every reader, forever.
- **Nothing embarrassing**: no debug text, no error toast, no `undefined`, no real email address.

### Vary the article

Until 2026-09-03 nearly every picture on the site was of one essay, *The Mythology of AI
Consciousness*. A site whose every screenshot is the same piece looks like a product that has been
tried on one piece. Shoot different modes against different articles; the local library has enough.
Correctness of the frame still beats variety — if one article gives the only clean glossary card,
use it.

### The mechanics

Headless system Chrome driven by `playwright-core`, per
[browser-control.md](browser-control.md) — on the remote box that is the only option, and the
extension cannot follow you there. Sign in with
[`scripts/browser-sign-in.ts`](../../scripts/browser-sign-in.ts), which types into the real form as
the seeded local admin.

Viewport 1440×900 at `deviceScaleFactor: 2`, then downscale to about twice the width the image is
drawn at, then `pngquant --quality 65-92 --speed 1`. **PNG rather than JPEG**: small light text on a
near-black ground rings around every glyph as a JPEG, and a UI screenshot has few enough flat colours
that a quantised PNG is smaller anyway.

**A band-only portrait is the exception to 1440×900**, since 2026-10-06. The pages draw a portrait
about 350px wide, and the band is as wide as the window lets it be
([`layout.ts`](../../src/web/layout.ts) § `bandWidth`): 544px for Learn at 1440, so its text would
draw at two thirds of its size. Narrow the window until the band is close to 360px (916 wide, for
Learn), capture at 2×, and the file is 720 wide with nothing resampled. Stay above the width where
the band becomes a phone's cover sheet, and write the window you used in `shots.ts`.

**And 65-92 is where to start, not a limit.** A shot that is mostly flat background can come out
under the 20KB floor in `tests/landing-assets.test.ts`, which is there to catch a placeholder. If
the picture is right, raise the quality until it clears, and say so in `shots.ts`; `quiz.png` is
the one that needed it.

Assets are imported by `shots.ts` rather than dropped in `public/`, so Vite hashes them and a
redeploy cannot serve a stale one.

### When you retake one, three things move together

1. The bytes in `src/web/assets/`.
2. `w:` and `h:` in [`shots.ts`](../../src/web/shots.ts) — and `alt:`, if the picture now shows
   something else.
3. A green [`tests/landing-assets.test.ts`](../../tests/landing-assets.test.ts), which reads that
   file and checks every declared size against the PNG header on disk.

That test is not ceremony. An `<img>` with `width: 100%` uses its `width`/`height` attributes only to
reserve an aspect ratio, so a wrong pair is invisible jank — and worse, `height` is a *presentational
hint*, which is how a 1245×815 capture once drew 640px wide and still 815 tall, every letter in it
stretched 1.95×, on a page that otherwise looked completely fine. The story is in
[`tailwind.css`](../../src/web/tailwind.css)'s image block.

## Screenshotting the pages themselves, for review

**A full-page capture of these pages lies, twice, and an element capture lies a third way.** All
three are capture artifacts rather than page bugs, and all three are indistinguishable from real bugs
in a picture — which is the [silent-success](../reusable/silent-success.md) shape pointed at your own
eyes.

- **Every reveal below the first viewport comes back blank.** Playwright's `fullPage` stitches
  without really scrolling, so a section the reveal script is still waiting on (`data-reveal-waiting`,
  [`reveal-once.ts`](../../src/web/reveal-once.ts)) never enters the view and stays hidden. Until
  2026-10-07 the reveal was an `animation-timeline: view()` animation, which failed the same way.
- **Composited frames come back empty** — a screenshot inside a transformed element renders as its
  own background colour.
- **`locator.screenshot()` clips to the bounding box, and the raised plan card sticks out of its
  own.** The recommended card in [`PlanCards.tsx`](../../src/web/PlanCards.tsx) is lifted above the
  row by a negative margin (`tw:lg:-my-4`), which does not grow the box the clip is taken from — so
  the shot arrives with the RECOMMENDED label sliced off the top and the card looking like the
  design is broken. Found on 2026-09-04 while shooting the stage 2 evidence. Shoot the **viewport**
  and crop, or pass a `clip` with headroom above the element's `y`; a wrapper element with padding
  is the other answer, and it changes the thing you were photographing.

So: **capture one viewport at a time, scrolling between shots.** That is what a reader sees anyway.
If you must take a full-page shot, inject
`.site-reveal,.site-tilt,.site-nav{animation:none!important;transition:none!important;opacity:1!important;transform:none!important}`
first — the same override `@media print` carries, and for the same reason.

Before believing any of it, check the DOM rather than the picture: `naturalWidth`, `complete` and
computed `opacity` on every `img`. That is what settled it here, after half an hour of believing the
page was broken when it was not.

## The visual language, and the rules in it

All of it is `site-*` classes in one file, loaded last —
[`styles/site.css`](../../src/web/styles/site.css) — with the reasoning beside each rule. Five things there are
decisions rather than taste, and are the ones to preserve:

- **One glow per page.** Behind the hero, nowhere else. Every comparable site the research surveyed
  uses its gradient exactly once; repeated, it stops reading as emphasis and becomes wallpaper.
- **The hero tilt straightens as you scroll.** A tilted screenshot of a *reading* product is arguing
  against itself held still, so it arrives at an angle and is flat by the time you have read a
  sentence of the page.
- **Reveals and tilts are authored in their finished state**, with the motion layered on top only
  where it can run. The tilt is behind `@supports (animation-timeline: …)` — Firefox has not shipped
  scroll-driven animation, so anything authored the other way round is invisible content, not a
  missing flourish. The reveal is hidden only on a section
  [`reveal-once.ts`](../../src/web/reveal-once.ts) has marked as waiting, so no script, no
  `IntersectionObserver`, reduced motion or print all leave it visible.
- **A reveal happens once and stays.** Since 2026-10-07 a section rises in (a 600ms transition) the
  first time it enters the window and is then left alone; the scroll-driven version it replaced
  faded a section you had already read back out as you scrolled up past it. A section already on
  screen when the page opens is never hidden. Plan
  [261007h](../plans/261007h-design-system-refresh-controls-that-do-the-same-job-look-the-same-in-every-mode.md),
  F5c; `tests/reveal-once.test.ts`.
- **Depth comes from a hairline and an inset top highlight, not from a drop shadow.** A black shadow
  on a near-black page does almost nothing; the 1px lit top edge is what makes a dark screenshot read
  as a raised object. The app's own `--background` / `--card` / `--border` are three greys within
  0.13 of each other, which is why the site block stages its own surfaces in translucent white — and
  why those values must not be lifted into `tokens.css`.

**Landscape shots go full width, not into a two-column row beside their caption.** A 1440px capture
drawn 689px wide renders the app's own prose at 48% — legible as a texture, not as words. A page
selling careful reading cannot show unreadable reading.

**One piece of the language travels off these pages, and only one.** The `--site-*` custom
properties are declared on `.site` **and** on `.plan-cards`, because the price cards
([`PlanCards.tsx`](../../src/web/PlanCards.tsx)) are also drawn on `/profile`, from the billing rows.
Without those values there a `site-panel` is a transparent border over no fill and a
`site-cta-ghost` has no outline — which looks like a class somebody forgot to define rather than a
bug, so nobody reports it. The component carrying its own tokens is what makes it portable; giving
`/profile` a `.site` ancestor instead would have handed a panel inside the app the marketing page's
background as well. **Do not widen that list further** — the block stages its own surfaces precisely
because the app's own tokens cannot do this job, and a third selector on it is the beginning of the
site's look leaking into the reading view.

### The reduced-motion guard here is its own, and testing it needs care

`tailwind.css`'s global guard sets `animation-duration: 0.01ms !important`, which is the right
instrument for a time-driven animation and **does nothing whatever to a scroll-driven one**: CSS
Animations Level 2 treats a time duration on a scroll-progress timeline as `auto`, so the scroller
still drives it. The site block therefore carries its own `prefers-reduced-motion` block that turns
the animations *off*. Found by a cross-family review, 2026-09-03; the guard was present, documented,
and missed every piece of motion on the page.

The obvious check passes either way, which is the part worth remembering. Reading back
`animation-duration` returns `0.01ms` whether or not the animation is still running. **Assert on
`animation-name` and on `transform` instead**, in a Playwright context with
`reducedMotion: 'reduce'` — and assert that a `no-preference` context *differs*, or the check is
green for the wrong reason. Verified that way on 2026-09-03: `none` for tilt, reveal and nav under
`reduce`, and `site-untilt` / `site-rise` / `site-nav-settle` without it.

**The reveal left this story on 2026-10-07.** It is a time-based transition now, not a scroll-driven
animation, and `reveal-once.ts` hides nothing at all for a reader who asked for less motion — so the
check for it is that no `.site-reveal` carries `data-reveal-waiting` under `reduce`, and that some do
on a fresh load without it. The block in `site.css` still lists `.site-reveal` as a backstop.

## The copy is not yours to write

Every sentence on all three pages carries a comment naming its source, or `[tissue]` for the connecting
lines an agent wrote. Restructuring may move a sentence; it may not rewrite one.
[positioning.md § Whose words](positioning.md#whose-words) is the rule and Greg's reason for it.

And **a claim on these pages is checked against the code, never against a doc about the code**. The
page said "six diagrams" for a day, having been written from a doc, when there were four.

## Before you call it done

`npm run test:which -- --run` and `npm run typecheck`; `tests/landing-assets.test.ts` specifically if any picture
changed. Then look at all three pages at 1440 and at 390 wide, a viewport at a time, and ask of every
screen: *what is this screen for, and is that the thing the eye lands on?*
