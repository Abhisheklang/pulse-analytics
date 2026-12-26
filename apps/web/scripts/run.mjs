// Starts Next.js on PORT from the environment or apps/web/.env,
// falling back to 3000. Usage: node scripts/run.mjs dev|start
import { spawn } from "node:child_process";
import { cpSync, existsSync, readFileSync } from "node:fs";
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
const webRoot = join(here, "..");
const standaloneServer = join(
  webRoot,
  ".next",
  "standalone",
  "apps",
  "web",
  "server.js",
);

function envFromFile() {
  const values = {};
  try {
    const text = readFileSync(join(webRoot, ".env"), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (match) values[match[1]] = match[2].replace(/^"|"$/g, "");
    }
  } catch {
    // No .env file. The process environment applies.
  }
  return values;
}

let child;
if (mode === "start" && existsSync(standaloneServer)) {
  // Production runs the standalone server the build produced. It needs
  // the static assets and public files beside it, the same layout the
  // Docker image assembles.
  const standaloneWeb = join(webRoot, ".next", "standalone", "apps", "web");
  cpSync(join(webRoot, ".next", "static"), join(standaloneWeb, ".next", "static"), {
    recursive: true,
    force: true,
  });
  cpSync(join(webRoot, "public"), join(standaloneWeb, "public"), {
    recursive: true,
    force: true,
  });
  child = spawn(process.execPath, [standaloneServer], {
    stdio: "inherit",
    cwd: standaloneWeb,
    env: {
      ...envFromFile(),
      ...process.env,
      PORT: String(port),
      HOSTNAME: process.env.HOSTNAME || "0.0.0.0",
    },
  });
} else {
  if (mode === "start") {
    console.error("No production build found. Run npm run build first.");
    process.exit(1);
  }
  child = spawn(process.execPath, [nextBin, mode, "-p", String(port)], {
    stdio: "inherit",
    env: { ...process.env, PORT: String(port) },
  });
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
