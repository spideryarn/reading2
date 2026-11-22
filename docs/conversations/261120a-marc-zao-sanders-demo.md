# Marc Zao-Sanders tries Spideryarn — 2026-11-20

Greg demoed Spideryarn to Marc Zao-Sanders over a video call, with Marc driving on his own screen.
These are the parts that bear on Spideryarn, taken from Greg's notes and an automatic transcript.
The transcript calls him "Hank" throughout; that is the transcriber mishearing Marc. Business news
from the start of the call that has nothing to do with Spideryarn is left out, since this repo is
public.

Up: [marketing-author-gifts.md](../project/marketing-author-gifts.md) ·
[positioning.md](../project/positioning.md)

## Who he was reading as

Marc leads research at AI in the Wild, which uses social listening to see how people use AI at work
and in everyday life. He has a maths degree and doesn't code. He signed in with Google, wrote that
into the about-you profile, and imported *Attention Is All You Need*, giving as his reason:

> is referred to by many of the people that I come across in my industry, and is important
> historically and I want to … develop my own original opinion on it.

## What he did, and what landed

- **Import took a few minutes** for the PDF. Marc didn't mind. He took it as a sign the tool was
  really reading the thing (*"in a way … it's kind of reassuring"*).
- **He liked the Structure tree**, unprompted: *"I like this structure. That's the structure of
  the piece."*
- **The first question he wanted to ask had nowhere obvious to go.** He wanted to ask what
  "attention" means here, and went looking for a place to ask it. He found the
  [glossary](../project/glossary.md) hover cards only after Greg pointed at the orange underlines.
  Once he found them they worked: *"Ah yeah, that's nice. Like Kindle's definitions of words."*
- **Chat was hidden behind the Google Meet overlay** at the bottom middle of the screen. That's an
  accident of the setup, but it's worth knowing that the chat entry point sits where screen-sharing
  overlays go.
- **Summaries linked to their source passages** made sense to him straight away. He saw the point
  as being able to quote, or to sound like you had read the original: *"there's a direct read
  across."*
- **Search vs chat needed explaining.** Greg had to say which was which: search highlights the
  passages that address your question, and chat gives you an answer.
- **[Sources](../project/sources.md) (what agrees, what disagrees, what cites it).** Greg said
  himself that the UI *"is actually, I think, not working very well"*.

## "Why is this a product?"

Marc typed it into chat. Greg's answer, in the conversation:

> It's hard to improve on just asking ChatGPT or Claude directly as a chat … it may be that reading
> original materials might just die.

and later, the thesis as he put it to Marc:

> in the long run you end up with this real problem of cognitive surrender and atrophy. And so this
> is attempting to do less work than it could, right? It's trying to present a really good
> interface, but not do all the work for you … you still have to read the text.
>
> — Greg, 2026-11-20

Both agreed the value still isn't being put clearly. Marc: *"you're right. It's still not explaining
the value."* He thought the middle path (not *don't read it* and not *read a ChatGPT summary*, but
something between) is real but hard to say in a way that makes people want it. His guess was that
there's *"a subset of people who … want to make this sort of progress and are willing to put in
some hard yards"*, and that he is one of them.

**Marginalia mean more when a human wrote them.** Marc said a book's margin notes are interesting to
him *"partly because it's a human being that's written them"*, the slightly gossipy *what did they
think* interest. A model's notes don't have that. See
[marginalia.md](../project/marginalia.md).

## This paper was a poor test case

*Attention Is All You Need* is the paper of the moment, and the web is full of hand-made explainers
for it. Greg sent Marc to 3Blue1Brown's neural-networks series and mentioned *The Illustrated
Transformer*. Greg's view was that Spideryarn is for *"more regular papers"*, the ones nobody has
built an interactive explainer for, and for readers who want what's new in a paper, or its
limitations, rather than an introduction.

## Author gifts, and where to aim next

Greg explained the gift-voucher plan ([marketing-author-gifts.md](../project/marketing-author-gifts.md))
and admitted he hadn't sent one to a stranger yet: *"I haven't been brave enough."* Marc thought
the barrier was low:

> obviously the authors to articles, it's just online. And then a lot of them who are not super
> famous are just approachable on LinkedIn … I think it's limited loss of face.

The call ended just as Greg started on **peer reviewers** as the audience he'd probably aim for
([referee-mode.md](../project/referee-mode.md)).

## Possible actions

1. **Send Marc a gift voucher.** Greg promised one on the call.
2. **Send the first author gift to a stranger.** Pick a few less-famous authors, ideally of papers
   with no existing explainers, and contact them on LinkedIn, as Marc suggested. This is the step
   [marketing-author-gifts.md](../project/marketing-author-gifts.md) is waiting on, and the
   `draft_author_gift` tool already exists.
3. **Make "ask about this word or idea" findable from the text.** Marc's first instinct was to ask
   what a term meant, and he didn't find the underlines or chat on his own. Possible fixes: a
   first-run hint on the orange underlines, or select-a-phrase → explain/ask. The second overlaps
   [explain-this-vision.md](../project/explain-this-vision.md).
4. **Say the difference between search and chat on screen**, so nobody has to explain it.
5. **Fix the Sources UI.** Greg called it out himself, and Marc's reading confirmed it. "Where does
   this paper sit in the literature" is something Greg keeps hearing people ask for.
6. **Write the value proposition down in one or two sentences** that would answer "why not just ask
   ChatGPT?": cognitive surrender, staying in the text, the middle path. Then test it on the next
   person. A candidate for [positioning.md](../project/positioning.md) § What is still open.
7. **Don't demo on famous papers.** Use something niche, so Spideryarn isn't up against
   3Blue1Brown. Maybe let the landing page or onboarding suggest papers of that kind.
8. **Think about human marginalia.** Marc's point suggests the author's own notes, or other
   readers', might carry weight the model's can't. That would be a bigger product question, so it's
   recorded here rather than proposed.
9. **Check the chat launcher's position** against the screen-sharing overlays at the bottom middle.
   Minor.
