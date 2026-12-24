# Pulse Ruby SDK. Original implementation against the Pulse ingestion
# API: POST /api/send, POST /api/batch, and
# GET /api/pulse/experiments/config for flag and experiment variants.
# Standard library only. No cookies are read, set, or sent; the session
# cache token returned by the server is kept in memory only.

require "json"
require "net/http"
require "securerandom"
require "uri"

module Pulse
  VERSION = "1.2.4"

  # FNV-1a over UTF-8 bytes, mapped to [0, 1). Deterministic.
  def self.hash_ratio(text)
    hash = 2166136261
    text.to_s.encode("UTF-8").each_byte do |byte|
      hash ^= byte
      hash = (hash * 16777619) & 0xFFFFFFFF
    end
    hash / 4294967296.0
  end

  class Client
    def initialize(website_id:, base_url: "http://localhost:3000", api_key: nil,
                   distinct_id: nil, user_agent: nil, language: nil,
                   hostname: nil, opt_out: false, flush_at: 20,
                   flush_interval: 5.0, timeout: 5.0, max_retries: 3,
                   retry_base: 0.25, record_exposure: true,
                   flag_cache_ttl: 60.0, transport: nil, on_error: nil)
      raise ArgumentError, "Pulse: website_id is required" if website_id.to_s.empty?

      @website_id = website_id.to_s
      @base_url = base_url.to_s.sub(%r{/+\z}, "")
      @api_key = api_key
      @user_agent = user_agent || "pulse-ruby-sdk/#{VERSION}"
      @language = language
      @hostname = hostname
      @flush_at = [[flush_at.to_i, 1].max, 100].min
      @flush_interval = flush_interval
      @timeout = timeout
      @max_retries = max_retries.to_i
      @retry_base = retry_base
      @record_exposure = record_exposure
      @flag_cache_ttl = flag_cache_ttl
      # transport.call(method, url, headers, body, timeout) -> [status, body]
      @transport = transport
      @on_error = on_error

      @opted_out = !!opt_out
      @queue = []
      @mutex = Mutex.new
      @distinct_id = distinct_id
      @group = nil
      @cache = nil
      # Sent as payload.salt so separate instances do not collapse into
      # one server session. It identifies nobody.
      @salt = SecureRandom.hex(16)
      @flag_cache = nil
      @exposed = {}
      @closed = false
      schedule_timer
    end

    def set_opt_out(value)
      @mutex.synchronize do
        @opted_out = !!value
        if @opted_out
          @queue = []
          @exposed = {}
        end
      end
      @opted_out
    end

    def opt_out
      set_opt_out(true)
    end

    def opt_in
      set_opt_out(false)
    end

    def opted_out?
      @opted_out
    end

    def reset
      @mutex.synchronize do
        @distinct_id = nil
        @group = nil
        @cache = nil
        @salt = SecureRandom.hex(16)
        @exposed = {}
      end
    end

    def pageview(url: "/", title: nil, referrer: nil, hostname: nil,
                 language: nil, screen: nil, tag: nil, status: nil, data: nil)
      enqueue("event", clean(
        "url" => url, "title" => title, "referrer" => referrer,
        "hostname" => hostname || hostname_of(url) || @hostname,
        "language" => language || @language, "screen" => screen,
        "tag" => tag, "status" => status,
        "data" => data ? with_group(data) : nil
      ))
    end

    def track(name, data = nil, url: "/", title: nil, hostname: nil, tag: nil)
      raise ArgumentError, "Pulse: track(name, data) needs a name" if name.to_s.empty?

      enqueue("event", clean(
        "name" => name.to_s, "data" => with_group(data || {}),
        "url" => url, "title" => title,
        "hostname" => hostname || hostname_of(url) || @hostname,
        "tag" => tag
      ))
    end
    alias event track

    def identify(distinct_id, properties = nil)
      raise ArgumentError, "Pulse: identify(id) needs an id" if distinct_id.to_s.empty?

      @distinct_id = distinct_id.to_s
      enqueue("identify", clean("id" => @distinct_id, "data" => properties))
    end

    def group(group_type, group_id, properties = nil)
      if group_type.to_s.empty? || group_id.to_s.empty?
        raise ArgumentError, "Pulse: group(type, id) needs both values"
      end

      @group = { "groupType" => group_type.to_s, "groupId" => group_id.to_s }
      track("group-identify", @group.merge(stringify(properties || {})))
    end

    def revenue(amount, currency: "USD", name: "revenue", data: nil, **options)
      unless amount.is_a?(Numeric) && amount.finite?
        raise ArgumentError, "Pulse: revenue(amount) needs a finite number"
      end

      track(name, stringify(data || {}).merge(
        "revenue" => amount, "currency" => currency), **options)
    end

    # Records one AI generation. Prompt and response text are not sent
    # unless the caller puts them in data on purpose.
    def ai_generation(model: nil, provider: nil, prompt_tokens: nil,
                      completion_tokens: nil, total_tokens: nil,
                      latency_ms: nil, cost: nil, currency: nil, status: nil,
                      trace_id: nil, name: "ai-generation", data: nil, **options)
      if total_tokens.nil? && !prompt_tokens.nil? && !completion_tokens.nil?
        total_tokens = prompt_tokens + completion_tokens
      end
      track(name, clean(stringify(data || {}).merge(
        "model" => model, "provider" => provider,
        "promptTokens" => prompt_tokens,
        "completionTokens" => completion_tokens,
        "totalTokens" => total_tokens, "latencyMs" => latency_ms,
        "cost" => cost, "currency" => currency, "status" => status,
        "traceId" => trace_id)), **options)
    end

    def fetch_flags(force: false)
      return [] if @opted_out

      now = Time.now.to_f
      if !force && @flag_cache && now - @flag_cache[0] < @flag_cache_ttl
        return @flag_cache[1]
      end

      query = URI.encode_www_form("websiteId" => @website_id)
      _status, raw = request("GET",
                             "#{@base_url}/api/pulse/experiments/config?#{query}")
      experiments = (JSON.parse(raw || "{}")["experiments"] || [])
      @flag_cache = [now, experiments]
      experiments
    end

    # Assigned variant name for a flag or experiment key, or nil.
    def evaluate_flag(key, distinct_id: nil, force: false, record_exposure: nil)
      return nil if @opted_out

      found = fetch_flags(force: force).find { |item| item["key"] == key }
      return nil if found.nil? || (found["variants"] || []).empty?

      variants = found["variants"]
      visitor = distinct_id || @distinct_id || @salt
      total = variants.sum { |v| (v["weight"] || 0).to_f }
      chosen =
        if total <= 0
          variants[0]["name"]
        else
          roll = Pulse.hash_ratio("#{@website_id}:#{key}:#{visitor}") * total
          pick = variants[-1]["name"]
          variants.each do |variant|
            roll -= (variant["weight"] || 0).to_f
            if roll <= 0
              pick = variant["name"]
              break
            end
          end
          pick
        end
      record = record_exposure.nil? ? @record_exposure : record_exposure
      exposure_key = "#{key}:#{chosen}"
      if record && !@exposed[exposure_key]
        @exposed[exposure_key] = true
        track("experiment-exposure", { "experiment" => key, "variant" => chosen })
      end
      chosen
    end

    def flag_enabled?(key, **options)
      %w[true on enabled treatment].include?(evaluate_flag(key, **options))
    end

    # Sends everything queued. Returns counts; never raises.
    def flush
      sent = 0
      dropped = 0
      loop do
        items = nil
        @mutex.synchronize do
          return { sent: sent, dropped: dropped } if @opted_out || @queue.empty?

          items = @queue.shift(100)
        end
        begin
          sent += send_batch(items)
        rescue StandardError => e
          dropped += items.length
          @on_error&.call(e, items)
        end
      end
    end

    def shutdown
      result = flush
      @closed = true
      @timer&.kill
      result
    end
    alias close shutdown

    private

    def schedule_timer
      return if @flush_interval.nil? || @flush_interval <= 0 || @closed

      @timer = Thread.new do
        loop do
          sleep @flush_interval
          break if @closed

          flush
        end
      end
    end

    def clean(obj)
      obj.reject { |_k, v| v.nil? }
    end

    def stringify(obj)
      obj.each_with_object({}) { |(k, v), out| out[k.to_s] = v }
    end

    def hostname_of(url)
      URI.parse(url.to_s).hostname
    rescue URI::InvalidURIError
      nil
    end

    def with_group(data)
      return stringify(data || {}) if @group.nil?

      @group.merge(stringify(data || {}))
    end

    def enqueue(type, payload)
      ready = false
      @mutex.synchronize do
        return false if @opted_out || @closed

        body = clean({
          "website" => @website_id, "id" => @distinct_id, "salt" => @salt,
          "cache" => @cache, "language" => @language, "hostname" => @hostname
        }.merge(payload))
        @queue << { "type" => type, "payload" => body }
        ready = @queue.length >= @flush_at
      end
      Thread.new { flush } if ready
      true
    end

    def headers
      result = { "Content-Type" => "application/json",
                 "User-Agent" => @user_agent }
      if @api_key
        result["x-pulse-api-key"] = @api_key
        result["Authorization"] = "Bearer #{@api_key}"
      end
      result
    end

    def http_transport(method, url, hdrs, body, timeout)
      uri = URI.parse(url)
      http = Net::HTTP.new(uri.host, uri.port)
      http.use_ssl = uri.scheme == "https"
      http.open_timeout = timeout
      http.read_timeout = timeout
      request = method == "GET" ? Net::HTTP::Get.new(uri) : Net::HTTP::Post.new(uri)
      hdrs.each { |k, v| request[k] = v }
      request.body = body if body
      response = http.request(request)
      [response.code.to_i, response.body]
    end

    def request(method, url, payload = nil)
      body = payload.nil? ? nil : JSON.generate(payload)
      last_error = nil
      (0..@max_retries).each do |attempt|
        sleep(@retry_base * (2**(attempt - 1)) + rand * 0.1) if attempt.positive?
        begin
          transport = @transport || method(:http_transport)
          status, raw = transport.call(method, url, headers, body, @timeout)
        rescue StandardError => e
          last_error = e
          next
        end
        if status == 429 || status >= 500
          last_error = RuntimeError.new("Pulse: request failed with #{status}")
          next
        end
        raise "Pulse: request failed with #{status}" if status >= 400

        return [status, raw]
      end
      raise(last_error || RuntimeError.new("Pulse: request failed"))
    end

    def send_batch(items)
      if items.length == 1
        _status, raw = request("POST", "#{@base_url}/api/send", items[0])
        body = JSON.parse(raw || "{}")
        @cache = body["cache"] if body.is_a?(Hash) && body["cache"]
        return 1
      end
      _status, raw = request("POST", "#{@base_url}/api/batch", items)
      body = JSON.parse(raw || "[]")
      if body.is_a?(Array)
        body.each { |r| @cache = r["cache"] if r.is_a?(Hash) && r["cache"] }
      end
      items.length
    end
  end

  def self.new(**config)
    Client.new(**config)
  end
end
