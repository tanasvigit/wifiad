-- AlterTable
ALTER TABLE "network_sessions" ADD COLUMN "reminder_sent_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "push_subscriptions" (
    "id" UUID NOT NULL,
    "guest_user_id" UUID NOT NULL,
    "guest_device_id" UUID NOT NULL,
    "endpoint" VARCHAR(2048) NOT NULL,
    "p256dh" VARCHAR(512) NOT NULL,
    "auth" VARCHAR(512) NOT NULL,
    "user_agent" VARCHAR(1000),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");

-- CreateIndex
CREATE INDEX "push_subscriptions_guest_user_id_guest_device_id_is_active_idx" ON "push_subscriptions"("guest_user_id", "guest_device_id", "is_active");

-- CreateIndex
CREATE INDEX "push_subscriptions_is_active_deleted_at_idx" ON "push_subscriptions"("is_active", "deleted_at");

-- AddForeignKey
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_guest_user_id_fkey" FOREIGN KEY ("guest_user_id") REFERENCES "guest_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_guest_device_id_fkey" FOREIGN KEY ("guest_device_id") REFERENCES "guest_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
