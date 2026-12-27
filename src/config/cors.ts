import type { CorsOptions } from 'cors';
import { env } from './env.js';

const allowedOriginSet = new Set(env.CORS_ORIGINS);

export const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    // Allow non-browser clients (health checks, server-to-server, curl) with no Origin header.
    if (!origin) {
      callback(null, true);
      return;
    }

    if (allowedOriginSet.has(origin)) {
      callback(null, true);
      return;
    }

    callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};
