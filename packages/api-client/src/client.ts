import { PulseApiError } from "./errors.js";
import {
  operations,
  type OperationDefinition,
  type OperationId,
  type OperationInput,
  type OperationOutput,
} from "./operations.js";
import type { PulseOperationMethods } from "./methods.js";

// The Pulse release this client was generated for. It moves with the
// package version and the OpenAPI document version.
export const API_VERSION = "1.2.12";
export const DEFAULT_BASE_URL = "http://localhost:3000/api";
export const API_KEY_HEADER = "x-pulse-api-key";

export type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface PulseClientOptions {
  baseUrl?: string;
  token?: string;
  apiKey?: string;
  headers?: Record<string, string>;
  fetch?: FetchLike;
  timeout?: number;
}

export interface RequestOptions {
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

function trimSlashes(value: string): string {
  return value.replace(/^\/+/, "").replace(/\/+$/, "");
}

function resolveBaseUrl(baseUrl?: string): string {
  const trimmed = trimSlashes((baseUrl ?? "").trim());
  const candidate = trimmed || DEFAULT_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new TypeError(
      `Invalid baseUrl "${candidate}". Pass the full API root, for example "https://analytics.example.com/api".`,
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new TypeError(
      `Invalid baseUrl "${candidate}". Only http and https base URLs are supported.`,
    );
  }
  if (parsed.search || parsed.hash) {
    throw new TypeError(
      `Invalid baseUrl "${candidate}". The API root must not carry a query string or fragment.`,
    );
  }
  return candidate;
}

function resolveHeaders(options: PulseClientOptions): Record<string, string> {
  const headers: Record<string, string> = {};
  if (options.apiKey) {
    headers[API_KEY_HEADER] = options.apiKey;
    if (!options.token) {
      headers.authorization = `Bearer ${options.apiKey}`;
    }
  }
  if (options.token) {
    headers.authorization = `Bearer ${options.token}`;
  }
  // Caller headers win over the credential headers on a name clash.
  return { ...headers, ...(options.headers ?? {}) };
}

function serialiseQueryValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export class PulseClient {
  readonly baseUrl: string;
  readonly headers: Record<string, string>;
  readonly timeout?: number;
  private readonly fetchFn: FetchLike;

  constructor(options: PulseClientOptions = {}) {
    this.baseUrl = resolveBaseUrl(options.baseUrl);
    this.headers = resolveHeaders(options);
    this.timeout = options.timeout;
    const fetchFn = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (!fetchFn) {
      throw new Error(
        "PulseClient needs a fetch implementation. Pass one in the fetch option, or run on a platform with a global fetch.",
      );
    }
    this.fetchFn = fetchFn;
    for (const operationId of Object.keys(operations) as OperationId[]) {
      (this as unknown as Record<string, unknown>)[operationId] = (
        ...args: unknown[]
      ) => this.invoke(operationId, args);
    }
  }

  withToken(token: string): PulseClient {
    const headers = { ...this.headers };
    delete headers[API_KEY_HEADER];
    delete headers.authorization;
    return new PulseClient({
      baseUrl: this.baseUrl,
      token,
      headers,
      fetch: this.fetchFn,
      timeout: this.timeout,
    });
  }

  call<K extends OperationId>(
    operationId: K,
    input?: OperationInput<K>,
    options?: RequestOptions,
  ): Promise<OperationOutput<K>> {
    return this.execute(
      operations[operationId],
      (input ?? {}) as Record<string, unknown>,
      options,
    ) as Promise<OperationOutput<K>>;
  }

  /** @deprecated Use listWebsites instead. */
  getWebsites(
    input?: OperationInput<"listWebsites">,
    options?: RequestOptions,
  ): Promise<OperationOutput<"listWebsites">> {
    return this.call("listWebsites", input, options);
  }

  private invoke(operationId: OperationId, args: unknown[]): Promise<unknown> {
    const definition = operations[operationId];
    const [first, second, third, fourth] = args;
    if (typeof first === "string") {
      // Positional compatibility form. The identifiers fill the leading
      // path parameters in order; what follows is either a parameter
      // object plus request options, or request options alone.
      const input: Record<string, unknown> = {};
      const ids = [first];
      let rest = args.slice(1);
      if (typeof second === "string") {
        ids.push(second);
        rest = args.slice(2);
      }
      definition.pathParams.forEach((param, index) => {
        if (ids[index] !== undefined) input[param] = ids[index];
      });
      let options: RequestOptions | undefined;
      if (rest.length === 2) {
        Object.assign(input, rest[0] as Record<string, unknown>);
        options = rest[1] as RequestOptions;
      } else if (rest.length === 1) {
        const only = rest[0] as Record<string, unknown> | undefined;
        if (only && ("headers" in only || "signal" in only)) {
          options = only as RequestOptions;
        } else if (only) {
          Object.assign(input, only);
        }
      }
      void third;
      void fourth;
      return this.execute(definition, input, options);
    }
    return this.execute(
      definition,
      (first ?? {}) as Record<string, unknown>,
      second as RequestOptions | undefined,
    );
  }

  private async execute(
    definition: OperationDefinition,
    input: Record<string, unknown>,
    options?: RequestOptions,
  ): Promise<unknown> {
    const { url, body } = this.buildRequest(definition, input);
    const method = definition.method.toUpperCase();
    const headers: Record<string, string> = {
      accept: "application/json",
      ...this.headers,
      ...(options?.headers ?? {}),
    };
    const init: RequestInit = { method, headers };
    if (definition.hasBody) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(body ?? {});
    }

    const { signal, clear, timedOut } = this.resolveSignal(options?.signal);
    if (signal) init.signal = signal;
    let response: Response;
    try {
      response = await this.fetchFn(url, init);
    } catch (error) {
      // A caller abort reaches the caller exactly as raised. A timeout
      // and a network failure become PulseApiError with status 0, so
      // one error type covers every failed call, cause preserved.
      if (options?.signal?.aborted) throw error;
      if (timedOut()) {
        throw new PulseApiError({
          status: 0,
          code: "timeout",
          message: `Request timed out after ${this.timeout} ms`,
          method,
          url,
          cause: error,
        });
      }
      throw new PulseApiError({
        status: 0,
        code: "network-error",
        message:
          error instanceof Error && error.message
            ? `Network request failed: ${error.message}`
            : "Network request failed",
        method,
        url,
        cause: error,
      });
    } finally {
      clear();
    }

    const text = await response.text();
    const contentType = response.headers.get("content-type") ?? "";
    let parsed: unknown;
    if (text === "") {
      parsed = undefined;
    } else if (contentType.includes("application/json") || contentType.includes("+json")) {
      try {
        parsed = JSON.parse(text);
      } catch {
        if (response.ok) {
          throw new PulseApiError({
            status: response.status,
            code: "invalid-json",
            message: "The server returned a response that was not valid JSON",
            method,
            url,
            body: text,
          });
        }
        parsed = text;
      }
    } else {
      parsed = text;
    }

    if (!response.ok) {
      throw new PulseApiError({
        status: response.status,
        method,
        url,
        body: parsed,
      });
    }
    return parsed;
  }

