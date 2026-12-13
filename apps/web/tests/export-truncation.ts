// Export truncation record checks. Pure helpers only, no server or
// database needed. Usage: npx tsx tests/export-truncation.ts
import { exportFileName, exportMeta } from "../src/server/wave5";

let passed = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail = "") {
  if (condition) { passed += 1; console.log(`ok - ${name}`); }
  else { failures.push(name); console.log(`FAIL - ${name} ${detail}`); }
}

const start = new Date("2026-12-01T00:00:00.000Z");
const end = new Date("2026-12-12T23:59:59.000Z");

// Capped case: 50,000 exported of 73,210 in range.
const capped = exportMeta(50000, 73210);
check("capped meta flags truncated", capped.truncated === true);
check("capped meta keeps total", capped.total === 73210 && capped.rowsExported === 50000);
check(
  "capped CSV filename carries range, counts and truncated marker",
  exportFileName("Northwind", start, end, 50000, 73210, "csv")
    === "northwind-events-2026-12-01-to-2026-12-12-50000-of-73210-truncated.csv",
  exportFileName("Northwind", start, end, 50000, 73210, "csv"),
);

// Uncapped case: everything in range exported.
const full = exportMeta(1234, 1234);
check("uncapped meta not truncated", full.truncated === false);
check(
  "uncapped CSV filename has no truncated marker",
  exportFileName("Northwind", start, end, 1234, 1234, "csv")
    === "northwind-events-2026-12-01-to-2026-12-12-1234-of-1234.csv",
);

// Edge cases: empty range, exact cap, messy site name, JSON name.
check("empty range not truncated", exportMeta(0, 0).truncated === false);
check("exact cap not truncated", exportMeta(50000, 50000).truncated === false);
check(
  "site name slugified, empty falls back",
  exportFileName("My Site!", start, end, 1, 1, "json").startsWith("my-site-events-")
    && exportFileName("", start, end, 1, 1, "json").startsWith("website-events-"),
);
check(
  "JSON filename carries counts too",
  exportFileName("Northwind", start, end, 50000, 73210, "json")
    === "northwind-events-2026-12-01-to-2026-12-12-50000-of-73210-truncated.json",
);

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
