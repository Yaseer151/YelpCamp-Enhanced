const maptilerClient = require('@maptiler/client');
const Campground = require('../models/campground');
const { cloudinary } = require('../cloudinary');

async function cleanupUploadedFiles(files) {
    if (!files || !files.length || process.env.NODE_ENV === 'test') return;
    await Promise.allSettled(
        files.map((f) => cloudinary.uploader.destroy(f.filename))
    );
}

async function geocodeLocation(location) {
    if (process.env.MAPTILER_API_KEY && !maptilerClient.config.apiKey) {
        maptilerClient.config.apiKey = process.env.MAPTILER_API_KEY;
    }
    const geoData = await maptilerClient.geocoding.forward(location, { limit: 1 });
    if (!geoData || !Array.isArray(geoData.features) || geoData.features.length === 0) {
        return null;
    }
    return geoData.features[0].geometry;
}

const PAGE_SIZE = 12;

function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function computeRatingStats(reviews = []) {
    if (!reviews.length) return { avgRating: null, reviewCount: 0 };
    const total = reviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0);
    return {
        avgRating: Number((total / reviews.length).toFixed(1)),
        reviewCount: reviews.length,
    };
}

module.exports.index = async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const maxPriceRaw = typeof req.query.maxPrice === 'string' ? req.query.maxPrice.trim() : '';
    const pageRaw = Number.parseInt(req.query.page, 10);
    const currentPage = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;

    const filter = {};
    if (q) {
        const regex = new RegExp(escapeRegex(q), 'i');
        filter.$or = [{ title: regex }, { location: regex }];
    }
    if (maxPriceRaw !== '') {
        const maxPriceNum = Number(maxPriceRaw);
        if (!Number.isNaN(maxPriceNum) && maxPriceNum >= 0) {
            filter.price = { $lte: maxPriceNum };
        }
    }

    const totalCount = await Campground.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);

    const [campgrounds, mapDocs] = await Promise.all([
        Campground.find(filter)
            .sort({ createdAt: -1 })
            .skip((safePage - 1) * PAGE_SIZE)
            .limit(PAGE_SIZE)
            .populate({ path: 'reviews', select: 'rating' }),
        Campground.find(filter).select('title description geometry').lean(),
    ]);

    const campgroundsWithStats = campgrounds.map((cg) => {
        const obj = cg.toObject({ virtuals: true });
        obj.ratingStats = computeRatingStats(cg.reviews);
        return obj;
    });

    const mapGeoJson = {
        type: 'FeatureCollection',
        features: mapDocs
            .filter((cg) => cg.geometry && Array.isArray(cg.geometry.coordinates))
            .map((cg) => ({
                type: 'Feature',
                geometry: cg.geometry,
                properties: {
                    id: String(cg._id),
                    title: cg.title,
                    snippet:
                        cg.description && cg.description.length > 40
                            ? `${cg.description.substring(0, 40)}...`
                            : cg.description || '',
                },
            })),
    };

    res.render('campgrounds/index', {
        campgrounds: campgroundsWithStats,
        mapGeoJson,
        maptilerApiKey: process.env.MAPTILER_API_KEY || '',
        searchQuery: q,
        maxPrice: maxPriceRaw,
        currentPage: safePage,
        totalPages,
        totalCount,
    });
};

module.exports.myCampgrounds = async (req, res) => {
    const campgrounds = await Campground.find({ author: req.user._id })
        .sort({ createdAt: -1 })
        .populate({ path: 'reviews', select: 'rating' });
    const campgroundsWithStats = campgrounds.map((cg) => {
        const obj = cg.toObject({ virtuals: true });
        obj.ratingStats = computeRatingStats(cg.reviews);
        return obj;
    });
    res.render('campgrounds/mine', { campgrounds: campgroundsWithStats });
};

module.exports.renderNewForm = (req, res) => {
    res.render('campgrounds/new');
};

