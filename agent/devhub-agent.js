/*!
 * DevHub in-page agent. Injected by the DevHub proxy, or added by hand:
 *   <script src="http://localhost:4900/agent.js?p=PROJECT_ID"></script>
 * Reports API calls (fetch + XHR), route changes with render time, Web Vitals
 * (TTFB, FCP, LCP, CLS, INP), JS errors and a heartbeat with heap / long tasks.
 * Dev-only: never ship this in a production build.
 */
(function () {
  "use strict";
  if (window.__DEVHUB_AGENT__) return;
  window.__DEVHUB_AGENT__ = true;

  var script = document.currentScript;
  var src = new URL(script ? script.src : location.href, location.href);
  var projectId = src.searchParams.get("p") || "";
  var viaProxy = src.pathname.indexOf("/__devhub/") === 0;
  var endpoint = viaProxy ? "/__devhub/collect" : src.origin + "/ingest/" + encodeURIComponent(projectId);

  var origFetch = window.fetch ? window.fetch.bind(window) : null;
  var sid = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  var queue = [];
  var flushTimer = null;
  var now = function () { return Date.now(); };
  var route = function () { return location.pathname + location.search + location.hash; };
  var SKIP = /\/__devhub\/|\/ingest\/|\/@vite\/|\/@fs\/|\/@id\/|sockjs-node|\.hot-update\.|\/ng-cli-ws|__vite_ping|\/livereload/;
  var SENSITIVE = /login|logout|auth|token|password|passwd|secret|otp/i;

  function push(evt) {
    evt.sid = sid;
    evt.t = evt.t || now();
    if (!evt.route) evt.route = route();
    queue.push(evt);
    if (queue.length >= 25) flush();
    else if (!flushTimer) flushTimer = setTimeout(flush, 1500);
  }

  function flush(useBeacon) {
    clearTimeout(flushTimer);
    flushTimer = null;
    if (!queue.length) return;
    var body = JSON.stringify({ events: queue.splice(0, queue.length) });
    try {
      if (useBeacon && navigator.sendBeacon) {
        navigator.sendBeacon(endpoint, new Blob([body], { type: viaProxy ? "application/json" : "text/plain" }));
      } else if (origFetch) {
        origFetch(endpoint, { method: "POST", body: body, keepalive: body.length < 60000, headers: { "Content-Type": viaProxy ? "application/json" : "text/plain" }, mode: viaProxy ? "same-origin" : "cors", credentials: "omit" }).catch(function () {});
      }
    } catch (e) { /* never break the app */ }
  }

  function preview(v) {
    if (v == null) return undefined;
    if (typeof v === "string") return v.slice(0, 2000);
    if (typeof URLSearchParams !== "undefined" && v instanceof URLSearchParams) return v.toString().slice(0, 2000);
    if (typeof FormData !== "undefined" && v instanceof FormData) return "[FormData]";
    if (typeof Blob !== "undefined" && v instanceof Blob) return "[Blob " + v.size + " bytes]";
    if (v instanceof ArrayBuffer) return "[ArrayBuffer " + v.byteLength + " bytes]";
    return undefined;
  }

  // Response bodies: kept for every call when they are text (JSON, XML, HTML, plain), up to RES_MAX characters.
  // Streams (SSE), binary data and anything on a SENSITIVE url are never read.
  var RES_MAX = 16000;
  function textual(ct) {
    ct = String(ct || "").toLowerCase();
    if (!ct) return true; // unknown: try, it is capped anyway
    if (/event-stream|octet-stream|image\/|audio\/|video\/|font\/|pdf|zip|protobuf|msgpack/.test(ct)) return false;
    return /json|text\/|xml|javascript|graphql|x-www-form-urlencoded|problem/.test(ct);
  }
  function capBody(evt, txt) {
    txt = String(txt == null ? "" : txt);
    evt.resLen = txt.length;
    if (txt.length > RES_MAX) {
      evt.res = txt.slice(0, RES_MAX);
      evt.resCut = true;
    } else evt.res = txt;
  }

  // ---------- API calls: fetch ----------
  if (origFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input instanceof URL ? input.href : (input && input.url) || "";
      var method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
      if (SKIP.test(url)) return origFetch(input, init);
      var started = performance.now();
      var at = now();
      var r = route();
      var req = SENSITIVE.test(url) ? undefined : preview(init && init.body);
      return origFetch(input, init).then(
        function (res) {
          var dur = performance.now() - started;
          var ct = res.headers.get("content-type") || "";
          var evt = { k: "api", type: "fetch", method: method, url: new URL(url, location.href).href, status: res.status, dur: dur, size: +res.headers.get("content-length") || 0, ct: ct.slice(0, 120), t: at, route: r, req: req };
          if (!SENSITIVE.test(url) && res.status !== 204 && res.status !== 304 && textual(ct) && !(evt.size > 2000000)) {
            var sent = false;
            var send = function () { if (!sent) { sent = true; push(evt); } };
            setTimeout(send, 4000);
            try {
              res.clone().text().then(function (txt) { capBody(evt, txt); send(); }, send);
            } catch (e) { send(); }
          } else push(evt);
          return res;
        },
        function (err) {
          push({ k: "api", type: "fetch", method: method, url: new URL(url, location.href).href, status: 0, dur: performance.now() - started, err: String((err && err.message) || err), t: at, route: r, req: req });
          throw err;
        }
      );
    };
  }

  // ---------- API calls: XMLHttpRequest (Angular HttpClient default) ----------
  var XO = XMLHttpRequest.prototype.open;
  var XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__dh = { method: String(method || "GET").toUpperCase(), url: String(url) };
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    var meta = this.__dh;
    if (meta && !SKIP.test(meta.url)) {
      var xhr = this;
      var started = performance.now();
      var at = now();
      var r = route();
      var req = SENSITIVE.test(meta.url) ? undefined : preview(body);
      xhr.addEventListener("loadend", function () {
        var evt = { k: "api", type: "xhr", method: meta.method, url: new URL(meta.url, location.href).href, status: xhr.status, dur: performance.now() - started, t: at, route: r, req: req };
        try {
          evt.size = +xhr.getResponseHeader("content-length") || 0;
          var xct = xhr.getResponseHeader("content-type") || "";
          evt.ct = xct.slice(0, 120);
          if (!SENSITIVE.test(meta.url) && textual(xct)) {
            if (xhr.responseType === "" || xhr.responseType === "text") capBody(evt, xhr.responseText);
            else if (xhr.responseType === "json" && xhr.response != null) capBody(evt, JSON.stringify(xhr.response));
          }
        } catch (e) { /* ignore */ }
        if (xhr.status === 0) evt.err = "Network error / aborted / CORS";
        push(evt);
      });
    }
    return XS.apply(this, arguments);
  };

  // ---------- Routing + render time ----------
  // Render time = route change → DOM stops mutating for 120ms (capped at 10s).
  var currentRoute = route();
  var navToken = 0;
  function settle(start, cb) {
    var token = ++navToken;
    var last = performance.now();
    var mo = new MutationObserver(function () { last = performance.now(); });
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: false, characterData: true });
    (function check() {
      if (token !== navToken) { mo.disconnect(); return; }
      var t = performance.now();
      if (t - last > 120 || t - start > 10000) { mo.disconnect(); cb(Math.max(0, last - start)); }
      else setTimeout(check, 50);
    })();
  }
  function onRoute(type) {
    var next = route();
    if (next === currentRoute) return;
    var from = currentRoute;
    flushRouteVitals(from);
    currentRoute = next;
    var start = performance.now();
    var at = now();
    settle(start, function (dur) { push({ k: "nav", type: type, from: from, to: next, route: next, dur: dur, t: at }); });
  }
  ["pushState", "replaceState"].forEach(function (fn) {
    var orig = history[fn];
    history[fn] = function () {
      var out = orig.apply(this, arguments);
      onRoute(fn === "pushState" ? "push" : "replace");
      return out;
    };
  });
  window.addEventListener("popstate", function () { onRoute("pop"); });
  window.addEventListener("hashchange", function () { onRoute("hash"); });

  // ---------- Web Vitals ----------
  var routeCls = 0, routeInp = 0, lcp = 0, lcpSent = false;
  function vital(name, value, r) { if (value >= 0 && isFinite(value)) push({ k: "vital", name: name, value: value, route: r || route() }); }
  function flushRouteVitals(r) {
    if (!lcpSent && lcp) { vital("LCP", lcp, r); lcpSent = true; }
    if (routeCls > 0) vital("CLS", routeCls, r);
    if (routeInp > 0) vital("INP", routeInp, r);
    routeCls = 0;
    routeInp = 0;
  }
  function observe(type, cb, opts) {
    try {
      var po = new PerformanceObserver(function (list) { list.getEntries().forEach(cb); });
      po.observe(Object.assign({ type: type, buffered: true }, opts || {}));
    } catch (e) { /* unsupported */ }
  }
  observe("paint", function (e) { if (e.name === "first-contentful-paint") vital("FCP", e.startTime); });
  observe("largest-contentful-paint", function (e) { lcp = e.startTime; });
  observe("layout-shift", function (e) { if (!e.hadRecentInput) routeCls += e.value; });
  observe("event", function (e) { if (e.interactionId && e.duration > routeInp) routeInp = e.duration; }, { durationThreshold: 16 });
  ["keydown", "pointerdown"].forEach(function (t) {
    addEventListener(t, function () { if (!lcpSent && lcp) { vital("LCP", lcp); lcpSent = true; } }, { once: true, capture: true });
  });
  var longTasks = 0, longTaskMs = 0;
  observe("longtask", function (e) { longTasks++; longTaskMs += e.duration; });

  function pageLoadVitals() {
    var nav = performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
    if (nav) {
      vital("TTFB", nav.responseStart);
      vital("DCL", nav.domContentLoadedEventEnd);
      if (nav.loadEventEnd > 0) vital("LOAD", nav.loadEventEnd);
    }
    push({ k: "nav", type: "load", from: "", to: currentRoute, route: currentRoute, dur: nav ? nav.domContentLoadedEventEnd : performance.now() });
  }
  if (document.readyState === "complete") setTimeout(pageLoadVitals, 0);
  else addEventListener("load", function () { setTimeout(pageLoadVitals, 0); });

  // ---------- Errors ----------
  addEventListener("error", function (e) {
    if (e.target && e.target !== window && (e.target.src || e.target.href)) {
      push({ k: "err", kind: "resource", msg: "Failed to load " + (e.target.tagName || "").toLowerCase() + ": " + (e.target.src || e.target.href) });
      return;
    }
    push({ k: "err", kind: "error", msg: e.message || String(e.error), stack: e.error && e.error.stack, src: e.filename ? e.filename + ":" + e.lineno + ":" + e.colno : undefined });
  }, true);
  addEventListener("unhandledrejection", function (e) {
    var r = e.reason;
    push({ k: "err", kind: "rejection", msg: (r && r.message) || String(r), stack: r && r.stack });
  });
  var origConsoleError = console.error;
  console.error = function () {
    try {
      var parts = Array.prototype.map.call(arguments, function (a) {
        if (a instanceof Error) return a.message;
        if (typeof a === "object") { try { return JSON.stringify(a).slice(0, 300); } catch (e) { return String(a); } }
        return String(a);
      });
      var errArg = Array.prototype.find.call(arguments, function (a) { return a instanceof Error; });
      push({ k: "err", kind: "console", msg: parts.join(" ").slice(0, 1000), stack: errArg && errArg.stack });
    } catch (e) { /* ignore */ }
    return origConsoleError.apply(console, arguments);
  };

  // ---------- Heartbeat: keeps the "active pages" list live ----------
  var frames = 0, fpsStart = performance.now();
  (function raf() { frames++; requestAnimationFrame(raf); })();
  function heartbeat() {
    var t = performance.now();
    var fps = document.visibilityState === "visible" ? Math.round((frames * 1000) / (t - fpsStart)) : undefined;
    frames = 0;
    fpsStart = t;
    var mem = performance.memory;
    push({ k: "hb", vis: document.visibilityState === "visible", heap: mem ? mem.usedJSHeapSize : undefined, dom: document.getElementsByTagName("*").length, lt: longTasks, ltms: Math.round(longTaskMs), fps: fps, ua: navigator.userAgent });
    longTasks = 0;
    longTaskMs = 0;
    flush();
  }
  push({ k: "hb", vis: true, ua: navigator.userAgent });
  setInterval(heartbeat, 5000);

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") {
      flushRouteVitals(currentRoute);
      flush(true);
    }
  });
  addEventListener("pagehide", function () {
    flushRouteVitals(currentRoute);
    push({ k: "end" });
    flush(true);
  });
})();
