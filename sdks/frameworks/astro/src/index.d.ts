import { Pulse, PulseConfig } from "@pulselytics/node";
export declare function createPulseClient(config: PulseConfig): Pulse;
export declare function pulseScriptTag(config: PulseConfig & { scriptUrl?: string; tag?: string; autoTrack?: boolean; autoPageview?: boolean }): string;
export declare function pulseIntegration(config: PulseConfig & { scriptUrl?: string; tag?: string }): { name: string; hooks: Record<string, (args: { injectScript: (stage: string, content: string) => void }) => void> };
export declare function pageviewFromRequest(pulse: Pulse, request: unknown, options?: { url?: string; title?: string; status?: number; data?: Record<string, unknown> }): boolean;
export { Pulse };
export default pulseIntegration;
