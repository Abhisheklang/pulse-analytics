// Starts Next.js on PORT from the environment or apps/web/.env,
// falling back to 3000. Usage: node scripts/run.mjs dev|start
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const mode = process.argv[2] === "dev" ? "dev" : "start";
const here = dirname(fileURLToPath(import.meta.url));

function portFromEnvFile() {
  try {
    const text = readFileSync(join(here, "..", ".env"), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\s*PORT\s*=\s*"?(\d+)"?\s*$/);
      if (match) return match[1];
    }
  } catch {
    // No .env file. The default below applies.
  }
  return null;
}

const port = process.env.PORT || portFromEnvFile() || "3000";
const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

const child = spawn(process.execPath, [nextBin, mode, "-p", String(port)], {
  stdio: "inherit",
  env: { ...process.env, PORT: String(port) },
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
