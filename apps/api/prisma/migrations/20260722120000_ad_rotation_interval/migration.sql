-- AlterTable
ALTER TABLE "locations" ADD COLUMN IF NOT EXISTS "session_interval_seconds" INTEGER NOT NULL DEFAULT 120;

-- AlterTable
ALTER TABLE "guest_devices" ADD COLUMN IF NOT EXISTS "playlist_cursor" INTEGER NOT NULL DEFAULT 0;
