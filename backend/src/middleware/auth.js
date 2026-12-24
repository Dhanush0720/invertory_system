const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Only accept tokens signed the way we sign them. Never let the token header choose the algorithm.
const JWT_VERIFY_OPTIONS = { algorithms: ['HS256'] };

exports.protect = async (req, res, next) => {
  let token;
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    token = header.slice(7).trim();
  }
  if (!token) return res.status(401).json({ message: 'Not authorized, no token' });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, JWT_VERIFY_OPTIONS);
    const user = await User.findById(decoded.id).select('-password -resetPasswordToken -resetPasswordExpire -resetAttempts');
    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'User not found or deactivated' });
    }
    // Tokens issued before the last password change are no longer valid (logs out stolen sessions).
    if (user.passwordChangedAt && decoded.iat && decoded.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
      return res.status(401).json({ message: 'Session expired. Please log in again.' });
    }
    req.user = user;
    next();
  } catch (err) {
    res.status(401).json({ message: 'Token invalid' });
  }
};

// Who may read each side of the app. Kitchen staff (mess_staff) are in neither: they only get what their own screens need.
exports.READ_INVENTORY = ['admin', 'staff', 'viewer'];
exports.READ_MESS = ['admin', 'staff', 'viewer', 'mess'];

exports.authorize = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'You are not authorized for this action' });
  }
  next();
};
