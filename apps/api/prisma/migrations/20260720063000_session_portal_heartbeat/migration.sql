-- AlterTable
ALTER TABLE "network_sessions" ADD COLUMN "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "network_sessions_status_last_seen_at_idx" ON "network_sessions"("status", "last_seen_at");
