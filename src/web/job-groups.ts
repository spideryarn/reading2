/**
 * **One article's jobs as one row**: what the article is called, and what is
 * going on with it in a line.
 *
 * An import queues a job per main mode, so one article is a dozen jobs, and a
 * mode job carries no title of its own (only the step that extracts one writes
 * it). Greg, 2026-11-24 (spya-cxn87p): *"it's hard to tell which article is
 * being worked on. And if we're doing a bunch of things for the same article,
 * maybe we could group them together."*
 *
 * Drawn by AddArticle.tsx. docs/plans/261224d-the-add-box-groups-its-jobs-by-article.md.
 */
import { displayJob, elapsedLabel, STOP_CAME_TOO_LATE } from "../job-state.js";
import type { Job } from "../types.js";
import type { Voice } from "./voice.js";

const present = (text: string | undefined): string | undefined => text?.trim() || undefined;

/** An address as a name: no scheme, no `www.`, no trailing slash. */
function addressName(url: string | undefined): string | undefined {
  return present(url?.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""));
}

/** The name of these jobs' article: a title, else where it came from, else the slug. */
function nameOf(jobs: readonly Job[], shelfTitle: string | undefined): string | undefined {
  const first = (read: (job: Job) => string | undefined): string | undefined => {
    for (const job of jobs) {
      const found = read(job);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return (
    present(shelfTitle) ??
    first((j) => present(j.title)) ??
    first((j) => addressName(j.url)) ??
    first((j) => present(j.upload?.filename)) ??
    jobs[0]?.slug
  );
}

/** What to call the article one job is about. */
export function articleName(job: Job, shelfTitle?: string): string {
  return nameOf([job], shelfTitle) ?? job.slug;
}

/** A title as the shelf shows it, and whose words it is (voice.ts § `articleTitleVoice`). */
export interface ShelfTitle {
  title: string;
  voice: Voice;
}

export interface JobGroup {
  slug: string;
  name: string;
  /** The shelf title's; `ui` for a name off a job, which does not say whose it is. */
  voice: Voice;
  jobs: Job[];
}

/**
 * The jobs by article, each group where the list first reaches it, so the
 * server's newest-first order holds for groups and within them.
 *
 * `titles` is the shelf's, by slug. It may lack an article (an archived one
 * whose list was not asked for), and then the jobs' own fields name it.
 */
export function groupJobs(jobs: readonly Job[], titles: ReadonlyMap<string, ShelfTitle>): JobGroup[] {
  const bySlug = new Map<string, Job[]>();
  for (const job of jobs) {
    const held = bySlug.get(job.slug);
    if (held) held.push(job);
    else bySlug.set(job.slug, [job]);
  }
  return [...bySlug].map(([slug, own]) => {
    const shelf = titles.get(slug);
    return {
      slug,
      name: nameOf(own, shelf?.title) ?? slug,
      voice: present(shelf?.title) !== undefined && shelf ? shelf.voice : "ui",
      jobs: own,
    };
  });
}

export interface GroupSummary {
  /** Short pieces, drawn with a middot between them. Never empty for a group with jobs. */
  parts: { text: string; danger?: true }[];
  /**
   * Whole sentences a shut group would otherwise hide: a step gone past its
   * usual time, and a Stop that came too late, whose card leaves by itself.
   */
  notes: string[];
}

/**
 * What a group's jobs come to. The states are `displayJob`'s, so a row and the
 * cards inside it cannot disagree.
 *
 * **No "3 of 12".** A finished job leaves the box after eight seconds, so
 * nothing here knows how many there were.
 */
export function summarise(jobs: readonly Job[], now: number): GroupSummary {
  const parts: GroupSummary["parts"] = [];
  const notes = new Set<string>();
  let going: ReturnType<typeof displayJob> | null = null;
  let running = 0;
  let stopping = 0;
  let waiting = 0;
  let failed = 0;
  let stopped = 0;

  for (const job of jobs) {
    const shown = displayJob(job, now);
    switch (shown.state) {
      case "slow":
        if (shown.sentence) notes.add(shown.sentence);
        running++;
        going ??= shown;
        break;
      case "working":
        running++;
        going ??= shown;
        break;
      case "stopping":
        stopping++;
        break;
      case "waiting":
        waiting++;
        break;
      case "failed":
      case "interrupted":
        failed++;
        break;
      case "stopped":
        stopped++;
        break;
      case "kept":
        notes.add(STOP_CAME_TOO_LATE);
        break;
      case "done":
        break;
      default: {
        const never: never = shown.state;
        return never;
      }
    }
  }

  if (going) {
    /* No step for the moment between two of them. */
    parts.push({ text: going.step?.label ?? "Working" });
    if (going.elapsedMs !== null) parts.push({ text: elapsedLabel(going.elapsedMs) });
    if (running > 1) parts.push({ text: `${running - 1} more running` });
  }
  if (stopping > 0) parts.push({ text: "Stopping…" });
  if (waiting > 0) parts.push({ text: `${waiting} waiting` });
  if (failed > 0) parts.push({ text: `${failed} failed`, danger: true });
  if (stopped > 0) parts.push({ text: `${stopped} stopped` });
  if (parts.length === 0) parts.push({ text: "Done" });
  return { parts, notes: [...notes] };
}
