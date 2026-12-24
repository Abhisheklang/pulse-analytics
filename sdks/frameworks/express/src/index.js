// Pulse for Express. pulseMiddleware records a pageview when each
// response finishes, with status and duration. pulseErrorHandler
// records an error event and passes the error on. Both use duck-typed
// req/res objects, so no express import is needed here. No cookies are
// read, set, or sent.

import { Pulse } from "@pulselytics/node";

export function createPulseClient(config) {
  return new Pulse({ userAgent: "pulse-express-sdk/1.2.4", ...config });
}

export function pulseMiddleware(config = {}) {
  const pulse = config.pulse || createPulseClient(config);
  const skip = typeof config.skip === "function"
    ? config.skip
    : (req) => req.method !== "GET";
  const middleware = (req, res, next) => {
    const started = Date.now();
    res.on("finish", () => {
      if (skip(req, res)) return;
      const host = (req.headers && req.headers.host) || config.hostname;
      pulse.pageview({
        url: host ? `https://${host}${req.originalUrl || req.url || "/"}` : (req.originalUrl || req.url || "/"),
        hostname: host ? String(host).split(":")[0] : undefined,
        referrer: req.headers && req.headers.referer,
        language: req.headers && req.headers["accept-language"]
          ? String(req.headers["accept-language"]).split(",")[0] : undefined,
        status: res.statusCode,
        data: { durationMs: Date.now() - started },
      });
    });
    if (typeof next === "function") next();
  };
  middleware.pulse = pulse;
  return middleware;
}

export function pulseErrorHandler(config = {}) {
  const pulse = config.pulse || createPulseClient(config);
  const handler = (error, req, res, next) => {
    pulse.track("server-error", {
      name: (error && error.name) || "Error",
      message: String((error && error.message) || error).slice(0, 500),
      status: res && res.statusCode,
    }, { url: (req && (req.originalUrl || req.url)) || "/" });
    if (typeof next === "function") next(error);
  };
  handler.pulse = pulse;
  return handler;
}

export { Pulse };
export default pulseMiddleware;
