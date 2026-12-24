# Refused is not refused for the right reason

Up: [postmortems.md](../project/postmortems.md).

Greg asked what the failures on his shelf were (`spya-bnembp`, 2026-11-24). Two were imports that had
been answered with a bot check. We refused both, correctly, and told him something else. The cards
sat there for four weeks. No article was damaged.

## What happened

`openreview.net` and `fleursdumal.org` each answered our fetcher with a page asking it to prove it was
human, with status 200. The capability floor refused them, because 146 and 54 characters are not an
article. Its sentence says there was not enough on the page and that this is *usually* a login wall
or an error page. The true sentence, `[jb-bot-check]`, already existed, and it also brings the Upload
button and the extension offer, which are what a reader can actually do.

## The class: a right verdict with the wrong reason

A check that only asks "was it refused?" is satisfied by any refusal. The reader is not: the reason
is the part they act on.

## Where it came from

`677404435` (2026-10-06) added [the registry](../../src/challenge-page.ts) for a page that *cleared* the
floor and was published as an article. Its rule was that a check the floor already refuses needs no
entry. On 2026-10-17 [261017b](../plans/261017b-a-refused-site-the-free-copy-and-the-bookmarklet-after-greg-s-reply.md)
found the same fault for IEEE and Springer and added those two, but the rule stayed in the doc, so
nobody looked for others.

## Why nothing went red

- The extraction corpus asserts that a not-an-article page is refused, and both would have been.
- The failure is of kind `blocked`, which is the site's doing and not a bug, so nothing treats it as
  one of ours to look at.
- An unrecognised bot check looks, to every check we have, exactly like a very short page.

## What would have caught it, ranked by ease against value

1. **Change the rule.** Done: [content-extraction.md](../project/content-extraction.md) now says an
   entry is added when a reader was shown the floor's sentence for a bot check, not only when one
   clears the floor.
2. **Read the `[jb-too-little-text]` jobs in production now and then** and refetch each address. It is
   one read-only query, and it would have found both in October. Not scheduled: a habit.
3. **Match on wording** (*"verify you are not a robot"*). Rejected: `acx.html`, a real essay, says
   *"just a moment"* twice, and the cost of a false match is refusing a real article.
4. **Recognise any Turnstile widget.** Rejected: ordinary pages put it on a comment form.

## The fix that is right for the long term

Two more entries is what shipped, and it is the right shape: evidence from markup, with a captured
page for each. It will always trail the web. Item 2 is what keeps it from trailing by a month.

## The thing I would tell myself

When a refusal is tested, test which refusal.
