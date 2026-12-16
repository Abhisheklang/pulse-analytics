//! Pulse Rust SDK. Original implementation against the Pulse ingestion
//! API: POST /api/send, POST /api/batch, and
//! GET /api/pulse/experiments/config for flag and experiment variants.
//! No cookies are read, set, or sent; the session cache token returned
//! by the server is kept in memory only.

use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const VERSION: &str = "0.1.0";

/// FNV-1a over UTF-8 bytes, mapped to [0, 1). Deterministic.
pub fn hash_ratio(text: &str) -> f64 {
    let mut hash: u32 = 2166136261;
    for byte in text.as_bytes() {
        hash ^= *byte as u32;
        hash = hash.wrapping_mul(16777619);
    }
    hash as f64 / 4294967296.0
}

#[derive(Clone)]
pub struct Config {
    pub website_id: String,
    pub base_url: String,
    pub api_key: Option<String>,
    pub distinct_id: Option<String>,
    pub user_agent: Option<String>,
    pub language: Option<String>,
    pub hostname: Option<String>,
    pub opt_out: bool,
    pub flush_at: usize,
    pub flush_interval: Duration,
    pub timeout: Duration,
    pub max_retries: u32,
    pub retry_base: Duration,
    pub record_exposure: bool,
    pub flag_cache_ttl: Duration,
}

impl Config {
    pub fn new(website_id: impl Into<String>) -> Self {
        Config {
            website_id: website_id.into(),
            base_url: "http://localhost:3000".to_string(),
            api_key: None,
            distinct_id: None,
            user_agent: None,
            language: None,
            hostname: None,
            opt_out: false,
            flush_at: 20,
            flush_interval: Duration::from_secs(5),
            timeout: Duration::from_secs(5),
            max_retries: 3,
            retry_base: Duration::from_millis(250),
            record_exposure: true,
            flag_cache_ttl: Duration::from_secs(60),
        }
    }
}

struct State {
    queue: Vec<Value>,
    distinct_id: Option<String>,
    group: Option<Map<String, Value>>,
    cache: Option<String>,
    salt: String,
    flag_cache: Option<(Instant, Vec<Value>)>,
    exposed: HashSet<String>,
}

#[derive(Clone)]
pub struct Pulse {
    config: Config,
    state: Arc<Mutex<State>>,
    opted_out: Arc<AtomicBool>,
    closed: Arc<AtomicBool>,
}

fn random_salt() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{:x}{:x}", nanos, std::process::id())
}

fn hostname_of(url: &str) -> Option<String> {
    let rest = url.split("://").nth(1)?;
    let host = rest.split(['/', '?', '#']).next()?;
    let host = host.split(':').next()?;
    if host.is_empty() {
        None
    } else {
        Some(host.to_string())
    }
}

fn clean(mut map: Map<String, Value>) -> Map<String, Value> {
    map.retain(|_, value| !value.is_null());
    map
}

