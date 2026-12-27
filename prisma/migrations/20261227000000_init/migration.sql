-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('STUDENT', 'SERVICE_OFFICER', 'DORMITORY_OFFICER', 'ENTITY_VALIDATOR', 'DEPT_HEAD', 'SCHOOL_DEAN', 'REGISTRAR', 'ADMIN');

-- CreateEnum
CREATE TYPE "ClearanceType" AS ENUM ('GRADUATION', 'WITHDRAWAL', 'ANNUAL', 'LOST_ID');

-- CreateEnum
CREATE TYPE "StudentCategory" AS ENUM ('REGULAR', 'EXTENSION', 'POSTGRADUATE', 'PHD');

-- CreateEnum
CREATE TYPE "AcademicStatus" AS ENUM ('ACTIVE', 'GRADUATING', 'DISMISSED', 'WITHDRAWN', 'CLEARED_GRADUATED');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('IN_SERVICE_CLEARANCE', 'IN_DEPT_ENTITY_CLEARANCE', 'PENDING_DEPT_HEAD', 'IN_SCHOOL_ENTITY_CLEARANCE', 'PENDING_SCHOOL_DEAN', 'PENDING_REGISTRAR', 'FINALIZED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StepStatus" AS ENUM ('LOCKED', 'PENDING', 'REJECTED', 'APPROVED');

-- CreateEnum
CREATE TYPE "StageType" AS ENUM ('SERVICE', 'DORMITORY', 'DEPT_ENTITY', 'DEPT_HEAD', 'SCHOOL_ENTITY', 'SCHOOL_DEAN', 'REGISTRAR');

-- CreateEnum
CREATE TYPE "EntityOwnerType" AS ENUM ('DEPARTMENT', 'SCHOOL');

-- CreateEnum
CREATE TYPE "PrerequisiteType" AS ENUM ('INSTRUCTION', 'LINK', 'DOCUMENT_UPLOAD', 'IMAGE_UPLOAD');

-- CreateEnum
CREATE TYPE "PrerequisiteStatus" AS ENUM ('PENDING_STUDENT', 'SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'SMS');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "phone" TEXT,
    "office_location" TEXT,
    "role" "Role" NOT NULL DEFAULT 'STUDENT',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "linked_student_id" TEXT,
    "service_unit_id" TEXT,
    "dept_id" TEXT,
    "school_id" TEXT,
    "entity_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "id_token" TEXT,
    "access_token_expires_at" TIMESTAMP(3),
    "refresh_token_expires_at" TIMESTAMP(3),
    "scope" TEXT,
    "password" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "invited_by_id" TEXT NOT NULL,
    "accepted_user_id" TEXT,
    "accepted_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "service_unit_id" TEXT,
    "dept_id" TEXT,
    "school_id" TEXT,
    "entity_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schools" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "schools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_units" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_dormitory" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routing_rules" (
    "id" TEXT NOT NULL,
    "student_category" "StudentCategory" NOT NULL,
    "is_dorm_resident" BOOLEAN NOT NULL,
    "clearance_type" "ClearanceType" NOT NULL,
    "service_unit_id" TEXT NOT NULL,
    "is_required" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "routing_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "predefined_rejection_reasons" (
    "id" TEXT NOT NULL,
    "service_unit_id" TEXT,
    "label" TEXT NOT NULL,
    "requires_note" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "predefined_rejection_reasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "students" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "category" "StudentCategory" NOT NULL,
    "year_level" INTEGER NOT NULL,
    "school_id" TEXT NOT NULL,
    "dept_id" TEXT,
    "has_joined_department" BOOLEAN NOT NULL DEFAULT false,
    "is_dorm_resident" BOOLEAN NOT NULL DEFAULT false,
    "academic_status" "AcademicStatus" NOT NULL DEFAULT 'ACTIVE',
    "exit_flag" BOOLEAN NOT NULL DEFAULT false,
    "imported_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clearance_entities" (
    "id" TEXT NOT NULL,
    "owner_type" "EntityOwnerType" NOT NULL,
    "dept_id" TEXT,
    "school_id" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "applicable_clearance_types" "ClearanceType"[] DEFAULT ARRAY['GRADUATION', 'WITHDRAWAL', 'LOST_ID']::"ClearanceType"[],
    "physical_presence_required" BOOLEAN NOT NULL DEFAULT false,
    "visit_instructions" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clearance_entities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entity_checklist_items" (
    "id" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "entity_checklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clearance_requests" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "clearance_type" "ClearanceType" NOT NULL,
    "academic_term" TEXT NOT NULL,
    "overall_status" "RequestStatus" NOT NULL DEFAULT 'IN_SERVICE_CLEARANCE',
    "current_stage" "StageType" NOT NULL DEFAULT 'SERVICE',
    "remarks" TEXT,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalized_at" TIMESTAMP(3),
    "finalized_by_id" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by_id" TEXT,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clearance_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clearance_steps" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "stage_type" "StageType" NOT NULL,
    "stage_order" INTEGER NOT NULL,
    "service_unit_id" TEXT,
    "entity_id" TEXT,
    "dept_id" TEXT,
    "school_id" TEXT,
    "status" "StepStatus" NOT NULL DEFAULT 'PENDING',
    "physical_presence_required" BOOLEAN NOT NULL DEFAULT false,
    "physical_presence_note" TEXT,
    "physical_presence_verified_at" TIMESTAMP(3),
    "proctor_paper_verified" BOOLEAN NOT NULL DEFAULT false,
    "rejection_reason_id" TEXT,
    "comment" TEXT,
    "student_resubmit_note" TEXT,
    "resubmitted_at" TIMESTAMP(3),
    "acted_by_id" TEXT,
    "acted_at" TIMESTAMP(3),
    "waived_by_id" TEXT,
    "waived_reason" TEXT,
    "waived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clearance_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "step_checklist_responses" (
    "id" TEXT NOT NULL,
    "step_id" TEXT NOT NULL,
    "source_item_id" TEXT,
    "label_snapshot" TEXT NOT NULL,
    "description_snapshot" TEXT,
    "is_mandatory_snapshot" BOOLEAN NOT NULL DEFAULT true,
    "sort_order_snapshot" INTEGER NOT NULL DEFAULT 0,
    "is_checked" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "checked_by_id" TEXT,
    "checked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "step_checklist_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_holds" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "service_unit_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "amount_etb" DECIMAL(10,2),
    "replacement_item" TEXT,
    "is_resolved" BOOLEAN NOT NULL DEFAULT false,
    "resolved_at" TIMESTAMP(3),
    "resolved_by_id" TEXT,
    "resolution_note" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prerequisite_templates" (
    "id" TEXT NOT NULL,
    "clearance_type" "ClearanceType" NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT,
    "type" "PrerequisiteType" NOT NULL,
    "external_url" TEXT,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prerequisite_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_prerequisites" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "template_id" TEXT,
    "title" TEXT NOT NULL,
    "instructions" TEXT,
    "type" "PrerequisiteType" NOT NULL,
    "external_url" TEXT,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT true,
    "status" "PrerequisiteStatus" NOT NULL DEFAULT 'PENDING_STUDENT',
    "review_comment" TEXT,
    "reviewed_by_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "request_prerequisites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prerequisite_submissions" (
    "id" TEXT NOT NULL,
    "prerequisite_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "student_note" TEXT,
    "file_storage_key" TEXT,
    "original_filename" TEXT,
    "mime_type" TEXT,
    "size_bytes" INTEGER,
    "submitted_by_id" TEXT NOT NULL,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prerequisite_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificates" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "certificate_code" TEXT NOT NULL,
    "pdf_storage_key" TEXT NOT NULL,
    "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issued_by_id" TEXT NOT NULL,
    "student_name_snapshot" TEXT NOT NULL,
    "student_id_snapshot" TEXT NOT NULL,
    "department_snapshot" TEXT,
    "school_snapshot" TEXT NOT NULL,
    "category_snapshot" "StudentCategory" NOT NULL,
    "clearance_type_snapshot" "ClearanceType" NOT NULL,
    "academic_term_snapshot" TEXT NOT NULL,
    "summary_json" JSONB NOT NULL,

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "recipient_user_id" TEXT,
    "recipient_email" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'EMAIL',
    "event_type" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "payload_json" JSONB NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_retry_at" TIMESTAMP(3),
    "sent_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT,
    "actor_role" "Role",
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "old_value_json" JSONB,
    "new_value_json" JSONB,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_linked_student_id_key" ON "users"("linked_student_id");

-- CreateIndex
CREATE INDEX "users_role_idx" ON "users"("role");

-- CreateIndex
CREATE INDEX "users_service_unit_id_idx" ON "users"("service_unit_id");

-- CreateIndex
CREATE INDEX "users_dept_id_idx" ON "users"("dept_id");

-- CreateIndex
CREATE INDEX "users_school_id_idx" ON "users"("school_id");

-- CreateIndex
CREATE INDEX "users_entity_id_idx" ON "users"("entity_id");

-- CreateIndex
CREATE INDEX "users_is_active_idx" ON "users"("is_active");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_key" ON "sessions"("token");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_provider_id_account_id_key" ON "accounts"("provider_id", "account_id");

-- CreateIndex
CREATE INDEX "verifications_identifier_idx" ON "verifications"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");

-- CreateIndex
CREATE INDEX "invitations_email_status_idx" ON "invitations"("email", "status");

-- CreateIndex
CREATE INDEX "invitations_entity_id_status_idx" ON "invitations"("entity_id", "status");

-- CreateIndex
CREATE INDEX "invitations_expires_at_idx" ON "invitations"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "schools_code_key" ON "schools"("code");

-- CreateIndex
CREATE UNIQUE INDEX "schools_name_key" ON "schools"("name");

-- CreateIndex
CREATE INDEX "departments_school_id_idx" ON "departments"("school_id");

-- CreateIndex
CREATE UNIQUE INDEX "departments_school_id_code_key" ON "departments"("school_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "service_units_code_key" ON "service_units"("code");

-- CreateIndex
CREATE INDEX "service_units_is_active_display_order_idx" ON "service_units"("is_active", "display_order");

-- CreateIndex
CREATE INDEX "routing_rules_service_unit_id_idx" ON "routing_rules"("service_unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "routing_rules_student_category_is_dorm_resident_clearance_t_key" ON "routing_rules"("student_category", "is_dorm_resident", "clearance_type", "service_unit_id");

-- CreateIndex
CREATE INDEX "predefined_rejection_reasons_service_unit_id_is_active_idx" ON "predefined_rejection_reasons"("service_unit_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "students_student_id_key" ON "students"("student_id");

-- CreateIndex
CREATE INDEX "students_school_id_idx" ON "students"("school_id");

-- CreateIndex
CREATE INDEX "students_dept_id_idx" ON "students"("dept_id");

-- CreateIndex
CREATE INDEX "students_category_idx" ON "students"("category");

-- CreateIndex
CREATE INDEX "students_academic_status_idx" ON "students"("academic_status");

-- CreateIndex
CREATE INDEX "clearance_entities_owner_type_dept_id_is_active_idx" ON "clearance_entities"("owner_type", "dept_id", "is_active");

-- CreateIndex
CREATE INDEX "clearance_entities_owner_type_school_id_is_active_idx" ON "clearance_entities"("owner_type", "school_id", "is_active");

-- CreateIndex
CREATE INDEX "entity_checklist_items_entity_id_is_active_sort_order_idx" ON "entity_checklist_items"("entity_id", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "clearance_requests_student_id_created_at_idx" ON "clearance_requests"("student_id", "created_at");

-- CreateIndex
CREATE INDEX "clearance_requests_overall_status_current_stage_idx" ON "clearance_requests"("overall_status", "current_stage");

-- CreateIndex
CREATE INDEX "clearance_requests_clearance_type_academic_term_idx" ON "clearance_requests"("clearance_type", "academic_term");

-- CreateIndex
CREATE INDEX "clearance_steps_request_id_status_idx" ON "clearance_steps"("request_id", "status");

-- CreateIndex
CREATE INDEX "clearance_steps_service_unit_id_status_idx" ON "clearance_steps"("service_unit_id", "status");

-- CreateIndex
CREATE INDEX "clearance_steps_entity_id_status_idx" ON "clearance_steps"("entity_id", "status");

-- CreateIndex
CREATE INDEX "clearance_steps_dept_id_status_idx" ON "clearance_steps"("dept_id", "status");

-- CreateIndex
CREATE INDEX "clearance_steps_school_id_status_idx" ON "clearance_steps"("school_id", "status");

-- CreateIndex
CREATE INDEX "clearance_steps_stage_type_status_idx" ON "clearance_steps"("stage_type", "status");

-- CreateIndex
CREATE INDEX "step_checklist_responses_step_id_idx" ON "step_checklist_responses"("step_id");

-- CreateIndex
CREATE INDEX "student_holds_student_id_service_unit_id_is_resolved_idx" ON "student_holds"("student_id", "service_unit_id", "is_resolved");

-- CreateIndex
CREATE INDEX "student_holds_service_unit_id_is_resolved_idx" ON "student_holds"("service_unit_id", "is_resolved");

-- CreateIndex
CREATE INDEX "prerequisite_templates_clearance_type_is_active_sort_order_idx" ON "prerequisite_templates"("clearance_type", "is_active", "sort_order");

-- CreateIndex
CREATE INDEX "request_prerequisites_request_id_status_idx" ON "request_prerequisites"("request_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "prerequisite_submissions_prerequisite_id_version_key" ON "prerequisite_submissions"("prerequisite_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_request_id_key" ON "certificates"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_certificate_code_key" ON "certificates"("certificate_code");

-- CreateIndex
CREATE INDEX "notifications_status_next_retry_at_idx" ON "notifications"("status", "next_retry_at");

-- CreateIndex
CREATE INDEX "notifications_recipient_user_id_created_at_idx" ON "notifications"("recipient_user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_created_at_idx" ON "audit_logs"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_linked_student_id_fkey" FOREIGN KEY ("linked_student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_service_unit_id_fkey" FOREIGN KEY ("service_unit_id") REFERENCES "service_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_dept_id_fkey" FOREIGN KEY ("dept_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_entity_id_fkey" FOREIGN KEY ("entity_id") REFERENCES "clearance_entities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_accepted_user_id_fkey" FOREIGN KEY ("accepted_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_service_unit_id_fkey" FOREIGN KEY ("service_unit_id") REFERENCES "service_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_dept_id_fkey" FOREIGN KEY ("dept_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_entity_id_fkey" FOREIGN KEY ("entity_id") REFERENCES "clearance_entities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_rules" ADD CONSTRAINT "routing_rules_service_unit_id_fkey" FOREIGN KEY ("service_unit_id") REFERENCES "service_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "predefined_rejection_reasons" ADD CONSTRAINT "predefined_rejection_reasons_service_unit_id_fkey" FOREIGN KEY ("service_unit_id") REFERENCES "service_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_dept_id_fkey" FOREIGN KEY ("dept_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_entities" ADD CONSTRAINT "clearance_entities_dept_id_fkey" FOREIGN KEY ("dept_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_entities" ADD CONSTRAINT "clearance_entities_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entity_checklist_items" ADD CONSTRAINT "entity_checklist_items_entity_id_fkey" FOREIGN KEY ("entity_id") REFERENCES "clearance_entities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_requests" ADD CONSTRAINT "clearance_requests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_requests" ADD CONSTRAINT "clearance_requests_finalized_by_id_fkey" FOREIGN KEY ("finalized_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_requests" ADD CONSTRAINT "clearance_requests_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_steps" ADD CONSTRAINT "clearance_steps_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "clearance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_steps" ADD CONSTRAINT "clearance_steps_service_unit_id_fkey" FOREIGN KEY ("service_unit_id") REFERENCES "service_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_steps" ADD CONSTRAINT "clearance_steps_entity_id_fkey" FOREIGN KEY ("entity_id") REFERENCES "clearance_entities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_steps" ADD CONSTRAINT "clearance_steps_dept_id_fkey" FOREIGN KEY ("dept_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_steps" ADD CONSTRAINT "clearance_steps_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_steps" ADD CONSTRAINT "clearance_steps_rejection_reason_id_fkey" FOREIGN KEY ("rejection_reason_id") REFERENCES "predefined_rejection_reasons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_steps" ADD CONSTRAINT "clearance_steps_acted_by_id_fkey" FOREIGN KEY ("acted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_steps" ADD CONSTRAINT "clearance_steps_waived_by_id_fkey" FOREIGN KEY ("waived_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_checklist_responses" ADD CONSTRAINT "step_checklist_responses_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "clearance_steps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_checklist_responses" ADD CONSTRAINT "step_checklist_responses_source_item_id_fkey" FOREIGN KEY ("source_item_id") REFERENCES "entity_checklist_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "step_checklist_responses" ADD CONSTRAINT "step_checklist_responses_checked_by_id_fkey" FOREIGN KEY ("checked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_holds" ADD CONSTRAINT "student_holds_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_holds" ADD CONSTRAINT "student_holds_service_unit_id_fkey" FOREIGN KEY ("service_unit_id") REFERENCES "service_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_holds" ADD CONSTRAINT "student_holds_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_holds" ADD CONSTRAINT "student_holds_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prerequisite_templates" ADD CONSTRAINT "prerequisite_templates_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_prerequisites" ADD CONSTRAINT "request_prerequisites_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "clearance_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_prerequisites" ADD CONSTRAINT "request_prerequisites_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "prerequisite_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_prerequisites" ADD CONSTRAINT "request_prerequisites_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_prerequisites" ADD CONSTRAINT "request_prerequisites_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prerequisite_submissions" ADD CONSTRAINT "prerequisite_submissions_prerequisite_id_fkey" FOREIGN KEY ("prerequisite_id") REFERENCES "request_prerequisites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prerequisite_submissions" ADD CONSTRAINT "prerequisite_submissions_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "clearance_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_user_id_fkey" FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- =============================================================================
-- Custom PostgreSQL Integrity Constraints & Triggers (ASTU-SCEMS-SRS-002)
-- =============================================================================

-- 1. BR-01: Prevent duplicate active clearance requests per (student, type, term)
CREATE UNIQUE INDEX "clearance_requests_active_unique"
ON "clearance_requests" ("student_id", "clearance_type", "academic_term")
WHERE "overall_status" NOT IN ('FINALIZED', 'CANCELLED');

-- 2. BR-12: Strictly one active validator per dynamic entity (allows replacing deactivated validators)
CREATE UNIQUE INDEX "users_active_entity_validator_unique"
ON "users" ("entity_id")
WHERE "entity_id" IS NOT NULL AND "is_active" = true;

-- 3. Prevent duplicate PENDING invitations for the same entity or email (case-insensitive)
CREATE UNIQUE INDEX "invitations_pending_entity_unique"
ON "invitations" ("entity_id")
WHERE "status" = 'PENDING' AND "entity_id" IS NOT NULL;

CREATE UNIQUE INDEX "invitations_pending_email_unique"
ON "invitations" (LOWER("email"))
WHERE "status" = 'PENDING';

-- 4. Student department integrity: joined students must have a dept_id
ALTER TABLE "students"
ADD CONSTRAINT "students_joined_dept_check"
CHECK (NOT "has_joined_department" OR "dept_id" IS NOT NULL);

-- 5. Dynamic entity owner exclusivity + unique active entity name per owner (case-insensitive)
ALTER TABLE "clearance_entities"
ADD CONSTRAINT "clearance_entities_owner_check"
CHECK (
  ("owner_type" = 'DEPARTMENT' AND "dept_id" IS NOT NULL AND "school_id" IS NULL) OR
  ("owner_type" = 'SCHOOL' AND "school_id" IS NOT NULL AND "dept_id" IS NULL)
);

CREATE UNIQUE INDEX "clearance_entities_dept_name_unique"
ON "clearance_entities" ("dept_id", LOWER("name"))
WHERE "is_active" = true AND "owner_type" = 'DEPARTMENT';

CREATE UNIQUE INDEX "clearance_entities_school_name_unique"
ON "clearance_entities" ("school_id", LOWER("name"))
WHERE "is_active" = true AND "owner_type" = 'SCHOOL';

-- 6. Prevent duplicate steps for the same target within a single clearance request
CREATE UNIQUE INDEX "clearance_steps_service_unit_unique"
ON "clearance_steps" ("request_id", "service_unit_id")
WHERE "service_unit_id" IS NOT NULL;

CREATE UNIQUE INDEX "clearance_steps_entity_unique"
ON "clearance_steps" ("request_id", "entity_id")
WHERE "entity_id" IS NOT NULL;

CREATE UNIQUE INDEX "clearance_steps_singleton_stage_unique"
ON "clearance_steps" ("request_id", "stage_type")
WHERE "stage_type" IN ('DEPT_HEAD', 'SCHOOL_DEAN', 'REGISTRAR');

-- 7. Non-negative monetary hold amount
ALTER TABLE "student_holds"
ADD CONSTRAINT "student_holds_amount_non_negative_check"
CHECK ("amount_etb" IS NULL OR "amount_etb" >= 0);

-- 8. Append-only immutable audit_logs (DR-03 / FR-SYS-02)
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only; % is forbidden', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "audit_logs_immutable_trigger"
BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
