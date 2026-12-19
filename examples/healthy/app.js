'use strict';
// Healthy example: every variable read here is documented in .env.example.
const db = process.env.DATABASE_URL;
const port = Number(process.env.PORT || '3000');
const apiKey = process.env.API_KEY;
const logLevel = process.env.LOG_LEVEL || 'development';
console.log({ db: Boolean(db), port, apiKey: Boolean(apiKey), logLevel });
