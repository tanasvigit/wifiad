import { Injectable } from "@nestjs/common";
import { RouterStatus, SessionStatus } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import type {
  RouterAccessGrant,
  RouterAdapter,
  SimulatedRouterHealth,
} from "./router.adapter";

@Injectable()
export class SimulatedRouterAdapter implements RouterAdapter {
  constructor(private readonly prisma: PrismaService) {}

  async grantAccess(grant: RouterAccessGrant): Promise<void> {
    await this.prisma.networkSession.updateMany({
      where: {
        id: grant.sessionId,
        macAddress: grant.macAddress,
        status: SessionStatus.ACTIVE,
        expiresAt: { gt: new Date() },
      },
      data: { simulated: true },
    });
  }

  async revokeAccess(sessionId: string): Promise<void> {
    await this.prisma.networkSession.updateMany({
      where: { id: sessionId, status: SessionStatus.ACTIVE },
      data: { status: SessionStatus.REVOKED, revokedAt: new Date() },
    });
  }

  async checkAccess(sessionId: string): Promise<boolean> {
    await this.reconcileExpiredSessions();
    const graceSeconds = Number(process.env.RENEWAL_GRACE_PERIOD_SECONDS ?? 300);
    const graceCutoff = new Date(Date.now() - graceSeconds * 1000);
    const session = await this.prisma.networkSession.findFirst({
      where: {
        id: sessionId,
        status: SessionStatus.ACTIVE,
        expiresAt: { gt: graceCutoff },
      },
      select: { id: true },
    });
    return Boolean(session);
  }

  async reconcileExpiredSessions(organizationId?: string): Promise<number> {
    const now = new Date();
    const graceSeconds = Number(process.env.RENEWAL_GRACE_PERIOD_SECONDS ?? 300);
    const graceCutoff = new Date(now.getTime() - graceSeconds * 1000);
    const scope = organizationId
      ? { location: { organizationId, deletedAt: null } }
      : {};

    const expired = await this.prisma.networkSession.updateMany({
      where: {
        status: SessionStatus.ACTIVE,
        expiresAt: { lte: graceCutoff },
        ...scope,
      },
      data: { status: SessionStatus.EXPIRED },
    });

    return expired.count;
  }

  async checkRouterHealth(routerId: string): Promise<SimulatedRouterHealth> {
    const router = await this.prisma.router.findFirstOrThrow({
      where: { id: routerId, deletedAt: null },
      include: { location: { select: { isActive: true, deletedAt: true } } },
    });
    const checkedAt = new Date();
    const status =
      router.location.isActive && !router.location.deletedAt
        ? RouterStatus.ACTIVE
        : RouterStatus.INACTIVE;
    await this.prisma.router.update({
      where: { id: router.id },
      data: { status, lastCheckedAt: checkedAt },
    });
    return {
      routerId: router.id,
      status,
      checkedAt,
      mode: "SIMULATED",
      detail:
        status === RouterStatus.ACTIVE
          ? "Simulated router state is healthy; no hardware endpoint was contacted."
          : "The router's location is inactive, so the simulated router is unavailable.",
    };
  }
}
