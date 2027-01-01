import type { Prisma } from '@prisma/client';

/** Row lock held until commit; hold writes and step approvals for one student take turns. */
export async function lockStudent(tx: Prisma.TransactionClient, studentId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM students WHERE id = ${studentId} FOR UPDATE`;
}
