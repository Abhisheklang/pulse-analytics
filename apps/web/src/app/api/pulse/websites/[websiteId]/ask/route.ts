import { websiteRoute } from "@/server/route";
import { badRequest } from "@/server/errors";
import { ASK_CAPABILITIES, ASK_EXAMPLES, askQuestion } from "@/server/pulse";

export const GET = websiteRoute(async () => ({
  capabilities: ASK_CAPABILITIES,
  examples: ASK_EXAMPLES,
  mode: "rules",
  note: "Questions are matched to a fixed set of shapes and the plan that ran is shown with the answer.",
}));

export const POST = websiteRoute(async ({ website, body }) => {
  const raw = await body();
  const question = String(raw.question || "").trim();
  if (!question) throw badRequest("Ask a question first");
  return askQuestion(
    { id: website.id, name: website.name, resetAt: website.resetAt }, question);
});
