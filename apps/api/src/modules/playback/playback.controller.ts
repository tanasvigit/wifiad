import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { PlaybackStatus, SessionStatus } from "@prisma/client";
import { ConfigService } from "@nestjs/config";
import type { FastifyRequest } from "fastify";
import { GuestJwtAuthGuard } from "../../common/auth/guest-jwt-auth.guard";
import type { AuthenticatedGuest } from "../../common/auth/auth.types";
import { Public } from "../../common/public.decorator";
import { PrismaService } from "../../database/prisma.service";
import { SimulatedRouterAdapter } from "../../integrations/router/simulated-router.adapter";
import { AdPlaylistService } from "../portal/ad-playlist.service";
import {
  CompletePlaybackDto,
  ClickPlaybackDto,
  PlaybackHeartbeatDto,
  StartPlaybackDto,
} from "./dto/playback.dto";

@Public()
@UseGuards(GuestJwtAuthGuard)
@Controller("playback")
export class PlaybackController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly router: SimulatedRouterAdapter,
    private readonly config: ConfigService,
    private readonly playlist: AdPlaylistService,
  ) {}

  @Post("start")
  async start(@Body() dto: StartPlaybackDto, @Req() request: FastifyRequest) {
    const guest = request.user as AuthenticatedGuest;
    const cycle = await this.playlist.getGuestCyclePlaylist(
      guest.locationId,
      guest.deviceId,
    );
    const inCycle = cycle.advertisements.some((ad) => ad.id === dto.advertisementId);
    if (!inCycle) {
      throw new BadRequestException("Advertisement is not in the current rotation cycle");
    }
    const assignment = await this.prisma.locationAdvertisement.findFirst({
      where: {
        locationId: guest.locationId,
        advertisementId: dto.advertisementId,
        isActive: true,
        advertisement: { status: "APPROVED", deletedAt: null },
      },
      include: { advertisement: true },
    });
    if (!assignment) throw new BadRequestException("Advertisement is unavailable");
    return this.prisma.adPlayback.create({
      data: {
        advertisementId: dto.advertisementId,
        guestUserId: guest.sub,
        expiresAt: new Date(
          Date.now() + (assignment.advertisement.durationSeconds + 60) * 1000,
        ),
      },
    });
  }

  @Post("heartbeat")
  async heartbeat(@Body() dto: PlaybackHeartbeatDto, @Req() request: FastifyRequest) {
    const guest = request.user as AuthenticatedGuest;
    const playback = await this.prisma.adPlayback.findFirst({
      where: {
        id: dto.playbackId,
        guestUserId: guest.sub,
        status: "STARTED",
        expiresAt: { gt: new Date() },
      },
      include: { advertisement: true },
    });
    if (
      !playback ||
      dto.watchedSeconds < playback.watchedSeconds ||
      dto.watchedSeconds > playback.advertisement.durationSeconds
    ) {
      throw new BadRequestException("Invalid playback heartbeat");
    }
    return this.prisma.adPlayback.update({
      where: { id: playback.id },
      data: {
        watchedSeconds: dto.watchedSeconds,
        percentComplete: Math.min(
          99,
          Math.floor(
            (dto.watchedSeconds / playback.advertisement.durationSeconds) * 100,
          ),
        ),
      },
    });
  }

  @Post("complete")
  async complete(@Body() dto: CompletePlaybackDto, @Req() request: FastifyRequest) {
    const guest = request.user as AuthenticatedGuest;
    const playback = await this.prisma.adPlayback.findFirst({
      where: {
        id: dto.playbackId,
        guestUserId: guest.sub,
        status: "STARTED",
        expiresAt: { gt: new Date() },
      },
      include: { advertisement: true },
    });
    if (
      !playback ||
      playback.watchedSeconds < playback.advertisement.durationSeconds ||
      dto.percentComplete < playback.advertisement.minCompletionPercent
    ) {
      throw new BadRequestException("Advertisement playback is incomplete");
    }

    const now = new Date();
    const marked = await this.prisma.adPlayback.updateMany({
      where: {
        id: playback.id,
        guestUserId: guest.sub,
        status: PlaybackStatus.STARTED,
        expiresAt: { gt: now },
        watchedSeconds: { gte: playback.advertisement.durationSeconds },
      },
      data: {
        status: PlaybackStatus.COMPLETED,
        percentComplete: 100,
        watchedSeconds: playback.advertisement.durationSeconds,
        completedAt: now,
      },
    });
    if (marked.count !== 1) {
      throw new BadRequestException("Advertisement playback is incomplete");
    }

    const cycle = await this.playlist.getGuestCyclePlaylist(
      guest.locationId,
      guest.deviceId,
    );
    const completed = await this.playlist.completedAdIdsInCurrentCycle(
      guest.sub,
      cycle.advertisements.map((ad) => ad.id),
    );
    const remaining = cycle.advertisements.filter((ad) => !completed.has(ad.id));
    const nextAdvertisement = remaining[0] ?? null;

    if (nextAdvertisement) {
      return {
        session: null,
        sessionGranted: false,
        nextAdvertisement,
        remainingInPlaylist: remaining.length,
        playlistTotal: cycle.advertisements.length,
        inventoryTotal: cycle.totalAds,
        batchesPerFullRotation: cycle.batchesPerFullRotation,
        adSlotSeconds: cycle.adSlotSeconds,
        sessionIntervalSeconds: cycle.sessionIntervalSeconds,
        simulated: true,
      };
    }

    const device = await this.prisma.guestDevice.findFirstOrThrow({
      where: { id: guest.deviceId, guestUserId: guest.sub, deletedAt: null },
    });
    const sessionDurationSeconds = cycle.sessionIntervalSeconds;
    const sessionDurationMs = sessionDurationSeconds * 1000;
    const expiresAt = new Date(now.getTime() + sessionDurationMs);
    const session = await this.prisma.$transaction(async (tx) => {
      const existingSession = await tx.networkSession.findFirst({
        where: {
          guestUserId: guest.sub,
          guestDeviceId: device.id,
          locationId: guest.locationId,
          status: {
            in: [SessionStatus.ACTIVE, SessionStatus.EXPIRED],
          },
        },
        orderBy: { updatedAt: "desc" },
      });
      const created = existingSession
        ? await tx.networkSession.update({
            where: { id: existingSession.id },
            data: {
              status: SessionStatus.ACTIVE,
              expiresAt,
              lastSeenAt: now,
              revokedAt: null,
              reminderSentAt: null,
            },
          })
        : await tx.networkSession.create({
            data: {
              guestUserId: guest.sub,
              guestDeviceId: device.id,
              locationId: guest.locationId,
              macAddress: device.macAddress ?? "unknown",
              expiresAt,
              lastSeenAt: now,
              status: SessionStatus.ACTIVE,
              reminderSentAt: null,
            },
          });
      await tx.adPlayback.updateMany({
        where: {
          guestUserId: guest.sub,
          networkSessionId: null,
          status: PlaybackStatus.COMPLETED,
          advertisementId: { in: cycle.advertisements.map((ad) => ad.id) },
        },
        data: { networkSessionId: created.id },
      });
      await tx.guestDevice.update({
        where: { id: device.id },
        data: { playlistCursor: cycle.nextCursor, lastSeenAt: now },
      });
      return created;
    });
    await this.router.grantAccess({
      sessionId: session.id,
      macAddress: session.macAddress,
      expiresAt: session.expiresAt,
    });
    return {
      session,
      sessionGranted: true,
      nextAdvertisement: null,
      remainingInPlaylist: 0,
      playlistTotal: cycle.advertisements.length,
      inventoryTotal: cycle.totalAds,
      batchesPerFullRotation: cycle.batchesPerFullRotation,
      adSlotSeconds: cycle.adSlotSeconds,
      sessionIntervalSeconds: sessionDurationSeconds,
      simulated: true,
      sessionDurationSeconds,
      heartbeatIntervalSeconds: this.config.getOrThrow<number>(
        "PORTAL_HEARTBEAT_INTERVAL_SECONDS",
      ),
      portalMustStayOpen: true,
    };
  }

  @Post("click")
  async click(@Body() dto: ClickPlaybackDto, @Req() request: FastifyRequest) {
    const guest = request.user as AuthenticatedGuest;
    const playback = await this.prisma.adPlayback.findFirst({
      where: {
        id: dto.playbackId,
        guestUserId: guest.sub,
        status: { in: [PlaybackStatus.STARTED, PlaybackStatus.COMPLETED] },
      },
    });
    if (!playback) throw new BadRequestException("Playback is unavailable");
    if (playback.clicked) return playback;
    return this.prisma.adPlayback.update({
      where: { id: playback.id },
      data: { clicked: true, clickedAt: new Date() },
    });
  }
}
