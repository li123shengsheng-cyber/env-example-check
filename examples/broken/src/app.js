'use strict';
// Broken example: undocumented variables, a hard-coded fallback secret,
// and variables documented in .env.example that are never read here.
const db = process.env.DATABASE_URL;
const stripe = process.env.STRIPE_SECRET_KEY;
const sessionSecret = process.env.SESSION_SECRET || 'fallbackValue123456';
const redisUrl = process.env.REDIS_URL;
const sentryDsn = process.env.SENTRY_DSN;
console.log({ db: Boolean(db), stripe: Boolean(stripe), sessionSecret: Boolean(sessionSecret), redisUrl, sentryDsn });
