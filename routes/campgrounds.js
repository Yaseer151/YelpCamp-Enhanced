const express = require('express');
const router = express.Router();
const multer = require('multer');
const campgrounds = require('../controllers/campgrounds');
const catchAsync = require('../utils/catchAsync');
const {
    isLoggedIn,
    isAuthor,
    validateCampground,
    validateObjectId,
} = require('../middleware');
const { storage } = require('../cloudinary');
const ExpressError = require('../utils/ExpressError');

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/jpg', 'image/webp']);

const upload = multer({
    storage,
    limits: {
        fileSize: 5 * 1024 * 1024, // 5 MB per image
        files: 10,
    },
    fileFilter: (req, file, cb) => {
        if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
            return cb(new ExpressError('Only JPEG, PNG, and WebP images are allowed.', 400));
        }
        cb(null, true);
    },
});

function handleUpload(req, res, next) {
    upload.array('image')(req, res, (err) => {
        if (!err) return next();
        const message =
            err instanceof multer.MulterError
                ? `Image upload error: ${err.message}`
                : err.message || 'Invalid image upload.';
        req.flash('error', message);
        const redirectTarget = req.params.id
            ? `/campgrounds/${req.params.id}/edit`
            : '/campgrounds/new';
        return res.redirect(redirectTarget);
    });
}

router
    .route('/')
    .get(catchAsync(campgrounds.index))
    .post(
        isLoggedIn,
        handleUpload,
        validateCampground,
        catchAsync(campgrounds.createCampground)
    );

router.get('/new', isLoggedIn, campgrounds.renderNewForm);
router.get('/mine', isLoggedIn, catchAsync(campgrounds.myCampgrounds));

router
    .route('/:id')
    .get(validateObjectId(['id']), catchAsync(campgrounds.showCampground))
    .put(
        validateObjectId(['id']),
        isLoggedIn,
        isAuthor,
        handleUpload,
        validateCampground,
        catchAsync(campgrounds.updateCampground)
    )
    .delete(
        validateObjectId(['id']),
        isLoggedIn,
        isAuthor,
        catchAsync(campgrounds.deleteCampground)
    );

router.get(
    '/:id/edit',
    validateObjectId(['id']),
    isLoggedIn,
    isAuthor,
    catchAsync(campgrounds.renderEditForm)
);

module.exports = router;
