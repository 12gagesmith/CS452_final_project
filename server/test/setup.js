// Load server/.env for tests, the same way `node --env-file=.env` does for `npm run dev`.
// Skipped when there's no .env, so the unit tests (which need no database) still run.
import { existsSync } from 'node:fs';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);
