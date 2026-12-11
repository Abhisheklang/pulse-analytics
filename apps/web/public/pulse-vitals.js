(function () {
  var script = document.currentScript;
  if (!script) return;
  var website = script.getAttribute("data-website-id");
  if (!website) return;
  var host = script.getAttribute("data-host-url") || new URL(script.src).origin;
  var values = {};
  var sent = false;

  function send() {
    if (sent || !Object.keys(values).length) return;
    sent = true;
    var payload = {
      website: website,
      url: location.href,
      hostname: location.hostname,
      data: values,
    };
    var body = JSON.stringify({ type: "performance", payload: payload });
    if (navigator.sendBeacon) {
      navigator.sendBeacon(host + "/api/send", new Blob([body], { type: "application/json" }));
    } else {
      fetch(host + "/api/send", {
        method: "POST", headers: { "content-type": "application/json" },
        body: body, keepalive: true,
      }).catch(function () { /* vitals must never break the page */ });
    }
  }

  try {
    var nav = performance.getEntriesByType("navigation")[0];
    if (nav) values.ttfb = Math.round(nav.responseStart);
    new PerformanceObserver(function (list) {
      list.getEntries().forEach(function (entry) {
        if (entry.entryType === "largest-contentful-paint") values.lcp = Math.round(entry.startTime);
        if (entry.entryType === "paint" && entry.name === "first-contentful-paint") {
          values.fcp = Math.round(entry.startTime);
        }
        if (entry.entryType === "layout-shift" && !entry.hadRecentInput) {
          values.cls = Math.round(((values.cls || 0) + entry.value) * 1000) / 1000;
        }
        if (entry.entryType === "event" && entry.duration) {
          values.inp = Math.max(values.inp || 0, Math.round(entry.duration));
        }
      });
    }).observe({ type: "largest-contentful-paint", buffered: true });
    ["paint", "layout-shift", "event"].forEach(function (type) {
      try {
        new PerformanceObserver(function (list) {
          list.getEntries().forEach(function (entry) {
            if (entry.entryType === "paint" && entry.name === "first-contentful-paint") {
              values.fcp = Math.round(entry.startTime);
            }
            if (entry.entryType === "layout-shift" && !entry.hadRecentInput) {
              values.cls = Math.round(((values.cls || 0) + entry.value) * 1000) / 1000;
            }
            if (entry.entryType === "event" && entry.duration) {
              values.inp = Math.max(values.inp || 0, Math.round(entry.duration));
            }
          });
        }).observe({ type: type, buffered: true });
      } catch (e) { /* this browser does not report that vital */ }
    });
  } catch (e) { /* performance entries unavailable */ }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") send();
  });
  window.addEventListener("pagehide", send);
})();
