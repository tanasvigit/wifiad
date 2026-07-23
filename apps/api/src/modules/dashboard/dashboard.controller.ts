import { Controller, Get, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { FastifyRequest } from "fastify";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import type { AuthenticatedAdmin } from "../../common/auth/auth.types";
import { PrismaService } from "../../database/prisma.service";

@ApiTags("Dashboard")
@ApiBearerAuth()
@Controller("dashboard")
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("summary")
  @RequirePermissions("analytics:read")
  async summary(@Req() request: FastifyRequest) {
    const identity = request.user as AuthenticatedAdmin;
    const scope = identity.organizationId;
    const [locations, guests, routers, recentAudit] = await Promise.all([
      this.prisma.location.count({
        where: {
          organizationId: scope,
          deletedAt: null,
          ...(identity.membershipId ? {} : {}),
        },
      }),
      this.prisma.guestUser.count({
        where: { organizationId: scope, deletedAt: null },
      }),
      this.prisma.router.count({
        where: {
          location: { organizationId: scope },
          deletedAt: null,
          status: "ACTIVE",
        },
      }),
      this.prisma.auditLog.findMany({
        where: { organizationId: scope },
        orderBy: { createdAt: "desc" },
        take: 8,
      }),
    ]);
    return { locations, guests, activeRouters: routers, recentAudit };
  }
}
