import { Controller, Get, Query, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import type { AuthenticatedAdmin } from "../../common/auth/auth.types";
import { PrismaService } from "../../database/prisma.service";

@Controller("audit-logs")
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions("audit:read")
  async list(
    @Req() request: FastifyRequest,
    @Query("module") module?: string,
    @Query("take") take = "50",
  ) {
    const identity = request.user as AuthenticatedAdmin;
    return this.prisma.auditLog.findMany({
      where: { organizationId: identity.organizationId, ...(module ? { module } : {}) },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(Number(take) || 50, 1), 100),
      include: { actor: { select: { displayName: true, email: true } } },
    });
  }
}
