const mongoose = require('mongoose');
const Review = require('./review');
const { cloudinary } = require('../cloudinary');

const Schema = mongoose.Schema;

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const ImageSchema = new Schema({
    url: {
        type: String,
        required: true,
    },
    filename: {
        type: String,
        required: true,
    },
});

ImageSchema.virtual('thumbnail').get(function () {
    if (this.url && this.url.includes('res.cloudinary.com') && this.url.includes('/upload')) {
        return this.url.replace('/upload', '/upload/w_200');
    }
    return this.url || '/images/campground-default.jpg';
});

const opts = {
    timestamps: true,
    toJSON: { virtuals: true },
};

const CampgroundSchema = new Schema(
    {
        title: {
            type: String,
            required: [true, 'Title is required'],
            trim: true,
            maxlength: 120,
        },
        price: {
            type: Number,
            required: [true, 'Price is required'],
            min: [0, 'Price must be non-negative'],
        },
        images: [ImageSchema],
        geometry: {
            type: {
                type: String,
                enum: ['Point'],
                required: true,
            },
            coordinates: {
                type: [Number],
                required: true,
            },
        },
        location: {
            type: String,
            required: [true, 'Location is required'],
            trim: true,
            maxlength: 200,
        },
        description: {
            type: String,
            required: [true, 'Description is required'],
            trim: true,
            maxlength: 2000,
        },
        author: {
            type: Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        reviews: [
            {
                type: Schema.Types.ObjectId,
                ref: 'Review',
            },
        ],
    },
    opts
);

CampgroundSchema.index({ geometry: '2dsphere' });
CampgroundSchema.index({ title: 'text', location: 'text', description: 'text' });
CampgroundSchema.index({ author: 1 });

CampgroundSchema.virtual('properties.popUpMarkup').get(function () {
    const safeTitle = escapeHtml(this.title || '');
    const desc = this.description || '';
    const snippet = desc.length > 40 ? `${desc.substring(0, 40)}...` : desc;
    const safeSnippet = escapeHtml(snippet);
    return `<strong><a href="/campgrounds/${this._id}">${safeTitle}</a></strong><p>${safeSnippet}</p>`;
});

CampgroundSchema.post('findOneAndDelete', async function (doc) {
    if (!doc) return;

    if (doc.reviews && doc.reviews.length > 0) {
        await Review.deleteMany({
            _id: { $in: doc.reviews },
        });
    }

    if (doc.images && doc.images.length > 0 && process.env.NODE_ENV !== 'test') {
        const cloudImages = doc.images.filter(
            (img) => img.filename && !img.filename.startsWith('local/')
        );
        if (cloudImages.length > 0) {
            await Promise.allSettled(
                cloudImages.map((img) => cloudinary.uploader.destroy(img.filename))
            );
        }
    }
});

module.exports = mongoose.model('Campground', CampgroundSchema);
