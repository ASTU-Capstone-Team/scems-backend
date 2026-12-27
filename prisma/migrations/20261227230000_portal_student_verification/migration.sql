-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING_VERIFICATION', 'VERIFYING', 'VERIFIED', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "VerificationAttemptStatus" AS ENUM ('QUEUED', 'IN_PROGRESS', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "StudentVerificationSource" AS ENUM ('SEED', 'CSV_IMPORT', 'PORTAL_SCRAPER', 'MANUAL_ADMIN');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "last_verification_attempt_at" TIMESTAMP(3),
ADD COLUMN     "last_verification_error" TEXT,
ADD COLUMN     "last_verification_error_code" TEXT,
ADD COLUMN     "verification_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "verification_deadline_at" TIMESTAMP(3),
ADD COLUMN     "verification_status" "VerificationStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
ADD COLUMN     "verified_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "students" ADD COLUMN     "photo_url" TEXT,
ADD COLUMN     "portal_batch_raw" TEXT,
ADD COLUMN     "portal_department_raw" TEXT,
ADD COLUMN     "portal_father_name" TEXT,
ADD COLUMN     "portal_first_name" TEXT,
ADD COLUMN     "portal_grand_name" TEXT,
ADD COLUMN     "portal_status_raw" TEXT,
ADD COLUMN     "portal_verified_at" TIMESTAMP(3),
ADD COLUMN     "verification_source" "StudentVerificationSource" NOT NULL DEFAULT 'CSV_IMPORT',
ALTER COLUMN "category" DROP NOT NULL,
ALTER COLUMN "year_level" DROP NOT NULL,
ALTER COLUMN "school_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "student_verification_attempts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "submitted_full_name" TEXT NOT NULL,
    "submitted_student_id" TEXT NOT NULL,
    "status" "VerificationAttemptStatus" NOT NULL DEFAULT 'QUEUED',
    "step1_matched" BOOLEAN NOT NULL DEFAULT false,
    "step2_matched" BOOLEAN NOT NULL DEFAULT false,
    "portal_response_json" JSONB,
    "error_code" TEXT,
    "error_message" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_verification_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "student_verification_attempts_status_created_at_idx" ON "student_verification_attempts"("status", "created_at");

-- CreateIndex
CREATE INDEX "student_verification_attempts_user_id_created_at_idx" ON "student_verification_attempts"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "users_verification_status_verification_deadline_at_idx" ON "users"("verification_status", "verification_deadline_at");

-- AddForeignKey
ALTER TABLE "student_verification_attempts" ADD CONSTRAINT "student_verification_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =============================================================================
-- Backfill existing rows safely
-- =============================================================================

-- Staff accounts and already-linked students are treated as VERIFIED
UPDATE "users"
SET "verification_status" = 'VERIFIED',
    "verification_deadline_at" = NULL,
    "verified_at" = COALESCE("verified_at", NOW())
WHERE "role" <> 'STUDENT' OR "linked_student_id" IS NOT NULL;

-- Any pre-existing unlinked student gets a fresh 72-hour verification window
UPDATE "users"
SET "verification_deadline_at" = NOW() + INTERVAL '72 hours'
WHERE "role" = 'STUDENT'
  AND "linked_student_id" IS NULL
  AND "verification_deadline_at" IS NULL;
