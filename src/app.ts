import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './config/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

const allowedOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export const app = express();

// Security headers & CORS
// Keep default strict CSP everywhere except Better Auth's interactive Scalar reference page.
const defaultHelmet = helmet();
const docsHelmet = helmet({ contentSecurityPolicy: false });
app.use((req, res, next) => {
  if (req.path === '/api/auth/reference') {
    docsHelmet(req, res, next);
    return;
  }
  defaultHelmet(req, res, next);
});
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  }),
);

// Better Auth MUST be mounted BEFORE express.json() so it can read the raw request body.
app.all('/api/auth/*splat', toNodeHandler(auth));

// Body parsers
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Health check
app.get('/health', (_req, res) => {
  res.status(200).json({
    success: true,
    data: {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
    },
  });
});

// NOTE: Mount Swagger UI (/api/docs) and versioned API routes (/api/v1) here as they are added.

// 404 & centralized error handling (must be registered last)
app.use(notFoundHandler);
app.use(errorHandler);
