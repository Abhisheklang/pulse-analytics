import { prisma } from "./db";

// Small JSON values kept in the app_setting table, keyed by purpose and
// owner, for example "shields:<websiteId>". Used for settings that do not
// earn their own table yet. A broken or missing value reads as the
// fallback instead of taking the caller down with it.

export async function getJsonSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await prisma.appSetting.findUnique({ where: { key } }).catch(() => null);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export async function setJsonSetting(key: string, value: unknown) {
  const text = JSON.stringify(value);
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: text },
    update: { value: text },
  });
}
