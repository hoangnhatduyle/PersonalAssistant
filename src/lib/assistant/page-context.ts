import { z } from "zod";

/**
 * Which page the user is on, as the few typed facts Arthur may be told. The
 * browser only ever names a kind, an id and a week: no free text, and the
 * server checks the id against the user's own data (voice/page-line.ts).
 * Pages not listed here (settings, posts, employers) send nothing.
 */

const PAGE_KINDS = ["today", "workload", "course", "deadline", "task", "calendar", "library"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

const KINDS_WITH_ID: readonly PageKind[] = ["course", "deadline", "task"];

const pageContextSchema = z
  .object({ kind: z.enum(PAGE_KINDS), id: z.uuid().optional(), week: z.iso.date().optional() })
  .refine((page) => !KINDS_WITH_ID.includes(page.kind) || page.id !== undefined);
export type PageContext = z.infer<typeof pageContextSchema>;

const UUID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";

const ROUTES: ReadonlyArray<readonly [RegExp, PageKind]> = [
  [/^\/$/, "today"],
  [/^\/(courses|courses\/deadlines|board)$/, "workload"],
  [new RegExp(`^/courses/deadlines/${UUID}$`, "i"), "deadline"],
  [new RegExp(`^/courses/${UUID}$`, "i"), "course"],
  [new RegExp(`^/board/${UUID}$`, "i"), "task"],
  [/^\/calendar$/, "calendar"],
  [/^\/library\/knowledge$/, "library"],
];

export function pageContextFromPath(pathname: string, visibleWeek?: string | null): PageContext | null {
  for (const [pattern, kind] of ROUTES) {
    const match = pattern.exec(pathname);
    if (!match) continue;
    if (KINDS_WITH_ID.includes(kind)) return { kind, id: match[1] };
    return kind === "calendar" && visibleWeek ? { kind, week: visibleWeek } : { kind };
  }
  return null;
}

export function toPageQuery(page: PageContext | null): string {
  if (!page) return "";
  const params = new URLSearchParams({ page: page.kind, ...(page.id ? { id: page.id } : {}), ...(page.week ? { week: page.week } : {}) });
  return `?${params.toString()}`;
}

/** Server side. Anything malformed means "no page", never a failed turn. */
export function parsePageContext(params: URLSearchParams): PageContext | null {
  const parsed = pageContextSchema.safeParse({ kind: params.get("page") ?? undefined, id: params.get("id") ?? undefined, week: params.get("week") ?? undefined });
  return parsed.success ? parsed.data : null;
}

/** What Arthur's sheet shows for a page: the line under his name, and suggestions to tap. */
export const PAGE_PRESENTATION: Record<PageKind, { looking: string; chips: readonly string[] }> = {
  today: { looking: "Looking at Today with you", chips: ["What's most urgent?", "Plan the rest of my day"] },
  workload: { looking: "Looking at your workload with you", chips: ["What's overdue?", "What should I do next?"] },
  course: { looking: "Looking at this course with you", chips: ["What's due for this course?", "How is this course going?"] },
  deadline: { looking: "Looking at this deadline with you", chips: ["How am I doing on this?", "Plan a study session for this"] },
  task: { looking: "Looking at this task with you", chips: ["When is this due?", "Mark this done"] },
  calendar: { looking: "Looking at this week with you", chips: ["What does this week look like?", "Any clashes this week?"] },
  library: { looking: "Looking at your saved knowledge with you", chips: ["What have I saved recently?"] },
};

/** Pages he is told nothing about still get an honest line of their own. */
const QUIET_PAGES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^\/library(\/(employers|posts)(\/|$)|$)/, "I don't look at posts or employers from here, sir."],
  [/^\/settings$/, "Adjusting the arrangements, sir?"],
  [/^\/arthur(\/|$)/, "What I know, and what I may do."],
];

export function lookingLine(pathname: string): string {
  const page = pageContextFromPath(pathname);
  if (page) return PAGE_PRESENTATION[page.kind].looking;
  return QUIET_PAGES.find(([pattern]) => pattern.test(pathname))?.[1] ?? "At your service, sir.";
}
