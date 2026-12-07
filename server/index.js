// Starts the API (BUILD_PLAN.md, Phase 3). Locally `npm run dev` runs it with server/.env and
// restarts it on every save. On Render, `npm start` runs it with Render's environment variables.
import { createApp } from './app.js';
import { pool } from './db.js';
import { supabaseVerifier } from './middleware/auth.js';

const port = Number(process.env.PORT) || 3000;

createApp({ db: pool, verifyToken: supabaseVerifier() }).listen(port, (err) => {
  if (err) throw err;  // such as the port already being in use
  console.log(`API listening on http://localhost:${port}`);
});
