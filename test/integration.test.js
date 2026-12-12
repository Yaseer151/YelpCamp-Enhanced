process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const maptilerClient = require('@maptiler/client');

const { createApp } = require('../app');
const Campground = require('../models/campground');
const Review = require('../models/review');
const User = require('../models/user');

const TEST_DB_URL = 'mongodb://127.0.0.1:27017/yelp-camp-test-suite';

class CookieJar {
    constructor() {
        this.cookies = new Map();
    }

    update(res) {
        const setCookies =
            typeof res.headers.getSetCookie === 'function'
                ? res.headers.getSetCookie()
                : [];
        for (const raw of setCookies) {
            const [pair] = raw.split(';');
            const eqIdx = pair.indexOf('=');
            if (eqIdx > 0) {
                const name = pair.slice(0, eqIdx).trim();
                const value = pair.slice(eqIdx + 1).trim();
                this.cookies.set(name, value);
            }
        }
    }

    header() {
        return Array.from(this.cookies.entries())
            .map(([k, v]) => `${k}=${v}`)
            .join('; ');
    }
}

async function request(baseUrl, jar, path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (jar && jar.cookies.size > 0) {
        headers.cookie = jar.header();
    }
    const res = await fetch(`${baseUrl}${path}`, {
        redirect: 'manual',
        ...options,
        headers,
    });
    if (jar) jar.update(res);
    return res;
}

function extractCsrf(html) {
    const match = html.match(/name="_csrf"\s+value="([^"]+)"/);
    assert.ok(match, 'Expected CSRF token input in HTML');
    return match[1];
}

let server;
let baseUrl;
let app;
const originalGeocode = maptilerClient.geocoding.forward;

test.before(async () => {
    maptilerClient.geocoding.forward = async (location) => {
        if (location === 'UNKNOWN_PLACE_XYZ') {
            return { features: [] };
        }
        return {
            features: [
                {
                    geometry: {
                        type: 'Point',
                        coordinates: [-121.3153, 44.0582],
                    },
                },
            ],
        };
    };

    await mongoose.connect(TEST_DB_URL);
    await mongoose.connection.dropDatabase();

    app = createApp({ dbUrl: TEST_DB_URL, authRateLimitMax: 100 });
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
    maptilerClient.geocoding.forward = originalGeocode;
    if (server) {
        await new Promise((resolve) => server.close(resolve));
    }
    if (app?.locals?.store) {
        await app.locals.store.close();
    }
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
});

test('health, removed fakeUser, CSP, and invalid IDs', async () => {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.deepEqual(healthJson, { status: 'ok', db: 'connected' });
    assert.equal(health.headers.get('set-cookie'), null);

    const fakeUser = await fetch(`${baseUrl}/fakeUser`);
    assert.equal(fakeUser.status, 404);

    const indexRes = await fetch(`${baseUrl}/campgrounds`);
    assert.equal(indexRes.status, 200);
    const csp = indexRes.headers.get('content-security-policy') || '';
    const scriptDirective = csp.split(';').find((d) => d.includes('script-src')) || '';
    assert.equal(scriptDirective.includes('unsafe-inline'), false);

    const badIdRes = await fetch(`${baseUrl}/campgrounds/not-an-object-id`, {
        redirect: 'manual',
    });
    assert.equal(badIdRes.status, 302);
    assert.equal(badIdRes.headers.get('location'), '/campgrounds');

    const missingIdRes = await fetch(`${baseUrl}/campgrounds/000000000000000000000000`, {
        redirect: 'manual',
    });
    assert.equal(missingIdRes.status, 302);
    assert.equal(missingIdRes.headers.get('location'), '/campgrounds');
});

