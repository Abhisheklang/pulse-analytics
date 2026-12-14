import { accessibleWhere } from "./auth";
import { getJsonSetting, setJsonSetting } from "./app-settings";
import { prisma } from "./db";
import { badRequest } from "./errors";

// Sites a person pinned to the top of their list. Stored per user in
// app_setting as a plain list of website ids, in pin order. Anything the
// user can no longer see is dropped on the way out, so a pin can never
// leak a site that was unshared or deleted.

const MAX_PINS = 50;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const keyFor = (userId: string) => `pinned-sites:${userId}`;

export function validatePinnedInput(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw badRequest("Send the pinned website ids as a list");
  const ids = raw.map((id) => String(id).trim().toLowerCase());
  if (ids.some((id) => !UUID_PATTERN.test(id))) {
    throw badRequest("One of those website ids does not look right");
  }
  return [...new Set(ids)].slice(0, MAX_PINS);
}

async function accessibleIds(user: { id: string; role: string }, ids: string[]) {
  if (!ids.length) return [];
  const rows = await prisma.website.findMany({
    where: { id: { in: ids }, deletedAt: null, ...(await accessibleWhere(user)) },
    select: { id: true },
  });
  const allowed = new Set(rows.map((row) => row.id));
  return ids.filter((id) => allowed.has(id));
}

export async function getPinnedSites(user: { id: string; role: string }) {
  let stored: string[] = [];
  try {
    stored = validatePinnedInput(await getJsonSetting<unknown>(keyFor(user.id), []));
  } catch {
    // A hand-edited value reads as no pins rather than an error page.
    stored = [];
  }
  const pinned = await accessibleIds(user, stored);
  return { pinned };
}

export async function setPinnedSites(
  user: { id: string; role: string }, body: Record<string, unknown>,
) {
  const wanted = validatePinnedInput(body.pinned);
  const pinned = await accessibleIds(user, wanted);
  await setJsonSetting(keyFor(user.id), pinned);
  return { pinned };
}

export async function togglePinnedSite(
  user: { id: string; role: string }, body: Record<string, unknown>,
) {
  const websiteId = String(body.websiteId || "").trim().toLowerCase();
  if (!UUID_PATTERN.test(websiteId)) throw badRequest("That website id does not look right");
  const { pinned } = await getPinnedSites(user);
  const shouldPin = body.pinned === undefined ? !pinned.includes(websiteId) : Boolean(body.pinned);
  const next = shouldPin
    ? validatePinnedInput([websiteId, ...pinned.filter((id) => id !== websiteId)])
    : pinned.filter((id) => id !== websiteId);
  // Pinning goes through the same access filter, so pinning a site you
  // cannot see quietly does nothing instead of confirming it exists.
  const kept = await accessibleIds(user, next);
  await setJsonSetting(keyFor(user.id), kept);
  return { pinned: kept };
}
