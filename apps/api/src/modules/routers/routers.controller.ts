import { Controller, Get, NotFoundException, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import type { AuthenticatedAdmin } from "../../common/auth/auth.types";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { SimulatedRouterAdapter } from "../../integrations/router/simulated-router.adapter";
import { PrismaService } from "../../database/prisma.service";

@Controller("routers")
export class RoutersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly router: SimulatedRouterAdapter,
  ) {}

  @Get()
  @RequirePermissions("routers:read")
  list(@Req() request: FastifyRequest) {
    const identity = request.user as AuthenticatedAdmin;
    return this.prisma.router.findMany({
      where: {
        deletedAt: null,
        location: { organizationId: identity.organizationId, deletedAt: null },
      },
      orderBy: [{ location: { name: "asc" } }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        type: true,
        status: true,
        lastCheckedAt: true,
        location: { select: { id: true, name: true, isActive: true } },
      },
    });
  }

  @Post(":id/health-check")
  @RequirePermissions("routers:write")
  async healthCheck(@Param("id") id: string, @Req() request: FastifyRequest) {
    const identity = request.user as AuthenticatedAdmin;
    const router = await this.prisma.router.findFirst({
      where: {
        id,
        deletedAt: null,
        location: { organizationId: identity.organizationId, deletedAt: null },
      },
      select: { id: true },
    });
    if (!router) throw new NotFoundException("Router not found");
    return this.router.checkRouterHealth(router.id);
  }
}
