-- CreateEnum
CREATE TYPE "AdvertisementMediaType" AS ENUM ('VIDEO', 'IMAGE');

-- CreateEnum
CREATE TYPE "AdvertisementStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PlaybackStatus" AS ENUM ('STARTED', 'COMPLETED', 'ABANDONED');

-- CreateTable
CREATE TABLE "campaigns" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advertisements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "campaign_id" UUID,
    "name" VARCHAR(200) NOT NULL,
    "media_type" "AdvertisementMediaType" NOT NULL,
    "media_url" VARCHAR(2048) NOT NULL,
    "media_key" VARCHAR(1024),
    "mime_type" VARCHAR(255),
    "size_bytes" INTEGER,
    "checksum" VARCHAR(128),
    "duration_seconds" INTEGER NOT NULL,
    "min_completion_percent" INTEGER NOT NULL DEFAULT 100,
    "status" "AdvertisementStatus" NOT NULL DEFAULT 'DRAFT',
    "approved_at" TIMESTAMP(3),
    "approved_by" UUID,
    "rejection_reason" VARCHAR(1000),
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "created_by" UUID,
    "updated_by" UUID,

    CONSTRAINT "advertisements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "location_advertisements" (
    "id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "advertisement_id" UUID NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "location_advertisements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "network_sessions" (
    "id" UUID NOT NULL,
    "guest_user_id" UUID NOT NULL,
    "guest_device_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "router_id" UUID,
    "mac_address" VARCHAR(32) NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "simulated" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "network_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_playbacks" (
    "id" UUID NOT NULL,
    "network_session_id" UUID,
    "advertisement_id" UUID NOT NULL,
    "guest_user_id" UUID NOT NULL,
    "status" "PlaybackStatus" NOT NULL DEFAULT 'STARTED',
    "watched_seconds" INTEGER NOT NULL DEFAULT 0,
    "percent_complete" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_playbacks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "campaigns_organization_id_is_active_starts_at_ends_at_idx" ON "campaigns"("organization_id", "is_active", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "advertisements_organization_id_status_starts_at_ends_at_del_idx" ON "advertisements"("organization_id", "status", "starts_at", "ends_at", "deleted_at");

-- CreateIndex
CREATE INDEX "advertisements_campaign_id_status_idx" ON "advertisements"("campaign_id", "status");

-- CreateIndex
CREATE INDEX "location_advertisements_location_id_is_active_priority_idx" ON "location_advertisements"("location_id", "is_active", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "location_advertisements_location_id_advertisement_id_key" ON "location_advertisements"("location_id", "advertisement_id");

-- CreateIndex
CREATE INDEX "network_sessions_location_id_status_expires_at_idx" ON "network_sessions"("location_id", "status", "expires_at");

-- CreateIndex
CREATE INDEX "network_sessions_guest_user_id_created_at_idx" ON "network_sessions"("guest_user_id", "created_at");

-- CreateIndex
CREATE INDEX "network_sessions_mac_address_status_expires_at_idx" ON "network_sessions"("mac_address", "status", "expires_at");

-- CreateIndex
CREATE INDEX "ad_playbacks_network_session_id_advertisement_id_idx" ON "ad_playbacks"("network_session_id", "advertisement_id");

-- CreateIndex
CREATE INDEX "ad_playbacks_guest_user_id_created_at_idx" ON "ad_playbacks"("guest_user_id", "created_at");

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advertisements" ADD CONSTRAINT "advertisements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advertisements" ADD CONSTRAINT "advertisements_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_advertisements" ADD CONSTRAINT "location_advertisements_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_advertisements" ADD CONSTRAINT "location_advertisements_advertisement_id_fkey" FOREIGN KEY ("advertisement_id") REFERENCES "advertisements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_sessions" ADD CONSTRAINT "network_sessions_guest_user_id_fkey" FOREIGN KEY ("guest_user_id") REFERENCES "guest_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_sessions" ADD CONSTRAINT "network_sessions_guest_device_id_fkey" FOREIGN KEY ("guest_device_id") REFERENCES "guest_devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_sessions" ADD CONSTRAINT "network_sessions_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_sessions" ADD CONSTRAINT "network_sessions_router_id_fkey" FOREIGN KEY ("router_id") REFERENCES "routers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_playbacks" ADD CONSTRAINT "ad_playbacks_network_session_id_fkey" FOREIGN KEY ("network_session_id") REFERENCES "network_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_playbacks" ADD CONSTRAINT "ad_playbacks_advertisement_id_fkey" FOREIGN KEY ("advertisement_id") REFERENCES "advertisements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_playbacks" ADD CONSTRAINT "ad_playbacks_guest_user_id_fkey" FOREIGN KEY ("guest_user_id") REFERENCES "guest_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
