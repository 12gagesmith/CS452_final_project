// Who is signed in (spec §7 "Auth middleware", BUILD_PLAN.md Phase 5). Saved plans need a
// login; searching and routing don't. After the magic link, the browser holds a Supabase
// access token and sends it as `Authorization: Bearer <token>`. This checks it on every request.
import { createClient } from '@supabase/supabase-js';
import { AppError } from '../lib/errors.js';

/**
 * The real token check (spec §7, step 2): asks Supabase Auth whose token this is.
 * index.js passes it to createApp as `verifyToken`, so tests can swap in a fake one.
 * @returns {(token: string) => Promise<{ id: string, email: string } | null>}
 *   the Supabase user, or null when the token is invalid or expired
 */
export function supabaseVerifier(url = process.env.SUPABASE_URL, key = process.env.SUPABASE_PUBLISHABLE_KEY) {
  if (!url || !key) {
    throw new Error('SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY aren\'t set. Copy .env.example to .env and fill them in.');
  }
  // The server only checks other people's tokens. It has no session of its own to save or refresh.
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  return async (token) => {
    const { data, error } = await supabase.auth.getUser(token);
    if (!error) return { id: data.user.id, email: data.user.email };
    // A 4xx means Supabase read the token and said no: junk, expired, or a deleted user. That's a 401.
    // Anything else, such as Supabase being unreachable (status 0), isn't the student's fault.
    // Throwing makes it a 500, so the browser doesn't sign them out over an outage.
    if (error.status >= 400 && error.status < 500) return null;
    throw error;
  };
}

const BEARER = /^Bearer (\S+)$/i;

// Step 4. The users row is this app's own record of a student; Supabase keeps the login.
const FIND_USER_SQL = 'select user_id, role from users where auth_id = $1';
// `on conflict do nothing`: if a new student's first two requests arrive at once, both try to
// insert. The second one then quietly does nothing, instead of failing on the unique auth_id.
const CREATE_USER_SQL = 'insert into users (auth_id, email) values ($1, $2) on conflict (auth_id) do nothing';

async function findOrCreateUser(db, { id, email }) {
  let { rows } = await db.query(FIND_USER_SQL, [id]);
  if (!rows.length) {  // first login
    await db.query(CREATE_USER_SQL, [id, email]);
    ({ rows } = await db.query(FIND_USER_SQL, [id]));
  }
  return rows[0];
}

/**
 * Express middleware for routes that need a login (spec §7, steps 1–5). Sets
 * req.user = { user_id, role }, or answers 401 UNAUTHORIZED.
 * @param {object} deps
 * @param {{ query: Function }} deps.db
 * @param {(token: string) => Promise<{ id: string, email: string } | null>} deps.verifyToken
 */
export function requireAuth({ db, verifyToken }) {
  // Express 5 passes an error thrown here to the error handler, as it does for routes.
  return async (req, res, next) => {
    // 1. Read the Bearer token.
    const token = BEARER.exec(req.get('authorization') ?? '')?.[1];
    if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Sign in to use saved plans.');

    // 2–3. Ask Supabase whose it is.
    const authUser = await verifyToken(token);
    if (!authUser) throw new AppError(401, 'UNAUTHORIZED', 'Your sign-in has expired. Sign in again.');

    // 4–5. Find this student's users row, making it on their first login.
    req.user = await findOrCreateUser(db, authUser);
    next();
  };
}
