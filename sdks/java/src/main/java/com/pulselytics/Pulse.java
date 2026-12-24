package com.pulselytics;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.BiConsumer;

/**
 * Pulse Java SDK. Original implementation against the Pulse ingestion
 * API: POST /api/send, POST /api/batch, and
 * GET /api/pulse/experiments/config for flag and experiment variants.
 * JDK only, no dependencies. No cookies are read, set, or sent; the
 * session cache token returned by the server is kept in memory only.
 */
public final class Pulse implements AutoCloseable {
    public static final String VERSION = "1.2.4";

    /** FNV-1a over UTF-8 bytes, mapped to [0, 1). Deterministic. */
    public static double hashRatio(String text) {
        long hash = 2166136261L;
        for (byte b : text.getBytes(StandardCharsets.UTF_8)) {
            hash ^= b & 0xFFL;
            hash = (hash * 16777619L) & 0xFFFFFFFFL;
        }
        return hash / 4294967296.0;
    }

    public static final class Config {
        public String websiteId;
        public String baseUrl = "http://localhost:3000";
        public String apiKey;
        public String distinctId;
        public String userAgent;
        public String language;
        public String hostname;
        public boolean optOut;
        public int flushAt = 20;
        public Duration flushInterval = Duration.ofSeconds(5);
        public Duration timeout = Duration.ofSeconds(5);
        public int maxRetries = 3;
        public Duration retryBase = Duration.ofMillis(250);
        public boolean recordExposure = true;
        public Duration flagCacheTtl = Duration.ofSeconds(60);
        public BiConsumer<Exception, List<Map<String, Object>>> onError;

        public Config(String websiteId) {
            this.websiteId = websiteId;
        }
    }

    private final Config config;
    private final HttpClient http;
    private final List<Map<String, Object>> queue = new ArrayList<>();
    private final Set<String> exposed = new HashSet<>();
    private final ScheduledExecutorService timer;
    private String distinctId;
    private Map<String, Object> group;
    private String cache;
    private String salt = UUID.randomUUID().toString();
    private boolean optedOut;
    private boolean closed;
    private long flagCacheAt;
    private List<Map<String, Object>> flagCache;

    public Pulse(Config config) {
        if (config.websiteId == null || config.websiteId.isEmpty()) {
            throw new IllegalArgumentException("Pulse: websiteId is required");
        }
        this.config = config;
        this.distinctId = config.distinctId;
        this.optedOut = config.optOut;
        this.http = HttpClient.newBuilder()
                .connectTimeout(config.timeout)
                .build();
        if (config.flushInterval != null && !config.flushInterval.isZero()) {
            this.timer = Executors.newSingleThreadScheduledExecutor(runnable -> {
                Thread thread = new Thread(runnable, "pulse-flush");
                thread.setDaemon(true);
                return thread;
            });
            long millis = config.flushInterval.toMillis();
            this.timer.scheduleAtFixedRate(this::flush, millis, millis,
                    TimeUnit.MILLISECONDS);
        } else {
            this.timer = null;
        }
    }

    public synchronized boolean setOptOut(boolean value) {
        optedOut = value;
        if (value) {
            queue.clear();
            exposed.clear();
        }
        return optedOut;
    }

    public boolean optOut() { return setOptOut(true); }
    public boolean optIn() { return setOptOut(false); }
    public synchronized boolean isOptedOut() { return optedOut; }

    public synchronized void reset() {
        distinctId = null;
        group = null;
        cache = null;
        salt = UUID.randomUUID().toString();
        exposed.clear();
    }

    private boolean enqueue(String type, Map<String, Object> payload) {
        boolean ready;
        synchronized (this) {
            if (optedOut || closed) return false;
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("website", config.websiteId);
            if (distinctId != null) body.put("id", distinctId);
            body.put("salt", salt);
            if (cache != null) body.put("cache", cache);
            if (config.language != null) body.put("language", config.language);
            if (config.hostname != null) body.put("hostname", config.hostname);
            body.putAll(payload);
            body.values().removeIf(value -> value == null);
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("type", type);
            item.put("payload", body);
            queue.add(item);
            ready = queue.size() >= Math.max(1, Math.min(100, config.flushAt));
        }
        if (ready) {
            Thread thread = new Thread(this::flush, "pulse-flush-now");
            thread.setDaemon(true);
            thread.start();
        }
        return true;
    }

    private synchronized Map<String, Object> withGroup(Map<String, Object> data) {
        Map<String, Object> merged = new LinkedHashMap<>();
        if (group != null) merged.putAll(group);
        if (data != null) merged.putAll(data);
        return merged;
    }

