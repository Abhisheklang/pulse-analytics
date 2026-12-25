export interface PulseApiErrorBody {
  error?: {
    message?: string;
    code?: string;
    status?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface PulseApiErrorOptions {
  status: number;
  code?: string;
  message?: string;
  method: string;
  url: string;
  body?: unknown;
  cause?: unknown;
}

function textField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

// Server detail wins over the generic status text, whatever shape it
// arrives in: { error: { message, code } }, { error: "..." },
// { message, code }, { detail } or a plain text body.
function bodyDetail(body: unknown): { message?: string; code?: string } {
  if (typeof body === "string") {
    const text = body.trim();
    return text ? { message: text.slice(0, 500) } : {};
  }
  if (typeof body !== "object" || body === null) return {};
  const record = body as Record<string, unknown>;
  const nested =
    typeof record.error === "object" && record.error !== null
      ? (record.error as Record<string, unknown>)
      : undefined;
  return {
    message:
      textField(nested?.message) ??
      textField(record.error) ??
      textField(record.message) ??
      textField(record.detail) ??
      textField(record.title),
    code: textField(nested?.code) ?? textField(record.code),
  };
}

function defaultCode(status: number): string {
  switch (status) {
    case 400: return "bad-request";
    case 401: return "unauthorized";
    case 403: return "forbidden";
    case 404: return "not-found";
    case 413: return "payload-too-large";
    case 429: return "rate-limited";
    case 503: return "service-unavailable";
    default:
      if (status >= 500) return "server-error";
      return "request-failed";
  }
}

function defaultMessage(status: number): string {
  switch (status) {
    case 400: return "Bad request";
    case 401: return "Unauthorized";
    case 403: return "Forbidden";
    case 404: return "Not found";
    case 429: return "Too many requests";
    default:
      if (status >= 500) return "Server error";
      return `Request failed with status ${status}`;
  }
}

export class PulseApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly method: string;
  readonly url: string;
  readonly body: unknown;

  constructor(options: PulseApiErrorOptions) {
    const detail = bodyDetail(options.body);
    const code = options.code ?? detail.code ?? defaultCode(options.status);
    const message = options.message ?? detail.message ?? defaultMessage(options.status);
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "PulseApiError";
    this.status = options.status;
    this.code = code;
    this.method = options.method;
    this.url = options.url;
    this.body = options.body;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }

  get isServerError(): boolean {
    return this.status >= 500;
  }
}

export function isPulseApiError(error: unknown): error is PulseApiError {
  if (error instanceof PulseApiError) return true;
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "PulseApiError"
  );
}
