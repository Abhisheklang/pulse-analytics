import { prisma } from "@/server/db";
import { assertApiKeyScope, getAuthUser, getWebsiteForUser } from "@/server/auth";
import { errorResponse, forbidden, notFound, unauthorized } from "@/server/errors";
import { buildMonthlyPdf, reportDays } from "@/server/pulse";
import { resolveMailLocale } from "@/server/mail-i18n";

// Downloads the PDF for this schedule period, branded with the site
// name. Update rights only: a share link cannot reach it.
export async function GET(
  req: Request,
  ctx: { params: Promise<{ websiteId: string; scheduleId: string }> },
) {
  try {
    const { websiteId, scheduleId } = await ctx.params;
    const user = await getAuthUser(req);
    if (!user) throw unauthorized();
    assertApiKeyScope(req, user);
    if (user.passwordChangeRequired) throw forbidden("Password change required");
    if (user.authScope === "setup") throw forbidden("Two-factor setup required");
    const website = await getWebsiteForUser(user, websiteId, true);
    if (!website) throw notFound("Website not found");
    const schedule = await prisma.pulseReportSchedule.findFirst({
      where: { id: scheduleId, websiteId },
    });
    if (!schedule) throw notFound("Report schedule not found");
    const { pdf, fileName } = await buildMonthlyPdf(
      websiteId, reportDays(schedule.frequency), resolveMailLocale(user.language));
    return new Response(new Uint8Array(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${fileName}"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
