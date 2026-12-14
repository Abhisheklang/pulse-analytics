(function () {
  var script = document.currentScript;
  if (!script) return;
  var website = script.getAttribute("data-website-id");
  if (!website) return;
  var host = script.getAttribute("data-host-url") || new URL(script.src).origin;
  var tag = script.getAttribute("data-tag") || undefined;
  var distinctId = script.getAttribute("data-distinct-id") || undefined;
  var autoTrack = script.getAttribute("data-auto-track") !== "false";
  var autoPageview = script.getAttribute("data-auto-pageview") !== "false";
  var respectDnt = script.getAttribute("data-do-not-track") === "true";
  var cache = null;
  var lastUrl = location.href;

  function disabled() {
    if (window.name && window.name.indexOf("pulse-disable") !== -1) return true;
    if (respectDnt && navigator.doNotTrack === "1") return true;
    return false;
  }

  function send(type, payload) {
    if (disabled()) return Promise.resolve();
    payload.website = website;
    if (tag) payload.tag = tag;
    if (distinctId) payload.id = distinctId;
    if (cache) payload.cache = cache;
    return fetch(host + "/api/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: type, payload: payload }),
      keepalive: true,
    }).then(function (res) { return res.json(); }).then(function (data) {
      if (data && data.cache) cache = data.cache;
    }).catch(function () { /* tracking must never break the page */ });
  }

  function pageview(url) {
    return send("event", {
      url: url || location.href,
      referrer: document.referrer || undefined,
      title: document.title,
      hostname: location.hostname,
      language: navigator.language,
      screen: screen.width + "x" + screen.height,
    });
  }

  window.pulse = {
    track: function (name, data) {
      if (!name) return pageview();
      if (typeof name === "object") return send("event", Object.assign({ url: location.href, hostname: location.hostname }, name));
      return send("event", {
        name: name, data: data || undefined, url: location.href,
        title: document.title, hostname: location.hostname,
        language: navigator.language, screen: screen.width + "x" + screen.height,
      });
    },
    identify: function (id, data) {
      distinctId = id;
      return send("identify", { id: id, data: data || undefined, hostname: location.hostname });
    },
    notFound: function () {
      return send("event", {
        url: location.href, referrer: document.referrer || undefined,
        title: document.title, hostname: location.hostname,
        language: navigator.language, status: 404,
        screen: screen.width + "x" + screen.height,
      });
    },
    captureError: function (error, extra) {
      var err = error || {};
      return send("error", Object.assign({
        name: err.name || "Error",
        message: String(err.message || err).slice(0, 1000),
        stack: err.stack ? String(err.stack).slice(0, 6000) : undefined,
        handled: true, url: location.href, hostname: location.hostname,
        language: navigator.language, screen: screen.width + "x" + screen.height,
      }, extra || {}));
    },
  };

  if (script.getAttribute("data-error-tracking") !== "false") {
    var errorCount = 0;
    window.addEventListener("error", function (event) {
      if (errorCount >= 20 || !event.message) return;
      errorCount += 1;
      var err = event.error || {};
      send("error", {
        name: err.name || "Error", message: String(event.message).slice(0, 1000),
        stack: err.stack ? String(err.stack).slice(0, 6000) : undefined,
        handled: false, url: location.href, hostname: location.hostname,
        language: navigator.language, screen: screen.width + "x" + screen.height,
      });
    });
    window.addEventListener("unhandledrejection", function (event) {
      if (errorCount >= 20) return;
      errorCount += 1;
      var reason = event.reason || {};
      send("error", {
        name: reason.name || "UnhandledRejection",
        message: String(reason.message || reason).slice(0, 1000),
        stack: reason.stack ? String(reason.stack).slice(0, 6000) : undefined,
        handled: false, url: location.href, hostname: location.hostname,
        language: navigator.language, screen: screen.width + "x" + screen.height,
      });
    });
  }

  if (!autoTrack) return;

  // Engagement tracking. Each part can be switched off on the tag:
  // data-scroll-depth="false", data-outbound-links="false",
  // data-downloads="false", data-forms="false".
  var trackScroll = script.getAttribute("data-scroll-depth") !== "false";
  var trackOutbound = script.getAttribute("data-outbound-links") !== "false";
  var trackDownloads = script.getAttribute("data-downloads") !== "false";
  var trackForms = script.getAttribute("data-forms") !== "false";
  var maxScroll = 0;
  var sentScroll = 0;
  var scrollUrl = location.href;

  function measureScroll() {
    var doc = document.documentElement;
    var height = Math.max(doc.scrollHeight, document.body ? document.body.scrollHeight : 0);
    if (!height || height <= window.innerHeight) { maxScroll = 100; return; }
    var depth = Math.round(((window.scrollY + window.innerHeight) / height) * 100);
    if (depth > maxScroll) maxScroll = Math.min(100, depth);
  }
  function flushScroll() {
    if (!trackScroll || !autoPageview) return;
    measureScroll();
    if (maxScroll > sentScroll) {
      sentScroll = maxScroll;
      send("event", {
        name: "scroll-depth", data: { depth: maxScroll },
        url: scrollUrl, title: document.title, hostname: location.hostname,
        language: navigator.language, screen: screen.width + "x" + screen.height,
      });
    }
    scrollUrl = location.href;
  }
  function resetScroll() {
    maxScroll = 0;
    sentScroll = 0;
    scrollUrl = location.href;
    measureScroll();
  }
  if (trackScroll) {
    measureScroll();
    var scrollQueued = false;
    window.addEventListener("scroll", function () {
      if (scrollQueued) return;
      scrollQueued = true;
      requestAnimationFrame(function () { scrollQueued = false; measureScroll(); });
    }, { passive: true });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") flushScroll();
    });
    window.addEventListener("pagehide", flushScroll);
  }

  if (autoPageview) pageview();

  // One place decides whether a navigation counts. The address check is
  // the dedupe: a hash change can also arrive through pushState or
  // popstate, and it should still count once.
  function onNavigate() {
    if (location.href === lastUrl) return;
    flushScroll();
    lastUrl = location.href;
    resetScroll();
    if (autoPageview) pageview();
  }

  ["pushState", "replaceState"].forEach(function (method) {
    var original = history[method];
    history[method] = function () {
      var result = original.apply(this, arguments);
      onNavigate();
      return result;
    };
  });
  window.addEventListener("popstate", onNavigate);

  // Hash routed apps (routes like #/settings) opt in with
  // data-hash-routing="true" on the tag. Off by default, because on a
  // normal page a hash change is usually just jumping to a section.
  if (script.getAttribute("data-hash-routing") === "true") {
    window.addEventListener("hashchange", onNavigate);
  }

  var DOWNLOAD_EXTENSIONS = /\.(pdf|zip|tar|gz|tgz|rar|7z|dmg|pkg|exe|msi|apk|csv|tsv|xls|xlsx|doc|docx|ppt|pptx|odt|ods|mp3|mp4|wav|mov|epub|iso)$/i;

  function handleClick(event) {
    var anchor = event.target.closest ? event.target.closest("a[href]") : null;
    if (anchor && (trackOutbound || trackDownloads)) {
      try {
        var target = new URL(anchor.href, location.href);
        if (target.protocol === "http:" || target.protocol === "https:") {
          var isDownload = anchor.hasAttribute("download")
            || DOWNLOAD_EXTENSIONS.test(target.pathname);
          var fileName = target.pathname.split("/").pop() || "";
          if (trackDownloads && isDownload && fileName) {
            window.pulse.track("file-download", {
              fileName: decodeURIComponent(fileName),
              destinationDomain: target.hostname,
              destinationPath: target.pathname,
            });
          }
          if (trackOutbound && target.hostname !== location.hostname) {
            window.pulse.track("outbound-click", {
              destinationDomain: target.hostname,
              destinationPath: target.pathname,
            });
          }
        }
      } catch (err) { /* a bad href must never break the page */ }
    }
    var el = event.target.closest ? event.target.closest("[data-pulse-event]") : null;
    if (!el) return;
    var data = {};
    for (var i = 0; i < el.attributes.length; i++) {
      var attr = el.attributes[i];
      if (attr.name.indexOf("data-pulse-event-") === 0) {
        data[attr.name.slice("data-pulse-event-".length)] = attr.value;
      }
    }
    window.pulse.track(el.getAttribute("data-pulse-event"), data);
  }
  document.addEventListener("click", handleClick);
  document.addEventListener("auxclick", function (event) {
    if (event.button === 1) handleClick(event);
  });

  if (trackForms) {
    document.addEventListener("submit", function (event) {
      var form = event.target;
      if (!form || form.tagName !== "FORM") return;
      // Name, action path, method and a field count only. Field names
      // and values are never read here.
      var fields = form.querySelectorAll("input, select, textarea");
      var counted = 0;
      for (var i = 0; i < fields.length; i++) {
        var type = (fields[i].getAttribute("type") || "").toLowerCase();
        if (type !== "hidden" && type !== "submit" && type !== "button") counted += 1;
      }
      var actionPath = location.pathname;
      try { actionPath = new URL(form.action || location.href, location.href).pathname; }
      catch (err) { /* keep the page path */ }
      window.pulse.track("form-submit", {
        formName: form.getAttribute("data-pulse-form")
          || form.id || form.getAttribute("name") || "Form",
        actionPath: actionPath,
        method: (form.getAttribute("method") || "get").toUpperCase(),
        fieldCount: counted,
      });
    }, true);
  }
})();
