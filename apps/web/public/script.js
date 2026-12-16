(function () {
  var script = document.currentScript;
  if (!script) return;
  var website = script.getAttribute("data-website-id");
  if (!website) return;

  // Namespace: several trackers can share a page, each with its own
  // global name, opt-out key and instance guard. The default keeps
  // the long standing window.pulse name.
  var namespace = (script.getAttribute("data-namespace") || "pulse")
    .replace(/[^\w$]/g, "") || "pulse";
  var instanceKey = "__pulse_" + namespace + "_" + website;
  if (window[instanceKey]) return;
  window[instanceKey] = true;

  // Endpoint. A first-party proxy is the usual reason to change it:
  // the site serves this script and forwards /pulse/api/send to the
  // Pulse host, so tracking stays on the site's own domain. Use
  // data-proxy-path="/pulse" for that, data-api-url for a full
  // endpoint, or data-host-url for another Pulse host.
  function endpoint() {
    var apiUrl = script.getAttribute("data-api-url");
    if (apiUrl) {
      try {
        var parsed = new URL(apiUrl, location.href);
        if (parsed.origin === location.origin || parsed.protocol === "https:") {
          return parsed.href;
        }
      } catch (err) { /* fall through to the defaults */ }
    }
    var proxyPath = script.getAttribute("data-proxy-path");
    if (proxyPath) {
      var clean = proxyPath.replace(/\/+$/, "");
      if (clean.charAt(0) !== "/") clean = "/" + clean;
      return location.origin + clean + "/api/send";
    }
    var host = script.getAttribute("data-host-url") || new URL(script.src).origin;
    return host.replace(/\/+$/, "") + "/api/send";
  }
  var sendUrl = endpoint();
  var tag = script.getAttribute("data-tag") || undefined;
  var distinctId = script.getAttribute("data-distinct-id") || undefined;
  var autoTrack = script.getAttribute("data-auto-track") !== "false";
  var autoPageview = script.getAttribute("data-auto-pageview") !== "false";
  var respectDnt = script.getAttribute("data-do-not-track") === "true";
  var cache = null;
  var lastUrl = location.href;

  // Settings. Tag attributes set them, and a site that turns on
  // data-remote-config="true" can serve the same settings from its
  // Pulse host at /api/websites/<id>/tracker-config. The server
  // enforces skip, mask and query rules again at ingestion, so these
  // client copies are about not sending in the first place.
  function listAttribute(name) {
    var value = script.getAttribute(name);
    if (!value) return [];
    return value.split(",").map(function (item) { return item.trim(); })
      .filter(Boolean).slice(0, 100);
  }
  function autocaptureSet() {
    var set = {};
    listAttribute("data-autocapture").forEach(function (name) {
      set[name.toLowerCase()] = true;
    });
    ["buttons", "forms", "input", "copy", "rage"].forEach(function (name) {
      var attr = script.getAttribute("data-track-" + name);
      if (attr === "true") set[name] = true;
      if (attr === "false") delete set[name];
    });
    return set;
  }
  var config = {
    autocapture: autocaptureSet(),
    skipPaths: listAttribute("data-skip-paths"),
    maskPaths: listAttribute("data-mask-paths"),
    maskSelectors: listAttribute("data-mask-selectors"),
    blockSelectors: listAttribute("data-block-selectors"),
    hashMode: script.getAttribute("data-hash-mode")
      || (script.getAttribute("data-hash-routing") === "true" ? "routes" : "none"),
    queryParams: null,
    debounceMs: Math.min(10000, Math.max(0,
      parseInt(script.getAttribute("data-debounce-ms") || "0", 10) || 0)),
  };
  var queryAttr = script.getAttribute("data-query-params");
  if (queryAttr === "none") config.queryParams = [];
  else if (queryAttr && queryAttr !== "all") {
    config.queryParams = queryAttr.split(",").map(function (name) {
      return name.trim().toLowerCase();
    }).filter(Boolean);
  }

  // Visitor opt-out. Stored per namespace so opting out of one
  // tracker on a shared page leaves the others alone.
  var optOutKey = "pulse-opt-out" + (namespace === "pulse" ? "" : ":" + namespace);
  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (err) { return null; }
  }
  function storageSet(key, value) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch (err) { /* private mode, the window flag still works */ }
  }
  function optedOut() {
    if (window.pulseOptOut === true) return true;
    if (window["pulseOptOut_" + namespace] === true) return true;
    return storageGet(optOutKey) === "1";
  }
  function disabled() {
    if (optedOut()) return true;
    if (window.name && window.name.indexOf("pulse-disable") !== -1) return true;
    if (window.name && window.name.indexOf("pulse-disable-" + namespace) !== -1) return true;
    if (respectDnt && navigator.doNotTrack === "1") return true;
    return false;
  }

  // Path patterns: a plain prefix, * for one segment, ** for the
  // rest, or a regular expression between slashes. The same shapes
  // the server understands.
  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function matchPattern(pattern, path) {
    if (!pattern || pattern.length > 300 || !path) return false;
    if (pattern.length > 2 && pattern.charAt(0) === "/"
      && pattern.charAt(pattern.length - 1) === "/"
      && pattern.lastIndexOf("/") > 0) {
      try { return new RegExp(pattern.slice(1, -1)).test(path.slice(0, 1000)); }
      catch (err) { return false; }
    }
    if (pattern.indexOf("*") !== -1) {
      var rooted = pattern.charAt(0) === "/" ? pattern : "/" + pattern;
      var source = rooted.split("/").slice(1).map(function (segment) {
        if (segment === "**") return "(?:/.*)?";
        if (segment === "*") return "/[^/]+";
        return "/" + escapeRegExp(segment).replace(/\\\*/g, "[^/]*");
      }).join("");
      try { return new RegExp("^" + source + "$").test(path); }
      catch (err) { return false; }
    }
    var prefix = pattern.charAt(0) === "/" ? pattern : "/" + pattern;
    return path === prefix
      || path.indexOf(prefix.charAt(prefix.length - 1) === "/"
        ? prefix : prefix + "/") === 0;
  }
  function matchesAny(patterns, path) {
    return patterns.some(function (pattern) { return matchPattern(pattern, path); });
  }
  function maskedPath(path) {
    for (var i = 0; i < config.maskPaths.length; i++) {
      var pattern = config.maskPaths[i];
      if (!matchPattern(pattern, path)) continue;
      if (pattern.indexOf("*") !== -1) return pattern;
      var prefix = pattern.charAt(0) === "/" ? pattern : "/" + pattern;
      return prefix.replace(/\/$/, "") + "/*";
    }
    return path;
  }
  function routePath(url) {
    // The path a pattern sees: the pathname, plus a hash route when
    // hash routing is on, so /#/users/1 can be skipped or masked.
    var path = url.pathname;
    if (config.hashMode !== "none" && url.hash.indexOf("#/") === 0) {
      path += url.hash;
    }
    return path;
  }
  function isSkipped(urlText) {
    if (!config.skipPaths.length) return false;
    try {
      return matchesAny(config.skipPaths, routePath(new URL(urlText, location.href)));
    } catch (err) { return false; }
  }
  function cleanUrl(urlText) {
    try {
      var url = new URL(urlText, location.href);
      if (config.queryParams) {
        var kept = new URLSearchParams();
        url.searchParams.forEach(function (value, key) {
          if (config.queryParams.indexOf(key.toLowerCase()) !== -1) {
            kept.append(key, value);
          }
        });
        url.search = kept.toString() ? "?" + kept.toString() : "";
      }
      if (config.hashMode === "none") url.hash = "";
      else if (config.hashMode === "routes" && url.hash.indexOf("#/") !== 0) {
        url.hash = "";
      }
      var path = maskedPath(routePath(url));
      if (path !== routePath(url)) {
        var hashAt = path.indexOf("#");
        url.pathname = hashAt === -1 ? path : path.slice(0, hashAt) || "/";
        url.hash = hashAt === -1 ? "" : path.slice(hashAt);
      }
      return url.href;
    } catch (err) {
      return urlText;
    }
  }

  // Browser signals for bot detection, sent with pageviews only.
  // Nothing here identifies a person: an automation flag, counts and
  // a timezone name.
  var signalsCache = null;
  function browserSignals() {
    if (signalsCache) return signalsCache;
    var signals = {};
    try {
      if (typeof navigator.webdriver === "boolean") {
        signals.webdriver = navigator.webdriver;
      }
      if (navigator.languages) signals.languages = navigator.languages.length;
      if (navigator.hardwareConcurrency) {
        signals.hardwareConcurrency = navigator.hardwareConcurrency;
      }
      if (typeof navigator.maxTouchPoints === "number") {
        signals.maxTouchPoints = navigator.maxTouchPoints;
      }
      if (navigator.plugins) signals.plugins = navigator.plugins.length;
      signals.screenWidth = screen.width;
      signals.screenHeight = screen.height;
      var zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (zone) signals.timezone = zone;
      if (navigator.userAgentData && navigator.userAgentData.brands) {
        signals.brands = navigator.userAgentData.brands.map(function (brand) {
          return brand.brand;
        }).slice(0, 10);
      }
      if (navigator.connection && navigator.connection.effectiveType) {
        signals.connectionType = navigator.connection.effectiveType;
      }
    } catch (err) { /* signals are best effort */ }
    signalsCache = signals;
    return signals;
  }

  // Navigation timing phases for the first load: DNS, TLS, connect,
  // response, render, DOM load and full load, in milliseconds.
  function timingPhases() {
    try {
      var nav = performance.getEntriesByType("navigation")[0];
      if (!nav) return null;
      var phase = function (start, end) {
        if (!start && !end) return undefined;
        var value = Math.round((end || 0) - (start || 0));
        return value >= 0 ? Math.min(600000, value) : undefined;
      };
      var timing = {
        dnsMs: phase(nav.domainLookupStart, nav.domainLookupEnd),
        tlsMs: nav.secureConnectionStart
          ? phase(nav.secureConnectionStart, nav.connectEnd) : undefined,
        connectMs: phase(nav.connectStart, nav.connectEnd),
        responseMs: phase(nav.requestStart, nav.responseEnd),
        renderMs: phase(nav.responseEnd, nav.domInteractive),
        domLoadMs: phase(nav.domContentLoadedEventStart,
          nav.domContentLoadedEventEnd),
        fullLoadMs: nav.loadEventEnd ? Math.round(nav.loadEventEnd) : undefined,
      };
      Object.keys(timing).forEach(function (key) {
        if (timing[key] === undefined) delete timing[key];
      });
      return Object.keys(timing).length ? timing : null;
    } catch (err) {
      return null;
    }
  }

  // A simple send cap, so a runaway page loop cannot flood the
  // server from one tab. Autocapture has its own smaller caps.
  var sendTimes = [];
  var sendLimit = Math.max(10, parseInt(
    script.getAttribute("data-rate-limit") || "240", 10) || 240);
  function rateOk() {
    var now = Date.now();
    sendTimes = sendTimes.filter(function (at) { return now - at < 60000; });
    if (sendTimes.length >= sendLimit) return false;
    sendTimes.push(now);
    return true;
  }

  function send(type, payload) {
    if (disabled()) return Promise.resolve();
    if (payload.url && isSkipped(payload.url)) return Promise.resolve();
    if (!rateOk()) return Promise.resolve();
    payload.website = website;
    if (tag) payload.tag = tag;
    if (distinctId) payload.id = distinctId;
    if (cache) payload.cache = cache;
    if (payload.url) payload.url = cleanUrl(payload.url);
    return fetch(sendUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: type, payload: payload }),
      keepalive: true,
    }).then(function (res) { return res.json(); }).then(function (data) {
      if (data && data.cache) cache = data.cache;
    }).catch(function () { /* tracking must never break the page */ });
  }

  function pageview(url) {
    var payload = {
      url: url || location.href,
      referrer: document.referrer || undefined,
      title: document.title,
      hostname: location.hostname,
      language: navigator.language,
      screen: screen.width + "x" + screen.height,
      signals: browserSignals(),
    };
    if (document.readyState === "complete") {
      var timing = timingPhases();
      if (timing) payload.timing = timing;
    }
    return send("event", payload);
  }

  var api = {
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
    optOut: function () {
      storageSet(optOutKey, "1");
      window["pulseOptOut_" + namespace] = true;
    },
    optIn: function () {
      storageSet(optOutKey, null);
      window["pulseOptOut_" + namespace] = false;
      if (namespace === "pulse") window.pulseOptOut = false;
    },
    isOptedOut: function () { return optedOut(); },
    pageview: function (url) { return pageview(url); },
    // The mask and block selectors in force, so a replay recorder
    // loaded beside this script can honour the same choices.
    replayPrivacy: function () {
      return {
        maskSelectors: config.maskSelectors.slice(),
        blockSelectors: config.blockSelectors.slice(),
      };
    },
  };
  window[namespace] = api;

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

  function start() {
    // Engagement tracking. Each part can be switched off on the tag:
    // data-scroll-depth="false", data-outbound-links="false",
    // data-downloads="false", data-forms="false". The newer
    // autocapture parts are opt in, through data-autocapture with a
    // comma list such as "buttons,forms,input,copy,rage", because
    // they add event volume a site should choose on purpose.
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

    // Time on page. Visible time only: the clock runs while the tab
    // is in front of the visitor and pauses when it is hidden. A
    // heartbeat every 15 seconds sends the cumulative seconds for
    // this page view, and hiding or leaving the page sends the final
    // reading, so the last page of a visit is measured too. The
    // reading caps at one hour and the heartbeat stops there, so a
    // forgotten tab sends nothing more. Switch it off with
    // data-page-time="false" on the tracker tag. The opt-out check
    // inside send() applies to every heartbeat like any other event.
    var trackPageTime = script.getAttribute("data-page-time") !== "false";
    var PAGE_TIME_CAP = 3600;
    var pageTime = null;
    function newPageViewId() {
      return Math.random().toString(36).slice(2, 10)
        + Date.now().toString(36);
    }
    function pageTimeSeconds() {
      if (!pageTime) return 0;
      var ms = pageTime.accumulatedMs;
      if (pageTime.visibleSince) ms += Date.now() - pageTime.visibleSince;
      return Math.min(PAGE_TIME_CAP, Math.floor(ms / 1000));
    }
    function sendPageTime() {
      if (!trackPageTime || !autoPageview || !pageTime) return;
      var seconds = pageTimeSeconds();
      if (seconds < 1 || seconds <= pageTime.sentSeconds) return;
      pageTime.sentSeconds = seconds;
      send("event", {
        name: "page-time",
        data: { seconds: seconds, pageViewId: pageTime.id },
        url: pageTime.url, title: document.title,
        hostname: location.hostname, language: navigator.language,
        screen: screen.width + "x" + screen.height,
      });
    }
    function resetPageTime() {
      pageTime = {
        id: newPageViewId(),
        url: location.href,
        accumulatedMs: 0,
        visibleSince: document.visibilityState === "hidden"
          ? null : Date.now(),
        sentSeconds: 0,
      };
    }
    function flushPageTime() {
      if (!pageTime) return;
      if (pageTime.visibleSince) {
        pageTime.accumulatedMs += Date.now() - pageTime.visibleSince;
        pageTime.visibleSince = null;
      }
      sendPageTime();
    }
    if (trackPageTime && autoPageview) {
      resetPageTime();
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "hidden") {
          flushPageTime();
        } else if (pageTime && !pageTime.visibleSince) {
          pageTime.visibleSince = Date.now();
        }
      });
      window.addEventListener("pagehide", flushPageTime);
      if (typeof setInterval === "function") {
        var pageTimeTimer = setInterval(function () {
          if (document.visibilityState === "hidden") return;
          sendPageTime();
          if (pageTimeSeconds() >= PAGE_TIME_CAP
            && typeof clearInterval === "function") {
            clearInterval(pageTimeTimer);
          }
        }, 15000);
      }
    }

    if (autoPageview) pageview();

    // Timing phases land after the first pageview, so they ride a
    // small performance send once the page has loaded. A site that
    // already loads a vitals script can turn this off with
    // data-timing="false".
    if (script.getAttribute("data-timing") !== "false") {
      var timingSent = false;
      var sendTiming = function () {
        if (timingSent) return;
        var timing = timingPhases();
        if (!timing || timing.fullLoadMs === undefined) return;
        timingSent = true;
        send("performance", {
          url: location.href, hostname: location.hostname,
          language: navigator.language,
          screen: screen.width + "x" + screen.height,
          timing: timing, data: timing,
        });
      };
      if (document.readyState === "complete") sendTiming();
      else window.addEventListener("load", function () {
        setTimeout(sendTiming, 0);
      });
    }

    // One place decides whether a navigation counts. The address
    // check is the dedupe: a hash change can also arrive through
    // pushState or popstate, and it should still count once. With a
    // debounce set, a burst of route changes counts as the last one.
    var debounceTimer = null;
    function onNavigate() {
      if (location.href === lastUrl) return;
      flushScroll();
      flushPageTime();
      lastUrl = location.href;
      resetScroll();
      if (trackPageTime && autoPageview) resetPageTime();
      if (!autoPageview) return;
      if (config.debounceMs > 0) {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(function () {
          debounceTimer = null;
          pageview();
        }, config.debounceMs);
      } else {
        pageview();
      }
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
    if (config.hashMode !== "none") {
      window.addEventListener("hashchange", onNavigate);
    }

    var DOWNLOAD_EXTENSIONS = /\.(pdf|zip|tar|gz|tgz|rar|7z|dmg|pkg|exe|msi|apk|csv|tsv|xls|xlsx|doc|docx|ppt|pptx|odt|ods|mp3|mp4|wav|mov|epub|iso)$/i;

    // Mask and block choices for autocapture. Blocked elements are
    // never captured. Masked elements are captured with no label
    // text. The same selectors are what a replay recorder should
    // honour, and replayPrivacy() above hands them over.
    function matchesSelector(el, selectors) {
      if (!el || !el.closest) return false;
      for (var i = 0; i < selectors.length; i++) {
        try {
          if (el.closest(selectors[i])) return true;
        } catch (err) { /* a bad selector matches nothing */ }
      }
      return false;
    }
    function isBlocked(el) {
      if (!el || !el.closest) return false;
      if (el.closest("[data-pulse-block],[data-pulse-ignore]")) return true;
      return matchesSelector(el, config.blockSelectors);
    }
    function isMasked(el) {
      if (!el || !el.closest) return false;
      if (el.closest("[data-pulse-mask]")) return true;
      return matchesSelector(el, config.maskSelectors);
    }
    // Labels are button text a person can read, capped and scrubbed
    // of anything that looks like an address or a long number.
    function cleanLabel(text) {
      return String(text || "").replace(/\s+/g, " ").trim()
        .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
        .replace(/\d[\d\s-]{6,}\d/g, "[number]")
        .slice(0, 80);
    }
    function elementLabel(el) {
      if (isMasked(el)) return undefined;
      return cleanLabel(el.getAttribute("aria-label")
        || el.getAttribute("data-pulse-label")
        || el.innerText || el.textContent || el.tagName) || undefined;
    }

    var autocaptureCounts = {};
    function autocaptureOk(kind, cap) {
      autocaptureCounts[kind] = (autocaptureCounts[kind] || 0) + 1;
      return autocaptureCounts[kind] <= cap;
    }

    // Rage clicks: three or more fast clicks on the same element.
    // The marker carries a rounded position so a replay timeline can
    // show where it happened.
    var rageClicks = [];
    function noteRageClick(event, el) {
      if (!config.autocapture.rage) return;
      var now = Date.now();
      rageClicks = rageClicks.filter(function (click) {
        return now - click.at < 1000;
      });
      rageClicks.push({ at: now, el: el, x: event.pageX, y: event.pageY });
      var same = rageClicks.filter(function (click) { return click.el === el; });
      if (same.length === 3 && autocaptureOk("rage", 20)) {
        api.track("rage-click", {
          label: el ? elementLabel(el) : undefined,
          clicks: same.length,
          x: Math.round((event.pageX || 0) / 10) * 10,
          y: Math.round((event.pageY || 0) / 10) * 10,
        });
      }
    }

    function handleClick(event) {
      var target = event.target;
      if (isBlocked(target)) return;
      var anchor = target.closest ? target.closest("a[href]") : null;
      if (anchor && (trackOutbound || trackDownloads)) {
        try {
          var url = new URL(anchor.href, location.href);
          if (url.protocol === "http:" || url.protocol === "https:") {
            var isDownload = anchor.hasAttribute("download")
              || DOWNLOAD_EXTENSIONS.test(url.pathname);
            var fileName = url.pathname.split("/").pop() || "";
            if (trackDownloads && isDownload && fileName) {
              api.track("file-download", {
                fileName: decodeURIComponent(fileName),
                destinationDomain: url.hostname,
                destinationPath: url.pathname,
              });
            }
            if (trackOutbound && url.hostname !== location.hostname) {
              api.track("outbound-click", {
                destinationDomain: url.hostname,
                destinationPath: url.pathname,
              });
            }
          }
        } catch (err) { /* a bad href must never break the page */ }
      }
      // Declarative events: data-pulse-event="signup" with optional
      // data-pulse-event-plan="pro" properties beside it.
      var declarative = target.closest
        ? target.closest("[data-pulse-event]") : null;
      if (declarative && !isBlocked(declarative)) {
        var data = {};
        for (var i = 0; i < declarative.attributes.length; i++) {
          var attr = declarative.attributes[i];
          if (attr.name.indexOf("data-pulse-event-") === 0) {
            data[attr.name.slice("data-pulse-event-".length)] = attr.value;
          }
        }
        api.track(declarative.getAttribute("data-pulse-event"), data);
        noteRageClick(event, declarative);
        return;
      }
      var button = target.closest
        ? target.closest("button,[role='button']") : null;
      if (button && !isBlocked(button)) {
        noteRageClick(event, button);
        if (config.autocapture.buttons && autocaptureOk("buttons", 200)) {
          api.track("button-click", {
            label: elementLabel(button),
            elementId: button.id ? String(button.id).slice(0, 80) : undefined,
            masked: isMasked(button) || undefined,
          });
        }
      } else if (config.autocapture.rage) {
        noteRageClick(event, target);
      }
    }
    document.addEventListener("click", handleClick);
    document.addEventListener("auxclick", function (event) {
      if (event.button === 1) handleClick(event);
    });

    function formName(form) {
      if (!form) return "Form";
      return form.getAttribute("data-pulse-form")
        || form.id || form.getAttribute("name") || "Form";
    }
    function fieldKind(field) {
      var tagName = (field.tagName || "").toLowerCase();
      if (tagName === "select") return "select";
      if (tagName === "textarea") return "textarea";
      var type = (field.getAttribute("type") || "text").toLowerCase();
      return type;
    }
    function fieldUsable(field) {
      if (!field || !field.tagName) return false;
      var kind = fieldKind(field);
      // Passwords, hidden fields and file pickers are never read,
      // not even for their type. Disabled and read-only fields are
      // not interactions a person chose.
      if (["password", "hidden", "file", "submit", "button", "image", "reset"]
        .indexOf(kind) !== -1) return false;
      if (field.disabled || field.readOnly) return false;
      if (isBlocked(field)) return false;
      return true;
    }
    function fieldData(field) {
      // Type and form only. A field name is sent solely when the
      // site marked it with data-pulse-field on purpose. Values,
      // lengths and chosen options are never read.
      var form = field.closest ? field.closest("form") : null;
      var data = {
        fieldType: fieldKind(field),
        formName: form ? formName(form) : undefined,
        masked: isMasked(field) || undefined,
      };
      var named = field.getAttribute("data-pulse-field");
      if (named) data.fieldName = String(named).slice(0, 80);
      return data;
    }

    if (config.autocapture.forms) {
      var seenForms = {};
      document.addEventListener("focusin", function (event) {
        var field = event.target;
        if (!fieldUsable(field)) return;
        var form = field.closest ? field.closest("form") : null;
        var key = (form ? formName(form) : "page") + ":" + fieldKind(field)
          + ":" + location.pathname;
        if (seenForms[key]) return;
        seenForms[key] = true;
        if (autocaptureOk("forms", 100)) {
          api.track("form-interaction", fieldData(field));
        }
      });
    }
    if (config.autocapture.input) {
      document.addEventListener("change", function (event) {
        var field = event.target;
        if (!fieldUsable(field)) return;
        if (autocaptureOk("input", 200)) {
          api.track("input-change", fieldData(field));
        }
      });
    }
    if (config.autocapture.copy) {
      document.addEventListener("copy", function () {
        // The copied text itself is never read. Only a rough size
        // bucket, so copy behaviour can be counted without content.
        var length = 0;
        try {
          length = String(window.getSelection() || "").length;
        } catch (err) { length = 0; }
        var bucket = length === 0 ? "0"
          : length < 20 ? "1-19"
          : length < 100 ? "20-99"
          : length < 500 ? "100-499" : "500+";
        if (autocaptureOk("copy", 100)) {
          api.track("text-copy", { sizeBucket: bucket });
        }
      });
    }

    if (trackForms) {
      document.addEventListener("submit", function (event) {
        var form = event.target;
        if (!form || form.tagName !== "FORM") return;
        if (isBlocked(form)) return;
        // Name, action path, method and a field count only. Field
        // names and values are never read here.
        var fields = form.querySelectorAll("input, select, textarea");
        var counted = 0;
        for (var i = 0; i < fields.length; i++) {
          var type = (fields[i].getAttribute("type") || "").toLowerCase();
          if (type !== "hidden" && type !== "submit" && type !== "button") counted += 1;
        }
        var actionPath = location.pathname;
        try { actionPath = new URL(form.action || location.href, location.href).pathname; }
        catch (err) { /* keep the page path */ }
        api.track("form-submit", {
          formName: formName(form),
          actionPath: actionPath,
          method: (form.getAttribute("method") || "get").toUpperCase(),
          fieldCount: counted,
        });
      }, true);
    }
  }

  // Remote settings, opt in per tag. The fetch is raced against a
  // short wait so a slow host never delays the first pageview by
  // much, and any failure simply keeps the tag settings.
  if (script.getAttribute("data-remote-config") === "true") {
    var configUrl = sendUrl.replace(/\/api\/send$/, "")
      + "/api/websites/" + encodeURIComponent(website) + "/tracker-config";
    var started = false;
    var begin = function () {
      if (started) return;
      started = true;
      start();
    };
    var timer = setTimeout(begin, 800);
    fetch(configUrl, { headers: { accept: "application/json" } })
      .then(function (res) { return res.json(); })
      .then(function (remote) {
        if (remote && typeof remote === "object") {
          var auto = remote.autocapture || {};
          ["buttons", "forms", "inputChange", "copy", "rageClicks"]
            .forEach(function (key) {
              var short = { inputChange: "input", rageClicks: "rage" }[key] || key;
              if (typeof auto[key] === "boolean") {
                if (auto[key]) config.autocapture[short] = true;
                else delete config.autocapture[short];
              }
            });
          if (Array.isArray(remote.skipPaths)) config.skipPaths = remote.skipPaths;
          if (Array.isArray(remote.maskPaths)) config.maskPaths = remote.maskPaths;
          if (Array.isArray(remote.maskSelectors)) {
            config.maskSelectors = remote.maskSelectors;
          }
          if (Array.isArray(remote.blockSelectors)) {
            config.blockSelectors = remote.blockSelectors;
          }
          if (typeof remote.hashRouting === "boolean") {
            config.hashMode = remote.hashRouting ? "routes" : "none";
          }
          if (Array.isArray(remote.queryParams)) {
            config.queryParams = remote.queryParams;
          }
          if (typeof remote.debounceMs === "number") {
            config.debounceMs = Math.min(10000, Math.max(0, remote.debounceMs));
          }
        }
      })
      .catch(function () { /* tag settings stand */ })
      .then(function () {
        clearTimeout(timer);
        begin();
      });
  } else {
    start();
  }
})();
