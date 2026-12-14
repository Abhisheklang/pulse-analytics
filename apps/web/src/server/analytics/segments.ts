import { z } from "zod";
import { prisma } from "../db";
import { badRequest, notFound } from "../errors";

const fieldFilter = z.object({
  field: z.string().min(1).max(50),
  operator: z.string().min(1).max(30),
  value: z.string().max(500).optional(),
});
const propertyFilter = z.object({
  scope: z.enum(["event", "session"]),
  key: z.string().min(1).max(100),
  operator: z.string().min(1).max(30),
  value: z.string().max(500).optional(),
});
const parametersSchema = z.object({
  filters: z.array(fieldFilter).max(20).optional(),
  propertyFilters: z.array(propertyFilter).max(20).optional(),
  match: z.enum(["all", "any"]).optional(),
  action: z.object({
    type: z.enum(["page", "event"]),
    value: z.string().min(1).max(500),
  }).optional(),
  rangeDays: z.number().int().min(0).max(3650).optional(),
}).strict();

const segmentSchema = z.object({
  type: z.enum(["segment", "cohort"]).default("segment"),
  name: z.string().trim().min(1).max(100),
  parameters: parametersSchema.default({}),
});

function parseSegmentBody(body: Record<string, unknown>) {
  const parsed = segmentSchema.safeParse(body);
  if (!parsed.success) throw badRequest("A name and valid filter parameters are required");
  if (parsed.data.type === "cohort" && !parsed.data.parameters.action) {
    throw badRequest("A cohort needs an action: a viewed page or a triggered event");
  }
  return parsed.data;
}

export async function listSegments(websiteId: string, query: URLSearchParams) {
  const type = query.get("type");
  return prisma.segment.findMany({
    where: { websiteId, ...(type ? { type } : {}) },
    orderBy: { createdAt: "asc" }, take: 1000,
  });
}

export async function createSegment(websiteId: string, body: Record<string, unknown>) {
  const data = parseSegmentBody(body);
  return prisma.segment.create({
    data: { websiteId, type: data.type, name: data.name, parameters: data.parameters },
  });
}

export async function getSegment(websiteId: string, segmentId: string) {
  const segment = await prisma.segment.findFirst({ where: { id: segmentId, websiteId } });
  if (!segment) throw notFound("Segment not found");
  return segment;
}

export async function updateSegment(websiteId: string, segmentId: string, body: Record<string, unknown>) {
  await getSegment(websiteId, segmentId);
  const data = parseSegmentBody(body);
  return prisma.segment.update({
    where: { id: segmentId },
    data: { type: data.type, name: data.name, parameters: data.parameters },
  });
}

export async function deleteSegment(websiteId: string, segmentId: string) {
  await getSegment(websiteId, segmentId);
  await prisma.segment.delete({ where: { id: segmentId } });
  return { ok: true };
}
