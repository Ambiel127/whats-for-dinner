#!/usr/bin/env node
// Supported development and runtime entrypoint. Development: npm run build:server.
import { restoreMain } from '../dist/server/db/restore.js';
try {
  restoreMain(process.argv.slice(2));
} catch (error) {
  console.error(
    `Restore refused/failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
}
