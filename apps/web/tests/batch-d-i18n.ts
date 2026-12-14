// Dictionary parity and OpenAPI spec checks. Run with tsx or node loader used by other tests.
import assert from "node:assert";
import { dictionaries, locales } from "../src/i18n";
import spec from "../src/server/openapi-spec.json";

const reference = Object.keys(dictionaries.es).sort();
for (const locale of locales) {
  if (locale === "en") continue;
  assert.deepEqual(Object.keys(dictionaries[locale]).sort(), reference, `${locale} keys differ`);
}
assert.equal((spec as any).openapi, "3.0.3");
const paths = Object.keys((spec as any).paths);
assert.ok(paths.length > 100, "spec should cover the API surface");
for (const methods of Object.values<any>((spec as any).paths)) {
  for (const op of Object.values<any>(methods)) assert.ok(op.operationId, "operationId missing");
}
console.log(`batch-d ok: ${locales.length} locales, ${paths.length} paths`);
