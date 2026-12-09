// The API's one error shape, { error: { code, message } } (spec §7, BUILD_PLAN.md Phase 3).
// Routes throw an AppError for anything the caller got wrong. Express 5 passes errors
// thrown in async handlers to errorHandler by itself, so routes need no try/catch.

export class AppError extends Error {
  /**
   * @param {number} status   HTTP status: 400, 401, 404 or 429
   * @param {string} code     for the client to check, such as 'ROOM_NOT_FOUND'
   * @param {string} message  for a person to read, such as 'That room is not mapped'
   */
  constructor(status, code, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

const send = (res, status, code, message) => res.status(status).json({ error: { code, message } });

/** For any /api path no route matched, so it gets JSON and not index.html. */
export function apiNotFound(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', `No API endpoint ${req.method} ${req.baseUrl}${req.path}`));
}

// Express treats a middleware as an error handler only if it takes all four arguments.
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);  // too late for JSON: Express closes the connection
  if (err instanceof AppError) return send(res, err.status, err.code, err.message);

  // express.json() rejects a body it can't read before any route runs, with a 4xx status.
  if (err.expose && err.status >= 400 && err.status < 500) {
    return send(res, 400, 'BAD_REQUEST',
      err.type === 'entity.too.large' ? 'The request body is too large.' : "The request body isn't valid JSON.");
  }

  // Anything else is a bug or an outage. Log the details here, but never send them:
  // a database error can name the host, a table or a column.
  console.error(err);
  send(res, 500, 'INTERNAL', 'Something went wrong on our end. Try again in a moment.');
}
