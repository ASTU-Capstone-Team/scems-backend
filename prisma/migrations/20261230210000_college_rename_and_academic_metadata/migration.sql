-- =============================================================================
-- Task 0: Rename School -> College & add ASTU academic metadata columns
-- Uses safe in-place PostgreSQL RENAME operations to preserve existing rows.
-- =============================================================================

-- 1. Create RegistrationStatus enum
CREATE TYPE "RegistrationStatus" AS ENUM (
  'ON_CAMPUS',
  'OFF_CAMPUS',
  'GRADUATED',
  'GRADUATING',
  'WITHDRAWN',
  'DISMISSED',
  'UNKNOWN'
);

-- 2. Rename enum values from SCHOOL -> COLLEGE
ALTER TYPE "Role" RENAME VALUE 'SCHOOL_DEAN' TO 'COLLEGE_DEAN';
ALTER TYPE "RequestStatus" RENAME VALUE 'IN_SCHOOL_ENTITY_CLEARANCE' TO 'IN_COLLEGE_ENTITY_CLEARANCE';
ALTER TYPE "RequestStatus" RENAME VALUE 'PENDING_SCHOOL_DEAN' TO 'PENDING_COLLEGE_DEAN';
ALTER TYPE "StageType" RENAME VALUE 'SCHOOL_ENTITY' TO 'COLLEGE_ENTITY';
ALTER TYPE "StageType" RENAME VALUE 'SCHOOL_DEAN' TO 'COLLEGE_DEAN';
ALTER TYPE "EntityOwnerType" RENAME VALUE 'SCHOOL' TO 'COLLEGE';

-- 3. Rename table schools -> colleges and its constraints/indexes
ALTER TABLE "schools" RENAME TO "colleges";
ALTER TABLE "colleges" RENAME CONSTRAINT "schools_pkey" TO "colleges_pkey";
ALTER INDEX "schools_code_key" RENAME TO "colleges_code_key";
ALTER INDEX "schools_name_key" RENAME TO "colleges_name_key";

-- 4. Drop dependent custom CHECK / partial unique indexes before column renames
ALTER TABLE "clearance_entities" DROP CONSTRAINT "clearance_entities_owner_check";
DROP INDEX "clearance_entities_school_name_unique";
DROP INDEX "clearance_steps_singleton_stage_unique";

-- 5. Rename school_id -> college_id and school_snapshot -> college_snapshot
ALTER TABLE "users" RENAME COLUMN "school_id" TO "college_id";
ALTER TABLE "invitations" RENAME COLUMN "school_id" TO "college_id";
ALTER TABLE "departments" RENAME COLUMN "school_id" TO "college_id";
ALTER TABLE "students" RENAME COLUMN "school_id" TO "college_id";
ALTER TABLE "clearance_entities" RENAME COLUMN "school_id" TO "college_id";
ALTER TABLE "clearance_steps" RENAME COLUMN "school_id" TO "college_id";
ALTER TABLE "certificates" RENAME COLUMN "school_snapshot" TO "college_snapshot";

-- 6. Rename standard indexes to match Prisma schema naming
ALTER INDEX "users_school_id_idx" RENAME TO "users_college_id_idx";
ALTER INDEX "departments_school_id_idx" RENAME TO "departments_college_id_idx";
ALTER INDEX "departments_school_id_code_key" RENAME TO "departments_college_id_code_key";
ALTER INDEX "students_school_id_idx" RENAME TO "students_college_id_idx";
ALTER INDEX "clearance_entities_owner_type_school_id_is_active_idx" RENAME TO "clearance_entities_owner_type_college_id_is_active_idx";
ALTER INDEX "clearance_steps_school_id_status_idx" RENAME TO "clearance_steps_college_id_status_idx";

-- 7. Rename foreign key constraints
ALTER TABLE "users" RENAME CONSTRAINT "users_school_id_fkey" TO "users_college_id_fkey";
ALTER TABLE "invitations" RENAME CONSTRAINT "invitations_school_id_fkey" TO "invitations_college_id_fkey";
ALTER TABLE "departments" RENAME CONSTRAINT "departments_school_id_fkey" TO "departments_college_id_fkey";
ALTER TABLE "students" RENAME CONSTRAINT "students_school_id_fkey" TO "students_college_id_fkey";
ALTER TABLE "clearance_entities" RENAME CONSTRAINT "clearance_entities_school_id_fkey" TO "clearance_entities_college_id_fkey";
ALTER TABLE "clearance_steps" RENAME CONSTRAINT "clearance_steps_school_id_fkey" TO "clearance_steps_college_id_fkey";

-- 8. Recreate custom CHECK & partial unique indexes using COLLEGE / college_id
ALTER TABLE "clearance_entities"
ADD CONSTRAINT "clearance_entities_owner_check"
CHECK (
  ("owner_type" = 'DEPARTMENT' AND "dept_id" IS NOT NULL AND "college_id" IS NULL) OR
  ("owner_type" = 'COLLEGE' AND "college_id" IS NOT NULL AND "dept_id" IS NULL)
);

CREATE UNIQUE INDEX "clearance_entities_college_name_unique"
ON "clearance_entities" ("college_id", LOWER("name"))
WHERE "is_active" = true AND "owner_type" = 'COLLEGE';

CREATE UNIQUE INDEX "clearance_steps_singleton_stage_unique"
ON "clearance_steps" ("request_id", "stage_type")
WHERE "stage_type" IN ('DEPT_HEAD', 'COLLEGE_DEAN', 'REGISTRAR');

-- 9. Add academic structure duration & alias columns (Admin-manageable)
ALTER TABLE "colleges"
  ADD COLUMN "program_duration_years" INTEGER NOT NULL DEFAULT 4,
  ADD COLUMN "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "is_division" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "departments"
  ADD COLUMN "program_duration_years" INTEGER,
  ADD COLUMN "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- 10. Add student admission year, registration status & profile confirmation fields
ALTER TABLE "students"
  ADD COLUMN "admission_year_start" INTEGER,
  ADD COLUMN "registration_status" "RegistrationStatus",
  ADD COLUMN "profile_confirmed_at" TIMESTAMP(3),
  ADD COLUMN "profile_override_flag" BOOLEAN NOT NULL DEFAULT false;
