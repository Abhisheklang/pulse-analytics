import { z } from "zod";
import { websiteRoute } from "@/server/route";
import { badRequest } from "@/server/errors";
import { statusPageState, updateStatusPage } from "@/server/batch3";

export const GET = websiteRoute(async ({ websiteId }) =>
  statusPageState(websiteId), { update: true });

export const PUT = websiteRoute(async ({ website, body, user }) => {
  const parsed = z.object({
    action: z.enum(["enable", "disable", "rotate"]),
  }).safeParse(await body());
  if (!parsed.success) throw badRequest("Choose enable, disable or rotate");
  return updateStatusPage(user, website, parsed.data.action);
}, { update: true });
