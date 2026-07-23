import { Controller, Get, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import type { AuthenticatedAdmin } from "../../common/auth/auth.types";
import { PrismaService } from "../../database/prisma.service";

@Controller("analytics")
export class AnalyticsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("advertisements")
  @RequirePermissions("analytics:read")
  async advertisements(@Req() request: FastifyRequest) {
    const identity = request.user as AuthenticatedAdmin;
    const organizationId = identity.organizationId;
    const where = { advertisement: { organizationId, deletedAt: null } };

    const [views, completed, clicks, guests, watchTime, grouped] = await Promise.all([
      this.prisma.adPlayback.count({ where }),
      this.prisma.adPlayback.count({ where: { ...where, status: "COMPLETED" } }),
      this.prisma.adPlayback.count({ where: { ...where, clicked: true } }),
      this.prisma.guestUser.count({ where: { organizationId, deletedAt: null } }),
      this.prisma.adPlayback.aggregate({ where, _avg: { watchedSeconds: true } }),
      this.prisma.adPlayback.groupBy({
        by: ["advertisementId"],
        where,
        _count: { _all: true },
        orderBy: { _count: { advertisementId: "desc" } },
        take: 10,
      }),
    ]);

    const creatives = await this.prisma.advertisement.findMany({
      where: {
        organizationId,
        deletedAt: null,
        id: { in: grouped.map((entry) => entry.advertisementId) },
      },
      select: { id: true, name: true, mediaType: true, status: true },
    });
    const creativeMap = new Map(creatives.map((creative) => [creative.id, creative]));

    const clickByAd = await this.prisma.adPlayback.groupBy({
      by: ["advertisementId"],
      where: { ...where, clicked: true },
      _count: { _all: true },
    });
    const clickMap = new Map(
      clickByAd.map((entry) => [entry.advertisementId, entry._count._all]),
    );
    const completedByAd = await this.prisma.adPlayback.groupBy({
      by: ["advertisementId"],
      where: { ...where, status: "COMPLETED" },
      _count: { _all: true },
    });
    const completedMap = new Map(
      completedByAd.map((entry) => [entry.advertisementId, entry._count._all]),
    );

    return {
      views,
      completions: completed,
      clicks,
      guests,
      completionRate: views ? Math.round((completed / views) * 10_000) / 100 : 0,
      clickRate: views ? Math.round((clicks / views) * 10_000) / 100 : 0,
      averageWatchSeconds: watchTime._avg.watchedSeconds ?? 0,
      topCreatives: grouped.map((entry) => {
        const creative = creativeMap.get(entry.advertisementId);
        return {
          advertisementId: entry.advertisementId,
          name: creative?.name ?? "Unknown advertisement",
          mediaType: creative?.mediaType ?? "IMAGE",
          status: creative?.status ?? "ARCHIVED",
          plays: entry._count._all,
          completions: completedMap.get(entry.advertisementId) ?? 0,
          clicks: clickMap.get(entry.advertisementId) ?? 0,
        };
      }),
    };
  }
}
