import { Pulse, PulseConfig } from "@pulselytics/node";

export interface PulseStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface PulseReactNativeConfig extends PulseConfig {
  storage?: PulseStorage;
}

export declare class PulseReactNative extends Pulse {
  constructor(config: PulseReactNativeConfig);
  loadOptOut(): Promise<boolean>;
  setOptOutPersisted(value: boolean): Promise<boolean>;
  screen(name: string, properties?: Record<string, unknown>): boolean;
  flushOnBackground(appState: unknown): () => void;
}

export declare function createPulse(config: PulseReactNativeConfig): PulseReactNative;
export default PulseReactNative;
