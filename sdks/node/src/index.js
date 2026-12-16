// Pulse Node SDK. Original implementation against the Pulse ingestion
// API: POST /api/send for one payload, POST /api/batch for many, and
// GET /api/pulse/experiments/config for flag and experiment variants.
// No cookies are read, set, or sent. The session cache token returned
// by the server is kept in memory only.

const SDK_VERSION = "0.1.0";

function cleanBaseUrl(value) {
  return String(value || "http://localhost:3000").replace(/\/+$/, "");
}

function randomId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `anon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

// FNV-1a over UTF-8 bytes, mapped to [0, 1). Deterministic, so the same
// visitor keeps the same variant across calls and processes.
export function hashRatio(text) {
  let hash = 2166136261;
  const bytes = new TextEncoder().encode(String(text));
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname || undefined;
  } catch {
    return undefined;
  }
}

function dropUndefined(obj) {
  const out = {};
  for (const [key, value] of Object.entries(obj || {})) {
    if (value !== undefined && value !== null) out[key] = value;
  }
  return out;
}

export class Pulse {
  constructor(config = {}) {
    if (!config.websiteId) throw new Error("Pulse: websiteId is required");
    this.baseUrl = cleanBaseUrl(config.baseUrl);
    this.websiteId = String(config.websiteId);
    this.apiKey = config.apiKey || undefined;
    this.userAgent = config.userAgent || `pulse-node-sdk/${SDK_VERSION}`;
    this.language = config.language || undefined;
    this.hostname = config.hostname || undefined;
    this.fetchImpl = config.fetchImpl || globalThis.fetch;
    if (typeof this.fetchImpl !== "function") {
      throw new Error("Pulse: no fetch implementation available, pass fetchImpl");
    }
    this.flushAt = Math.max(1, Math.min(100, config.flushAt ?? 20));
    this.flushIntervalMs = config.flushIntervalMs ?? 5000;
    this.timeoutMs = config.timeoutMs ?? 5000;
    this.maxRetries = config.maxRetries ?? 3;
    this.retryBaseMs = config.retryBaseMs ?? 250;
    this.onError = typeof config.onError === "function" ? config.onError : null;
    this.recordExposure = config.recordExposure !== false;
    this.flagCacheTtlMs = config.flagCacheTtlMs ?? 60000;

    this.optedOut = Boolean(config.optOut);
    this.queue = [];
    this.distinctId = config.distinctId || undefined;
    this.groupContext = undefined;
    this.cache = undefined;
    // Sent as payload.salt so separate SDK instances do not collapse
    // into one server session. It is not a distinct id and identifies
    // nobody.
    this.salt = config.salt || randomId();
    this.flagCache = null;
    this.exposed = new Set();
    this.timer = null;
    this.flushing = null;
    this.closed = false;
    this.scheduleTimer();
  }

  scheduleTimer() {
    if (!this.flushIntervalMs || this.closed) return;
    this.timer = setTimeout(() => {
      this.flush().catch(() => {});
      this.scheduleTimer();
    }, this.flushIntervalMs);
    if (this.timer && typeof this.timer.unref === "function") this.timer.unref();
  }

  setOptOut(value) {
    this.optedOut = Boolean(value);
    if (this.optedOut) {
      this.queue = [];
      this.exposed.clear();
    }
    return this.optedOut;
  }

  optOut() {
    return this.setOptOut(true);
  }

  optIn() {
    return this.setOptOut(false);
  }

  isOptedOut() {
    return this.optedOut;
  }

  enqueue(type, payload) {
    if (this.optedOut || this.closed) return false;
    const body = dropUndefined({
      website: this.websiteId,
      id: this.distinctId,
      salt: this.salt,
      cache: this.cache,
      language: this.language,
      hostname: this.hostname,
      ...payload,
    });
    this.queue.push({ type, payload: body });
    if (this.queue.length >= this.flushAt) {
      this.flush().catch(() => {});
    }
    return true;
  }

  withGroup(data) {
    if (!this.groupContext) return data;
    return { ...this.groupContext, ...(data || {}) };
  }

  pageview(options = {}) {
    const url = options.url || options.path || "/";
    return this.enqueue("event", dropUndefined({
      url,
      title: options.title,
      referrer: options.referrer,
      hostname: options.hostname || hostnameOf(url) || this.hostname,
      language: options.language || this.language,
      screen: options.screen,
      tag: options.tag,
      status: options.status,
      data: options.data ? this.withGroup(options.data) : undefined,
    }));
  }

  track(name, data, options = {}) {
    if (!name || typeof name !== "string") {
      throw new Error("Pulse: track(name, data) needs an event name");
    }
    return this.enqueue("event", dropUndefined({
      name,
      data: this.withGroup(data || {}),
      url: options.url || options.path || "/",
      title: options.title,
      hostname: options.hostname || hostnameOf(options.url || "") || this.hostname,
      tag: options.tag,
    }));
  }

  // Alias matching the wording used in the Pulse docs.
  event(name, data, options) {
    return this.track(name, data, options);
  }

  identify(distinctId, properties) {
    if (!distinctId) throw new Error("Pulse: identify(distinctId) needs an id");
    this.distinctId = String(distinctId);
    return this.enqueue("identify", {
      id: this.distinctId,
      data: properties || undefined,
    });
  }

  reset() {
    this.distinctId = undefined;
    this.groupContext = undefined;
    this.cache = undefined;
    this.salt = randomId();
    this.exposed.clear();
  }

  group(groupType, groupId, properties) {
    if (!groupType || !groupId) {
      throw new Error("Pulse: group(groupType, groupId) needs both values");
    }
    this.groupContext = {
      groupType: String(groupType),
      groupId: String(groupId),
    };
    return this.track("group-identify", {
      ...this.groupContext,
      ...(properties || {}),
    });
  }

  revenue(amount, options = {}) {
    if (typeof amount !== "number" || !Number.isFinite(amount)) {
      throw new Error("Pulse: revenue(amount) needs a finite number");
    }
    const { name, currency, data, ...rest } = options;
    return this.track(name || "revenue", {
      ...(data || {}),
      revenue: amount,
      currency: currency || "USD",
    }, rest);
  }

  // Records one AI generation as an event. Prompt and response text are
  // not sent unless the caller puts them in data on purpose.
  aiGeneration(options = {}) {
    const promptTokens = options.promptTokens ?? options.inputTokens;
    const completionTokens = options.completionTokens ?? options.outputTokens;
    const totalTokens = options.totalTokens
      ?? (typeof promptTokens === "number" && typeof completionTokens === "number"
        ? promptTokens + completionTokens
        : undefined);
    const { data, ...rest } = options;
    return this.track(options.name || "ai-generation", dropUndefined({
      ...(data || {}),
      model: options.model,
      provider: options.provider,
      promptTokens,
      completionTokens,
      totalTokens,
      latencyMs: options.latencyMs,
      cost: options.cost,
      currency: options.currency,
      status: options.status,
      traceId: options.traceId,
    }), rest.url || rest.path ? rest : {});
  }

  async fetchFlags(force = false) {
    if (this.optedOut) return [];
    const now = Date.now();
    if (!force && this.flagCache && now - this.flagCache.at < this.flagCacheTtlMs) {
      return this.flagCache.experiments;
    }
    const url = `${this.baseUrl}/api/pulse/experiments/config?websiteId=${encodeURIComponent(this.websiteId)}`;
    const res = await this.request(url, { method: "GET" });
    const body = await res.json().catch(() => ({}));
    const experiments = Array.isArray(body.experiments) ? body.experiments : [];
    this.flagCache = { at: now, experiments };
    return experiments;
  }

  // Returns the assigned variant name for a flag or experiment key, or
  // null when the key is unknown, has no variants, or the visitor has
  // opted out. Assignment is a weighted deterministic hash of the
  // website, key, and visitor id.
  async evaluateFlag(key, options = {}) {
    if (this.optedOut) return null;
    const experiments = await this.fetchFlags(options.force);
    const found = experiments.find((item) => item.key === key);
    if (!found || !Array.isArray(found.variants) || found.variants.length === 0) {
      return null;
    }
    const visitor = options.distinctId || this.distinctId || this.salt;
    const total = found.variants.reduce(
      (sum, variant) => sum + (Number(variant.weight) || 0), 0);
    if (total <= 0) return found.variants[0].name ?? null;
    let roll = hashRatio(`${this.websiteId}:${key}:${visitor}`) * total;
    let chosen = found.variants[found.variants.length - 1].name;
    for (const variant of found.variants) {
      roll -= Number(variant.weight) || 0;
      if (roll <= 0) {
        chosen = variant.name;
        break;
      }
    }
    const exposureKey = `${key}:${chosen}`;
    if (this.recordExposure && options.recordExposure !== false
      && !this.exposed.has(exposureKey)) {
      this.exposed.add(exposureKey);
      this.track("experiment-exposure", { experiment: key, variant: chosen });
    }
    return chosen ?? null;
  }

  async isFlagEnabled(key, options = {}) {
    const variant = await this.evaluateFlag(key, options);
    return variant === "true" || variant === "on" || variant === "enabled"
      || variant === "treatment";
  }

  headers() {
    const headers = {
      "content-type": "application/json",
      "user-agent": this.userAgent,
    };
    if (this.apiKey) {
      headers["x-pulse-api-key"] = this.apiKey;
      headers.authorization = `Bearer ${this.apiKey}`;
    }
    return headers;
  }

  async request(url, init) {
    let lastError;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      if (attempt > 0) {
        const delay = this.retryBaseMs * 2 ** (attempt - 1)
          + Math.floor(Math.random() * 100);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.fetchImpl(url, {
          ...init,
          headers: { ...this.headers(), ...(init.headers || {}) },
          signal: controller.signal,
          credentials: "omit",
        });
        if (res.status === 429 || res.status >= 500) {
          lastError = new Error(`Pulse: request failed with ${res.status}`);
          continue;
        }
        if (!res.ok) {
          throw new Error(`Pulse: request failed with ${res.status}`);
        }
        return res;
      } catch (error) {
        lastError = error;
        const retryable = error.name === "AbortError"
          || error.message.startsWith("Pulse: request failed with 429")
          || /Pulse: request failed with 5/.test(error.message)
          || error instanceof TypeError;
        if (!retryable) throw error;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError || new Error("Pulse: request failed");
  }

  async sendBatch(items) {
    if (items.length === 1) {
      const res = await this.request(`${this.baseUrl}/api/send`, {
        method: "POST",
        body: JSON.stringify(items[0]),
      });
      const body = await res.json().catch(() => ({}));
      if (body && body.cache) this.cache = body.cache;
      return 1;
    }
    const res = await this.request(`${this.baseUrl}/api/batch`, {
      method: "POST",
      body: JSON.stringify(items),
    });
    const body = await res.json().catch(() => []);
    if (Array.isArray(body)) {
      for (const result of body) {
        if (result && result.cache) this.cache = result.cache;
      }
    }
    return items.length;
  }

  // Sends everything queued. Resolves with counts instead of throwing,
  // so analytics failures never break the host app. Pass onError in the
  // config to observe failures.
  async flush() {
    if (this.flushing) return this.flushing;
    if (this.optedOut || this.queue.length === 0) {
      return { sent: 0, dropped: 0 };
    }
    const run = (async () => {
      let sent = 0;
      let dropped = 0;
      while (this.queue.length > 0 && !this.optedOut) {
        const items = this.queue.splice(0, 100);
        try {
          sent += await this.sendBatch(items);
        } catch (error) {
          dropped += items.length;
          if (this.onError) this.onError(error, items);
        }
      }
      return { sent, dropped };
    })();
    this.flushing = run;
    try {
      return await run;
    } finally {
      this.flushing = null;
    }
  }

  async shutdown() {
    const result = await this.flush();
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    return result;
  }

  async close() {
    return this.shutdown();
  }
}

export function createPulse(config) {
  return new Pulse(config);
}

export default Pulse;
