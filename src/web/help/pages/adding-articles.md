---
title: Adding an article
summary: How to add an article from a web address or a file, and what to try when one will not come in.
keywords: add import paste url link pdf upload file html save page word docx markdown md text txt paywall failed error stuck bookmarklet bookmark save for spideryarn extension chrome plugin add-on refused blocked bot check changed updated refresh reload new version new article stop cancel give up
related: shelf, plans, first-article
---

Paste a web address into **Add an article** on your shelf and press **Add**. You can leave off the
`https://`. To add a file, press **File** or drop one on that box: a PDF, a web page you saved as
HTML, a Word document (`.docx`), or a Markdown (`.md`) or plain text (`.txt`) file. Pictures in a
Word document are left out for now; its words, headings, lists and tables come in. One file is
read in full. Choose several at once and each is added with only its title,
authors and abstract read; open one and press **Read this** when you want the whole of it.

![The Add an article box: an address field with a link icon, a File button with an (i) beside it, and an Add button](images/adding-articles.png "Add an article, on your shelf: paste an address and press Add, or press File for a PDF or a saved web page.")

You can also add a page from its address: go to `/add/` followed by the full URL, for example
`spideryarn.com/add/https://example.com/essay`. That makes a bookmarklet easy.

Some sites turn Spideryarn away but let you in. For those there are two ways round.

{{chrome-extension}}

In any browser on a computer there is **Save for Spideryarn**, a bookmark that saves the page you
are looking at as a web page file, which you then upload. You find it under the upload button when
an article fails to come in for that reason: drag it to your browser's bookmarks bar. On the
article's page, click the bookmark, then upload the file it saved.

Both take the page as you see it, so anything personal on it, such as your name in the site's menu,
can come too. They leave out executable scripts, hidden and password fields, and values in ordinary
text inputs, but text in an editor on the page can still come with it. The saved source file stays
private even if you share the article; anything Spideryarn extracts into the article is part of
what you share. Pictures may not come through, because they are fetched from the same site that
turned us away.

Either way, the page remembers the address it was saved from, so the article says **Saved from** and the
site's name under its title, as a link back to that page. Spideryarn never fetches that address:
it is the page's word for where it came from. If you share the article, readers see that line too,
unless the address has a `?` in it, which can carry a sign-in, so it is then left off. Pasting the
same address later opens the article you already uploaded instead of trying the site again.

While an article is coming in, you see each stage tick past. **Keep a Spideryarn tab open until it
finishes**: the work is driven by your browser, and if you close every tab it pauses until you come
back. Adding sends the text to an AI provider to be processed.

Press **Stop** to give up on an article that is taking too long or you no longer want. Stopping
early on, before the piece has a readable draft, abandons it. Stopping once it is nearly done keeps
whatever that last stage produced and brings the article in as far as it got.

**If a page you added from a web address changes**, your copy stays as it was. To fetch it again,
open **Metadata**, then **AI processing**, or type *reload article* in the command bar. Press
**Fetch again** and confirm. This uses none of your article allowance. Your comments stay. If a
comment loses its link to a paragraph, you’ll find it at the end of **Comments**.

If the page comes back with completely different text, your copy is left alone. The same place in
**Metadata** then shows you what came back, because it may be only a paywall or an error page. Press
**Replace it anyway** if it is the article you want: every comment, highlight and bookmark on it then
moves to the end of **Comments**, and you can’t switch back.

When it goes wrong, the message says why. What to try:

- **Not enough readable text** usually means a login wall, a paywall, an error page, or a page that
  fills itself in with scripts. Trying again gets the same page. Instead, open it in your browser.
  Use the site's **Download PDF** button if it has one; otherwise save the page as a PDF. Then
  upload that file.
- **A PDF that is locked, damaged, too big or too long**: upload a copy without the password, a
  smaller file, or just the part you want. PDFs can be up to {{max-pdf-pages}} pages. A long PDF counts as one article for every {{pages-per-article}} pages
  ([Plans](/help/plans)).
- **A stage stopped part way**: press **Retry**. It skips stages whose work was saved. If you asked
  to fetch a page again, it starts over with a fresh download.

An article counts against your allowance only once it comes back readable; a failure costs nothing.
See [Plans](/help/plans).
