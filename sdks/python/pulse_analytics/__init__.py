"""Pulse Python SDK.

Original implementation against the Pulse ingestion API:
POST /api/send, POST /api/batch, and
GET /api/pulse/experiments/config for flag and experiment variants.
Standard library only. No cookies are read, set, or sent; the session
cache token returned by the server is kept in memory only.
"""

from __future__ import annotations

import json
import random
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

__version__ = "1.2.4"
__all__ = ["Pulse", "create_pulse", "hash_ratio", "__version__"]


def hash_ratio(text):
    """FNV-1a over UTF-8 bytes, mapped to [0, 1). Deterministic."""
    value = 2166136261
    for byte in str(text).encode("utf-8"):
        value ^= byte
        value = (value * 16777619) & 0xFFFFFFFF
    return value / 4294967296


def _clean(obj):
    return {k: v for k, v in (obj or {}).items() if v is not None}


def _hostname(url):
    try:
        return urllib.parse.urlparse(url or "").hostname
    except ValueError:
        return None


class Pulse:
    def __init__(
        self,
        website_id,
        base_url="http://localhost:3000",
        api_key=None,
        distinct_id=None,
        user_agent=None,
        language=None,
        hostname=None,
        opt_out=False,
        flush_at=20,
        flush_interval=5.0,
        timeout=5.0,
        max_retries=3,
        retry_base=0.25,
        record_exposure=True,
        flag_cache_ttl=60.0,
        transport=None,
        on_error=None,
    ):
        if not website_id:
            raise ValueError("Pulse: website_id is required")
        self.website_id = str(website_id)
        self.base_url = str(base_url).rstrip("/")
        self.api_key = api_key
        self.user_agent = user_agent or f"pulse-python-sdk/{__version__}"
        self.language = language
        self.hostname = hostname
        self.flush_at = max(1, min(100, int(flush_at)))
        self.flush_interval = flush_interval
        self.timeout = timeout
        self.max_retries = int(max_retries)
        self.retry_base = retry_base
        self.record_exposure = record_exposure
        self.flag_cache_ttl = flag_cache_ttl
        # transport(method, url, headers, body_bytes, timeout) -> (status, body_bytes)
        self.transport = transport or self._urllib_transport
        self.on_error = on_error

        self._opted_out = bool(opt_out)
        self._queue = []
        self._lock = threading.Lock()
        self._distinct_id = distinct_id
        self._group = None
        self._cache = None
        # Sent as payload.salt so separate instances do not collapse
        # into one server session. It identifies nobody.
        self._salt = uuid.uuid4().hex
        self._flag_cache = None
        self._exposed = set()
        self._closed = False
        self._timer = None
        self._schedule()

    # -- lifecycle -----------------------------------------------------
    def _schedule(self):
        if not self.flush_interval or self._closed:
            return
        self._timer = threading.Timer(self.flush_interval, self._tick)
        self._timer.daemon = True
        self._timer.start()

    def _tick(self):
        try:
            self.flush()
        finally:
            self._schedule()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.shutdown()
        return False

    def shutdown(self):
        result = self.flush()
        self._closed = True
        if self._timer:
            self._timer.cancel()
        return result

    close = shutdown

    # -- opt out -------------------------------------------------------
    def set_opt_out(self, value):
        with self._lock:
            self._opted_out = bool(value)
            if self._opted_out:
                self._queue = []
                self._exposed.clear()
        return self._opted_out

    def opt_out(self):
        return self.set_opt_out(True)

    def opt_in(self):
        return self.set_opt_out(False)

    def is_opted_out(self):
        return self._opted_out

    def reset(self):
        with self._lock:
            self._distinct_id = None
            self._group = None
            self._cache = None
            self._salt = uuid.uuid4().hex
            self._exposed.clear()

    # -- capture -------------------------------------------------------
    def _enqueue(self, kind, payload):
        with self._lock:
            if self._opted_out or self._closed:
                return False
            body = _clean({
                "website": self.website_id,
                "id": self._distinct_id,
                "salt": self._salt,
                "cache": self._cache,
                "language": self.language,
                "hostname": self.hostname,
                **payload,
            })
            self._queue.append({"type": kind, "payload": body})
            ready = len(self._queue) >= self.flush_at
        if ready:
            threading.Thread(target=self.flush, daemon=True).start()
        return True

    def _with_group(self, data):
        if not self._group:
            return data
        return {**self._group, **(data or {})}

    def pageview(self, url="/", title=None, referrer=None, hostname=None,
                 language=None, screen=None, tag=None, status=None, data=None):
        return self._enqueue("event", _clean({
            "url": url, "title": title, "referrer": referrer,
            "hostname": hostname or _hostname(url) or self.hostname,
            "language": language or self.language, "screen": screen,
            "tag": tag, "status": status,
            "data": self._with_group(data) if data else None,
        }))

    def track(self, name, data=None, url="/", title=None, hostname=None, tag=None):
        if not name:
            raise ValueError("Pulse: track(name, data) needs an event name")
        return self._enqueue("event", _clean({
            "name": str(name), "data": self._with_group(data or {}),
            "url": url, "title": title,
            "hostname": hostname or _hostname(url) or self.hostname,
            "tag": tag,
        }))

    event = track

    def identify(self, distinct_id, properties=None):
        if not distinct_id:
            raise ValueError("Pulse: identify(distinct_id) needs an id")
        self._distinct_id = str(distinct_id)
        return self._enqueue("identify", _clean({
            "id": self._distinct_id, "data": properties,
        }))

    def group(self, group_type, group_id, properties=None):
        if not group_type or not group_id:
            raise ValueError("Pulse: group(group_type, group_id) needs both values")
        self._group = {"groupType": str(group_type), "groupId": str(group_id)}
        return self.track("group-identify", {**self._group, **(properties or {})})

    def revenue(self, amount, currency="USD", name="revenue", data=None, **options):
        if not isinstance(amount, (int, float)) or amount != amount:
            raise ValueError("Pulse: revenue(amount) needs a finite number")
        return self.track(name, {**(data or {}), "revenue": amount,
                                 "currency": currency}, **options)

    def ai_generation(self, model=None, provider=None, prompt_tokens=None,
                      completion_tokens=None, total_tokens=None,
                      latency_ms=None, cost=None, currency=None, status=None,
                      trace_id=None, name="ai-generation", data=None, **options):
        """Record one AI generation. Prompt and response text are not
        sent unless the caller puts them in data on purpose."""
        if total_tokens is None and prompt_tokens is not None \
                and completion_tokens is not None:
            total_tokens = prompt_tokens + completion_tokens
        return self.track(name, _clean({
            **(data or {}), "model": model, "provider": provider,
            "promptTokens": prompt_tokens,
            "completionTokens": completion_tokens,
            "totalTokens": total_tokens, "latencyMs": latency_ms,
            "cost": cost, "currency": currency, "status": status,
            "traceId": trace_id,
        }), **options)

    # -- flags ---------------------------------------------------------
    def fetch_flags(self, force=False):
        if self._opted_out:
            return []
        now = time.time()
        if not force and self._flag_cache \
                and now - self._flag_cache[0] < self.flag_cache_ttl:
            return self._flag_cache[1]
        query = urllib.parse.urlencode({"websiteId": self.website_id})
        _, body = self._request(
            "GET", f"{self.base_url}/api/pulse/experiments/config?{query}")
        experiments = json.loads(body or b"{}").get("experiments") or []
        self._flag_cache = (now, experiments)
        return experiments

    def evaluate_flag(self, key, distinct_id=None, force=False,
                      record_exposure=None):
        """Assigned variant name for a flag or experiment key, or None."""
        if self._opted_out:
            return None
        found = next((e for e in self.fetch_flags(force)
                      if e.get("key") == key), None)
        if not found or not found.get("variants"):
            return None
        visitor = distinct_id or self._distinct_id or self._salt
        variants = found["variants"]
        total = sum(float(v.get("weight") or 0) for v in variants)
        if total <= 0:
            chosen = variants[0].get("name")
        else:
            roll = hash_ratio(f"{self.website_id}:{key}:{visitor}") * total
            chosen = variants[-1].get("name")
            for variant in variants:
                roll -= float(variant.get("weight") or 0)
                if roll <= 0:
                    chosen = variant.get("name")
                    break
        record = self.record_exposure if record_exposure is None else record_exposure
        exposure_key = f"{key}:{chosen}"
        if record and exposure_key not in self._exposed:
            self._exposed.add(exposure_key)
            self.track("experiment-exposure",
                       {"experiment": key, "variant": chosen})
        return chosen

    def is_flag_enabled(self, key, **options):
        return self.evaluate_flag(key, **options) in (
            "true", "on", "enabled", "treatment")

    # -- transport -----------------------------------------------------
    def _headers(self):
        headers = {"Content-Type": "application/json",
                   "User-Agent": self.user_agent}
        if self.api_key:
            headers["x-pulse-api-key"] = self.api_key
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    def _urllib_transport(self, method, url, headers, body, timeout):
        request = urllib.request.Request(
            url, data=body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    def _request(self, method, url, payload=None):
        body = json.dumps(payload).encode("utf-8") if payload is not None else None
        last_error = None
        for attempt in range(self.max_retries + 1):
            if attempt:
                time.sleep(self.retry_base * (2 ** (attempt - 1))
                           + random.uniform(0, 0.1))
            try:
                status, raw = self.transport(
                    method, url, self._headers(), body, self.timeout)
            except Exception as error:  # network error or timeout: retry
                last_error = error
                continue
            if status == 429 or status >= 500:
                last_error = RuntimeError(f"Pulse: request failed with {status}")
                continue
            if status >= 400:
                raise RuntimeError(f"Pulse: request failed with {status}")
            return status, raw
        raise last_error or RuntimeError("Pulse: request failed")

    def _send_batch(self, items):
        if len(items) == 1:
            _, raw = self._request("POST", f"{self.base_url}/api/send", items[0])
            body = json.loads(raw or b"{}")
            if isinstance(body, dict) and body.get("cache"):
                self._cache = body["cache"]
            return 1
        _, raw = self._request("POST", f"{self.base_url}/api/batch", items)
        body = json.loads(raw or b"[]")
        if isinstance(body, list):
            for result in body:
                if isinstance(result, dict) and result.get("cache"):
                    self._cache = result["cache"]
        return len(items)

    def flush(self):
        """Send everything queued. Returns counts; never raises."""
        sent = dropped = 0
        while True:
            with self._lock:
                if self._opted_out or not self._queue:
                    return {"sent": sent, "dropped": dropped}
                items, self._queue = self._queue[:100], self._queue[100:]
            try:
                sent += self._send_batch(items)
            except Exception as error:
                dropped += len(items)
                if self.on_error:
                    self.on_error(error, items)


def create_pulse(website_id, **config):
    return Pulse(website_id, **config)
