# YelpCamp

A full-stack Node.js, Express, MongoDB, and EJS web application for discovering, creating, mapping, and reviewing campgrounds.

## Features

- **Authentication & Authorization**: Local registration/login via Passport.js (`passport-local-mongoose`), ownership enforcement for campgrounds and reviews, and a **My Campgrounds** management view.
- **Interactive Maps**: Cluster map and single-campground location map powered by MapTiler SDK and GeoJSON `2dsphere` coordinates.
- **Image Uploads**: Multi-image upload, thumbnail previews, and selective deletion backed by Cloudinary & Multer (with file size/type limits and automatic cleanup).
- **Search, Filtering & Pagination**: Search campgrounds by title or location, filter by maximum price, and browse paginated results with average rating badges.
- **Security Hardening**:
  - Synchronizer-token CSRF protection (`utils/csrf.js`) and `POST /logout`
  - Helmet CSP without `unsafe-inline` scripts and safe DOM-based map popups
  - MongoDB-backed sessions (`connect-mongo`), `httpOnly`/`sameSite` cookies, and auth rate limiting (`express-rate-limit`)
  - Input validation & HTML sanitization (`joi` + `sanitize-html` + `express-mongo-sanitize`)

## Prerequisites

- Node.js `>= 20`
- MongoDB (local instance or MongoDB Atlas URI)
- Cloudinary account (for image storage)
- MapTiler API key (for geocoding and maps)

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create a `.env` file from `.env.example` and populate your credentials:
   ```bash
   cp .env.example .env
   ```

3. Seed sample campgrounds (optional):
   ```bash
   npm run seed
   ```

4. Start the application:
   ```bash
   # Development (with nodemon)
   npm run dev

   # Production
   npm start
   ```

5. Run automated tests:
   ```bash
   npm test
   ```

## Environment Variables

See `.env.example` for all supported configuration variables:

| Variable | Description | Default (dev) |
| --- | --- | --- |
| `NODE_ENV` | `development`, `test`, or `production` | `development` |
| `PORT` | HTTP port | `3000` |
| `DB_URL` | MongoDB connection string | `mongodb://127.0.0.1:27017/yelp-camp` |
| `SESSION_SECRET` | Express session signing secret | Required in production |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name | — |
| `CLOUDINARY_KEY` | Cloudinary API key | — |
| `CLOUDINARY_SECRET` | Cloudinary API secret | — |
| `MAPTILER_API_KEY` | MapTiler API key | — |

## Health Check

`GET /health` returns HTTP `200` with `{ "status": "ok", "db": "connected" }` when MongoDB is ready (or HTTP `503` otherwise).
