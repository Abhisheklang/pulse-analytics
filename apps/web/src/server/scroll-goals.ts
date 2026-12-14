import { randomUUID } from "crypto";
import { getJsonSetting, setJsonSetting } from "./app-settings";
import { prisma } from "./db";
import { badRequest } from "./errors";

// Scroll depth goals: "readers who got at least 75 percent down the
// page". The tracker already sends a scroll-depth event with the deepest
// point reached, so a goal is just a threshold, an optional page prefix,
// and a count over those events. Config lives in app_setting per website.

export type ScrollGoal = {
  id: string;
  name: string;
  depth: number;
  pathPrefix: string | null;
  createdAt: string;
};

const MAX_GOALS = 50;
const keyFor = (websiteId: string) => `scroll-goals:${websiteId}`;

export function validateScrollGoalInput(body: Record<string, unknown>) {
  const depth = Number(body.depth);
  if (!Number.isFinite(depth) || depth < 1 || depth > 100) {
    throw badRequest("Pick a scroll depth between 1 and 100 percent");
  }
  let pathPrefix: string | null = null;
  if (body.pathPrefix) {
    pathPrefix = String(body.pathPrefix).trim().split(/[?#]/)[0].slice(0, 500);
    if (!pathPrefix.startsWith("/")) pathPrefix = `/${pathPrefix}`;
    if (/[\s\\]/.test(pathPrefix)) throw badRequest("That page path does not look right");
  }
  const name = String(body.name || "").trim().slice(0, 100)
    || `Scrolled ${Math.round(depth)}%${pathPrefix ? ` on ${pathPrefix}` : ""}`;
  return { name, depth: Math.round(depth), pathPrefix };
}

function cleanGoals(raw: unknown): ScrollGoal[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((goal): goal is ScrollGoal => Boolean(
    goal && typeof goal === "object"
    && typeof (goal as ScrollGoal).id === "string"
    && typeof (goal as ScrollGoal).depth === "number",
  )).slice(0, MAX_GOALS);
}

export async function listScrollGoals(websiteId: string): Promise<ScrollGoal[]> {
  return cleanGoals(await getJsonSetting<unknown>(keyFor(websiteId), []));
}

export async function addScrollGoal(websiteId: string, body: Record<string, unknown>) {
  const input = validateScrollGoalInput(body);
  const goals = await listScrollGoals(websiteId);
  if (goals.length >= MAX_GOALS) throw badRequest(`A website can have at most ${MAX_GOALS} scroll goals`);
  const goal: ScrollGoal = { id: randomUUID(), ...input, createdAt: new Date().toISOString() };
  await setJsonSetting(keyFor(websiteId), [...goals, goal]);
  return goal;
}

export async function removeScrollGoal(websiteId: string, goalId: string) {
  const goals = await listScrollGoals(websiteId);
  const next = goals.filter((goal) => goal.id !== goalId);
  if (next.length === goals.length) throw badRequest("That scroll goal is already gone");
  await setJsonSetting(keyFor(websiteId), next);
  return { ok: true };
}

export async function scrollGoalStats(websiteId: string, days: number) {
  const goals = await listScrollGoals(websiteId);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const stats = await Promise.all(goals.map(async (goal) => {
    const where = {
      websiteId,
      eventName: "scroll-depth",
      createdAt: { gte: since },
      ...(goal.pathPrefix ? { urlPath: { startsWith: goal.pathPrefix } } : {}),
      data: { some: { dataKey: "depth", numberValue: { gte: goal.depth } } },
    };
    const [conversions, sessions] = await Promise.all([
      prisma.websiteEvent.count({ where }),
      prisma.websiteEvent.findMany({
        where, select: { sessionId: true }, distinct: ["sessionId"],
      }),
    ]);
    return { ...goal, conversions, visitors: sessions.length };
  }));
  return { days, goals: stats };
}