test('CSRF protection rejects POST without token', async () => {
    const res = await fetch(`${baseUrl}/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'username=alice&password=password123',
    });
    assert.equal(res.status, 403);
});

test('End-to-end auth, campground CRUD, search/pagination, reviews, and authorization', async () => {
    const jarA = new CookieJar();
    const regPage = await request(baseUrl, jarA, '/register');
    assert.equal(regPage.status, 200);
    let csrf = extractCsrf(await regPage.text());

    // Reject weak password registration
    const weakReg = await request(baseUrl, jarA, '/register', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            _csrf: csrf,
            username: 'alice',
            email: 'alice@example.com',
            password: '123',
        }).toString(),
    });
    assert.equal(weakReg.status, 302);
    assert.equal(weakReg.headers.get('location'), '/register');

    // Valid registration for user A
    const regOk = await request(baseUrl, jarA, '/register', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            _csrf: csrf,
            username: 'alice',
            email: 'alice@example.com',
            password: 'password123',
        }).toString(),
    });
    assert.equal(regOk.status, 302);
    assert.equal(regOk.headers.get('location'), '/campgrounds');

    // Open new campground page and verify CSRF
    const newPage = await request(baseUrl, jarA, '/campgrounds/new');
    assert.equal(newPage.status, 200);
    csrf = extractCsrf(await newPage.text());

    // Empty geocoding location handled gracefully (redirects back, no 500)
    const badGeoForm = new FormData();
    badGeoForm.set('_csrf', csrf);
    badGeoForm.set('campground[title]', 'Nowhere Camp');
    badGeoForm.set('campground[location]', 'UNKNOWN_PLACE_XYZ');
    badGeoForm.set('campground[price]', '20');
    badGeoForm.set('campground[description]', 'Should fail geocoding gracefully.');
    const badGeoRes = await request(baseUrl, jarA, `/campgrounds?_csrf=${csrf}`, {
        method: 'POST',
        body: badGeoForm,
    });
    assert.equal(badGeoRes.status, 302);
    assert.equal(badGeoRes.headers.get('location'), '/campgrounds/new');

    // Create campground as alice
    const createForm = new FormData();
    createForm.set('_csrf', csrf);
    createForm.set('campground[title]', 'Cascade Pines');
    createForm.set('campground[location]', 'Bend, Oregon');
    createForm.set('campground[price]', '35');
    createForm.set('campground[description]', 'Tall pines and starry skies.');
    const createRes = await request(baseUrl, jarA, `/campgrounds?_csrf=${csrf}`, {
        method: 'POST',
        body: createForm,
    });
    assert.equal(createRes.status, 302);
    const showPath = createRes.headers.get('location');
    assert.match(showPath, /^\/campgrounds\/[a-f0-9]{24}$/);
    const campgroundId = showPath.split('/').pop();

    // Verify search, maxPrice filter, and My Campgrounds
    const searchMatch = await request(baseUrl, jarA, '/campgrounds?q=Cascade&maxPrice=40');
    assert.equal(searchMatch.status, 200);
    const searchMatchHtml = await searchMatch.text();
    assert.ok(searchMatchHtml.includes('Cascade Pines'));

    const searchMiss = await request(baseUrl, jarA, '/campgrounds?q=Cascade&maxPrice=10');
    assert.equal(searchMiss.status, 200);
    assert.equal((await searchMiss.text()).includes('Cascade Pines'), false);

    const mineRes = await request(baseUrl, jarA, '/campgrounds/mine');
    assert.equal(mineRes.status, 200);
    assert.ok((await mineRes.text()).includes('Cascade Pines'));

    // Create a review as alice
    const showRes = await request(baseUrl, jarA, showPath);
    assert.equal(showRes.status, 200);
    const showHtml = await showRes.text();
    csrf = extractCsrf(showHtml);
    // Ensure user email is NOT leaked in show page HTML
    assert.equal(showHtml.includes('alice@example.com'), false);

    const revRes = await request(baseUrl, jarA, `${showPath}/reviews`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            _csrf: csrf,
            'review[rating]': '5',
            'review[body]': 'Fantastic mountain views!',
        }).toString(),
    });
    assert.equal(revRes.status, 302);

    const showWithReview = await request(baseUrl, jarA, showPath);
    const showWithReviewHtml = await showWithReview.text();
    assert.ok(showWithReviewHtml.includes('Fantastic mountain views!'));
    assert.ok(showWithReviewHtml.includes('5 (1)'));
    assert.ok(showWithReviewHtml.includes('/images/campground-default.jpg'));
    assert.ok(showWithReviewHtml.includes('/javascripts/imageFallback.js'));

    // Verify local fallback image assets and fallback script are served with 200 OK
    const [imgDefaultRes, imgLakeRes, imgMeadowRes, imgFallbackJsRes] = await Promise.all([
        fetch(`${baseUrl}/images/campground-default.jpg`),
        fetch(`${baseUrl}/images/campground-lake.jpg`),
        fetch(`${baseUrl}/images/campground-meadow.jpg`),
        fetch(`${baseUrl}/javascripts/imageFallback.js`),
    ]);
    assert.equal(imgDefaultRes.status, 200);
    assert.equal(imgLakeRes.status, 200);
    assert.equal(imgMeadowRes.status, 200);
    assert.equal(imgFallbackJsRes.status, 200);

    const cgDoc = await Campground.findById(campgroundId);
    assert.equal(cgDoc.reviews.length, 1);
    const reviewId = String(cgDoc.reviews[0]);

    // Register user B (bob) and verify authorization blocks
    const jarB = new CookieJar();
    const regBPage = await request(baseUrl, jarB, '/register');
    const csrfB = extractCsrf(await regBPage.text());
    const regBOk = await request(baseUrl, jarB, '/register', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            _csrf: csrfB,
            username: 'bob',
            email: 'bob@example.com',
            password: 'password123',
        }).toString(),
    });
    assert.equal(regBOk.status, 302);

    // Fetch show page as Bob to obtain his post-authentication CSRF token
    const bobShowRes = await request(baseUrl, jarB, showPath);
    assert.equal(bobShowRes.status, 200);
    const csrfBAuth = extractCsrf(await bobShowRes.text());

    const editAsBob = await request(baseUrl, jarB, `${showPath}/edit`);
    assert.equal(editAsBob.status, 302);
    assert.equal(editAsBob.headers.get('location'), showPath);

    const deleteReviewAsBob = await request(
        baseUrl,
        jarB,
        `${showPath}/reviews/${reviewId}?_method=DELETE`,
        {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ _csrf: csrfBAuth }).toString(),
        }
    );
    assert.equal(deleteReviewAsBob.status, 302);
    assert.ok(await Review.findById(reviewId), 'Bob must not be able to delete Alice review');

    const deleteCgAsBob = await request(baseUrl, jarB, `${showPath}?_method=DELETE`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ _csrf: csrfBAuth }).toString(),
    });
    assert.equal(deleteCgAsBob.status, 302);
    assert.ok(await Campground.findById(campgroundId), 'Bob must not delete Alice campground');

    // Missing campground on isAuthor should redirect cleanly without crashing
    const editMissing = await request(
        baseUrl,
        jarA,
        '/campgrounds/000000000000000000000000/edit'
    );
    assert.equal(editMissing.status, 302);

    // Alice deletes her campground -> cascades to delete review
    const deleteCgAsAlice = await request(baseUrl, jarA, `${showPath}?_method=DELETE`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ _csrf: csrf }).toString(),
    });
    assert.equal(deleteCgAsAlice.status, 302);
    assert.equal(await Campground.findById(campgroundId), null);
    assert.equal(await Review.findById(reviewId), null);

    // Logout via POST /logout
    const logoutRes = await request(baseUrl, jarA, '/logout', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ _csrf: csrf }).toString(),
    });
    assert.equal(logoutRes.status, 302);

    // Verify deleted author does not crash show.ejs
    const tempUser = await User.register(
        new User({ username: 'ghost', email: 'ghost@example.com' }),
        'password123'
    );
    const orphanCg = await Campground.create({
        title: 'Orphan Site',
        price: 18,
        location: 'Nowhere, OR',
        description: 'Author will be deleted.',
        geometry: { type: 'Point', coordinates: [-120, 44] },
        author: tempUser._id,
    });
    await User.findByIdAndDelete(tempUser._id);

    const orphanShow = await fetch(`${baseUrl}/campgrounds/${orphanCg._id}`);
    assert.equal(orphanShow.status, 200);
    assert.ok((await orphanShow.text()).includes('Deleted User'));
});

test('Auth rate limiter returns 429 when limit exceeded', async () => {
    const limitedApp = createApp({ dbUrl: TEST_DB_URL, authRateLimitMax: 2 });
    const limitedSrv = limitedApp.listen(0);
    const limitedBase = `http://127.0.0.1:${limitedSrv.address().port}`;

    try {
        const jar = new CookieJar();
        const loginPage = await request(limitedBase, jar, '/login');
        const csrf = extractCsrf(await loginPage.text());

        for (let i = 0; i < 2; i++) {
            const res = await request(limitedBase, jar, '/login', {
                method: 'POST',
                headers: { 'content-type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                    _csrf: csrf,
                    username: 'nobody',
                    password: 'wrongpassword',
                }).toString(),
            });
            assert.equal(res.status, 302);
        }

        const blocked = await request(limitedBase, jar, '/login', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                _csrf: csrf,
                username: 'nobody',
                password: 'wrongpassword',
            }).toString(),
        });
        assert.equal(blocked.status, 429);
    } finally {
        await new Promise((resolve) => limitedSrv.close(resolve));
        await limitedApp.locals.store.close();
    }
});
