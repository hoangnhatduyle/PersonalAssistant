import type { AboutCategory, AboutStatus } from "@/lib/about/constants";
import type { AboutEntry } from "@/lib/about/types";

/**
 * Which "About me" entries ride along with every turn and call, and how much
 * room they take. Pure, so the About me page counts exactly what is sent.
 */

/** Room for the entries sent every time; the rest is looked up on demand. */
export const ABOUT_CONTEXT_MAX_CHARS = 4000;

export interface AboutContextEntry {
  id: string;
  category: AboutCategory;
  status: AboutStatus;
  title: string;
  details?: string;
  start_date?: string;
  /** The target date of a plan, or when something ended. */
  end_date?: string;
  gpa?: number;
  tasks?: string[];
}

export function toContextEntry(entry: AboutEntry): AboutContextEntry {
  return {
    id: entry.id,
    category: entry.category,
    status: entry.status,
    title: entry.title,
    ...(entry.details ? { details: entry.details } : {}),
    ...(entry.start_date ? { start_date: entry.start_date } : {}),
    ...(entry.end_date ? { end_date: entry.end_date } : {}),
    ...(entry.gpa !== null ? { gpa: entry.gpa } : {}),
    ...(entry.tasks.length > 0 ? { tasks: entry.tasks.map((task) => `${task.title} (${task.status})`) } : {}),
  };
}

/** Entries in order while they fit; one that does not is tried without its details before being left out. */
export function fitToBudget(entries: readonly AboutContextEntry[], maxChars: number): { entries: AboutContextEntry[]; truncated: boolean } {
  let kept: AboutContextEntry[] = [];
  let truncated = false;
  for (const entry of entries) {
    const brief: AboutContextEntry = { id: entry.id, category: entry.category, status: entry.status, title: entry.title };
    const fitting = [entry, brief].find((candidate) => JSON.stringify([...kept, candidate]).length <= maxChars);
    if (fitting !== entry) truncated = true;
    if (fitting) kept = [...kept, fitting];
  }
  return { entries: kept, truncated };
}

/** How the user likes to be spoken to comes first, then what is true now, then plans. */
const rank = (entry: AboutEntry) => (entry.category === "preference" ? 0 : entry.status === "current" ? 1 : 2);

export interface AboutContextMeasure {
  /** What is actually sent. */
  entries: AboutContextEntry[];
  truncated: boolean;
  /** Room everything current and planned would need, which can exceed the limit. */
  usedChars: number;
  /** Titles of entries sent without their details. */
  titleOnly: string[];
  /** Titles of entries not sent at all. */
  leftOut: string[];
}

export function measureAboutContext(all: readonly AboutEntry[]): AboutContextMeasure {
  const wanted = all
    .filter((entry) => entry.use_in_assistant && entry.status !== "past")
    .sort((a, b) => rank(a) - rank(b))
    .map(toContextEntry);
  const { entries, truncated } = fitToBudget(wanted, ABOUT_CONTEXT_MAX_CHARS);
  const sent = new Map(entries.map((entry) => [entry.id, entry]));
  return {
    entries,
    truncated,
    usedChars: wanted.length > 0 ? JSON.stringify(wanted).length : 0,
    titleOnly: wanted.filter((entry) => sent.has(entry.id) && sent.get(entry.id) !== entry).map((entry) => entry.title),
    leftOut: wanted.filter((entry) => !sent.has(entry.id)).map((entry) => entry.title),
  };
}
