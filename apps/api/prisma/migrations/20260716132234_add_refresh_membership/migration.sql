/*
  Warnings:

  - Added the required column `membership_id` to the `refresh_tokens` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN     "membership_id" UUID NOT NULL;

-- CreateIndex
CREATE INDEX "refresh_tokens_membership_id_revoked_at_idx" ON "refresh_tokens"("membership_id", "revoked_at");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
