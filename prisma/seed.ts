import 'dotenv/config';
import { AcademicStatus, ClearanceType, PrismaClient, Role, StudentCategory } from '@prisma/client';
import { hashPassword } from 'better-auth/crypto';

const prisma = new PrismaClient();

const DEFAULT_STAFF_PASSWORD = process.env.SEED_STAFF_PASSWORD ?? 'ChangeMe@ASTU2026!';

const ORG_DATA = [
  {
    code: 'SOEEC',
    name: 'School of Electrical Engineering and Computing',
    departments: [
      { code: 'CSE', name: 'Computer Science and Engineering' },
      { code: 'SE', name: 'Software Engineering' },
      { code: 'ECE', name: 'Electronics and Communication Engineering' },
      { code: 'EPCE', name: 'Electrical Power and Control Engineering' },
    ],
  },
  {
    code: 'SOMCME',
    name: 'School of Mechanical, Chemical and Materials Engineering',
    departments: [
      { code: 'ME', name: 'Mechanical Engineering' },
      { code: 'CHE', name: 'Chemical Engineering' },
      { code: 'MSE', name: 'Materials Science and Engineering' },
    ],
  },
  {
    code: 'SOCEA',
    name: 'School of Civil Engineering and Architecture',
    departments: [
      { code: 'CE', name: 'Civil Engineering' },
      { code: 'ARCH', name: 'Architecture' },
    ],
  },
  {
    code: 'SOANS',
    name: 'School of Applied Natural Sciences',
    departments: [
      { code: 'AP', name: 'Applied Physics' },
      { code: 'AC', name: 'Applied Chemistry' },
      { code: 'AM', name: 'Applied Mathematics' },
    ],
  },
] as const;

const SERVICE_UNIT_DATA = [
  {
    code: 'LIBRARY',
    name: 'Library (ASTULS)',
    description: 'Adama Science and Technology University Library System Directorate',
    isDormitory: false,
    displayOrder: 1,
    reasons: [
      'Unreturned library book(s)',
      'Outstanding overdue fine',
      'Damaged or lost library material',
    ],
  },
  {
    code: 'CAFETERIA',
    name: 'Cafeteria',
    description: 'Student cafeteria service and meal card clearance',
    isDormitory: false,
    displayOrder: 2,
    reasons: ['Unreturned cafeteria utensil or meal card', 'Outstanding cafeteria balance'],
  },
  {
    code: 'CLINIC',
    name: 'University Clinic',
    description: 'ASTU Student Health Services and clinic clearance',
    isDormitory: false,
    displayOrder: 3,
    reasons: ['Pending medical equipment return', 'Unsettled clinic obligation'],
  },
  {
    code: 'DORMITORY',
    name: 'Dormitory',
    description: 'Dormitory Officer verification of offline proctor inspection paper and assets',
    isDormitory: true,
    displayOrder: 4,
    reasons: [
      'Signed proctor inspection paper not submitted',
      'Missing or damaged dormitory key (physical replacement required)',
      'Damaged room asset (bed/chair/table/locker — physical replacement required)',
    ],
  },
] as const;

