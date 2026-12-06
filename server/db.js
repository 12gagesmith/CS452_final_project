// The Postgres connection pool (BUILD_PLAN.md, Phase 3 "App setup"), shared by the
// API and the scripts. Run with DATABASE_URL set, as `npm run dev` and `npm run seed` do.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// Supabase requires SSL. Its CA certificate is public, so it's committed in certs/.
// Get it from the dashboard: Database settings → SSL Configuration → Download certificate.
const CA_FILE = new URL('./certs/prod-ca-2021.crt', import.meta.url);

function readCa() {
  try {
    return readFileSync(CA_FILE, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    throw new Error(`Missing ${fileURLToPath(CA_FILE)}. Download Supabase's CA certificate `
      + '(Database settings → SSL Configuration) and save it there.');
  }
}

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL isn\'t set. Copy .env.example to .env and fill it in.');

// Set SSL here, not with ?sslmode= in the URL, which would override these options.
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,  // the free plan's session pooler allows only a few connections
  ssl: { ca: readCa() },
});
