import { isPulseApiError, type PulseApiError } from "@pulselytics/api-client";

export type McpToolErrorCode =
  | "invalid_input"
  | "invalid_date"
  | "invalid_date_range"
  | "auth_expired"
  | "access_denied"
  | "not_found"
  | "rate_limited"
  | "api_error"
  | "network_error"
  | "unknown";

export class McpToolError extends Error {
  readonly code: McpToolErrorCode;

  constructor(code: McpToolErrorCode, message: string) {
    super(message);
    this.name = "McpToolError";
    this.code = code;
  }
}

export interface DescribedError {
  code: McpToolErrorCode;
  message: string;
  status?: number;
  details?: Record<string, unknown>;
}

export interface DescribeErrorContext {
  websiteId?: string;
  sessionId?: string;
  resource?: string;
}

function sanitisedDetails(error: PulseApiError): Record<string, unknown> | undefined {
  const body = error.body;
  if (typeof body !== "object" || body === null) return undefined;
  const payload = (body as { error?: unknown }).error;
  const source =
    typeof payload === "object" && payload !== null
      ? (payload as Record<string, unknown>)
      : (body as Record<string, unknown>);
  const details: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === "message" || key === "code" || key === "status") continue;
    details[key] = value;
  }
  return Object.keys(details).length ? details : undefined;
}

export function describeError(
  error: unknown,
  context: DescribeErrorContext = {},
): DescribedError {
  if (error instanceof McpToolError) {
    return { code: error.code, message: error.message };
  }

  if (isPulseApiError(error)) {
    const status = error.status;
    switch (status) {
      case 400: {
        const details = sanitisedDetails(error);
        return {
          code: "invalid_input",
          message:
            error.message && error.message !== "Bad request"
              ? error.message
              : "The request was not valid. Check the inputs and try again.",
          status,
          ...(details ? { details } : {}),
        };
      }
      case 401:
        if (context.websiteId || context.sessionId) {
          return {
            code: "access_denied",
            message:
              "Access was refused for this website. Check that the credential can view it, then try again.",
            status,
          };
        }
        return {
          code: "auth_expired",
          message:
            "The credential was refused. It may have expired or been revoked. Re-authorise and try again.",
          status,
        };
      case 403:
        return {
          code: "access_denied",
          message: "Access was refused. Check that the credential can view this data.",
          status,
        };
      case 404: {
        const what = context.sessionId
          ? "That session was not found."
          : context.websiteId
            ? "That website was not found."
            : context.resource
              ? `That ${context.resource} was not found.`
              : "The requested data was not found.";
        return { code: "not_found", message: what, status };
      }
      case 429:
        return {
          code: "rate_limited",
          message: "Too many requests. Wait a moment and try again.",
          status,
        };
      default:
        return {
          code: "api_error",
          message:
            status >= 500
              ? "The Pulse server returned an error. Try again in a moment."
              : `The Pulse API refused the request with status ${status}.`,
          status,
        };
    }
  }

  if (error instanceof Error) {
    const text = `${error.name} ${error.message}`.toLowerCase();
    if (
      error.name === "AbortError" ||
      /fetch|network|connection|econnrefused|enotfound|socket|timed out|timeout/.test(text)
    ) {
      return {
        code: "network_error",
        message:
          "Could not reach the Pulse server. Check the configured URL and that the server is running.",
      };
    }
  }

  return {
    code: "unknown",
    message: "Something went wrong while answering. Try again.",
  };
}
