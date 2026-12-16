import { Pulse, PulseConfig } from "@pulselytics/node";
export declare function createPulseClient(config: PulseConfig): Pulse;
export declare function createPulsePlugin(config: PulseConfig & { router?: unknown; autoPageview?: boolean }): (nuxtApp: unknown) => { provide: { pulse: Pulse } };
export declare function createPulseServerHandler(config: PulseConfig): (event: unknown, readBody?: (event: unknown) => Promise<unknown>) => Promise<unknown>;
export { Pulse };
export default createPulsePlugin;
