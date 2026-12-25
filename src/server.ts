import 'dotenv/config';
import { app } from './app.js';
import { prisma } from './config/db.js';

const DEFAULT_PORT = 5000;
const SHUTDOWN_TIMEOUT_MS = 10_000;

function resolvePort(rawPort: string | undefined): number {
  if (!rawPort) return DEFAULT_PORT;

  const parsed = Number(rawPort);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
    throw new Error(`Invalid PORT value: "${rawPort}". Expected an integer between 1 and 65535.`);
  }

  return parsed;
}

const port = resolvePort(process.env.PORT);

const server = app.listen(port, () => {
  console.info(`SCEMS API listening on http://localhost:${port}`);
});

let isShuttingDown = false;

function shutdown(signal: string, exitCode = 0): void {
  if (isShuttingDown) return;
  isShuttingDown = true;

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

    void prisma
      .$disconnect()
      .then(() => {
        console.info('HTTP server and database connection closed cleanly.');
        process.exit(exitCode);
      })
      .catch((dbErr: unknown) => {
        console.error('Error while disconnecting Prisma:', dbErr);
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
