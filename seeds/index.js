if (process.env.NODE_ENV !== 'production') {
    require('dotenv').config();
}

const mongoose = require('mongoose');
const cities = require('./cities');
const { descriptors, places } = require('./seedHelpers');
const Campground = require('../models/campground');
const Review = require('../models/review');
const User = require('../models/user');

const dbUrl = process.env.DB_URL || 'mongodb://127.0.0.1:27017/yelp-camp';

const sample = (array) => array[Math.floor(Math.random() * array.length)];

async function ensureSeedUser() {
    let user = await User.findOne({ username: 'yelpcamp_seed' });
    if (!user) {
        user = new User({
            username: 'yelpcamp_seed',
            email: 'seed@yelpcamp.local',
        });
        user = await User.register(user, 'SeedPassword123!');
    }
    return user;
}

const SEED_IMAGE_SETS = [
    [
        {
            url: '/images/campground-default.jpg',
            filename: 'local/campground-default',
        },
        {
            url: '/images/campground-lake.jpg',
            filename: 'local/campground-lake',
        },
    ],
    [
        {
            url: '/images/campground-lake.jpg',
            filename: 'local/campground-lake',
        },
        {
            url: '/images/campground-meadow.jpg',
            filename: 'local/campground-meadow',
        },
    ],
    [
        {
            url: '/images/campground-meadow.jpg',
            filename: 'local/campground-meadow',
        },
        {
            url: '/images/campground-default.jpg',
            filename: 'local/campground-default',
        },
    ],
];

async function seedDB() {
    await mongoose.connect(dbUrl);
    console.log('Database Connected');

    const seedUser = await ensureSeedUser();
    await Review.deleteMany({});
    await Campground.deleteMany({});

    const campgrounds = [];
    for (let i = 0; i < 300; i++) {
        const random1000 = Math.floor(Math.random() * 1000);
        campgrounds.push({
            geometry: {
                type: 'Point',
                coordinates: [
                    cities[random1000].longitude,
                    cities[random1000].latitude,
                ],
            },
            author: seedUser._id,
            location: `${cities[random1000].city}, ${cities[random1000].state}`,
            title: `${sample(descriptors)} ${sample(places)}`,
            description:
                'Scenic campground surrounded by trails, pine forests, and clear night skies.',
            price: Math.floor(Math.random() * 20) + 10,
            images: SEED_IMAGE_SETS[i % SEED_IMAGE_SETS.length],
        });
    }

    await Campground.insertMany(campgrounds);
    console.log(`Seeded ${campgrounds.length} campgrounds owned by ${seedUser.username}`);
}

seedDB()
    .catch((err) => {
        console.error('Seed error:', err);
        process.exitCode = 1;
    })
    .finally(async () => {
        await mongoose.connection.close();
    });
