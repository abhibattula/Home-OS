/**
 * HomeOS service worker (T063).
 *
 * It does exactly two things, and deliberately no more: show a push, and open
 * the right page when it is tapped. There is no fetch handler and no cache —
 * offline support is not part of this milestone, and a caching service worker
 * added "for free" is the classic way to ship a stale app that nobody can
 * refresh out of.
 *
 * Served from /sw.js at the site root, which is what gives it scope over the
 * whole origin (a worker's scope can never be broader than its own path).
 *
 * Plain JavaScript, no build step: it is a static file in public/, so it is not
 * compiled, bundled, or type-checked with the app. Keep it small enough that
 * that is obviously fine.
 */

/* global self, clients */

/**
 * Take over as soon as a new version is installed rather than waiting for every
 * tab to close. A push worker that is a version behind is a push worker that
 * opens the wrong link.
 */
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/**
 * A push arrives. The payload is whatever lib/push/server.ts sent:
 * `{ title, body, url, tag }`.
 *
 * `userVisibleOnly: true` is required by every browser that implements Web
 * Push, which means a push MUST result in a visible notification — so a
 * malformed or empty payload still shows something rather than being dropped,
 * which would otherwise cost the site its push permission.
 */
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: event.data ? event.data.text() : "" };
  }

  const title = payload.title || "HomeOS";
  const options = {
    body: payload.body || "",
    tag: payload.tag || undefined,
    // Two notifications about the same fact replace one another; two about
    // different facts stack.
    renotify: Boolean(payload.tag),
    data: { url: payload.url || "/notifications" },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

/**
 * Tapped. Focus a tab that is already on the target if there is one, otherwise
 * open it — nobody wants a fourth copy of the app because they read three
 * reminders.
 */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const target = new URL(
    (event.notification.data && event.notification.data.url) || "/notifications",
    self.location.origin,
  ).href;

  event.waitUntil(
    clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windows) => {
        for (const client of windows) {
          if (client.url === target && "focus" in client) {
            return client.focus();
          }
        }
        for (const client of windows) {
          if ("navigate" in client && "focus" in client) {
            return client.navigate(target).then((navigated) =>
              navigated ? navigated.focus() : undefined,
            );
          }
        }
        return clients.openWindow(target);
      }),
  );
});
