// Arthur service worker. Two jobs:
//
//  1. Satisfy PWA installability (a registered worker with a fetch handler) so
//     the app can be added to the home screen. It deliberately does NOT cache
//     responses: this is an authenticated app with per-request data, so the
//     fetch handler is a transparent pass-through to the network.
//  2. Show reminder notifications delivered over Web Push (server side:
//     src/lib/push/send-push.ts) and open the right screen when one is tapped.
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  // Pass-through. Present so the browser considers the app installable;
  // no offline caching of authenticated data.
  event.respondWith(fetch(event.request));
});

// Only ever navigate to a path inside this app. The payload comes off the wire,
// so a "//evil.example" or "https://evil.example" must fall back to the root
// rather than be opened.
function safeAppPath(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

// The ringing call, for an open app to find (src/lib/arthur-calls/pending.ts).
// iOS often brings the app forward without saying which alert was tapped.
async function rememberCall(url, tapped) {
  if (!url.startsWith("/incoming-call?") || (!tapped && url.includes("missed=1"))) return;
  try {
    const cache = await caches.open("arthur-call");
    await cache.put("/__pending-call", new Response(JSON.stringify({ url, tapped, savedAt: Date.now() })));
  } catch {
    // The notification matters more than the note.
  }
}

// iOS ignores the tag when replacing, so a call removes its own earlier alerts.
async function showReplacing(title, options, group) {
  let earlier = [];
  try {
    if (group) earlier = (await self.registration.getNotifications()).filter((shown) => shown.data && shown.data.group === group);
  } catch {
    earlier = [];
  }
  await self.registration.showNotification(title, options);
  for (const shown of earlier) shown.close();
}

self.addEventListener("push", (event) => {
  // iOS Safari revokes a push subscription whose pushes do not result in a
  // visible notification, so this handler must ALWAYS show one -- even when the
  // payload is missing or unparseable -- and must never throw before doing so.
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  if (payload === null || typeof payload !== "object") payload = {};

  const title = typeof payload.title === "string" && payload.title ? payload.title : "Arthur";
  const options = {
    body: typeof payload.body === "string" && payload.body ? payload.body : "You have a reminder.",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: { url: safeAppPath(payload.url) },
  };
  // Notifications sharing a tag replace each other instead of stacking.
  if (typeof payload.tag === "string" && payload.tag) options.tag = payload.tag;
  const group = typeof payload.group === "string" ? payload.group : "";
  if (group) options.data.group = group;

  event.waitUntil(Promise.all([showReplacing(title, options, group), rememberCall(options.data.url, false)]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = safeAppPath(event.notification.data && event.notification.data.url);
  const target = new URL(path, self.location.origin).href;

  event.waitUntil(
    (async () => {
      await rememberCall(path, true);
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        // focus() can reject on iOS; the app still has to be told where to go.
        await client.focus().catch(() => undefined);
        // An open app moves itself to a call: reloading it would drop a call in progress.
        if (path.startsWith("/incoming-call?")) {
          client.postMessage({ type: "incoming-call", url: path });
          return;
        }
        // navigate() can reject (e.g. a client that is not controlled yet); the
        // window is already focused, so landing on its current screen beats failing.
        if ("navigate" in client) await client.navigate(target).catch(() => undefined);
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
