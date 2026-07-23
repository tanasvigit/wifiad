import { Injectable } from "@nestjs/common";
import { SessionStatus } from "@prisma/client";
import { SimulatedRouterAdapter } from "../../integrations/router/simulated-router.adapter";
import { PrismaService } from "../../database/prisma.service";

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly router: SimulatedRouterAdapter,
  ) {}

  async listActive(organizationId: string) {
    await this.router.reconcileExpiredSessions(organizationId);
    return this.prisma.networkSession.findMany({
      where: {
        location: { organizationId, deletedAt: null },
        status: SessionStatus.ACTIVE,
      },
      orderBy: { expiresAt: "asc" },
      take: 100,
      include: {
        guestUser: { select: { mobile: true } },
        location: { select: { name: true } },
        router: { select: { id: true, name: true, status: true } },
      },
    });
  }

  async reconcileExpired(organizationId: string) {
    const expired = await this.router.reconcileExpiredSessions(organizationId);
    return { expired, mode: "SIMULATED" as const };
  }

  async revoke(id: string, organizationId: string) {
    const session = await this.prisma.networkSession.findFirst({
      where: {
        id,
        location: { organizationId, deletedAt: null },
        status: SessionStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!session) return { revoked: false };
    await this.router.revokeAccess(session.id);
    return { revoked: true };
  }
}
