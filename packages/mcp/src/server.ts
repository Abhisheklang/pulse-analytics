import {
  createMcpHandler,
  McpServer,
  type AuthInfo,
  type McpHttpHandler,
  type McpRequestContext,
} from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { PulseClient } from "@pulselytics/api-client";
import { resolveClientOptions, type StdioEnvironment } from "./env.js";
import { describeError } from "./errors.js";
import {
  silentLogger,
  stderrLogger,
  type McpLogger,
} from "./logger.js";
import type { AnyToolDefinition, ToolContext } from "./shared.js";
import { coreTools } from "./tools-core.js";
import { reportTools } from "./tools-report.js";

export const SERVER_NAME = "pulse";
export const SERVER_VERSION = "1.2.12";
export const SERVER_INSTRUCTIONS = [
  "Pulse answers questions about website analytics through read-only tools.",
  "Start with list_websites to find the website ID, unless the user already gave one.",
  "If a range returns nothing and you are unsure the site has data then, check get_website_daterange.",
  "Then pick the tool that fits the question: get_website_stats for totals, get_website_traffic for trends, get_website_metrics for ranked breakdowns, get_realtime for visitors right now, get_events, get_event_stats, get_event_series and get_event_properties for custom events, get_sessions, get_session_stats and get_session for visitors, get_annotations for dated notes, list_segments for saved segments and cohorts, and the report tools for funnels, goals, journeys, retention, attribution, revenue and performance.",
  "Dates are ISO 8601 dates or timestamps. endAt defaults to now.",
  "Page through long lists with page and pageSize rather than requesting huge pages.",
  "Everything here is read-only. Nothing you call changes the data.",
].join(" ");

export const allTools: AnyToolDefinition[] = [...coreTools, ...reportTools];

export interface CreatePulseMcpServerOptions {
  client: PulseClient;
  logger?: McpLogger;
  identity?: { userId?: string; clientId?: string; requestId?: string };
  tools?: AnyToolDefinition[];
}

const DEFAULT_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export function createPulseMcpServer(
  options: CreatePulseMcpServerOptions,
): McpServer {
  const logger = options.logger ?? silentLogger;
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );
  const context: ToolContext = {
    client: options.client,
    logger,
    identity: options.identity,
  };
  for (const tool of options.tools ?? allTools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: { ...DEFAULT_ANNOTATIONS, ...(tool.annotations ?? {}) },
      },
      async (input: Record<string, unknown>) => {
        const started = Date.now();
        const websiteId =
          typeof input?.websiteId === "string" ? input.websiteId : undefined;
        const sessionId =
          typeof input?.sessionId === "string" ? input.sessionId : undefined;
        try {
          const result = await tool.handler(input as never, context);
          logger.info({
            event: "tool_call",
            tool: tool.name,
            ok: true,
            durationMs: Date.now() - started,
            ...(websiteId ? { websiteId } : {}),
            ...(options.identity ?? {}),
          });
          return {
            content: [
              { type: "text" as const, text: JSON.stringify(result, null, 2) },
            ],
            structuredContent: result,
          };
        } catch (error) {
          const described = describeError(error, { websiteId, sessionId });
          logger.error({
            event: "tool_call",
            tool: tool.name,
            ok: false,
            durationMs: Date.now() - started,
            ...(websiteId ? { websiteId } : {}),
            errorCode: described.code,
            ...(described.status ? { status: described.status } : {}),
            ...(options.identity ?? {}),
          });
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: `Error (${described.code}): ${described.message}`,
              },
            ],
            structuredContent: { error: described },
          };
        }
      },
    );
  }
  return server;
}

export interface CreatePulseMcpHttpHandlerOptions {
  createClient: (
    authInfo: AuthInfo,
    ctx: McpRequestContext,
  ) => PulseClient | Promise<PulseClient>;
  logger?: McpLogger;
  tools?: AnyToolDefinition[];
  onerror?: (error: Error) => void;
}

export function createPulseMcpHttpHandler(
  options: CreatePulseMcpHttpHandlerOptions,
): McpHttpHandler {
  const handler = createMcpHandler(
    async (ctx) => {
      if (!ctx.authInfo) {
        throw new Error(
          "No verified credential reached the Pulse MCP handler. The host must verify the bearer credential and pass authInfo in before calling fetch.",
        );
      }
      const client = await options.createClient(ctx.authInfo, ctx);
      const extra = (ctx.authInfo.extra ?? {}) as Record<string, unknown>;
      return createPulseMcpServer({
        client,
        logger: options.logger,
        tools: options.tools,
        identity: {
          clientId: ctx.authInfo.clientId,
          ...(typeof extra.userId === "string" ? { userId: extra.userId } : {}),
          ...(typeof extra.requestId === "string"
            ? { requestId: extra.requestId }
            : {}),
        },
      });
    },
    { legacy: "stateless", onerror: options.onerror },
  );

  return {
    ...handler,
    fetch: async (request, requestOptions) => {
      if (!requestOptions?.authInfo) {
        throw new Error(
          "No verified credential reached the Pulse MCP handler. The host must verify the bearer credential and pass authInfo in before calling fetch.",
        );
      }
      return handler.fetch(request, requestOptions);
    },
  };
}

export interface ServePulseStdioOptions {
  env?: StdioEnvironment;
  logger?: McpLogger;
}

export async function servePulseStdio(options: ServePulseStdioOptions = {}) {
  const client = new PulseClient(resolveClientOptions(options.env));
  const logger = options.logger ?? stderrLogger;
  return serveStdio(() => createPulseMcpServer({ client, logger }));
}
