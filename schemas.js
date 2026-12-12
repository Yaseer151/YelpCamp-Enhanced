const BaseJoi = require('joi');
const sanitizeHtml = require('sanitize-html');

const extension = (joi) => ({
    type: 'string',
    base: joi.string(),
    messages: {
        'string.escapeHTML': '{{#label}} must not include HTML!',
    },
    rules: {
        escapeHTML: {
            validate(value, helpers) {
                const clean = sanitizeHtml(value, {
                    allowedTags: [],
                    allowedAttributes: {},
                });
                if (clean !== value) {
                    return helpers.error('string.escapeHTML', { value });
                }
                return clean;
            },
        },
    },
});

const Joi = BaseJoi.extend(extension);

module.exports.campgroundSchema = Joi.object({
    campground: Joi.object({
        title: Joi.string().trim().min(1).max(120).required().escapeHTML(),
        price: Joi.number().min(0).max(100000).required(),
        location: Joi.string().trim().min(1).max(200).required().escapeHTML(),
        description: Joi.string().trim().min(1).max(2000).required().escapeHTML(),
    }).required(),
    deleteImages: Joi.array().items(Joi.string().trim().escapeHTML()),
    _csrf: Joi.string().optional(),
});

module.exports.reviewSchema = Joi.object({
    review: Joi.object({
        rating: Joi.number().integer().min(1).max(5).required(),
        body: Joi.string().trim().min(1).max(1500).required().escapeHTML(),
    }).required(),
    _csrf: Joi.string().optional(),
});

module.exports.userRegisterSchema = Joi.object({
    username: Joi.string()
        .trim()
        .pattern(/^[a-zA-Z0-9_-]+$/)
        .min(3)
        .max(30)
        .required()
        .messages({
            'string.pattern.base':
                'Username may only contain letters, numbers, underscores, and hyphens',
        }),
    email: Joi.string().trim().lowercase().email().max(254).required(),
    password: Joi.string().min(8).max(128).required(),
});
