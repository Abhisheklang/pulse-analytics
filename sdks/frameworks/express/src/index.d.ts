import { Pulse, PulseConfig } from "@pulselytics/node";
export declare function createPulseClient(config: PulseConfig): Pulse;
export declare function pulseMiddleware(config: PulseConfig & { pulse?: Pulse; skip?: (req: unknown, res: unknown) => boolean }): ((req: unknown, res: unknown, next?: () => void) => void) & { pulse: Pulse };
export declare function pulseErrorHandler(config: PulseConfig & { pulse?: Pulse }): ((error: unknown, req: unknown, res: unknown, next?: (error: unknown) => void) => void) & { pulse: Pulse };
export { Pulse };
export default pulseMiddleware;