impl Pulse {
    pub fn new(config: Config) -> Self {
        assert!(!config.website_id.is_empty(), "Pulse: website_id is required");
        let pulse = Pulse {
            opted_out: Arc::new(AtomicBool::new(config.opt_out)),
            closed: Arc::new(AtomicBool::new(false)),
            state: Arc::new(Mutex::new(State {
                queue: Vec::new(),
                distinct_id: config.distinct_id.clone(),
                group: None,
                cache: None,
                salt: random_salt(),
                flag_cache: None,
                exposed: HashSet::new(),
            })),
            config,
        };
        if !pulse.config.flush_interval.is_zero() {
            let background = pulse.clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(background.config.flush_interval);
                if background.closed.load(Ordering::SeqCst) {
                    break;
                }
                background.flush();
            });
        }
        pulse
    }

    pub fn set_opt_out(&self, value: bool) -> bool {
        self.opted_out.store(value, Ordering::SeqCst);
        if value {
            let mut state = self.state.lock().unwrap();
            state.queue.clear();
            state.exposed.clear();
        }
        value
    }

    pub fn opt_out(&self) -> bool {
        self.set_opt_out(true)
    }

    pub fn opt_in(&self) -> bool {
        self.set_opt_out(false)
    }

    pub fn is_opted_out(&self) -> bool {
        self.opted_out.load(Ordering::SeqCst)
    }

    pub fn reset(&self) {
        let mut state = self.state.lock().unwrap();
        state.distinct_id = None;
        state.group = None;
        state.cache = None;
        state.salt = random_salt();
        state.exposed.clear();
    }

    fn enqueue(&self, kind: &str, payload: Map<String, Value>) -> bool {
        if self.is_opted_out() || self.closed.load(Ordering::SeqCst) {
            return false;
        }
        let ready = {
            let mut state = self.state.lock().unwrap();
            let mut body = Map::new();
            body.insert("website".into(), json!(self.config.website_id));
            if let Some(id) = &state.distinct_id {
                body.insert("id".into(), json!(id));
            }
            body.insert("salt".into(), json!(state.salt));
            if let Some(cache) = &state.cache {
                body.insert("cache".into(), json!(cache));
            }
            if let Some(language) = &self.config.language {
                body.insert("language".into(), json!(language));
            }
            if let Some(hostname) = &self.config.hostname {
                body.insert("hostname".into(), json!(hostname));
            }
            for (key, value) in payload {
                body.insert(key, value);
            }
            state.queue.push(json!({ "type": kind, "payload": Value::Object(clean(body)) }));
            state.queue.len() >= self.config.flush_at.clamp(1, 100)
        };
        if ready {
            let background = self.clone();
            std::thread::spawn(move || {
                background.flush();
            });
        }
        true
    }

    fn with_group(&self, data: Option<Value>) -> Value {
        let mut merged = Map::new();
        if let Some(group) = &self.state.lock().unwrap().group {
            for (key, value) in group {
                merged.insert(key.clone(), value.clone());
            }
        }
        if let Some(Value::Object(map)) = data {
            for (key, value) in map {
                merged.insert(key, value);
            }
        }
        Value::Object(merged)
    }

    pub fn pageview(&self, url: &str, title: Option<&str>, data: Option<Value>) -> bool {
        let mut payload = Map::new();
        payload.insert("url".into(), json!(url));
        if let Some(title) = title {
            payload.insert("title".into(), json!(title));
        }
        if let Some(hostname) = hostname_of(url).or_else(|| self.config.hostname.clone()) {
            payload.insert("hostname".into(), json!(hostname));
        }
        if data.is_some() {
            payload.insert("data".into(), self.with_group(data));
        }
        self.enqueue("event", payload)
    }

    pub fn track(&self, name: &str, data: Option<Value>) -> bool {
        assert!(!name.is_empty(), "Pulse: track(name, data) needs a name");
        let mut payload = Map::new();
        payload.insert("name".into(), json!(name));
        payload.insert("data".into(), self.with_group(data));
        payload.insert("url".into(), json!("/"));
        self.enqueue("event", payload)
    }

    pub fn identify(&self, distinct_id: &str, properties: Option<Value>) -> bool {
        assert!(!distinct_id.is_empty(), "Pulse: identify(id) needs an id");
        self.state.lock().unwrap().distinct_id = Some(distinct_id.to_string());
        let mut payload = Map::new();
        payload.insert("id".into(), json!(distinct_id));
        if let Some(properties) = properties {
            payload.insert("data".into(), properties);
        }
        self.enqueue("identify", payload)
    }

    pub fn group(&self, group_type: &str, group_id: &str, properties: Option<Value>) -> bool {
        assert!(
            !group_type.is_empty() && !group_id.is_empty(),
            "Pulse: group(type, id) needs both values"
        );
        let mut group = Map::new();
        group.insert("groupType".into(), json!(group_type));
        group.insert("groupId".into(), json!(group_id));
        self.state.lock().unwrap().group = Some(group);
        self.track("group-identify", properties)
    }

    pub fn revenue(&self, amount: f64, currency: &str, name: Option<&str>) -> bool {
        assert!(amount.is_finite(), "Pulse: revenue(amount) needs a finite number");
        self.track(
            name.unwrap_or("revenue"),
            Some(json!({ "revenue": amount, "currency": currency })),
        )
    }

    /// Records one AI generation. Prompt and response text are not sent
    /// unless the caller puts them in `data` on purpose.
    pub fn ai_generation(&self, options: AiGeneration) -> bool {
        let total = options.total_tokens.or_else(|| match (options.prompt_tokens, options.completion_tokens) {
            (Some(prompt), Some(completion)) => Some(prompt + completion),
            _ => None,
        });
        let mut data = Map::new();
        let mut put = |key: &str, value: Value| {
            if !value.is_null() {
                data.insert(key.to_string(), value);
            }
        };
        put("model", json!(options.model));
        put("provider", json!(options.provider));
        put("promptTokens", json!(options.prompt_tokens));
        put("completionTokens", json!(options.completion_tokens));
        put("totalTokens", json!(total));
        put("latencyMs", json!(options.latency_ms));
        put("cost", json!(options.cost));
        put("currency", json!(options.currency));
        put("status", json!(options.status));
        put("traceId", json!(options.trace_id));
        self.track("ai-generation", Some(Value::Object(data)))
    }

    pub fn fetch_flags(&self, force: bool) -> Result<Vec<Value>, String> {
        if self.is_opted_out() {
            return Ok(Vec::new());
        }
        {
            let state = self.state.lock().unwrap();
            if !force {
                if let Some((at, experiments)) = &state.flag_cache {
                    if at.elapsed() < self.config.flag_cache_ttl {
                        return Ok(experiments.clone());
                    }
                }
            }
        }
        let url = format!(
            "{}/api/pulse/experiments/config?websiteId={}",
            self.base_url(),
            url_encode(&self.config.website_id)
        );
        let (_, body) = self.request("GET", &url, None)?;
        let parsed: Value = serde_json::from_str(&body).unwrap_or_else(|_| json!({}));
        let experiments = parsed
            .get("experiments")
            .and_then(|value| value.as_array())
            .cloned()
            .unwrap_or_default();
        self.state.lock().unwrap().flag_cache = Some((Instant::now(), experiments.clone()));
        Ok(experiments)
    }

    /// Assigned variant name for a flag or experiment key, or None.
    pub fn evaluate_flag(&self, key: &str, distinct_id: Option<&str>) -> Option<String> {
        if self.is_opted_out() {
            return None;
        }
        let experiments = self.fetch_flags(false).ok()?;
        let found = experiments.iter().find(|item| item.get("key").and_then(|v| v.as_str()) == Some(key))?;
        let variants = found.get("variants")?.as_array()?;
        if variants.is_empty() {
            return None;
        }
        let visitor = distinct_id
            .map(|value| value.to_string())
            .or_else(|| self.state.lock().unwrap().distinct_id.clone())
            .unwrap_or_else(|| self.state.lock().unwrap().salt.clone());
        let total: f64 = variants
            .iter()
            .map(|v| v.get("weight").and_then(|w| w.as_f64()).unwrap_or(0.0))
            .sum();
        let chosen = if total <= 0.0 {
            variants[0].get("name")?.as_str()?.to_string()
        } else {
            let mut roll = hash_ratio(&format!("{}:{}:{}", self.config.website_id, key, visitor)) * total;
            let mut pick = variants[variants.len() - 1].get("name")?.as_str()?.to_string();
            for variant in variants {
                roll -= variant.get("weight").and_then(|w| w.as_f64()).unwrap_or(0.0);
                if roll <= 0.0 {
                    pick = variant.get("name")?.as_str()?.to_string();
                    break;
                }
            }
            pick
        };
        if self.config.record_exposure {
            let exposure_key = format!("{}:{}", key, chosen);
            let fresh = self.state.lock().unwrap().exposed.insert(exposure_key);
            if fresh {
                self.track(
                    "experiment-exposure",
                    Some(json!({ "experiment": key, "variant": chosen })),
                );
            }
        }
        Some(chosen)
    }

    pub fn is_flag_enabled(&self, key: &str, distinct_id: Option<&str>) -> bool {
        matches!(
            self.evaluate_flag(key, distinct_id).as_deref(),
            Some("true" | "on" | "enabled" | "treatment")
        )
    }

    fn base_url(&self) -> String {
        self.config.base_url.trim_end_matches('/').to_string()
    }

    fn request(&self, method: &str, url: &str, payload: Option<&Value>) -> Result<(u16, String), String> {
        let agent = ureq::AgentBuilder::new().timeout(self.config.timeout).build();
        let mut last_error = String::from("Pulse: request failed");
        for attempt in 0..=self.config.max_retries {
            if attempt > 0 {
                std::thread::sleep(self.config.retry_base * 2u32.pow(attempt - 1));
            }
            let mut request = match method {
                "GET" => agent.get(url),
                _ => agent.post(url),
            };
            request = request
                .set("content-type", "application/json")
                .set(
                    "user-agent",
                    self.config
                        .user_agent
                        .as_deref()
                        .unwrap_or(concat!("pulse-rust-sdk/", env!("CARGO_PKG_VERSION"))),
                );
            if let Some(api_key) = &self.config.api_key {
                request = request
                    .set("x-pulse-api-key", api_key)
                    .set("authorization", &format!("Bearer {}", api_key));
            }
            let result = match payload {
                Some(body) => request.send_json(body.clone()),
                None => request.call(),
            };
            match result {
                Ok(response) => {
                    let status = response.status();
                    let text = response.into_string().unwrap_or_default();
                    return Ok((status, text));
                }
                Err(ureq::Error::Status(status, response)) => {
                    if status == 429 || status >= 500 {
                        last_error = format!("Pulse: request failed with {}", status);
                        continue;
                    }
                    let _ = response.into_string();
                    return Err(format!("Pulse: request failed with {}", status));
                }
                Err(error) => {
                    last_error = error.to_string();
                    continue;
                }
            }
        }
        Err(last_error)
    }

    fn send_batch(&self, items: &[Value]) -> Result<usize, String> {
        if items.len() == 1 {
            let (_, body) = self.request("POST", &format!("{}/api/send", self.base_url()), Some(&items[0]))?;
            if let Ok(parsed) = serde_json::from_str::<Value>(&body) {
                if let Some(cache) = parsed.get("cache").and_then(|v| v.as_str()) {
                    self.state.lock().unwrap().cache = Some(cache.to_string());
                }
            }
            return Ok(1);
        }
        let payload = Value::Array(items.to_vec());
        let (_, body) = self.request("POST", &format!("{}/api/batch", self.base_url()), Some(&payload))?;
        if let Ok(Value::Array(results)) = serde_json::from_str::<Value>(&body) {
            for result in results {
                if let Some(cache) = result.get("cache").and_then(|v| v.as_str()) {
                    self.state.lock().unwrap().cache = Some(cache.to_string());
                }
            }
        }
        Ok(items.len())
    }

    /// Sends everything queued. Returns (sent, dropped); never panics
    /// on network failure.
    pub fn flush(&self) -> (usize, usize) {
        let mut sent = 0;
        let mut dropped = 0;
        loop {
            let items: Vec<Value> = {
                let mut state = self.state.lock().unwrap();
                if self.is_opted_out() || state.queue.is_empty() {
                    return (sent, dropped);
                }
                let take = state.queue.len().min(100);
                state.queue.drain(..take).collect()
            };
            match self.send_batch(&items) {
                Ok(count) => sent += count,
                Err(_) => dropped += items.len(),
            }
        }
    }

    pub fn shutdown(&self) -> (usize, usize) {
        let result = self.flush();
        self.closed.store(true, Ordering::SeqCst);
        result
    }
}

#[derive(Default)]
pub struct AiGeneration {
    pub model: Option<String>,
    pub provider: Option<String>,
    pub prompt_tokens: Option<u64>,
    pub completion_tokens: Option<u64>,
    pub total_tokens: Option<u64>,
    pub latency_ms: Option<f64>,
    pub cost: Option<f64>,
    pub currency: Option<String>,
    pub status: Option<String>,
    pub trace_id: Option<String>,
}

fn url_encode(text: &str) -> String {
    let mut out = String::new();
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{:02X}", byte)),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_ratio_is_deterministic_and_bounded() {
        assert_eq!(hash_ratio("site:key:user"), hash_ratio("site:key:user"));
        let value = hash_ratio("anything");
        assert!((0.0..1.0).contains(&value));
    }

    #[test]
    fn opt_out_queues_nothing() {
        let mut config = Config::new("site-1");
        config.flush_interval = Duration::ZERO;
        let pulse = Pulse::new(config);
        pulse.opt_out();
        assert!(!pulse.track("signup", None));
        assert_eq!(pulse.flush(), (0, 0));
        assert_eq!(pulse.evaluate_flag("checkout", None), None);
    }
}
