export interface PulseConfig {
  websiteId: string;
  baseUrl?: string;
  apiKey?: string;
  distinctId?: string;
  userAgent?: string;
  language?: string;
  hostname?: string;
  optOut?: boolean;
  flushAt?: number;
  flushIntervalMs?: number;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseMs?: number;
  recordExposure?: boolean;
  flagCacheTtlMs?: number;
  salt?: string;
  fetchImpl?: typeof fetch;
  onError?: (error: Error, items: unknown[]) => void;
}

export interface PageviewOptions {
  url?: string;
  path?: string;
  title?: string;
  referrer?: string;
  hostname?: string;
  language?: string;
  screen?: string;
  tag?: string;
  status?: number;
  data?: Record<string, unknown>;
}

export interface AiGenerationOptions {
  name?: string;
  model?: string;
  provider?: string;
  promptTokens?: number;
  inputTokens?: number;
  completionTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  latencyMs?: number;
  cost?: number;
  currency?: string;
  status?: string;
  traceId?: string;
  url?: string;
  path?: string;
  data?: Record<string, unknown>;
}

export declare function hashRatio(text: string): number;

export declare class Pulse {
  constructor(config: PulseConfig);
  pageview(options?: PageviewOptions): boolean;
  track(name: string, data?: Record<string, unknown>, options?: PageviewOptions): boolean;
  event(name: string, data?: Record<string, unknown>, options?: PageviewOptions): boolean;
  identify(distinctId: string, properties?: Record<string, unknown>): boolean;
  group(groupType: string, groupId: string, properties?: Record<string, unknown>): boolean;
  revenue(amount: number, options?: { name?: string; currency?: string; data?: Record<string, unknown> } & PageviewOptions): boolean;
  aiGeneration(options?: AiGenerationOptions): boolean;
  evaluateFlag(key: string, options?: { distinctId?: string; force?: boolean; recordExposure?: boolean }): Promise<string | null>;
  isFlagEnabled(key: string, options?: { distinctId?: string; force?: boolean; recordExposure?: boolean }): Promise<boolean>;
  fetchFlags(force?: boolean): Promise<Array<{ key: string; variants: Array<{ name: string; weight: number }> }>>;
  setOptOut(value: boolean): boolean;
  optOut(): boolean;
  optIn(): boolean;
  isOptedOut(): boolean;
  reset(): void;
  flush(): Promise<{ sent: number; dropped: number }>;
  shutdown(): Promise<{ sent: number; dropped: number }>;
  close(): Promise<{ sent: number; dropped: number }>;
}

export declare function createPulse(config: PulseConfig): Pulse;
export default Pulse;
