# Marketing and awareness

How people come to hear about Spideryarn. This page is the hub: the goal, who we are looking for,
and every idea with its status in one line. Each idea with more to it than that has its own doc.
Started 2026-10-09 and still being worked out with Greg. It is a list of things to try, not a plan
yet.

Up: [product-vision.md](product-vision.md)

**What we are promising, and the rules the copy follows, are not here.** The promise (read deeply
and efficiently) is [product-vision.md § Deeply and efficiently](product-vision.md#deeply-and-efficiently). What the
website says, who it speaks to and whose words it uses is [positioning.md](positioning.md). Nothing
here may break [product-vision.md § Anti-goals](product-vision.md#anti-goals). A channel that only works by
promising "read this in 2 minutes" is not one we use.

## What we start with

> Initially my goal is just to tell one person every day, but that's probably not going to get me
> very far. So maybe I need to speak at conferences.
>
> — Greg, 2026-10-09

- **No budget.** Paid ads and sponsorships are out. Time is what we have to spend.
- **Greg is a good presenter, and good on podcasts**, so talks, interviews and recorded
  walkthroughs play to a strength.
- **Greg knows a few academics from grad school**, about fifteen years ago. These are warm
  contacts, not cold ones. Mostly computational psychology and neuroscience and nearby fields, with a
  few in social psychology, biology, computer science and classics.
- **Greg is in London**, and would rather stay within a few hours of it for now.
- **A live product, with billing working since 2026-09-03**, a public shelf at `/read/public`, and
  private links for single articles ([public-shelf.md](public-shelf.md),
  [public-readable-sharing.md](public-readable-sharing.md)).

## What success means right now

> Right now, success would be a single person who is voluntarily choosing to use Spideryarn other
> than me.
>
> — Greg, 2026-10-09

Where we are, as of that day: no one yet. Greg, 2026-10-09: *"the only paying readers are me and a
test account. And then there's one or two other signups who signed up when I talked to them
directly, but I don't think they've really used it since."*

One person, using it because they want to, not because they were asked. Judge every idea below by
whether it gets us closer to that person. Raise the bar once we have one. So, for now, prefer what
puts Greg in a conversation with one real reader over what reaches many people at once. Greg,
2026-10-09: *"at this stage I'd probably rather do things that will help me get in contact with real
individual users. So maybe actually bloggers would be a good start because they might be up for a
Zoom chat."*

## Who first

**Academics and researchers first. Long-form writers come second, as an experiment.** Greg,
2026-10-09:

> Probably academics and researchers because they're the ones who are professionally reading and
> maybe might have money if it makes them more efficient at their jobs. But long form writers are
> interesting. I suppose the issue is they have their own platform where they want people to read,
> so it's unlikely, I think, that they're going to want people to read it on Spideryarn. At this
> point I don't know, so we should run experiments.

This narrows who we go out and find. It does not change who the homepage speaks to, which stays
the general deep reader ([positioning.md § Who the homepage speaks to first](positioning.md#who-the-homepage-speaks-to-first)).

## The ideas

Status: **idea** (not started), **trying** (running now) or **done** (with what we learned).

| Idea | Status | Where |
|---|---|---|
| Tell one person a day. Slow, but every conversation is also a user interview, and it works better ending with a private link to something that person would read. | idea | here |
| Five old contacts, each sent a private link to their own latest paper, with a phone call. | trying, from 2026-10-09 | [marketing-author-gifts.md](marketing-author-gifts.md) |
| Give an author a Spideryarn version of their own piece, privately, and ask what it gets wrong. Plus the admin tool that makes it cheap. | tool being built | [marketing-author-gifts.md](marketing-author-gifts.md) |
| Talks: product conferences, meetups, and AI / HCI / human-augmentation venues near London. | venues found, none booked | [marketing-talks.md](marketing-talks.md); venues in `outreach-private/` |
| Podcasts: tools for thought, learning, AI and cognition. | shows found, none pitched | [marketing-podcasts.md](marketing-podcasts.md); shows in `outreach-private/` |
| Bloggers and newsletter writers who would take a Zoom call, each sent a Spideryarn version of their own recent piece. | writers found, none contacted | [marketing-bloggers.md](marketing-bloggers.md); names in `outreach-private/` |
| Follow up the one or two people who signed up after talking to Greg and did not come back. | idea | here |
| Evidence pages: the research behind the product, as blog posts or pages ([positioning.md § Evidence](positioning.md#evidence-and-where-it-goes)). Also marketing, especially for academics. | idea | here |

## Outreach lists are private

**Lists of named people to contact live in `outreach-private/` at the top of the repo, which is
gitignored.** This repo is public, and a list of who we plan to approach, with frank notes on each
("very likely to say yes", "too big") and their contact details, is not something those people
should find before Greg has written to them. Greg, 2026-10-09: *"put all this outreach stuff in
Gitignore"*.

- **What goes there:** every outreach list — people, venues and shows to approach, with notes on
  each and how each conversation went. Right now: `bloggers.md`, `talks.md` and `podcasts.md`.
  Greg, 2026-10-09, on the venue and show lists: *"move them out too. I know those files will be in
  the git history, but let's at least take them out of the repo going forward."*
- **What stays in these docs:** the approach, the reasoning, what the research found in general,
  and the communities where readers gather.
- **The catch:** gitignored means it exists only on the machine that wrote it. It is on Greg's Mac,
  not on the remote box, and no commit or push saves it. Back it up some other way, and do not
  delete a worktree or checkout that holds it without copying it out first.

## Waiting on

- **The research Greg started on 2026-10-09** from a feedback report. Some of the ideas above may
  change when its write-ups land under `docs/research/`.

## The docs under this one

Each is also listed under [product-vision.md](product-vision.md), which owns every doc in this area.

- **[marketing-author-gifts.md](marketing-author-gifts.md)** — giving people their own writing, in
  Spideryarn: the five-contacts experiment, the author-gift idea and its risks, and the admin tool.
- **[marketing-talks.md](marketing-talks.md)** — where Greg could give a talk, and what kind.
- **[marketing-podcasts.md](marketing-podcasts.md)** — shows Greg could go on as a guest, and
  what has replaced the tools-for-thought podcasts that stopped.
- **[marketing-bloggers.md](marketing-bloggers.md)** — writers who might take a call: the approach
  and the communities. The names are in `outreach-private/`.
