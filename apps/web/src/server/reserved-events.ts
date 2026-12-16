// Engagement time on one page is capped at an hour. The heartbeat
// stops there, so a forgotten visible tab cannot grow a visit or a
// page-time reading without bound. The tracker carries the same cap.
export const PAGE_TIME_CAP_SECONDS = 3600;

// Reserved engagement event sanitizing, kept pure so the guarantee
// can be tested without a database: only the properties named here
// are stored, whatever the caller sent.

// Reserved engagement events from the tracker. Only the properties named
// here are stored, whatever the caller sent. That is the guarantee behind
// form tracking: field names the site did not mark, field values and
// copied text cannot ride along, and outbound or download query strings,
// which can carry tokens, are dropped.
const RESERVED_EVENTS = new Set([
  "scroll-depth", "outbound-click", "file-download", "form-submit",
  "button-click", "form-interaction", "input-change", "text-copy",
  "rage-click", "page-time",
]);

function cleanPath(value: unknown) {
  const text = String(value || "").trim();
  if (!text) return null;
  try {
    return new URL(text, "https://example.com").pathname.slice(0, 500);
  } catch {
    return text.split(/[?#]/)[0].slice(0, 500) || null;
  }
}

function cleanDomain(value: unknown) {
  const text = String(value || "").trim().toLowerCase();
  try {
    const host = text.includes("://") ? new URL(text).hostname : text.split("/")[0];
    return /^[a-z0-9.-]{1,253}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

function cleanLabel(value: unknown) {
  const text = String(value || "").replace(/\s+/g, " ").trim()
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/\d[\d\s-]{6,}\d/g, "[number]")
    .slice(0, 80);
  return text || null;
}

function cleanFormName(value: unknown) {
  return String(value || "Form")
    .replace(/[^\w .:-]/g, "").trim().slice(0, 100) || "Form";
}

const FIELD_TYPES = new Set([
  "text", "email", "tel", "url", "search", "number", "date", "time",
  "datetime-local", "month", "week", "checkbox", "radio", "select",
  "textarea", "range", "color", "password",
]);

function cleanFieldData(data: Record<string, unknown>) {
  const fieldType = String(data.fieldType || "text").toLowerCase();
  const out: Record<string, unknown> = {
    // A password field is reported as a password field and nothing
    // more. Its value is never in this object to begin with, and
    // the allowlist here keeps it that way for any caller.
    fieldType: FIELD_TYPES.has(fieldType) ? fieldType : "text",
  };
  if (data.formName) out.formName = cleanFormName(data.formName);
  if (data.fieldName) {
    out.fieldName = String(data.fieldName).replace(/[^\w .:-]/g, "")
      .trim().slice(0, 80);
  }
  if (data.masked === true) out.masked = true;
  return out;
}

export function sanitizeReservedEvent(
  eventName: string | null, data: Record<string, unknown>,
): Record<string, unknown> {
  if (!eventName || !RESERVED_EVENTS.has(eventName)) {
    // Custom events pass through, minus keys that can only be a
    // credential someone sent by mistake.
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data || {})) {
      if (/^(password|passwd|pwd)$/i.test(key)) continue;
      out[key] = value;
    }
    return out;
  }
  if (eventName === "page-time") {
    // Cumulative visible seconds for one page view, plus the random
    // per-page-view id the tracker minted for it. Nothing else rides
    // along: no title, no field data, no content of any kind.
    const seconds = typeof data.seconds === "number"
      && Number.isFinite(data.seconds)
      ? Math.min(PAGE_TIME_CAP_SECONDS, Math.max(0, Math.round(data.seconds)))
      : null;
    if (seconds === null) return {};
    const pageViewId = String(data.pageViewId || "")
      .replace(/[^\w-]/g, "").slice(0, 64);
    return pageViewId ? { seconds, pageViewId } : { seconds };
  }
  if (eventName === "scroll-depth") {
    const depth = typeof data.depth === "number" && Number.isFinite(data.depth)
      ? Math.min(100, Math.max(0, Math.round(data.depth))) : null;
    return depth === null ? {} : { depth };
  }
  if (eventName === "outbound-click") {
    const domain = cleanDomain(data.destinationDomain || data.destination);
    if (!domain) return {};
    return {
      destinationDomain: domain,
      destinationPath: cleanPath(data.destinationPath || data.destination) || "/",
    };
  }
  if (eventName === "file-download") {
    const rawName = String(data.fileName || "").split(/[?#]/)[0];
    const fileName = rawName.split("/").pop()?.slice(0, 200) || "";
    if (!fileName) return {};
    const extension = (fileName.includes(".")
      ? fileName.split(".").pop() || "" : "").toLowerCase().slice(0, 20);
    const domain = cleanDomain(data.destinationDomain || data.destination);
    return {
      fileName,
      ...(extension ? { extension } : {}),
      ...(domain ? { destinationDomain: domain } : {}),
      destinationPath: cleanPath(data.destinationPath || data.destination) || "/",
    };
  }
  if (eventName === "button-click" || eventName === "rage-click") {
    const out: Record<string, unknown> = {};
    const label = cleanLabel(data.label);
    if (label) out.label = label;
    if (data.elementId) {
      out.elementId = String(data.elementId).replace(/[^\w:-]/g, "").slice(0, 80);
    }
    if (data.masked === true) out.masked = true;
    if (eventName === "rage-click") {
      const clicks = typeof data.clicks === "number" && Number.isFinite(data.clicks)
        ? Math.min(100, Math.max(0, Math.round(data.clicks))) : 0;
      if (clicks) out.clicks = clicks;
      for (const axis of ["x", "y"] as const) {
        const value = data[axis];
        if (typeof value === "number" && Number.isFinite(value)) {
          out[axis] = Math.min(100000, Math.max(0, Math.round(value / 10) * 10));
        }
      }
    }
    return out;
  }
  if (eventName === "form-interaction" || eventName === "input-change") {
    return cleanFieldData(data);
  }
  if (eventName === "text-copy") {
    const bucket = String(data.sizeBucket || "");
    return ["0", "1-19", "20-99", "100-499", "500+"].includes(bucket)
      ? { sizeBucket: bucket } : {};
  }
  // form-submit: name, action path, method and a count. Nothing else.
  const method = String(data.method || "").toUpperCase() === "GET" ? "GET" : "POST";
  const fieldCount = typeof data.fieldCount === "number" && Number.isFinite(data.fieldCount)
    ? Math.min(500, Math.max(0, Math.round(data.fieldCount))) : 0;
  return {
    formName: cleanFormName(data.formName),
    actionPath: cleanPath(data.actionPath) || "/",
    method,
    fieldCount,
  };
}
