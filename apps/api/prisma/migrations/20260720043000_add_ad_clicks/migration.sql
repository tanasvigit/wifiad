-- AlterTable
ALTER TABLE "ad_playbacks" ADD COLUMN "clicked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ad_playbacks" ADD COLUMN "clicked_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "ad_playbacks_advertisement_id_clicked_idx" ON "ad_playbacks"("advertisement_id", "clicked");
