// Builds the Express app without starting it (BUILD_PLAN.md, Phase 3 "App setup"), so tests
// can give it a fake database and call it through Supertest. index.js starts the real one.
import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { apiNotFound, AppError, errorHandler } from './lib/errors.js';
import { requireAuth } from './middleware/auth.js';
import { buildingsRouter } from './routes/buildings.js';
import { itinerariesRouter } from './routes/itineraries.js';
import { pinsRouter } from './routes/pins.js';
import { roomsRouter } from './routes/rooms.js';
import { routeRouter } from './routes/route.js';

const CLIENT_DIST = path.join(import.meta.dirname, '../client/dist');
const OPENFREEMAP = 'https://tiles.openfreemap.org';

// Requests per minute from one IP address. Generous, because many students on campus
// Wi-Fi can share one address.
export const DEFAULT_LIMITS = { rooms: 120, route: 60 };

function limiter(limit) {
  return rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: 'draft-8',  // RateLimit headers tell the client when it can try again
    legacyHeaders: false,
    handler: (req, res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Wait a minute and try again.')),
  });
}

// Without a verifyToken, every login token is refused. Tests that never sign in need
// nothing, and a server started without the real check locks saved plans instead of opening them.
const refuseEveryToken = async () => null;

/**
 * @param {object} deps
 * @param {{ query: (sql: string, params?: any[]) => Promise<{ rows: any[] }>, connect?: Function }} deps.db
 *   the pg Pool, or a fake with the same query() in tests. Saving a plan also uses connect().
 * @param {(token: string) => Promise<{ id: string, email: string } | null>} [deps.verifyToken]
 *   who a login token belongs to: supabaseVerifier() in index.js, a fake in tests
 * @param {{ rooms: number, route: number }} [deps.limits]  requests per minute per IP address
 */
export function createApp({ db, verifyToken = refuseEveryToken, limits = DEFAULT_LIMITS }) {
  const app = express();

  // 1. Render's proxy is the one hop in front of Express. Trusting it makes req.ip the
  //    student's address from X-Forwarded-For, not the proxy's, which every request shares.
  app.set('trust proxy', 1);

  // 2. Security headers. Helmet's default Content-Security-Policy would block the map in
  //    production: MapLibre fetches tiles, fonts and sprites from OpenFreeMap, draws tiles
  //    from blob: URLs and starts its worker from one. The page also calls Supabase Auth.
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        'connect-src': ["'self'", OPENFREEMAP, process.env.SUPABASE_URL].filter(Boolean),
        'img-src': ["'self'", 'data:', 'blob:', OPENFREEMAP],
        'worker-src': ["'self'", 'blob:'],
        'child-src': ['blob:'],
      },
    },
  }));

  // 3. JSON bodies, kept small. The biggest real one is a 10-stop route, well under 1 KB.
  app.use(express.json({ limit: '20kb' }));

  // 4. Rate limits on the public endpoints that do database work. Room searches and pin
  //    lookups share one limiter, so they share one count of requests a minute.
  const lookups = limiter(limits.rooms);
  app.use('/api/rooms', lookups);
  app.use('/api/pins', lookups);
  app.use('/api/route', limiter(limits.route));

  // 5. Render's health check. It doesn't touch the database: restarting the server
  //    wouldn't fix a database outage.
  app.get('/api/health', (req, res) => res.json({ ok: true }));

  // 6. The API, then a JSON 404 for any other /api path. Without it, an unknown API path
  //    would fall through to the catch-all below and get index.html with a 200.
  const api = express.Router();
  api.use('/rooms', roomsRouter({ db }));
  api.use('/buildings', buildingsRouter({ db }));
  api.use('/pins', pinsRouter({ db }));
  api.use('/route', routeRouter({ db }));
  // Saved plans need a login: requireAuth runs first and sets req.user, or answers 401.
  api.use('/itineraries', requireAuth({ db, verifyToken }), itinerariesRouter({ db }));
  app.use('/api', api);
  app.use('/api', apiNotFound);

  // 7. In production, the React build, and index.html for any other path so the client
  //    can handle it. In development Vite serves the page, and there may be no build yet.
  if (existsSync(path.join(CLIENT_DIST, 'index.html'))) {
    app.use(express.static(CLIENT_DIST));
    app.use((req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
  }

  // 8. The error handler, last, so it catches errors from everything above.
  app.use(errorHandler);
  return app;
}
