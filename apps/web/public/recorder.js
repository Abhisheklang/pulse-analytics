(function () {
  var script = document.currentScript;
  if (!script) return;
  var website = script.getAttribute("data-website-id");
  if (!website) return;
  var host = script.getAttribute("data-host-url") || new URL(script.src).origin;
  var cache = null;
  var startedAt = Date.now();
  var events = [];
  var heat = [];
  var chunkIndex = 0;
  var maxScroll = 0;
  var sampled = null;

  function now() { return Date.now() - startedAt; }

  var maskSelectors = (script.getAttribute("data-mask-selectors") || "")
    .split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  var blockSelectors = (script.getAttribute("data-block-selectors") || "")
    .split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  function matchesAny(node, selectors) {
    return selectors.some(function (selector) {
      try { return node.closest(selector) !== null; } catch (e) { return false; }
    });
  }

  function snapshot() {
    var elements = [];
    var nodes = document.querySelectorAll("h1,h2,h3,p,button,a,input,textarea,select,label");
    nodes.forEach(function (node) {
      if (elements.length >= 60) return;
      var rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var kind = node.tagName.toLowerCase();
      var isField = kind === "input" || kind === "textarea" || kind === "select";
      if (node.closest("[data-pulse-block]") !== null
        || matchesAny(node, blockSelectors)) return;
      var masked = isField || node.closest("[data-pulse-mask]") !== null
        || matchesAny(node, maskSelectors);
      elements.push({
        kind: isField ? "input" : kind === "button" || kind === "a" ? "button"
          : kind.charAt(0) === "h" ? "heading" : "text",
        text: masked
          ? (node.getAttribute("placeholder") || node.getAttribute("aria-label") || "Field")
          : (node.innerText || "").trim().slice(0, 120),
        masked: masked,
        x: Math.round(rect.left + window.scrollX),
        y: Math.round(rect.top + window.scrollY),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      });
    });
    events.push({
      t: now(), type: "snapshot", path: location.pathname, title: document.title,
      width: window.innerWidth, height: window.innerHeight, elements: elements,
    });
  }

  function post(path, body) {
    return fetch(host + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    }).then(function (res) { return res.json().catch(function () { return {}; }); })
      .catch(function () { return {}; });
  }

  function flush() {
    if (!cache || sampled !== true) return;
    if (events.length) {
      var chunk = events.splice(0, events.length);
      post("/api/record", {
        type: "replay",
        payload: {
          cache: cache, chunkIndex: chunkIndex++, startedAt: startedAt,
          url: location.href, events: chunk,
        },
      });
    }
    if (heat.length) {
      var batch = heat.splice(0, heat.length);
      post("/api/record", { type: "heatmap", payload: { cache: cache, events: batch } });
    }
  }

  function start() {
    fetch(host + "/api/websites/" + website + "/recorder")
      .then(function (res) { return res.json(); })
      .then(function (config) {
        if (!config.enabled) { sampled = false; return; }
        sampled = Math.random() < (config.sampleRate || 0.15);
        if (!sampled) return;
        return post("/api/send", {
          type: "event",
          payload: {
            website: website, url: location.href, title: document.title,
            hostname: location.hostname, language: navigator.language,
            screen: screen.width + "x" + screen.height,
          },
        }).then(function (data) {
          cache = data.cache || null;
          if (!cache) { sampled = false; return; }
          snapshot();
        });
      })
      .catch(function () { sampled = false; });
  }

  document.addEventListener("click", function (event) {
    if (sampled !== true) return;
    var target = event.target.closest ? event.target.closest("button,a,input,[role=button]") : null;
    var label = target
      ? (target.innerText || target.getAttribute("aria-label") || target.tagName).trim().slice(0, 80)
      : "";
    events.push({
      t: now(), type: "click", path: location.pathname,
      x: Math.round(event.pageX), y: Math.round(event.pageY), label: label,
    });
    heat.push({
      kind: "click", url: location.href,
      x: Math.round(event.pageX), y: Math.round(event.pageY),
      pageWidth: document.documentElement.scrollWidth,
      pageHeight: document.documentElement.scrollHeight,
      viewportWidth: window.innerWidth, viewportHeight: window.innerHeight,
    });
    if (events.length >= 40) flush();
  }, true);

  document.addEventListener("input", function (event) {
    if (sampled !== true) return;
    var field = event.target;
    // Field values are never recorded, only that the field was used.
    events.push({
      t: now(), type: "input", path: location.pathname,
      label: field.getAttribute("placeholder") || field.getAttribute("aria-label") || "Field",
      value: "",
    });
  }, true);

  var scrollTimer = null;
  window.addEventListener("scroll", function () {
    if (sampled !== true) return;
    var doc = document.documentElement;
    var pct = doc.scrollHeight > window.innerHeight
      ? Math.round(((window.scrollY + window.innerHeight) / doc.scrollHeight) * 100)
      : 100;
    maxScroll = Math.max(maxScroll, Math.min(100, pct));
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () {
      events.push({ t: now(), type: "scroll", path: location.pathname, scrollPct: maxScroll });
      heat.push({
        kind: "scroll", url: location.href, scrollPct: maxScroll,
        pageWidth: doc.scrollWidth, pageHeight: doc.scrollHeight,
        viewportWidth: window.innerWidth, viewportHeight: window.innerHeight,
      });
    }, 600);
  }, { passive: true });

  window.addEventListener("pagehide", flush);
  setInterval(flush, 10000);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else start();
})();
