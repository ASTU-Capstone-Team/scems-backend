import { app } from './app.js';
import { prisma } from './config/db.js';
import { env } from './config/env.js';
import { portalBrowserPool } from './integrations/portalVerification/browserPool.js';
import { cleanupExpiredPendingStudents } from './jobs/cleanupPendingStudents.service.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;
const port = env.PORT;

const server = app.listen(port, () => {
  console.info(`SCEMS API listening on http://localhost:${port} (${env.NODE_ENV})`);
});

// Periodically remove pending student accounts that passed their 72h verification deadline.
const cleanupIntervalMs = env.CLEANUP_INTERVAL_MINUTES * 60 * 1000;
const cleanupTimer = setInterval(() => {
  void cleanupExpiredPendingStudents()
    .then((result) => {
      if (result.purgedCount > 0) {
        console.info(`Purged ${result.purgedCount} expired pending student account(s).`);
      }
    })
    .catch((err: unknown) => {
      console.error('Scheduled pending student cleanup failed:', err);
    });
}, cleanupIntervalMs);
cleanupTimer.unref();

let isShuttingDown = false;

function shutdown(signal: string, exitCode = 0): void {
  if (isShuttingDown) return;
  isShuttingDown = true;
  clearInterval(cleanupTimer);

  console.info(`Received ${signal}. Starting graceful shutdown...`);

  const forceExitTimer = setTimeout(() => {
    console.error('Graceful shutdown timed out. Forcing exit.');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExitTimer.unref();

  server.close((closeErr) => {
    clearTimeout(forceExitTimer);

    if (closeErr) {
      console.error('Error while closing HTTP server:', closeErr);
      process.exit(1);
    }

    void Promise.allSettled([portalBrowserPool.close(), prisma.$disconnect()])
      .then(() => {
        console.info('HTTP server, browser pool, and database connection closed cleanly.');
        process.exit(exitCode);
      })
      .catch((err: unknown) => {
        console.error('Error during shutdown cleanup:', err);
        process.exit(1);
      });
  });
}

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use.`);
  } else {
    console.error('Server error:', err);
  }
  process.exit(1);
});

process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
  shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
  shutdown('uncaughtException', 1);
});
