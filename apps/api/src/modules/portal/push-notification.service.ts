import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SessionStatus } from "@prisma/client";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const webpush = require("web-push") as typeof import("web-push");
import type { AuthenticatedGuest } from "../../common/auth/auth.types";
import { PrismaService } from "../../database/prisma.service";

export type PushSubscribeInput = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

@Injectable()
export class PushNotificationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PushNotificationService.name);
  private enabled = false;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    const publicKey = this.config.get<string>("VAPID_PUBLIC_KEY");
    const privateKey = this.config.get<string>("VAPID_PRIVATE_KEY");
    const subject = this.config.get<string>("VAPID_SUBJECT") ?? "mailto:admin@wifi-ad.local";
    if (publicKey && privateKey) {
      try {
        webpush.setVapidDetails(subject, publicKey, privateKey);
        this.enabled = true;
        this.logger.log("Web Push (outside-app notifications) enabled");
      } catch (error) {
        this.logger.error(`Invalid VAPID configuration: ${String(error)}`);
      }
    } else {
      this.logger.warn("VAPID keys missing; web push notifications are disabled");
    }
  }

  onModuleInit() {
    if (!this.enabled) return;
    // Poll frequently so reminders fire while the guest is in another app.
    this.timer = setInterval(() => {
      void this.dispatchRenewalReminders().catch((error) =>
        this.logger.warn(`Push reminder dispatch failed: ${String(error)}`),
      );
    }, 10_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  getPublicKey() {
    return {
      enabled: this.enabled,
      publicKey: this.config.get<string>("VAPID_PUBLIC_KEY") ?? null,
    };
  }

  async subscribe(guest: AuthenticatedGuest, input: PushSubscribeInput, userAgent?: string) {
    if (!this.enabled) return { subscribed: false, reason: "Push is not configured" };
    const subscription = await this.prisma.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: {
        guestUserId: guest.sub,
        guestDeviceId: guest.deviceId,
        endpoint: input.endpoint,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        userAgent,
        isActive: true,
        deletedAt: null,
      },
      update: {
        guestUserId: guest.sub,
        guestDeviceId: guest.deviceId,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        userAgent,
        isActive: true,
        deletedAt: null,
      },
    });

    this.logger.log(
      `Push subscribed guest=${guest.sub} device=${guest.deviceId} id=${subscription.id}`,
    );

    const welcome = this.sendToGuest(guest.sub, {
      title: "CONNECT Wi-Fi",
      body: "Notifications are on. We will remind you before your Wi-Fi ends — even in another app or tab.",
      url: "/portal/",
      tag: "wifi-push-enabled",
    });
    void welcome.then((result) => {
      if (result.sent === 0) {
        this.logger.warn(`Welcome push sent=0 for guest ${guest.sub}`);
      }
    }).catch((error) =>
      this.logger.warn(`Welcome push failed for guest ${guest.sub}: ${String(error)}`),
    );

    return { subscribed: true, id: subscription.id };
  }

  async sendToGuest(
    guestUserId: string,
    payload: { title: string; body: string; url?: string; tag?: string },
    guestDeviceId?: string,
  ) {
    if (!this.enabled) return { sent: 0 };
    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: {
        guestUserId,
        ...(guestDeviceId ? { guestDeviceId } : {}),
        isActive: true,
        deletedAt: null,
      },
    });
    if (subscriptions.length === 0) {
      this.logger.debug(`No active push subscriptions for guest ${guestUserId}`);
      return { sent: 0 };
    }

    let sent = 0;
    for (const subscription of subscriptions) {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify(payload),
          {
            TTL: 60,
            urgency: "high",
          },
        );
        sent += 1;
      } catch (error) {
        const statusCode =
          typeof error === "object" && error && "statusCode" in error
            ? Number((error as { statusCode?: number }).statusCode)
            : undefined;
        if (statusCode === 404 || statusCode === 410) {
          await this.prisma.pushSubscription.update({
            where: { id: subscription.id },
            data: { isActive: false, deletedAt: new Date() },
          });
          this.logger.warn(`Push subscription expired ${subscription.id}`);
        } else {
          this.logger.warn(
            `Failed to send push to subscription ${subscription.id}: ${String(error)}`,
          );
        }
      }
    }
    if (sent > 0) {
      this.logger.log(`Push delivered guest=${guestUserId} count=${sent} tag=${payload.tag ?? ""}`);
    }
    return { sent };
  }

  async dispatchRenewalReminders() {
    if (!this.enabled) return;
    const now = new Date();
    const reminderSeconds = this.config.getOrThrow<number>("RENEWAL_REMINDER_SECONDS");
    const fallbackDuration = this.config.getOrThrow<number>("SESSION_DURATION_SECONDS");
    const windowEnd = new Date(now.getTime() + reminderSeconds * 1000);

    const dueSessions = await this.prisma.networkSession.findMany({
      where: {
        status: SessionStatus.ACTIVE,
        reminderSentAt: null,
        expiresAt: { gt: now, lte: windowEnd },
      },
      include: {
        location: { select: { sessionIntervalSeconds: true } },
      },
      take: 100,
      orderBy: { expiresAt: "asc" },
    });

    for (const session of dueSessions) {
      const sessionDurationSeconds =
        session.location.sessionIntervalSeconds ?? fallbackDuration;
      const durationLabel =
        Math.round(sessionDurationSeconds / 60) <= 1
          ? "1 minute"
          : `${Math.round(sessionDurationSeconds / 60)} minutes`;
      const secondsLeft = Math.max(
        0,
        Math.ceil((session.expiresAt.getTime() - now.getTime()) / 1000),
      );
      const result = await this.sendToGuest(session.guestUserId, {
        title: "CONNECT Wi-Fi — watch an ad",
        body: `Wi-Fi ends in ${Math.max(1, Math.ceil(secondsLeft / 60))} min. Open the portal and watch an ad for another ${durationLabel}.`,
        url: "/portal/",
        tag: `wifi-renewal-${session.id}`,
      });
      // Mark sent only after delivery so we keep retrying until the guest enables alerts.
      if (result.sent > 0) {
        await this.prisma.networkSession.update({
          where: { id: session.id },
          data: { reminderSentAt: now },
        });
      }
    }

    const expiredSessions = await this.prisma.networkSession.findMany({
      where: {
        status: SessionStatus.ACTIVE,
        expiresAt: { lte: now },
        reminderSentAt: null,
      },
      include: {
        location: { select: { sessionIntervalSeconds: true } },
      },
      take: 50,
      orderBy: { expiresAt: "asc" },
    });

    for (const session of expiredSessions) {
      const sessionDurationSeconds =
        session.location.sessionIntervalSeconds ?? fallbackDuration;
      const durationLabel =
        Math.round(sessionDurationSeconds / 60) <= 1
          ? "1 minute"
          : `${Math.round(sessionDurationSeconds / 60)} minutes`;
      const result = await this.sendToGuest(session.guestUserId, {
        title: "CONNECT Wi-Fi — watch an ad",
        body: `Your Wi-Fi time ended. Open the portal and watch an ad for another ${durationLabel}.`,
        url: "/portal/",
        tag: `wifi-expired-${session.id}`,
      });
      if (result.sent > 0) {
        await this.prisma.networkSession.update({
          where: { id: session.id },
          data: { reminderSentAt: now },
        });
      }
    }
  }
}