async function connectWithRetry(maxAttempts = 3): Promise<void> {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return;
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      const delayMs = attempt * 2000;
      console.warn(
        `Database connection attempt ${attempt}/${maxAttempts} failed (Neon waking up?). Retrying in ${delayMs / 1000}s...`,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

async function seedSchoolsAndDepartments() {
  await prisma.school.createMany({
    data: ORG_DATA.map((s) => ({ code: s.code, name: s.name, isActive: true })),
    skipDuplicates: true,
  });

  const schools = await prisma.school.findMany({
    where: { code: { in: ORG_DATA.map((s) => s.code) } },
    select: { id: true, code: true },
  });
  const schoolMap = new Map(schools.map((s) => [s.code, s.id]));

  const deptRows = ORG_DATA.flatMap((s) => {
    const schoolId = schoolMap.get(s.code)!;
    return s.departments.map((d) => ({
      schoolId,
      code: d.code,
      name: d.name,
      isActive: true,
    }));
  });

  await prisma.department.createMany({
    data: deptRows,
    skipDuplicates: true,
  });

  const departments = await prisma.department.findMany({
    where: { schoolId: { in: schools.map((s) => s.id) } },
    select: { id: true, code: true },
  });
  const deptMap = new Map(departments.map((d) => [d.code, d.id]));

  return { schoolMap, deptMap };
}

async function seedServiceUnitsAndReasons() {
  await prisma.serviceUnit.createMany({
    data: SERVICE_UNIT_DATA.map((u) => ({
      code: u.code,
      name: u.name,
      description: u.description,
      isDormitory: u.isDormitory,
      displayOrder: u.displayOrder,
      isActive: true,
    })),
    skipDuplicates: true,
  });

  const units = await prisma.serviceUnit.findMany({
    where: { code: { in: SERVICE_UNIT_DATA.map((u) => u.code) } },
    select: { id: true, code: true },
  });
  const unitMap = new Map(units.map((u) => [u.code, u.id]));

  const existingReasons = await prisma.predefinedRejectionReason.findMany({
    where: {
      OR: [{ serviceUnitId: null }, { serviceUnitId: { in: units.map((u) => u.id) } }],
    },
    select: { serviceUnitId: true, label: true },
  });
  const existingKeys = new Set(
    existingReasons.map((r) => `${r.serviceUnitId ?? 'GLOBAL'}::${r.label}`),
  );

  const missingReasons: Array<{
    serviceUnitId: string | null;
    label: string;
    requiresNote: boolean;
    sortOrder: number;
    isActive: boolean;
  }> = [];

  for (const u of SERVICE_UNIT_DATA) {
    const serviceUnitId = unitMap.get(u.code)!;
    for (const [idx, label] of u.reasons.entries()) {
      if (!existingKeys.has(`${serviceUnitId}::${label}`)) {
        missingReasons.push({
          serviceUnitId,
          label,
          requiresNote: false,
          sortOrder: idx + 1,
          isActive: true,
        });
      }
    }
  }

  // Global fallback reason ("Other" requires custom explanation per BR-09)
  if (!existingKeys.has('GLOBAL::Other')) {
    missingReasons.push({
      serviceUnitId: null,
      label: 'Other',
      requiresNote: true,
      sortOrder: 99,
      isActive: true,
    });
  }

  if (missingReasons.length > 0) {
    await prisma.predefinedRejectionReason.createMany({ data: missingReasons });
  }

  return unitMap;
}

async function seedRoutingRules(unitMap: Map<string, string>) {
  const categories = Object.values(StudentCategory);
  const clearanceTypes = Object.values(ClearanceType);
  const residencies = [true, false];

  const rows: Array<{
    studentCategory: StudentCategory;
    isDormResident: boolean;
    clearanceType: ClearanceType;
    serviceUnitId: string;
    isRequired: boolean;
  }> = [];

  for (const studentCategory of categories) {
    for (const isDormResident of residencies) {
      for (const clearanceType of clearanceTypes) {
        // BR-06 defaults:
        // - Library & Clinic: always required
        // - Cafeteria: REGULAR only
        // - Dormitory: required iff isDormResident === true
        const requiredByCode: Record<string, boolean> = {
          LIBRARY: true,
          CLINIC: true,
          CAFETERIA: studentCategory === StudentCategory.REGULAR,
          DORMITORY: isDormResident,
        };

        for (const [code, isRequired] of Object.entries(requiredByCode)) {
          const serviceUnitId = unitMap.get(code);
          if (!serviceUnitId) continue;

          rows.push({
            studentCategory,
            isDormResident,
            clearanceType,
            serviceUnitId,
            isRequired,
          });
        }
      }
    }
  }

  await prisma.routingRule.createMany({
    data: rows,
    skipDuplicates: true,
  });
}

async function seedStaffUsers(unitMap: Map<string, string>) {
  const staffDefinitions = [
    {
      email: (process.env.SEED_ADMIN_EMAIL ?? 'admin@astu-scems.local').trim().toLowerCase(),
      name: 'System Administrator',
      role: Role.ADMIN,
      serviceUnitId: null,
    },
    {
      email: 'library.officer@astu-scems.local',
      name: 'Library Clearance Officer',
      role: Role.SERVICE_OFFICER,
      serviceUnitId: unitMap.get('LIBRARY')!,
    },
    {
      email: 'cafeteria.officer@astu-scems.local',
      name: 'Cafeteria Clearance Officer',
      role: Role.SERVICE_OFFICER,
      serviceUnitId: unitMap.get('CAFETERIA')!,
    },
    {
      email: 'clinic.officer@astu-scems.local',
      name: 'Clinic Clearance Officer',
      role: Role.SERVICE_OFFICER,
      serviceUnitId: unitMap.get('CLINIC')!,
    },
    {
      email: 'dormitory.officer@astu-scems.local',
      name: 'Dormitory Clearance Officer',
      role: Role.DORMITORY_OFFICER,
      serviceUnitId: unitMap.get('DORMITORY')!,
    },
  ];

  const existingUsers = await prisma.user.findMany({
    where: { email: { in: staffDefinitions.map((u) => u.email) } },
    select: { id: true, email: true, role: true, serviceUnitId: true, isActive: true },
  });
  const userByEmail = new Map(existingUsers.map((u) => [u.email, u]));

  const missingUsers = staffDefinitions.filter((u) => !userByEmail.has(u.email));
  if (missingUsers.length > 0) {
    await prisma.user.createMany({
      data: missingUsers.map((u) => ({
        email: u.email,
        name: u.name,
        emailVerified: true,
        role: u.role,
        serviceUnitId: u.serviceUnitId,
        isActive: true,
        verificationStatus: 'VERIFIED',
        verifiedAt: new Date(),
      })),
      skipDuplicates: true,
    });
  }

  // Ensure any pre-existing seeded users keep their expected role/unit assignment
  for (const def of staffDefinitions) {
    const existing = userByEmail.get(def.email);
    if (
      existing &&
      (existing.role !== def.role ||
        existing.serviceUnitId !== def.serviceUnitId ||
        !existing.isActive)
    ) {
      await prisma.user.update({
        where: { id: existing.id },
        data: {
          role: def.role,
          serviceUnitId: def.serviceUnitId,
          isActive: true,
          verificationStatus: 'VERIFIED',
          verificationDeadlineAt: null,
        },
      });
    }
  }

  const allSeededUsers = await prisma.user.findMany({
    where: { email: { in: staffDefinitions.map((u) => u.email) } },
    select: { id: true },
  });
  const userIds = allSeededUsers.map((u) => u.id);

  const existingAccounts = await prisma.account.findMany({
    where: { providerId: 'credential', userId: { in: userIds } },
    select: { userId: true },
  });
  const usersWithAccount = new Set(existingAccounts.map((a) => a.userId));
  const missingAccountUserIds = userIds.filter((id) => !usersWithAccount.has(id));

  if (missingAccountUserIds.length > 0) {
    const passwordHash = await hashPassword(DEFAULT_STAFF_PASSWORD);
    await prisma.account.createMany({
      data: missingAccountUserIds.map((userId) => ({
        providerId: 'credential',
        accountId: userId,
        userId,
        password: passwordHash,
      })),
      skipDuplicates: true,
    });
  }
}

async function seedSampleStudents(schoolMap: Map<string, string>, deptMap: Map<string, string>) {
  const soeec = schoolMap.get('SOEEC')!;
  const somcme = schoolMap.get('SOMCME')!;
  const se = deptMap.get('SE')!;
  const me = deptMap.get('ME')!;
  const now = new Date();

  await prisma.student.createMany({
    data: [
      {
        studentId: 'UGR/10001/14',
        fullName: 'Abebe Kebede',
        category: StudentCategory.REGULAR,
        yearLevel: 5,
        schoolId: soeec,
        deptId: se,
        hasJoinedDepartment: true,
        isDormResident: true,
        academicStatus: AcademicStatus.GRADUATING,
        verificationSource: 'SEED',
        importedAt: now,
      },
      {
        studentId: 'UGR/10002/14',
        fullName: 'Sara Mohammed',
        category: StudentCategory.REGULAR,
        yearLevel: 4,
        schoolId: somcme,
        deptId: me,
        hasJoinedDepartment: true,
        isDormResident: false,
        academicStatus: AcademicStatus.ACTIVE,
        verificationSource: 'SEED',
        importedAt: now,
      },
      {
        studentId: 'UGR/10003/17',
        fullName: 'Dawit Tesfaye',
        category: StudentCategory.REGULAR,
        yearLevel: 1,
        schoolId: soeec,
        deptId: null,
        hasJoinedDepartment: false,
        isDormResident: true,
        academicStatus: AcademicStatus.ACTIVE,
        verificationSource: 'SEED',
        importedAt: now,
      },
      {
        studentId: 'EXT/20001/15',
        fullName: 'Hanna Bekele',
        category: StudentCategory.EXTENSION,
        yearLevel: 4,
        schoolId: soeec,
        deptId: se,
        hasJoinedDepartment: true,
        isDormResident: false,
        academicStatus: AcademicStatus.ACTIVE,
        verificationSource: 'SEED',
        importedAt: now,
      },
      {
        studentId: 'PGR/30001/16',
        fullName: 'Yonas Alemayehu',
        category: StudentCategory.POSTGRADUATE,
        yearLevel: 2,
        schoolId: somcme,
        deptId: me,
        hasJoinedDepartment: true,
        isDormResident: true,
        academicStatus: AcademicStatus.GRADUATING,
        verificationSource: 'SEED',
        importedAt: now,
      },
      {
        studentId: 'UGR/10004/16',
        fullName: 'Mekdes Tadesse',
        category: StudentCategory.REGULAR,
        yearLevel: 3,
        schoolId: soeec,
        deptId: se,
        hasJoinedDepartment: true,
        isDormResident: true,
        academicStatus: AcademicStatus.DISMISSED,
        verificationSource: 'SEED',
        importedAt: now,
      },
    ],
    skipDuplicates: true,
  });
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  console.info('Seeding ASTU SCEMS baseline data...');

  await connectWithRetry();

  const { schoolMap, deptMap } = await seedSchoolsAndDepartments();
  const unitMap = await seedServiceUnitsAndReasons();
  await seedRoutingRules(unitMap);
  await seedStaffUsers(unitMap);

  if (process.env.NODE_ENV !== 'production') {
    await seedSampleStudents(schoolMap, deptMap);
  }

  console.info(`Seed completed successfully in ${((Date.now() - startedAt) / 1000).toFixed(2)}s.`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
