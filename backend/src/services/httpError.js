class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
module.exports = HttpError;

/** Wrap an async route so HttpError -> its status, anything else -> 500 (logged, message hidden). */
module.exports.route = (fn) => async (req, res, next) => {
  try { await fn(req, res, next); }
  catch (err) {
    if (err instanceof module.exports) return res.status(err.status).json({ message: err.message });
    if (err?.name === 'ValidationError' || err?.name === 'CastError') return res.status(400).json({ message: err.message });
    if (err?.code === 11000) return res.status(409).json({ message: 'Already exists' });
    console.error(err);
    res.status(500).json({ message: 'Internal server error' });
  }
};
