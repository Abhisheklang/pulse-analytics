import { Pulse, PulseConfig } from "@pulselytics/node";
export declare function createPulseClient(config: PulseConfig): Pulse;
export declare function pulseScriptProps(config: PulseConfig & { scriptUrl?: string; tag?: string; autoTrack?: boolean; autoPageview?: boolean }): Record<string, string | boolean>;
export declare function pageviewFromRequest(pulse: Pulse, request: unknown, options?: { url?: string; title?: string; status?: number; data?: Record<string, unknown> }): boolean;
export declare function createPulseProxyHandler(config: PulseConfig): (request: Request) => Promise<Response>;
export { Pulse };
export default createPulseClient;
