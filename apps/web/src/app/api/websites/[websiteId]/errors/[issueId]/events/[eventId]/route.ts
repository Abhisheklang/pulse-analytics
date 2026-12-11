import { prisma } from "@/server/db";
import { websiteRoute } from "@/server/route";
import { notFound } from "@/server/errors";

export const GET = websiteRoute(async ({ websiteId, params }) => {
  const event = await prisma.errorEvent.findFirst({
    where: { id: params.eventId, websiteId, issueId: params.issueId },
  });
  if (!event) throw notFound("Error event not found");
  return {
    id: event.id, name: event.name, message: event.message, stack: event.stack,
    frames: event.frames, tags: event.tags, handled: event.handled,
    urlPath: event.urlPath, release: event.release, environment: event.environment,
    browser: event.browser, os: event.os, device: event.device,
    sessionId: event.sessionId, visitId: event.visitId,
    createdAt: event.createdAt.toISOString(),
  };
}, { share: false });
