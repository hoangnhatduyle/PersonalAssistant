/**
 * The call that is ringing, as the service worker last saw it (public/sw.js
 * writes it). iOS often brings an open app forward without telling it which
 * alert was tapped, so the app looks here whenever it comes to the front.
 */
const CACHE = "arthur-call";
const KEY = "/__pending-call";
const HANDLED = "arthur-call-handled";
/** Alerts are five seconds apart: nothing newer than this means it stopped ringing. */
const FRESH_MS = 60_000;

const callIdOf = (url: string) => new URL(url, "http://app").searchParams.get("at") ?? "";

/** Takes the ringing call, if there is one the user has not already dealt with. */
export async function takePendingCall(): Promise<string | null> {
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(CACHE);
    const stored = await cache.match(KEY);
    if (!stored) return null;
    await cache.delete(KEY);
    const { url, savedAt, tapped } = (await stored.json()) as { url?: unknown; savedAt?: unknown; tapped?: unknown };
    if (typeof url !== "string" || !url.startsWith("/incoming-call?") || typeof savedAt !== "number" || Date.now() - savedAt > FRESH_MS) return null;
    // Later alerts of an answered or declined call must not drag the user back; a deliberate tap may.
    if (tapped !== true && localStorage.getItem(HANDLED) === callIdOf(url)) return null;
    return url;
  } catch {
    return null;
  }
}

export function markCallHandled(sentAt: number): void {
  try {
    localStorage.setItem(HANDLED, String(sentAt));
  } catch {
    // Private mode: the worst case is being shown the call screen again.
  }
}
