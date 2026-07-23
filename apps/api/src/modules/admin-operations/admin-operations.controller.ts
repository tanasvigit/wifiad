import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { MembershipScope } from "@prisma/client";
import type { FastifyRequest } from "fastify";
import type { AuthenticatedAdmin } from "../../common/auth/auth.types";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../../database/prisma.service";
import { AdPlaylistService } from "../portal/ad-playlist.service";
import {
  CreateAdvertisementDto,
  CreateCampaignDto,
  CreateLocationDto,
  CreateStaffDto,
  ReorderAdvertisementsDto,
  UpdateAdvertisementDto,
  UpdateCampaignDto,
  UpdateLocationDto,
  UpdateOrganizationDto,
  UpdateStaffDto,
} from "./dto/admin-operations.dto";

@ApiTags("Admin operations")
@ApiBearerAuth()
@Controller()
export class AdminOperationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly playlist: AdPlaylistService,
  ) {}

  @Get("organizations/current")
  @RequirePermissions("organizations:read")
  organization(@Req() request: FastifyRequest) {
    return this.prisma.organization.findFirst({
      where: { id: this.identity(request).organizationId, deletedAt: null },
    });
  }

  @Patch("organizations/current")
  @RequirePermissions("organizations:write")
  async updateOrganization(
    @Body() dto: UpdateOrganizationDto,
    @Req() request: FastifyRequest,
  ) {
    const identity = this.identity(request);
    const organization = await this.prisma.organization.update({
      where: { id: identity.organizationId },
      data: { ...dto, updatedById: identity.sub },
    });
    await this.record(
      identity,
      "organizations",
      "Organization",
      organization.id,
      "UPDATE",
    );
    return organization;
  }

  @Get("locations")
  @RequirePermissions("locations:read")
  locations(@Req() request: FastifyRequest) {
    return this.prisma.location.findMany({
      where: { organizationId: this.identity(request).organizationId, deletedAt: null },
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        timezone: true,
        isActive: true,
        adSlotSeconds: true,
        sessionIntervalSeconds: true,
        _count: { select: { routers: true, memberships: true } },
      },
    });
  }

  @Post("locations")
  @RequirePermissions("locations:write")
  async createLocation(@Body() dto: CreateLocationDto, @Req() request: FastifyRequest) {
    const identity = this.identity(request);
    const location = await this.prisma.location.create({
      data: {
        ...dto,
        organizationId: identity.organizationId,
        createdById: identity.sub,
        updatedById: identity.sub,
      },
    });
    await this.record(identity, "locations", "Location", location.id, "CREATE");
    return location;
  }

  @Patch("locations/:id")
  @RequirePermissions("locations:write")
  async updateLocation(
    @Param("id") id: string,
    @Body() dto: UpdateLocationDto,
    @Req() request: FastifyRequest,
  ) {
    const identity = this.identity(request);
    await this.locationInOrganization(id, identity.organizationId);
    if (dto.adSlotSeconds != null) {
      const oversized = await this.prisma.locationAdvertisement.findFirst({
        where: {
          locationId: id,
          isActive: true,
          advertisement: {
            status: "APPROVED",
            deletedAt: null,
            durationSeconds: { gt: dto.adSlotSeconds },
          },
        },
        include: { advertisement: { select: { name: true, durationSeconds: true } } },
      });
      if (oversized) {
        throw new BadRequestException(
          `Cannot set watch window to ${dto.adSlotSeconds}s: "${oversized.advertisement.name}" is ${oversized.advertisement.durationSeconds}s. Shorten or archive that ad first.`,
        );
      }
    }
    const location = await this.prisma.location.update({
      where: { id },
      data: { ...dto, updatedById: identity.sub },
    });
    await this.record(identity, "locations", "Location", id, "UPDATE");
    return location;
  }

  @Delete("locations/:id")
  @RequirePermissions("locations:write")
  async deleteLocation(@Param("id") id: string, @Req() request: FastifyRequest) {
    const identity = this.identity(request);
    await this.locationInOrganization(id, identity.organizationId);
    await this.prisma.location.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false, updatedById: identity.sub },
    });
    await this.record(identity, "locations", "Location", id, "DELETE");
    return { id };
  }

  @Get("guests")
  @RequirePermissions("users:read")
  guests(@Req() request: FastifyRequest) {
    return this.prisma.guestUser.findMany({
      where: { organizationId: this.identity(request).organizationId, deletedAt: null },
      orderBy: { updatedAt: "desc" },
      include: {
        _count: { select: { devices: true, sessions: true, playbacks: true } },
      },
    });
  }

  @Patch("guests/:id/block")
  @RequirePermissions("users:write")
  async setGuestBlocked(
    @Param("id") id: string,
    @Body() body: { isBlocked: boolean },
    @Req() request: FastifyRequest,
  ) {
    const identity = this.identity(request);
    const guest = await this.prisma.guestUser.findFirst({
      where: { id, organizationId: identity.organizationId, deletedAt: null },
    });
    if (!guest) throw new NotFoundException("Guest user not found");
    const updated = await this.prisma.guestUser.update({
      where: { id },
      data: {
        isBlocked: body.isBlocked,
        blockedAt: body.isBlocked ? new Date() : null,
        updatedById: identity.sub,
      },
    });
    await this.record(identity, "guests", "GuestUser", id, "UPDATE");
    return updated;
  }

  @Get("staff")
  @RequirePermissions("users:read")
  staff(@Req() request: FastifyRequest) {
    return this.prisma.membership.findMany({
      where: { organizationId: this.identity(request).organizationId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      include: {
        adminUser: {
          select: { id: true, email: true, displayName: true, isActive: true },
        },
        role: { select: { id: true, code: true, name: true } },
        location: { select: { id: true, name: true } },
      },
    });
  }

  @Get("staff/roles")
  @RequirePermissions("users:read")
  roles() {
    return this.prisma.role.findMany({
      where: { deletedAt: null },
      select: { id: true, code: true, name: true, description: true },
      orderBy: { name: "asc" },
    });
  }

  @Post("staff")
  @RequirePermissions("users:write")
  async createStaff(@Body() dto: CreateStaffDto, @Req() request: FastifyRequest) {
    const identity = this.identity(request);
    await this.validateStaffAssignment(dto, identity.organizationId);
    const user = await this.prisma.adminUser.upsert({
      where: { email: dto.email.toLowerCase() },
      create: {
        email: dto.email.toLowerCase(),
        displayName: dto.displayName,
        createdById: identity.sub,
        updatedById: identity.sub,
      },
      update: {
        displayName: dto.displayName,
        isActive: true,
        deletedAt: null,
        updatedById: identity.sub,
      },
    });
    const membership = await this.prisma.membership.create({
      data: {
        adminUserId: user.id,
        organizationId: identity.organizationId,
        roleId: dto.roleId,
        scope: dto.scope,
        locationId: dto.scope === MembershipScope.LOCATION ? dto.locationId : null,
        createdById: identity.sub,
        updatedById: identity.sub,
      },
      include: {
        adminUser: {
          select: { id: true, email: true, displayName: true, isActive: true },
        },
        role: { select: { id: true, code: true, name: true } },
        location: { select: { id: true, name: true } },
      },
    });
    await this.record(identity, "staff", "Membership", membership.id, "CREATE");
    return membership;
  }

  @Patch("staff/:id")
  @RequirePermissions("users:write")
  async updateStaff(
    @Param("id") id: string,
    @Body() dto: UpdateStaffDto,
    @Req() request: FastifyRequest,
  ) {
    const identity = this.identity(request);
    const membership = await this.membershipInOrganization(id, identity.organizationId);
    const scope = dto.scope ?? membership.scope;
    const locationId =
      scope === MembershipScope.LOCATION
        ? (dto.locationId ?? membership.locationId)
        : null;
    await this.validateStaffAssignment(
      {
        ...dto,
        roleId: dto.roleId ?? membership.roleId,
        scope,
        locationId: locationId ?? undefined,
      },
      identity.organizationId,
    );
    const updated = await this.prisma.membership.update({
      where: { id },
      data: { ...dto, scope, locationId, updatedById: identity.sub },
    });
    await this.record(identity, "staff", "Membership", id, "UPDATE");
    return updated;
  }

  @Delete("staff/:id")
  @RequirePermissions("users:write")
  async deleteStaff(@Param("id") id: string, @Req() request: FastifyRequest) {
    const identity = this.identity(request);
    await this.membershipInOrganization(id, identity.organizationId);
    await this.prisma.membership.update({
      where: { id },
      data: { deletedAt: new Date(), updatedById: identity.sub },
    });
    await this.record(identity, "staff", "Membership", id, "DELETE");
    return { id };
  }

  @Get("campaigns")
  @RequirePermissions("advertisements:read")
  campaigns(@Req() request: FastifyRequest) {
    return this.prisma.campaign.findMany({
      where: { organizationId: this.identity(request).organizationId, deletedAt: null },
      orderBy: { updatedAt: "desc" },
      include: { _count: { select: { advertisements: true } } },
    });
  }

  @Post("campaigns")
  @RequirePermissions("advertisements:write")
  async createCampaign(@Body() dto: CreateCampaignDto, @Req() request: FastifyRequest) {
    this.validateCampaignDates(dto.startsAt, dto.endsAt);
    const identity = this.identity(request);
    const campaign = await this.prisma.campaign.create({
      data: {
        ...dto,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : undefined,
        organizationId: identity.organizationId,
        createdById: identity.sub,
        updatedById: identity.sub,
      },
    });
    await this.record(identity, "campaigns", "Campaign", campaign.id, "CREATE");
    return campaign;
  }

  @Patch("campaigns/:id")
  @RequirePermissions("advertisements:write")
  async updateCampaign(
    @Param("id") id: string,
    @Body() dto: UpdateCampaignDto,
    @Req() request: FastifyRequest,
  ) {
    const identity = this.identity(request);
    const campaign = await this.campaignInOrganization(id, identity.organizationId);
    this.validateCampaignDates(
      dto.startsAt ?? campaign.startsAt?.toISOString(),
      dto.endsAt ?? campaign.endsAt?.toISOString(),
    );
    const updated = await this.prisma.campaign.update({
      where: { id },
      data: {
        ...dto,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : undefined,
        updatedById: identity.sub,
      },
    });
    await this.record(identity, "campaigns", "Campaign", id, "UPDATE");
    return updated;
  }

  @Delete("campaigns/:id")
  @RequirePermissions("advertisements:write")
  async deleteCampaign(@Param("id") id: string, @Req() request: FastifyRequest) {
    const identity = this.identity(request);
    await this.campaignInOrganization(id, identity.organizationId);
    await this.prisma.campaign.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false, updatedById: identity.sub },
    });
    await this.record(identity, "campaigns", "Campaign", id, "DELETE");
    return { id };
  }

  @Get("advertisements")
  @RequirePermissions("advertisements:read")
  advertisements(@Req() request: FastifyRequest) {
    return this.prisma.advertisement.findMany({
      where: { organizationId: this.identity(request).organizationId, deletedAt: null },
      orderBy: { updatedAt: "desc" },
      include: {
        campaign: { select: { id: true, name: true } },
        locations: {
          select: {
            id: true,
            priority: true,
            isActive: true,
            location: { select: { id: true, name: true, code: true } },
          },
          orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
        },
        _count: { select: { playbacks: true } },
      },
    });
  }

  @Get("advertisements/slot-budget")
  @RequirePermissions("advertisements:read")
  async advertisementSlotBudget(
    @Req() request: FastifyRequest,
    @Query("locationId") locationId?: string,
  ) {
    const identity = this.identity(request);
    const location = locationId
      ? await this.prisma.location.findFirst({
          where: {
            id: locationId,
            organizationId: identity.organizationId,
            deletedAt: null,
          },
        })
      : await this.prisma.location.findFirst({
          where: {
            organizationId: identity.organizationId,
            deletedAt: null,
            isActive: true,
          },
          orderBy: { createdAt: "asc" },
        });
    if (!location) {
      return {
        locationId: null,
        adSlotSeconds: 30,
        sessionIntervalSeconds: 120,
        usedSeconds: 0,
        remainingSeconds: 30,
        totalAds: 0,
        batchesPerFullRotation: 0,
        nextCycleAds: 0,
        nextCycleSeconds: 0,
        advertisements: [],
      };
    }
    return this.playlist.getPlaylist(location.id);
  }

  @Post("advertisements")
  @RequirePermissions("advertisements:write")
  async createAdvertisement(
    @Body() dto: CreateAdvertisementDto,
    @Req() request: FastifyRequest,
  ) {
    const identity = this.identity(request);
    if (dto.campaignId) {
      await this.campaignInOrganization(dto.campaignId, identity.organizationId);
    }
    const locationId =
      dto.locationId ??
      (
        await this.prisma.location.findFirst({
          where: { organizationId: identity.organizationId, deletedAt: null, isActive: true },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        })
      )?.id;
    if (!locationId) throw new BadRequestException("Create a location before publishing ads");
    await this.locationInOrganization(locationId, identity.organizationId);

    const slot = await this.playlist.getLocationSlot(locationId);
    const slotSeconds = slot?.adSlotSeconds ?? 30;
    if (dto.durationSeconds > slotSeconds) {
      throw new BadRequestException(
        `Each ad must fit in the ${slotSeconds}s watch window. This ad is ${dto.durationSeconds}s. Shorten it or raise the watch window.`,
      );
    }

    const status = dto.status ?? "APPROVED";
    const maxPriority = await this.prisma.locationAdvertisement.aggregate({
      where: { locationId },
      _max: { priority: true },
    });
    const nextPriority = (maxPriority._max.priority ?? 0) + 10;
    const advertisement = await this.prisma.$transaction(async (tx) => {
      const created = await tx.advertisement.create({
        data: {
          organizationId: identity.organizationId,
          campaignId: dto.campaignId,
          name: dto.name,
          mediaType: dto.mediaType,
          mediaUrl: dto.mediaUrl,
          durationSeconds: dto.durationSeconds,
          status,
          approvedAt: status === "APPROVED" ? new Date() : null,
          approvedById: status === "APPROVED" ? identity.sub : null,
          createdById: identity.sub,
          updatedById: identity.sub,
        },
      });
      await tx.locationAdvertisement.create({
        data: {
          locationId,
          advertisementId: created.id,
          priority: nextPriority,
          isActive: true,
        },
      });
      return created;
    });
    await this.record(identity, "advertisements", "Advertisement", advertisement.id, "CREATE");
    return advertisement;
  }

  @Post("advertisements/reorder")
  @RequirePermissions("advertisements:write")
  async reorderAdvertisements(
    @Body() dto: ReorderAdvertisementsDto,
    @Req() request: FastifyRequest,
  ) {
    const identity = this.identity(request);
    await this.locationInOrganization(dto.locationId, identity.organizationId);
    if (dto.advertisementIds.length === 0) {
      throw new BadRequestException("Provide at least one advertisement id");
    }
    const assignments = await this.prisma.locationAdvertisement.findMany({
      where: {
        locationId: dto.locationId,
        advertisementId: { in: dto.advertisementIds },
        advertisement: {
          organizationId: identity.organizationId,
          deletedAt: null,
        },
      },
      select: { id: true, advertisementId: true },
    });
    if (assignments.length !== dto.advertisementIds.length) {
      throw new BadRequestException(
        "One or more advertisements are not assigned to this location",
      );
    }
    const byAdId = new Map(
      assignments.map((row) => [row.advertisementId, row.id] as const),
    );
    const total = dto.advertisementIds.length;
    await this.prisma.$transaction(
      dto.advertisementIds.map((advertisementId, index) =>
        this.prisma.locationAdvertisement.update({
          where: { id: byAdId.get(advertisementId)! },
          data: { priority: (total - index) * 10 },
        }),
      ),
    );
    await this.record(identity, "advertisements", "Location", dto.locationId, "UPDATE");
    return { locationId: dto.locationId, ordered: dto.advertisementIds.length };
  }

  @Patch("advertisements/:id")
  @RequirePermissions("advertisements:write")
  async updateAdvertisement(
    @Param("id") id: string,
    @Body() dto: UpdateAdvertisementDto,
    @Req() request: FastifyRequest,
  ) {
    const identity = this.identity(request);
    await this.advertisementInOrganization(id, identity.organizationId);
    if (dto.campaignId) {
      await this.campaignInOrganization(dto.campaignId, identity.organizationId);
    }

    const existingAssignment = await this.prisma.locationAdvertisement.findFirst({
      where: { advertisementId: id },
      orderBy: { updatedAt: "desc" },
    });
    const targetLocationId = dto.locationId ?? existingAssignment?.locationId;
    if (dto.durationSeconds != null && targetLocationId) {
      const slot = await this.playlist.getLocationSlot(targetLocationId);
      const slotSeconds = slot?.adSlotSeconds ?? 30;
      if (dto.durationSeconds > slotSeconds) {
        throw new BadRequestException(
          `Each ad must fit in the ${slotSeconds}s watch window. This duration is ${dto.durationSeconds}s.`,
        );
      }
    }
    if (dto.locationId) {
      await this.locationInOrganization(dto.locationId, identity.organizationId);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const advertisement = await tx.advertisement.update({
        where: { id },
        data: {
          name: dto.name,
          mediaType: dto.mediaType,
          mediaUrl: dto.mediaUrl,
          durationSeconds: dto.durationSeconds,
          campaignId: dto.campaignId,
          status: dto.status,
          approvedAt: dto.status === "APPROVED" ? new Date() : undefined,
          approvedById: dto.status === "APPROVED" ? identity.sub : undefined,
          updatedById: identity.sub,
        },
      });

      if (existingAssignment && (dto.locationId || dto.priority != null || dto.playlistActive != null)) {
        if (dto.locationId && dto.locationId !== existingAssignment.locationId) {
          await tx.locationAdvertisement.updateMany({
            where: { advertisementId: id, locationId: { not: dto.locationId } },
            data: { isActive: false },
          });
          await tx.locationAdvertisement.upsert({
            where: {
              locationId_advertisementId: {
                locationId: dto.locationId,
                advertisementId: id,
              },
            },
            create: {
              locationId: dto.locationId,
              advertisementId: id,
              priority: dto.priority ?? existingAssignment.priority,
              isActive: dto.playlistActive ?? true,
            },
            update: {
              priority: dto.priority ?? existingAssignment.priority,
              isActive: dto.playlistActive ?? true,
            },
          });
        } else {
          await tx.locationAdvertisement.update({
            where: { id: existingAssignment.id },
            data: {
              priority: dto.priority,
              isActive: dto.playlistActive,
            },
          });
        }
      }

      return advertisement;
    });
    await this.record(identity, "advertisements", "Advertisement", id, "UPDATE");
    return updated;
  }

  @Delete("advertisements/:id")
  @RequirePermissions("advertisements:write")
  async deleteAdvertisement(@Param("id") id: string, @Req() request: FastifyRequest) {
    const identity = this.identity(request);
    await this.advertisementInOrganization(id, identity.organizationId);
    await this.prisma.advertisement.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        status: "ARCHIVED",
        updatedById: identity.sub,
      },
    });
    await this.prisma.locationAdvertisement.updateMany({
      where: { advertisementId: id },
      data: { isActive: false },
    });
    await this.record(identity, "advertisements", "Advertisement", id, "DELETE");
    return { id };
  }

  private identity(request: FastifyRequest): AuthenticatedAdmin {
    return request.user as AuthenticatedAdmin;
  }

  private async locationInOrganization(id: string, organizationId: string) {
    const location = await this.prisma.location.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!location) throw new NotFoundException("Location not found");
    return location;
  }

  private async membershipInOrganization(id: string, organizationId: string) {
    const membership = await this.prisma.membership.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!membership) throw new NotFoundException("Staff membership not found");
    return membership;
  }

  private async campaignInOrganization(id: string, organizationId: string) {
    const campaign = await this.prisma.campaign.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!campaign) throw new NotFoundException("Campaign not found");
    return campaign;
  }

  private async advertisementInOrganization(id: string, organizationId: string) {
    const advertisement = await this.prisma.advertisement.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    if (!advertisement) throw new NotFoundException("Advertisement not found");
    return advertisement;
  }

  private async validateStaffAssignment(
    dto: Pick<CreateStaffDto, "roleId" | "scope" | "locationId">,
    organizationId: string,
  ) {
    const role = await this.prisma.role.findFirst({
      where: { id: dto.roleId, deletedAt: null },
    });
    if (!role) throw new BadRequestException("Role is unavailable");
    if (dto.scope === MembershipScope.LOCATION && !dto.locationId) {
      throw new BadRequestException("Location-scoped staff require a location");
    }
    if (dto.scope === MembershipScope.ORGANIZATION && dto.locationId) {
      throw new BadRequestException(
        "Organization-scoped staff cannot target a location",
      );
    }
    if (dto.locationId)
      await this.locationInOrganization(dto.locationId, organizationId);
  }

  private validateCampaignDates(startsAt?: string, endsAt?: string) {
    if (startsAt && endsAt && new Date(startsAt) > new Date(endsAt)) {
      throw new BadRequestException("Campaign end must follow its start");
    }
  }

  private record(
    identity: AuthenticatedAdmin,
    module: string,
    entityType: string,
    entityId: string,
    action: "CREATE" | "UPDATE" | "DELETE",
  ) {
    return this.audit.record({
      organizationId: identity.organizationId,
      actorId: identity.sub,
      action,
      module,
      entityType,
      entityId,
    });
  }
}