module.exports.createCampground = async (req, res) => {
    let geometry;
    try {
        geometry = await geocodeLocation(req.body.campground.location);
    } catch (err) {
        await cleanupUploadedFiles(req.files);
        req.flash('error', 'Geocoding service failed. Please try again.');
        return res.redirect('/campgrounds/new');
    }

    if (!geometry) {
        await cleanupUploadedFiles(req.files);
        req.flash('error', 'Could not find coordinates for that location. Please be more specific.');
        return res.redirect('/campgrounds/new');
    }

    const campground = new Campground(req.body.campground);
    campground.geometry = geometry;
    campground.images = (req.files || []).map((f) => ({
        url: f.path,
        filename: f.filename,
    }));
    campground.author = req.user._id;

    try {
        await campground.save();
    } catch (err) {
        await cleanupUploadedFiles(req.files);
        throw err;
    }

    req.flash('success', 'Successfully made a new campground!');
    res.redirect(`/campgrounds/${campground._id}`);
};

module.exports.showCampground = async (req, res) => {
    const campground = await Campground.findById(req.params.id)
        .populate({
            path: 'reviews',
            populate: { path: 'author' },
        })
        .populate('author');

    if (!campground) {
        req.flash('error', 'Cannot find that campground!');
        return res.redirect('/campgrounds');
    }
    const ratingStats = computeRatingStats(campground.reviews);
    res.render('campgrounds/show', {
        campground,
        ratingStats,
        maptilerApiKey: process.env.MAPTILER_API_KEY || '',
    });
};

module.exports.renderEditForm = async (req, res) => {
    const { id } = req.params;
    const campground = await Campground.findById(id);
    if (!campground) {
        req.flash('error', 'Cannot find that campground!');
        return res.redirect('/campgrounds');
    }
    res.render('campgrounds/edit', { campground });
};

module.exports.updateCampground = async (req, res) => {
    const { id } = req.params;
    const campground = await Campground.findById(id);
    if (!campground) {
        await cleanupUploadedFiles(req.files);
        req.flash('error', 'Cannot find that campground!');
        return res.redirect('/campgrounds');
    }

    const nextLocation = req.body.campground.location;
    let geometry = campground.geometry;
    if (nextLocation !== campground.location || !geometry || !geometry.coordinates?.length) {
        try {
            geometry = await geocodeLocation(nextLocation);
        } catch (err) {
            await cleanupUploadedFiles(req.files);
            req.flash('error', 'Geocoding service failed. Please try again.');
            return res.redirect(`/campgrounds/${id}/edit`);
        }

        if (!geometry) {
            await cleanupUploadedFiles(req.files);
            req.flash('error', 'Could not find coordinates for that location. Please be more specific.');
            return res.redirect(`/campgrounds/${id}/edit`);
        }
    }

    Object.assign(campground, req.body.campground);
    campground.geometry = geometry;

    const newImages = (req.files || []).map((f) => ({
        url: f.path,
        filename: f.filename,
    }));
    campground.images.push(...newImages);

    let filenamesToDelete = [];
    if (Array.isArray(req.body.deleteImages) && req.body.deleteImages.length > 0) {
        const ownedFilenames = new Set(campground.images.map((img) => img.filename));
        filenamesToDelete = req.body.deleteImages.filter((filename) =>
            ownedFilenames.has(filename)
        );
        if (filenamesToDelete.length > 0) {
            const deleteSet = new Set(filenamesToDelete);
            campground.images = campground.images.filter(
                (img) => !deleteSet.has(img.filename)
            );
        }
    }

    try {
        await campground.save();
    } catch (err) {
        await cleanupUploadedFiles(req.files);
        throw err;
    }

    if (filenamesToDelete.length > 0 && process.env.NODE_ENV !== 'test') {
        const cloudFilenames = filenamesToDelete.filter(
            (filename) => !filename.startsWith('local/')
        );
        if (cloudFilenames.length > 0) {
            await Promise.allSettled(
                cloudFilenames.map((filename) => cloudinary.uploader.destroy(filename))
            );
        }
    }

    req.flash('success', 'Successfully updated campground!');
    res.redirect(`/campgrounds/${campground._id}`);
};

module.exports.deleteCampground = async (req, res) => {
    const { id } = req.params;
    await Campground.findByIdAndDelete(id);
    req.flash('success', 'Successfully deleted campground!');
    res.redirect('/campgrounds');
};
