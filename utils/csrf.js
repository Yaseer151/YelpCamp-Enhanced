const crypto = require('crypto');
const ExpressError = require('./ExpressError');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Synchronizer-token CSRF protection backed by express-session.
 * Exposes `res.locals.csrfToken` for templates and verifies tokens on unsafe methods.
 */
function csrfProtection(req, res, next) {
    if (!req.session) {
        return next(new ExpressError('Session is required for CSRF protection', 500));
    }

    if (!req.session.csrfToken) {
        req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    }
    res.locals.csrfToken = req.session.csrfToken;

    if (SAFE_METHODS.has(req.method)) {
        return next();
    }

    const submittedToken =
        (req.body && req.body._csrf) ||
        (req.query && req.query._csrf) ||
        req.get('x-csrf-token');

    if (typeof submittedToken !== 'string' || submittedToken.length === 0) {
        return next(new ExpressError('Invalid or missing CSRF token', 403));
    }

    const expectedBuf = Buffer.from(req.session.csrfToken, 'utf8');
    const submittedBuf = Buffer.from(submittedToken, 'utf8');

    if (
        expectedBuf.length !== submittedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, submittedBuf)
    ) {
        return next(new ExpressError('Invalid CSRF token', 403));
    }

    return next();
}

module.exports = { csrfProtection };
