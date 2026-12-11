import type { PulseClientOptions } from "@pulselytics/api-client";

export interface StdioEnvironment {
  PULSE_API_URL?: string;
  PULSE_URL?: string;
  PULSE_API_TOKEN?: string;
  PULSE_API_KEY?: string;
  [key: string]: string | undefined;
}

function clean(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function resolveClientOptions(
  env: StdioEnvironment = process.env,
): PulseClientOptions {
  const apiUrl = clean(env.PULSE_API_URL);
  const pulseUrl = clean(env.PULSE_URL);
  const token = clean(env.PULSE_API_TOKEN);
  const apiKey = clean(env.PULSE_API_KEY);

  if (!token && !apiKey) {
    throw new Error(
      "Set PULSE_API_TOKEN or PULSE_API_KEY so the Pulse MCP server can call the API.",
    );
  }

  let baseUrl: string | undefined;
  if (apiUrl) {
    baseUrl = apiUrl.replace(/\/+$/, "");
  } else if (pulseUrl) {
    const host = pulseUrl.replace(/\/+$/, "");
    baseUrl = host.endsWith("/api") ? host : `${host}/api`;
  }

  return {
    ...(baseUrl ? { baseUrl } : {}),
    ...(token ? { token } : {}),
    ...(apiKey ? { apiKey } : {}),
  };
}