    public boolean pageview(String url, String title, Map<String, Object> data) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("url", url == null ? "/" : url);
        payload.put("title", title);
        payload.put("hostname", hostnameOf(url));
        if (data != null) payload.put("data", withGroup(data));
        return enqueue("event", payload);
    }

    public boolean pageview(String url) {
        return pageview(url, null, null);
    }

    public boolean track(String name, Map<String, Object> data) {
        if (name == null || name.isEmpty()) {
            throw new IllegalArgumentException("Pulse: track(name, data) needs a name");
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("name", name);
        payload.put("data", withGroup(data));
        payload.put("url", "/");
        return enqueue("event", payload);
    }

    public boolean event(String name, Map<String, Object> data) {
        return track(name, data);
    }

    public boolean identify(String id, Map<String, Object> properties) {
        if (id == null || id.isEmpty()) {
            throw new IllegalArgumentException("Pulse: identify(id) needs an id");
        }
        synchronized (this) { distinctId = id; }
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("id", id);
        payload.put("data", properties);
        return enqueue("identify", payload);
    }

    public boolean group(String groupType, String groupId,
                         Map<String, Object> properties) {
        if (groupType == null || groupType.isEmpty()
                || groupId == null || groupId.isEmpty()) {
            throw new IllegalArgumentException("Pulse: group(type, id) needs both values");
        }
        synchronized (this) {
            group = new LinkedHashMap<>();
            group.put("groupType", groupType);
            group.put("groupId", groupId);
        }
        return track("group-identify", properties);
    }

    public boolean revenue(double amount, String currency, String name) {
        if (!Double.isFinite(amount)) {
            throw new IllegalArgumentException("Pulse: revenue(amount) needs a finite number");
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("revenue", amount);
        data.put("currency", currency == null ? "USD" : currency);
        return track(name == null ? "revenue" : name, data);
    }

    public boolean revenue(double amount) {
        return revenue(amount, "USD", null);
    }

    /**
     * Records one AI generation. Prompt and response text are not sent
     * unless the caller puts them in data on purpose.
     */
    public boolean aiGeneration(String model, String provider,
                                Long promptTokens, Long completionTokens,
                                Double latencyMs, Double cost, String traceId) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("model", model);
        data.put("provider", provider);
        data.put("promptTokens", promptTokens);
        data.put("completionTokens", completionTokens);
        if (promptTokens != null && completionTokens != null) {
            data.put("totalTokens", promptTokens + completionTokens);
        }
        data.put("latencyMs", latencyMs);
        data.put("cost", cost);
        data.put("traceId", traceId);
        data.values().removeIf(value -> value == null);
        return track("ai-generation", data);
    }

    @SuppressWarnings("unchecked")
    public List<Map<String, Object>> fetchFlags(boolean force) throws Exception {
        if (isOptedOut()) return List.of();
        synchronized (this) {
            if (!force && flagCache != null
                    && System.currentTimeMillis() - flagCacheAt
                            < config.flagCacheTtl.toMillis()) {
                return flagCache;
            }
        }
        String url = baseUrl() + "/api/pulse/experiments/config?websiteId="
                + URLEncoder.encode(config.websiteId, StandardCharsets.UTF_8);
        String body = request("GET", url, null);
        Object parsed = Json.parse(body);
        List<Map<String, Object>> experiments = new ArrayList<>();
        if (parsed instanceof Map) {
            Object list = ((Map<String, Object>) parsed).get("experiments");
            if (list instanceof List) {
                for (Object item : (List<Object>) list) {
                    if (item instanceof Map) {
                        experiments.add((Map<String, Object>) item);
                    }
                }
            }
        }
        synchronized (this) {
            flagCache = experiments;
            flagCacheAt = System.currentTimeMillis();
        }
        return experiments;
    }

    /** Assigned variant name for a flag or experiment key, or null. */
    @SuppressWarnings("unchecked")
    public String evaluateFlag(String key, String visitorId) {
        if (isOptedOut()) return null;
        try {
            for (Map<String, Object> experiment : fetchFlags(false)) {
                if (!key.equals(experiment.get("key"))) continue;
                Object variantsObject = experiment.get("variants");
                if (!(variantsObject instanceof List)) return null;
                List<Object> variants = (List<Object>) variantsObject;
                if (variants.isEmpty()) return null;
                String visitor;
                synchronized (this) {
                    visitor = visitorId != null ? visitorId
                            : distinctId != null ? distinctId : salt;
                }
                double total = 0;
                for (Object variant : variants) {
                    total += weightOf(variant);
                }
                String chosen;
                if (total <= 0) {
                    chosen = nameOf(variants.get(0));
                } else {
                    double roll = hashRatio(config.websiteId + ":" + key
                            + ":" + visitor) * total;
                    chosen = nameOf(variants.get(variants.size() - 1));
                    for (Object variant : variants) {
                        roll -= weightOf(variant);
                        if (roll <= 0) {
                            chosen = nameOf(variant);
                            break;
                        }
                    }
                }
                if (config.recordExposure && chosen != null) {
                    boolean fresh;
                    synchronized (this) {
                        fresh = exposed.add(key + ":" + chosen);
                    }
                    if (fresh) {
                        Map<String, Object> data = new LinkedHashMap<>();
                        data.put("experiment", key);
                        data.put("variant", chosen);
                        track("experiment-exposure", data);
                    }
                }
                return chosen;
            }
        } catch (Exception error) {
            if (config.onError != null) config.onError.accept(error, List.of());
        }
        return null;
    }

    public boolean isFlagEnabled(String key, String visitorId) {
        String variant = evaluateFlag(key, visitorId);
        return "true".equals(variant) || "on".equals(variant)
                || "enabled".equals(variant) || "treatment".equals(variant);
    }

    @SuppressWarnings("unchecked")
    private static double weightOf(Object variant) {
        if (variant instanceof Map) {
            Object weight = ((Map<String, Object>) variant).get("weight");
            if (weight instanceof Number) return ((Number) weight).doubleValue();
        }
        return 0;
    }

    @SuppressWarnings("unchecked")
    private static String nameOf(Object variant) {
        if (variant instanceof Map) {
            Object name = ((Map<String, Object>) variant).get("name");
            if (name != null) return name.toString();
        }
        return null;
    }

    private String baseUrl() {
        return config.baseUrl.replaceAll("/+$", "");
    }

    private static String hostnameOf(String url) {
        if (url == null) return null;
        try {
            return URI.create(url).getHost();
        } catch (IllegalArgumentException error) {
            return null;
        }
    }

    private String request(String method, String url, String jsonBody)
            throws Exception {
        Exception lastError = new RuntimeException("Pulse: request failed");
        for (int attempt = 0; attempt <= config.maxRetries; attempt++) {
            if (attempt > 0) {
                Thread.sleep(config.retryBase.toMillis() * (1L << (attempt - 1)));
            }
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url))
                    .timeout(config.timeout)
                    .header("content-type", "application/json")
                    .header("user-agent", config.userAgent == null
                            ? "pulse-java-sdk/" + VERSION : config.userAgent);
            if (config.apiKey != null) {
                builder.header("x-pulse-api-key", config.apiKey);
                builder.header("authorization", "Bearer " + config.apiKey);
            }
            if ("GET".equals(method)) {
                builder.GET();
            } else {
                builder.POST(HttpRequest.BodyPublishers.ofString(
                        jsonBody == null ? "{}" : jsonBody));
            }
            try {
                HttpResponse<String> response = http.send(builder.build(),
                        HttpResponse.BodyHandlers.ofString());
                int status = response.statusCode();
                if (status == 429 || status >= 500) {
                    lastError = new RuntimeException(
                            "Pulse: request failed with " + status);
                    continue;
                }
                if (status >= 400) {
                    throw new RuntimeException(
                            "Pulse: request failed with " + status);
                }
                return response.body();
            } catch (RuntimeException error) {
                throw error;
            } catch (Exception error) {
                lastError = error;
            }
        }
        throw lastError;
    }

    @SuppressWarnings("unchecked")
    private int sendBatch(List<Map<String, Object>> items) throws Exception {
        if (items.size() == 1) {
            String body = request("POST", baseUrl() + "/api/send",
                    Json.write(items.get(0)));
            Object parsed = Json.parse(body);
            if (parsed instanceof Map) {
                Object token = ((Map<String, Object>) parsed).get("cache");
                if (token != null) {
                    synchronized (this) { cache = token.toString(); }
                }
            }
            return 1;
        }
        String body = request("POST", baseUrl() + "/api/batch",
                Json.write(items));
        Object parsed = Json.parse(body);
        if (parsed instanceof List) {
            for (Object result : (List<Object>) parsed) {
                if (result instanceof Map) {
                    Object token = ((Map<String, Object>) result).get("cache");
                    if (token != null) {
                        synchronized (this) { cache = token.toString(); }
                    }
                }
            }
        }
        return items.size();
    }

    /** Sends everything queued. Returns {sent, dropped}; never throws. */
    public int[] flush() {
        int sent = 0;
        int dropped = 0;
        while (true) {
            List<Map<String, Object>> items;
            synchronized (this) {
                if (optedOut || queue.isEmpty()) {
                    return new int[] { sent, dropped };
                }
                int take = Math.min(100, queue.size());
                items = new ArrayList<>(queue.subList(0, take));
                queue.subList(0, take).clear();
            }
            try {
                sent += sendBatch(items);
            } catch (Exception error) {
                dropped += items.size();
                if (config.onError != null) config.onError.accept(error, items);
            }
        }
    }

    public int[] shutdown() {
        int[] result = flush();
        synchronized (this) { closed = true; }
        if (timer != null) timer.shutdownNow();
        return result;
    }

    @Override
    public void close() {
        shutdown();
    }
}