  private buildRequest(
    definition: OperationDefinition,
    input: Record<string, unknown>,
  ): { url: string; body?: Record<string, unknown> } {
    let path = definition.path;
    const remaining: Record<string, unknown> = { ...input };
    for (const param of definition.pathParams) {
      const value = remaining[param];
      if (value === undefined || value === null || value === "") {
        throw new Error(
          `Missing path parameter "${param}" for ${definition.method.toUpperCase()} ${definition.path}`,
        );
      }
      path = path.replace(`{${param}}`, encodeURIComponent(String(value)));
      delete remaining[param];
    }

    const query = new URLSearchParams();
    const body: Record<string, unknown> = {};
    const appendQuery = (key: string, value: unknown) => {
      if (value === undefined || value === null) return;
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item === undefined || item === null) continue;
          query.append(key, serialiseQueryValue(item));
        }
        return;
      }
      query.append(key, serialiseQueryValue(value));
    };

    for (const [key, value] of Object.entries(remaining)) {
      if (definition.queryParams.includes(key)) {
        appendQuery(key, value);
      } else if (definition.hasBody) {
        body[key] = value;
      } else {
        // Undeclared keys still pass through as query parameters. Dynamic
        // filter keys rely on this.
        appendQuery(key, value);
      }
    }

    const suffix = path.startsWith("/api/") ? path.slice("/api".length) : path;
    const queryString = query.toString();
    const url = `${this.baseUrl}${suffix}${queryString ? `?${queryString}` : ""}`;
    return { url, body: definition.hasBody ? body : undefined };
  }

  private resolveSignal(callerSignal?: AbortSignal): {
    signal?: AbortSignal;
    clear: () => void;
    timedOut: () => boolean;
  } {
    if (!this.timeout) {
      return { signal: callerSignal, clear: () => {}, timedOut: () => false };
    }
    const controller = new AbortController();
    let fired = false;
    const timer = setTimeout(() => {
      fired = true;
      controller.abort();
    }, this.timeout);
    const forward = () => controller.abort(callerSignal?.reason);
    if (callerSignal) {
      if (callerSignal.aborted) {
        controller.abort(callerSignal.reason);
      } else {
        callerSignal.addEventListener("abort", forward, { once: true });
      }
    }
    return {
      signal: controller.signal,
      clear: () => {
        clearTimeout(timer);
        callerSignal?.removeEventListener("abort", forward);
      },
      timedOut: () => fired,
    };
  }
}

export interface PulseClient extends PulseOperationMethods {}
