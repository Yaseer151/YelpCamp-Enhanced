const test = require('node:test');
const assert = require('node:assert/strict');

const { campgroundSchema, reviewSchema, userRegisterSchema } = require('../schemas');
const { isSafeRedirect } = require('../middleware');
const Campground = require('../models/campground');

test('schemas: campgroundSchema accepts valid payload and rejects HTML/negative price', () => {
    const valid = campgroundSchema.validate({
        campground: {
            title: 'Pine Creek',
            price: 25,
            location: 'Bend, Oregon',
            description: 'Quiet forest site near the river.',
        },
        deleteImages: ['YelpCamp/img1'],
    });
    assert.equal(valid.error, undefined);

    const xss = campgroundSchema.validate({
        campground: {
            title: '<script>alert(1)</script>',
            price: 25,
            location: 'Bend, Oregon',
            description: 'Quiet forest site.',
        },
    });
    assert.ok(xss.error);
    assert.match(xss.error.message, /HTML/);

    const negativePrice = campgroundSchema.validate({
        campground: {
            title: 'Pine Creek',
            price: -5,
            location: 'Bend, Oregon',
            description: 'Quiet forest site.',
        },
    });
    assert.ok(negativePrice.error);
});

test('schemas: reviewSchema enforces integer rating between 1 and 5 and strips HTML', () => {
    assert.equal(
        reviewSchema.validate({ review: { rating: 5, body: 'Great stay!' } }).error,
        undefined
    );
    assert.ok(reviewSchema.validate({ review: { rating: 0, body: 'Bad' } }).error);
    assert.ok(reviewSchema.validate({ review: { rating: 6, body: 'Too high' } }).error);
    assert.ok(reviewSchema.validate({ review: { rating: 3.5, body: 'Half' } }).error);
    assert.ok(
        reviewSchema.validate({ review: { rating: 4, body: '<img src=x onerror=alert(1)>' } })
            .error
    );
});

test('schemas: userRegisterSchema enforces username, email, and min 8-char password', () => {
    const ok = userRegisterSchema.validate({
        username: 'camper_1',
        email: 'Camper@Example.com',
        password: 'password123',
    });
    assert.equal(ok.error, undefined);
    assert.equal(ok.value.email, 'camper@example.com');

    assert.ok(
        userRegisterSchema.validate({
            username: 'ab',
            email: 'bad-email',
            password: 'short',
        }).error
    );
});

test('middleware: isSafeRedirect allows internal paths and blocks protocol-relative/external URLs', () => {
    assert.equal(isSafeRedirect('/campgrounds'), true);
    assert.equal(isSafeRedirect('/campgrounds/123?page=2'), true);
    assert.equal(isSafeRedirect('//evil.com'), false);
    assert.equal(isSafeRedirect('https://evil.com'), false);
    assert.equal(isSafeRedirect('javascript:alert(1)'), false);
    assert.equal(isSafeRedirect(null), false);
});

test('Campground model: thumbnail virtual and HTML-escaped popUpMarkup', () => {
    const cg = new Campground({
        title: '<script>xss</script>',
        price: 15,
        location: 'Denver, CO',
        description: 'Nice <b>views</b> & trees',
        geometry: { type: 'Point', coordinates: [-104.99, 39.73] },
        images: [
            {
                url: 'https://res.cloudinary.com/demo/image/upload/v1/sample.jpg',
                filename: 'sample',
            },
        ],
    });

    assert.equal(
        cg.images[0].thumbnail,
        'https://res.cloudinary.com/demo/image/upload/w_200/v1/sample.jpg'
    );

    const markup = cg.properties.popUpMarkup;
    assert.equal(markup.includes('<script>'), false);
    assert.ok(markup.includes('&lt;script&gt;xss&lt;/script&gt;'));
    assert.ok(markup.includes('&amp;'));
});
