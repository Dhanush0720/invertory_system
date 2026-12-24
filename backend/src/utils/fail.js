// One place that turns a caught error into a reply. Database and code errors are logged on the server and never
// sent to the browser: their text can reveal collection names, field names and file paths.
const HttpError = require('../services/httpError');

module.exports = function fail(res, err, fallback = 'Something went wrong. Please try again.') {
  const send = (status, message) => res.status(status).json({ message, error: message });
  if (err instanceof HttpError) return send(err.status, err.message);
  if (err?.name === 'ValidationError') return send(400, err.message);
  if (err?.name === 'CastError') return send(400, `Invalid value for ${err.path === '_id' ? 'id' : err.path}`);
  if (err?.code === 11000) return send(409, 'Already exists');
  console.error(err);
  return send(500, fallback);
};
