import { prisma } from "./db";
import { sendEmail } from "./pulse";
import { normalizeEmail } from "./batch-b";

// Sent-email log with a suppression list. Every send that goes through
// sendLoggedEmail is checked against the suppression list first and then
// recorded, whether it was sent, failed or suppressed. Message bodies are
// never logged, only the recipient, subject and kind, so links with tokens
// in them stay out of the log.

export type LoggedEmailResult = {
  delivered: boolean;
  status: "sent" | "failed" | "suppressed";
  error?: string;
};

export async function isSuppressed(email: string) {
  const row = await prisma.emailSuppression.findUnique({
    where: { email: normalizeEmail(email) },
    select: { id: true },
  });
  return Boolean(row);
}

async function record(
  to: string, subject: string, kind: string, status: string, error?: string,
) {
  await prisma.emailLog.create({
    data: {
      to: normalizeEmail(to),
      subject: subject.slice(0, 300),
      kind: kind.slice(0, 60),
      status,
      error: error ? error.slice(0, 500) : null,
    },
  }).catch((error) => console.error("Email log write failed", error));
}

export async function sendLoggedEmail(input: {
  to: string;
  subject: string;
  text: string;
  kind: string;
  csv?: string;
}): Promise<LoggedEmailResult> {
  const to = normalizeEmail(input.to);
  if (await isSuppressed(to)) {
    await record(to, input.subject, input.kind, "suppressed");
    return { delivered: false, status: "suppressed" };
  }
  try {
    await sendEmail(to, input.subject, input.text, input.csv);
    await record(to, input.subject, input.kind, "sent");
    return { delivered: true, status: "sent" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Email failed";
    await record(to, input.subject, input.kind, "failed", message);
    return { delivered: false, status: "failed", error: message };
  }
}

export function emailLogShape(row: {
  id: string; to: string; subject: string; kind: string;
  status: string; error: string | null; createdAt: Date;
}) {
  return { ...row, createdAt: row.createdAt.toISOString() };
}
