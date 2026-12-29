import { readFileSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import yaml from 'yaml';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './config/auth.js';
import { corsOptions } from './config/cors.js';
import { prisma } from './config/db.js';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiRouter } from './routes.js';

function loadOpenApiSpec(): Record<string, unknown> {
  const openApiPath = path.resolve(process.cwd(), 'docs/openapi.yaml');
  const rawYaml = readFileSync(openApiPath, 'utf8');
  return yaml.parse(rawYaml) as Record<string, unknown>;
}

export const app = express();

// Trust reverse proxy in production so secure cookies and client IPs work accurately.
if (env.isProduction) {
  app.set('trust proxy', 1);
}

// Security headers & CORS
// Keep default strict CSP everywhere except interactive API docs pages.
const defaultHelmet = helmet();
const docsHelmet = helmet({ contentSecurityPolicy: false });
app.use((req, res, next) => {
  if (
    env.ENABLE_API_DOCS &&
    (req.path === '/api/auth/reference' || req.path.startsWith('/api/docs'))
  ) {
    docsHelmet(req, res, next);
    return;
  }
  defaultHelmet(req, res, next);
});
app.use(cors(corsOptions));

// Better Auth MUST be mounted BEFORE express.json() so it can read the raw request body.
app.all('/api/auth/*splat', toNodeHandler(auth));

// Body parsers
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Liveness probe (fast, no DB round-trip)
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

// Readiness probe (verifies database connectivity without exposing error details)
app.get('/ready', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({
      success: true,
      data: {
        status: 'ready',
        database: 'ok',
        timestamp: new Date().toISOString(),
      },
    });
  } catch {
    res.status(503).json({
      success: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not ready',
      },
    });
  }
});

// Interactive Swagger UI for the OpenAPI 3.0 contract
if (env.ENABLE_API_DOCS) {
  const openApiDocument = loadOpenApiSpec();
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));
}

// Versioned REST API
app.use('/api/v1', apiRouter);

// 404 & centralized error handling (must be registered last)
app.use(notFoundHandler);
app.use(errorHandler);
