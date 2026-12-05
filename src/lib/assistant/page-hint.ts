import { pageContextFromPath, toPageQuery } from "@/lib/assistant/page-context";

/**
 * Browser only. The address bar says which page is open; the calendar's visible
 * week lives in its own state, so it leaves a note here while it is on screen.
 */
let visibleWeek: string | null = null;

export function setVisibleWeek(weekStartKey: string | null): void {
  visibleWeek = weekStartKey;
}

/** The query to add to a request to Arthur, read at the moment of asking. */
export function currentPageQuery(): string {
  if (typeof window === "undefined") return "";
  return toPageQuery(pageContextFromPath(window.location.pathname, visibleWeek));
}
