// UI audit lane B checks. Run: npx tsx apps/web/tests/ui-audit-lane-b.ts
import assert from "node:assert";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const repo = join(root, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const readRepo = (p: string) => readFileSync(join(repo, p), "utf8");

// Language and time format: one key each, migrated from the old keys.
const store = new Map<string, string>([
  ["pulse_language", "pt"],
  ["pulse_hour_format", "12"],
]);
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  },
  dispatchEvent: () => true,
};
async function main() {
const i18n = await import("../src/i18n");
assert.equal(i18n.getStoredLocale(), "pt", "legacy language key migrates");
assert.equal(store.get("pulse-language"), "pt");
assert.equal(store.has("pulse_language"), false, "legacy language key removed");
assert.equal(i18n.getTimeFormat(), "12h", "legacy hour format migrates");
assert.equal(store.has("pulse_hour_format"), false);
const noon = new Date(2026, 0, 15, 14, 30);
assert.match(i18n.formatTime(noon), /2:30/, "12h format applies");
i18n.setTimeFormat("24h");
assert.match(i18n.formatTime(noon), /14:30/, "24h format applies");
assert.match(i18n.formatDateTime(noon, { hour: "numeric" }), /14/);

// Dictionary parity and coverage beyond the old 18 shell strings.
const reference = Object.keys(i18n.dictionaries.es).sort();
assert.ok(reference.length >= 140, `dictionary too small: ${reference.length}`);
for (const locale of i18n.locales) {
  if (locale === "en") continue;
  assert.deepEqual(Object.keys(i18n.dictionaries[locale]).sort(), reference,
    `${locale} keys differ`);
  for (const key of ["Dashboard", "Preferences", "Save", "Retry", "More tools"]) {
    assert.ok(i18n.dictionaries[locale][key], `${locale} missing ${key}`);
  }
}
assert.deepEqual([...i18n.locales], ["en", "hi", "es", "fr", "de", "pt", "ja"]);

// Wiring assertions on the shipped source.
const account = read("src/components/AccountScreens.tsx");
assert.ok(!account.includes("pulse_language"), "Preferences uses the shared key");
assert.ok(!account.includes("0.1.0"), "stale version gone");
assert.ok(account.includes("PULSE_VERSION"), "real version shown");
assert.ok(account.includes("locales.map"), "Preferences offers every locale");

const shell = read("src/components/Shell.tsx");
assert.equal((shell.match(/dismissible=\{false\}/g) || []).length, 2,
  "forced dialogs are not dismissible");
assert.ok(shell.includes('role="alert"'), "password error announced");
assert.ok(!shell.includes("catch(() => undefined)"), "no silent shell catches");

const ui = readRepo("packages/ui/src/index.tsx");
for (const needle of ["useFocusTrap", "aria-activedescendant", "typeahead",
  "No options", 'type = "button"', "metric-row-button", "aria-pressed"]) {
  assert.ok(ui.includes(needle), `ui package missing ${needle}`);
}

const gaps = read("src/components/website/GapViews.tsx");
assert.ok(!gaps.includes("return null;\n  }\n}\n\nfunction asRows"),
  "gapsFetch no longer flattens errors");
assert.ok(gaps.includes("error={") && gaps.includes("onRetry={"),
  "More tools lists surface errors with retry");
assert.ok(gaps.includes("Not saved:"), "write failures show the reason");
assert.ok(!gaps.includes("pulse_hour_format"), "one time format key in More tools");
assert.ok(gaps.includes("DayPicker"), "import dates use the custom picker");
assert.ok(!gaps.includes('placeholder="2025-01-01"'), "typed date inputs gone");

const share = read("src/components/SharePage.tsx");
assert.ok(share.includes("aria-expanded={navOpen}"), "share hamburger state exposed");
assert.ok(share.includes("?section="), "embed section links route");
assert.ok(!share.includes('value="30d"'), "default range not hardcoded");
assert.ok(!share.includes("pulse_language"), "share uses the shared language key");

const shared = read("src/components/pulse-shared.tsx");
assert.ok(shared.includes("execCommand"), "copy has an HTTP fallback");
assert.ok(shared.includes('aria-live="polite"'), "notices announced");

assert.equal(existsSync(join(root, "src/components/website/ConnectedView.tsx")), false,
  "dead ConnectedView removed");

const layout = read("src/app/layout.tsx");
assert.ok(layout.includes("self-hosted"), "metadata says self-hosted");
assert.ok(!layout.includes("web analytics"), "metadata not narrowed to web");

console.log(`ui-audit-lane-b ok: ${reference.length} strings x 6 locales`);

}
main().catch((err) => { console.error(err); process.exit(1); });
