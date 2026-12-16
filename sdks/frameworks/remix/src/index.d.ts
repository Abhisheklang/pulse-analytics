import { Pulse, PulseConfig } from "@pulselytics/node";
export declare function createPulseClient(config: PulseConfig): Pulse;
export declare function trackLocationChange(pulse: Pulse, location: string | { pathname?: string; search?: string; hostname?: string }, options?: { title?: string; hostname?: string; referrer?: string; data?: Record<string, unknown> }): boolean;
export declare function pageviewFromRequest(pulse: Pulse, request: unknown, options?: { url?: string; title?: string; status?: number; data?: Record<string, unknown> }): boolean;
export declare function createPulseResourceRoute(config: PulseConfig): (args: { request: Request }) => Promise<Response>;
export { Pulse };
export default createPulseClient;
