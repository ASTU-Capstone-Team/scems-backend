import 'dotenv/config';
import { prisma } from '../config/db.js';
import { cleanupExpiredPendingStudents } from './cleanupPendingStudents.service.js';

async function main(): Promise<void> {
  const result = await cleanupExpiredPendingStudents();
  if (result.skippedDueToLock) {
    console.info('Pending student cleanup skipped: another instance holds the advisory lock.');
    return;
  }
  console.info(
    `Pending student cleanup completed: purged ${result.purgedCount} expired account(s).`,
  );
}

main()
  .catch((err) => {
    console.error('Pending student cleanup failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
