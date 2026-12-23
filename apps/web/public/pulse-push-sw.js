/* Pulse web push service worker. Registered from the notification
   rules panel when a device subscribes. It only handles push and
   notification clicks: no fetch handler, so it never caches or
   intercepts dashboard traffic. */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let title = "Pulse";
  let body = "A notification rule fired.";
  let url = "/";
  if (event.data) {
    try {
      const data = event.data.json();
      if (data && typeof data === "object") {
        if (typeof data.title === "string" && data.title) title = data.title;
        if (typeof data.body === "string" && data.body) body = data.body;
        if (typeof data.url === "string" && data.url.startsWith("/")) url = data.url;
      }
    } catch {
      const text = event.data.text();
      if (text) body = text;
    }
  }
  event.waitUntil(self.registration.showNotification(title, {
    body,
    data: { url },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({
      type: "window", includeUncontrolled: true,
    });
    for (const client of windows) {
      if ("focus" in client) {
        if ("navigate" in client) {
          try { await client.navigate(url); } catch { /* keep the tab as it is */ }
        }
        return client.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});
