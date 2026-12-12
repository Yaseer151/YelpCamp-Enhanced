const mongoose = require('mongoose');
const { campgroundSchema, reviewSchema, userRegisterSchema } = require('./schemas.js');
const ExpressError = require('./utils/ExpressError');
const catchAsync = require('./utils/catchAsync');
const Campground = require('./models/campground');
const Review = require('./models/review');

/**
 * Checks whether a redirect target is a safe relative path within this app.
 */
module.exports.isSafeRedirect = (url) => {
    return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//');
};

/**
 * Validates that route ObjectId parameters are well-formed before querying MongoDB.
 */
module.exports.validateObjectId = (paramNames = ['id']) => {
    return (req, res, next) => {
        for (const name of paramNames) {
            const val = req.params[name];
            if (val && !mongoose.Types.ObjectId.isValid(val)) {
                req.flash('error', 'Cannot find that resource!');
                return res.redirect('/campgrounds');
            }
        }
        next();
    };
};

module.exports.isLoggedIn = (req, res, next) => {
    if (!req.isAuthenticated()) {
        if (req.method === 'GET' && module.exports.isSafeRedirect(req.originalUrl)) {
            req.session.returnTo = req.originalUrl;
        }
        req.flash('error', 'You must be signed in first!');
        return res.redirect('/login');
    }
    next();
};

module.exports.storeReturnTo = (req, res, next) => {
    if (req.session.returnTo && module.exports.isSafeRedirect(req.session.returnTo)) {
        res.locals.returnTo = req.session.returnTo;
    }
    next();
};

module.exports.validateUser = (req, res, next) => {
    const { error, value } = userRegisterSchema.validate(req.body, {
        abortEarly: false,
        stripUnknown: true,
    });
    if (error) {
        const msg = error.details.map((el) => el.message).join(', ');
        req.flash('error', msg);
        return res.redirect('/register');
    }
    req.body = value;
    next();
};

module.exports.validateCampground = (req, res, next) => {
    const { error } = campgroundSchema.validate(req.body);
    if (error) {
        const msg = error.details.map((el) => el.message).join(', ');
        throw new ExpressError(msg, 400);
    }
    next();
};

module.exports.isAuthor = catchAsync(async (req, res, next) => {
    const { id } = req.params;
    const campground = await Campground.findById(id);
    if (!campground) {
        req.flash('error', 'Cannot find that campground!');
        return res.redirect('/campgrounds');
    }
    if (!campground.author || !campground.author.equals(req.user._id)) {
        req.flash('error', 'You do not have permission to do that!');
        return res.redirect(`/campgrounds/${id}`);
    }
    next();
});

module.exports.isReviewAuthor = catchAsync(async (req, res, next) => {
    const { id, reviewId } = req.params;
    const review = await Review.findById(reviewId);
    if (!review) {
        req.flash('error', 'Cannot find that review!');
        return res.redirect(`/campgrounds/${id}`);
    }
    if (!review.author || !review.author.equals(req.user._id)) {
        req.flash('error', 'You do not have permission to do that!');
        return res.redirect(`/campgrounds/${id}`);
    }
    next();
});

module.exports.validateReview = (req, res, next) => {
    const { error } = reviewSchema.validate(req.body);
    if (error) {
        const msg = error.details.map((el) => el.message).join(', ');
        throw new ExpressError(msg, 400);
    }
    next();
};
