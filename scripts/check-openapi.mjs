// Checks the OpenAPI document and the api-client operation table
// against the route files, so the spec cannot drift from the server
// again. Run with: npm run check:openapi
//
// Rules:
// - Every non-OPTIONS route handler is documented, except the two
//   gaps catch-all dispatchers, whose sub-paths are documented as
//   individual operations.
// - Every documented operation is a route handler or a gaps
//   sub-path under one of the catch-all dispatchers.
// - packages/api-client/operations.json matches the document exactly.
// - The auth schemes name the header and cookie the server reads.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const spec = JSON.parse(
  readFileSync(join(root, "apps/web/src/server/openapi-spec.json"), "utf8"),
);
const clientOps = JSON.parse(
  readFileSync(join(root, "packages/api-client/operations.json"), "utf8"),
);

const problems = [];
const specOps = new Map();
for (const [path, methods] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    specOps.set(`${method} ${path}`, op.operationId);
  }
}

function routeFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...routeFiles(full));
    else if (name === "route.ts") out.push(full);
  }
  return out;
}

const apiDir = join(root, "apps/web/src/app/api");
const routeOps = new Set();
for (const file of routeFiles(apiDir)) {
  const rel = relative(join(root, "apps/web/src/app"), dirname(file));
  const path = `/${rel}`.replace(/\[\.\.\.([^\]]+)\]/g, "{$1}")
    .replace(/\[([^\]]+)\]/g, "{$1}");
  const source = readFileSync(file, "utf8");
  const methods = new Set();
  for (const match of source.matchAll(
    /export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS)\b/g,
  )) methods.add(match[1].toLowerCase());
  for (const match of source.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of match[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop().trim().toLowerCase();
      if (["get", "post", "put", "patch", "delete", "options"].includes(name)) {
        methods.add(name);
      }
    }
  }
  for (const method of methods) {
    if (method !== "options") routeOps.add(`${method} ${path}`);
  }
}

const catchAll = new Set([
  "get /api/pulse/websites/{websiteId}/gaps/{path}",
  "post /api/pulse/websites/{websiteId}/gaps/{path}",
  "patch /api/pulse/websites/{websiteId}/gaps/{path}",
  "delete /api/pulse/websites/{websiteId}/gaps/{path}",
  "get /api/public/gaps/{path}",
  "post /api/public/gaps/{path}",
]);
const isGapsExpansion = (key) => {
  const path = key.split(" ")[1];
  return path.startsWith("/api/pulse/websites/{websiteId}/gaps/")
    || path.startsWith("/api/public/gaps/");
};

for (const key of routeOps) {
  if (!catchAll.has(key) && !specOps.has(key)) {
    problems.push(`route handler not in spec: ${key}`);
  }
}
for (const key of specOps.keys()) {
  if (!routeOps.has(key) && !isGapsExpansion(key)) {
    problems.push(`spec operation with no route handler: ${key}`);
  }
}

const clientById = new Map(clientOps.map((op) => [op.operationId, op]));
if (clientById.size !== clientOps.length) {
  problems.push("operations.json has duplicate operationIds");
}
for (const [path, methods] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    const entry = clientById.get(op.operationId);
    if (!entry) {
      problems.push(`operation missing from api-client: ${op.operationId}`);
      continue;
    }
    const pathParams = (op.parameters ?? [])
      .filter((p) => p.in === "path").map((p) => p.name);
    const queryParams = (op.parameters ?? [])
      .filter((p) => p.in === "query").map((p) => p.name);
    if (entry.method !== method || entry.path !== path
      || JSON.stringify(entry.pathParams) !== JSON.stringify(pathParams)
      || JSON.stringify(entry.queryParams) !== JSON.stringify(queryParams)
      || entry.hasBody !== ("requestBody" in op)) {
      problems.push(`api-client entry differs from spec: ${op.operationId}`);
    }
    clientById.delete(op.operationId);
  }
}
for (const id of clientById.keys()) {
  problems.push(`api-client operation not in spec: ${id}`);
}

const schemes = spec.components?.securitySchemes ?? {};
if (schemes.apiKey?.name !== "x-pulse-api-key") {
  problems.push("apiKey scheme must name the x-pulse-api-key header");
}
if (schemes.session?.name !== "pulse_token") {
  problems.push("session scheme must name the pulse_token cookie");
}
if (schemes.bearer?.scheme !== "bearer") {
  problems.push("bearer scheme missing");
}

if (problems.length) {
  console.error(`OpenAPI check failed with ${problems.length} problem(s):`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}
console.log(
  `OpenAPI check passed: ${specOps.size} operations, `
  + `${routeOps.size} route handlers, api-client in sync.`,
);
