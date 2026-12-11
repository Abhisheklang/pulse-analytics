#!/usr/bin/env node
import { servePulseStdio } from "./server.js";

servePulseStdio().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
