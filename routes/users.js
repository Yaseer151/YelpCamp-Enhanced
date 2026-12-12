const express = require('express');
const rateLimit = require('express-rate-limit');
const passport = require('passport');
const catchAsync = require('../utils/catchAsync');
const ExpressError = require('../utils/ExpressError');
const { storeReturnTo, validateUser } = require('../middleware');
const users = require('../controllers/users');

function createUserRouter({ authRateLimitMax } = {}) {
    const router = express.Router();

    const authLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: authRateLimitMax || (process.env.NODE_ENV === 'test' ? 200 : 25),
        standardHeaders: true,
        legacyHeaders: false,
        handler: (req, res, next) => {
            next(new ExpressError('Too many authentication attempts. Please try again later.', 429));
        },
    });

    router
        .route('/register')
        .get(users.renderRegister)
        .post(authLimiter, validateUser, catchAsync(users.register));

    router
        .route('/login')
        .get(users.renderLogin)
        .post(
            authLimiter,
            storeReturnTo,
            passport.authenticate('local', {
                failureFlash: true,
                failureRedirect: '/login',
            }),
            users.login
        );

    router.post('/logout', users.logout);

    return router;
}

module.exports = createUserRouter;
