-- DropForeignKey
-- Keep audit_logs.actor_id as an immutable snapshot string with no FK so deleting
-- expired pending users never fires ON DELETE SET NULL against audit_logs_immutable_trigger.
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_actor_id_fkey";
