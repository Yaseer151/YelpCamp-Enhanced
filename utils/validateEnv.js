const REQUIRED_KEYS = [
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_KEY',
    'CLOUDINARY_SECRET',
    'MAPTILER_API_KEY',
];

const PRODUCTION_REQUIRED_KEYS = [
    'DB_URL',
    'SESSION_SECRET',
];

/**
 * Validates required environment variables on startup.
 * Throws in production when critical configuration is missing; warns in development.
 */
function validateEnv() {
    const isProd = process.env.NODE_ENV === 'production';
    const isTest = process.env.NODE_ENV === 'test';
    const missing = REQUIRED_KEYS.filter((key) => !process.env[key]);

    if (isProd) {
        for (const key of PRODUCTION_REQUIRED_KEYS) {
            if (!process.env[key]) {
                missing.push(key);
            }
        }
    }

    if (missing.length > 0) {
        const message = `Missing environment variables: ${missing.join(', ')}`;
        if (isProd) {
            throw new Error(message);
        }
        if (!isTest) {
            console.warn(`[Warning] ${message}`);
        }
    }
}

module.exports = validateEnv;
