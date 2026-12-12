if (process.env.NODE_ENV !== 'production') {
    require('dotenv').config();
}

const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
const ejsMate = require('ejs-mate');
const session = require('express-session');
const { MongoStore } = require('connect-mongo');
const flash = require('connect-flash');
const methodOverride = require('method-override');
const passport = require('passport');
const LocalStrategy = require('passport-local');
const helmet = require('helmet');
const mongoSanitize = require('express-mongo-sanitize');

const validateEnv = require('./utils/validateEnv');
const ExpressError = require('./utils/ExpressError');
const { csrfProtection } = require('./utils/csrf');
const { cloudinary } = require('./cloudinary');
const User = require('./models/user');
const createUserRouter = require('./routes/users');
const campgroundsRoutes = require('./routes/campgrounds');
const reviewsRoutes = require('./routes/reviews');

/**
 * Creates and configures the Express application without binding a port.
 */
function createApp(options = {}) {
    const isProd = process.env.NODE_ENV === 'production';
    const dbUrl =
        options.dbUrl ||
        process.env.DB_URL ||
        'mongodb://127.0.0.1:27017/yelp-camp';
    const sessionSecret =
        options.sessionSecret ||
        process.env.SESSION_SECRET ||
        'dev-only-session-secret-change-in-prod';

    if (isProd && !process.env.SESSION_SECRET && !options.sessionSecret) {
        throw new Error('SESSION_SECRET must be set in production');
    }

    const app = express();

    if (isProd) {
        app.set('trust proxy', 1);
    }

    app.engine('ejs', ejsMate);
    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, 'views'));

    app.use(express.urlencoded({ extended: true }));
    app.use(methodOverride('_method'));

    app.get('/health', (req, res) => {
        const dbConnected = mongoose.connection.readyState === 1;
        res.status(dbConnected ? 200 : 503).json({
            status: dbConnected ? 'ok' : 'degraded',
            db: dbConnected ? 'connected' : 'disconnected',
        });
    });

    app.use(express.static(path.join(__dirname, 'public')));
    app.use(
        '/vendor/bootstrap',
        express.static(path.join(__dirname, 'node_modules/bootstrap/dist'))
    );
    app.use(
        mongoSanitize({
            replaceWith: '_',
        })
    );

    const store = MongoStore.create({
        mongoUrl: dbUrl,
        touchAfter: 24 * 60 * 60,
        crypto: {
            secret: sessionSecret,
        },
    });

    store.on('error', (err) => {
        console.error('Session store error:', err);
    });

    const sessionConfig = {
        store,
        name: 'yelpcamp.sid',
        secret: sessionSecret,
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            sameSite: 'lax',
            secure: isProd,
            maxAge: 1000 * 60 * 60 * 24 * 7,
        },
    };

    app.use(session(sessionConfig));
    app.use(flash());
    app.use(helmet());

    const scriptSrcUrls = [
        'https://stackpath.bootstrapcdn.com/',
        'https://kit.fontawesome.com/',
        'https://cdnjs.cloudflare.com/',
        'https://cdn.jsdelivr.net',
        'https://cdn.maptiler.com/',
    ];
    const styleSrcUrls = [
        'https://kit-free.fontawesome.com/',
        'https://stackpath.bootstrapcdn.com/',
        'https://fonts.googleapis.com/',
        'https://use.fontawesome.com/',
        'https://cdn.jsdelivr.net',
        'https://cdn.maptiler.com/',
    ];
    const connectSrcUrls = [
        'https://api.maptiler.com/',
        'https://cdn.maptiler.com/',
        'https://cdn.jsdelivr.net/',
    ];
    const fontSrcUrls = ['https://fonts.gstatic.com/'];
    const imgSrcUrls = [
        "'self'",
        'blob:',
        'data:',
        'https://images.unsplash.com/',
        'https://api.maptiler.com/',
    ];
    if (process.env.CLOUDINARY_CLOUD_NAME) {
        imgSrcUrls.push(`https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`);
    }

    app.use(
        helmet.contentSecurityPolicy({
            directives: {
                defaultSrc: [],
                connectSrc: ["'self'", ...connectSrcUrls],
                scriptSrc: ["'self'", ...scriptSrcUrls],
                styleSrc: ["'self'", "'unsafe-inline'", ...styleSrcUrls],
                workerSrc: ["'self'", 'blob:'],
                objectSrc: [],
                imgSrc: imgSrcUrls,
                fontSrc: ["'self'", ...fontSrcUrls],
            },
        })
    );

    app.use(passport.initialize());
    app.use(passport.session());
    passport.use(new LocalStrategy(User.authenticate()));
    passport.serializeUser(User.serializeUser());
    passport.deserializeUser(User.deserializeUser());

    app.use((req, res, next) => {
        res.locals.currentUser = req.user || null;
        res.locals.success = req.flash('success');
        res.locals.error = req.flash('error');
        res.locals.defaultCampgroundImage = '/images/campground-default.jpg';
        res.locals.safeJson = (data) =>
            JSON.stringify(data)
                .replace(/</g, '\\u003c')
                .replace(/>/g, '\\u003e')
                .replace(/&/g, '\\u0026');
        next();
    });

    app.use(csrfProtection);

    app.use('/', createUserRouter({ authRateLimitMax: options.authRateLimitMax }));
    app.use('/campgrounds', campgroundsRoutes);
    app.use('/campgrounds/:id/reviews', reviewsRoutes);

    app.get('/', (req, res) => {
        res.render('home');
    });

    app.all(/(.*)/, (req, res, next) => {
        next(new ExpressError('Page not found', 404));
    });

    app.use((err, req, res, next) => {
        if (req.files && req.files.length > 0 && process.env.NODE_ENV !== 'test') {
            Promise.allSettled(
                req.files.map((f) => cloudinary.uploader.destroy(f.filename))
            ).catch(() => {});
        }
        if (err.name === 'CastError') {
            err = new ExpressError('Resource not found', 404);
        } else if (err.name === 'ValidationError') {
            err = new ExpressError(err.message, 400);
        }
        const { statusCode = 500 } = err;
        if (!err.message) err.message = 'Oh no, something went wrong!';
        res.locals.currentUser = res.locals.currentUser ?? req.user ?? null;
        res.locals.success = res.locals.success ?? [];
        res.locals.error = res.locals.error ?? [];
        res.locals.csrfToken = res.locals.csrfToken ?? '';
        res.locals.defaultCampgroundImage = '/images/campground-default.jpg';
        res.status(statusCode).render('error', { err });
    });

    app.locals.store = store;
    return app;
}

async function startServer() {
    validateEnv();
    const dbUrl = process.env.DB_URL || 'mongodb://127.0.0.1:27017/yelp-camp';
    const port = Number(process.env.PORT) || 3000;

    await mongoose.connect(dbUrl);
    console.log('Database Connected');

    const app = createApp({ dbUrl });
    const server = app.listen(port, () => {
        console.log(`Serving on port ${port}`);
    });

    const shutdown = async () => {
        server.close(async () => {
            await mongoose.connection.close();
            process.exit(0);
        });
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}

if (require.main === module) {
    startServer().catch((err) => {
        console.error('Failed to start server:', err);
        process.exit(1);
    });
}

module.exports = { createApp };
