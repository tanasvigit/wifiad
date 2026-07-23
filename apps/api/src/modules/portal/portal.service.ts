import { Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SessionStatus } from "@prisma/client";
import type { AuthenticatedGuest } from "../../common/auth/auth.types";
import { PrismaService } from "../../database/prisma.service";
import { SimulatedRouterAdapter } from "../../integrations/router/simulated-router.adapter";

@Injectable()
export class PortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly router: SimulatedRouterAdapter,
  ) {}

  /**
   * Resolve a portal location from query id/code, or the org's first active site.
   * Stale bookmarked UUIDs fall back so guests are not blocked after reseed.
   */
  async resolveLocation(input?: { locationId?: string; code?: string }) {
    const select = {
      id: true,
      code: true,
      name: true,
      adSlotSeconds: true,
      sessionIntervalSeconds: true,
    } as const;

    if (input?.locationId) {
      const byId = await this.prisma.location.findFirst({
        where: {
          id: input.locationId,
          isActive: true,
          deletedAt: null,
          organization: { isActive: true, deletedAt: null },
        },
        select,
      });
      if (byId) {
        return { ...byId, matchedBy: "id" as const, fallback: false };
      }
    }

    if (input?.code) {
      const byCode = await this.prisma.location.findFirst({
        where: {
          code: input.code,
          isActive: true,
          deletedAt: null,
          organization: { isActive: true, deletedAt: null },
        },
        orderBy: { createdAt: "asc" },
        select,
      });
      if (byCode) {
        return { ...byCode, matchedBy: "code" as const, fallback: false };
      }
    }

    const fallback = await this.prisma.location.findFirst({
      where: {
        isActive: true,
        deletedAt: null,
        organization: { isActive: true, deletedAt: null },
      },
      orderBy: { createdAt: "asc" },
      select,
    });
    if (!fallback) {
      throw new NotFoundException(
        "No active Wi-Fi location is configured. Ask the venue admin to create one.",
      );
    }
    return {
      ...fallback,
      matchedBy: "fallback" as const,
      fallback: true,
      requestedLocationId: input?.locationId ?? null,
      requestedCode: input?.code ?? null,
    };
  }

  private renewalGraceMs() {
    return this.config.getOrThrow<number>("RENEWAL_GRACE_PERIOD_SECONDS") * 1000;
  }

  private sessionHardExpiry(expiresAt: Date) {
    return new Date(expiresAt.getTime() + this.renewalGraceMs());
  }

  async getCurrentSession(guest: AuthenticatedGuest) {
    await this.router.reconcileExpiredSessions();
    const now = new Date();
    const graceMs = this.renewalGraceMs();
    const location = await this.prisma.location.findFirst({
      where: { id: guest.locationId, deletedAt: null },
      select: { sessionIntervalSeconds: true },
    });
    const sessionDurationSeconds =
      location?.sessionIntervalSeconds ??
      this.config.getOrThrow<number>("SESSION_DURATION_SECONDS");
    let session = await this.prisma.networkSession.findFirst({
      where: {
        guestUserId: guest.sub,
        guestDeviceId: guest.deviceId,
        locationId: guest.locationId,
        status: SessionStatus.ACTIVE,
        expiresAt: { gt: new Date(now.getTime() - graceMs) },
      },
      orderBy: { expiresAt: "desc" },
    });

    // Clamp stale sessions created under a previous duration setting.
    if (session) {
      const maxExpiry = new Date(now.getTime() + sessionDurationSeconds * 1000);
      if (session.expiresAt.getTime() > maxExpiry.getTime()) {
        session = await this.prisma.networkSession.update({
          where: { id: session.id },
          data: { expiresAt: maxExpiry, lastSeenAt: now },
        });
      }
    }

    const needsRenewal = !session
      ? Boolean(
          await this.prisma.networkSession.findFirst({
            where: {
              guestUserId: guest.sub,
              guestDeviceId: guest.deviceId,
              locationId: guest.locationId,
              status: { in: [SessionStatus.EXPIRED, SessionStatus.REVOKED] },
            },
            select: { id: true },
          }),
        )
      : false;
    const renewalReminderSeconds = this.config.getOrThrow<number>(
      "RENEWAL_REMINDER_SECONDS",
    );
    const renewalGracePeriodSeconds = this.config.getOrThrow<number>(
      "RENEWAL_GRACE_PERIOD_SECONDS",
    );
    const secondsRemaining = session
      ? Math.max(
          0,
          Math.min(
            sessionDurationSeconds,
            Math.ceil((session.expiresAt.getTime() - now.getTime()) / 1000),
          ),
        )
      : 0;
    const graceRemainingSeconds = session
      ? Math.max(
          0,
          Math.ceil(
            (this.sessionHardExpiry(session.expiresAt).getTime() - now.getTime()) /
              1000,
          ),
        )
      : 0;
    const renewalDue = Boolean(session && now.getTime() >= session.expiresAt.getTime());
    const reminderDue = Boolean(
      session &&
        !renewalDue &&
        secondsRemaining > 0 &&
        secondsRemaining <= renewalReminderSeconds,
    );
    return {
      session,
      status: session ? SessionStatus.ACTIVE : SessionStatus.EXPIRED,
      sessionDurationSeconds,
      renewalRequired: needsRenewal,
      renewalDue,
      reminderDue,
      secondsRemaining,
      graceRemainingSeconds,
      renewalReminderSeconds,
      renewalGracePeriodSeconds,
      heartbeatIntervalSeconds: this.config.getOrThrow<number>(
        "PORTAL_HEARTBEAT_INTERVAL_SECONDS",
      ),
      portalMustStayOpen: true,
    };
  }

  async heartbeat(guest: AuthenticatedGuest) {
    await this.router.reconcileExpiredSessions();
    const now = new Date();
    const graceMs = this.renewalGraceMs();
    const session = await this.prisma.networkSession.findFirst({
      where: {
        guestUserId: guest.sub,
        guestDeviceId: guest.deviceId,
        locationId: guest.locationId,
        status: SessionStatus.ACTIVE,
        expiresAt: { gt: new Date(now.getTime() - graceMs) },
      },
      orderBy: { expiresAt: "desc" },
    });
    if (!session) throw new UnauthorizedException("Guest session is no longer active");

    const updated = await this.prisma.networkSession.update({
      where: { id: session.id },
      data: { lastSeenAt: now },
    });
    const renewalDue = now.getTime() >= updated.expiresAt.getTime();
    const graceRemainingSeconds = Math.max(
      0,
      Math.ceil(
        (this.sessionHardExpiry(updated.expiresAt).getTime() - now.getTime()) / 1000,
      ),
    );
    return {
      session: updated,
      status: SessionStatus.ACTIVE,
      renewalDue,
      graceRemainingSeconds,
      heartbeatIntervalSeconds: this.config.getOrThrow<number>(
        "PORTAL_HEARTBEAT_INTERVAL_SECONDS",
      ),
    };
  }

  async disconnect(guest: AuthenticatedGuest) {
    const session = await this.prisma.networkSession.findFirst({
      where: {
        guestUserId: guest.sub,
        guestDeviceId: guest.deviceId,
        locationId: guest.locationId,
        status: SessionStatus.ACTIVE,
      },
      orderBy: { expiresAt: "desc" },
      select: { id: true },
    });
    if (!session) return { revoked: false };
    await this.router.revokeAccess(session.id);
    return { revoked: true };
  }
}
