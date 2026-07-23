import { Body, Controller, Get, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { GuestJwtAuthGuard } from "../../common/auth/guest-jwt-auth.guard";
import { Public } from "../../common/public.decorator";
import type { AuthenticatedGuest } from "../../common/auth/auth.types";
import { AdPlaylistService } from "./ad-playlist.service";
import { PortalService } from "./portal.service";
import { PushNotificationService } from "./push-notification.service";
import { PushSubscribeDto } from "./dto/push-subscribe.dto";

@Public()
@Controller("portal")
export class PortalController {
  constructor(
    private readonly portal: PortalService,
    private readonly push: PushNotificationService,
    private readonly playlist: AdPlaylistService,
  ) {}

  @Get("location")
  resolveLocation(
    @Query("locationId") locationId?: string,
    @Query("code") code?: string,
  ) {
    return this.portal.resolveLocation({ locationId, code });
  }

  @Get("push/vapid-public-key")
  vapidPublicKey() {
    return this.push.getPublicKey();
  }

  @Post("push/subscribe")
  @UseGuards(GuestJwtAuthGuard)
  subscribe(@Body() dto: PushSubscribeDto, @Req() request: FastifyRequest) {
    return this.push.subscribe(
      request.user as AuthenticatedGuest,
      dto,
      request.headers["user-agent"],
    );
  }

  @Get("next-ad")
  @UseGuards(GuestJwtAuthGuard)
  async nextAd(@Req() request: FastifyRequest) {
    const guest = request.user as AuthenticatedGuest;
    const cycle = await this.playlist.getGuestCyclePlaylist(
      guest.locationId,
      guest.deviceId,
    );
    const completed = await this.playlist.completedAdIdsInCurrentCycle(
      guest.sub,
      cycle.advertisements.map((ad) => ad.id),
    );
    const remaining = cycle.advertisements.filter((ad) => !completed.has(ad.id));
    if (remaining.length === cycle.advertisements.length) {
      await this.playlist.abandonIncompleteStarts(guest.sub);
    }
    const advertisement = remaining[0] ?? null;
    return {
      advertisement,
      advertisements: cycle.advertisements,
      adSlotSeconds: cycle.adSlotSeconds,
      sessionIntervalSeconds: cycle.sessionIntervalSeconds,
      usedSeconds: cycle.usedSeconds,
      remainingInPlaylist: remaining.length,
      playlistPosition:
        cycle.advertisements.length === 0
          ? 0
          : cycle.advertisements.length - remaining.length + (advertisement ? 1 : 0),
      playlistTotal: cycle.advertisements.length,
      inventoryTotal: cycle.totalAds,
      batchesPerFullRotation: cycle.batchesPerFullRotation,
    };
  }

  @Get("ad-playlist")
  @UseGuards(GuestJwtAuthGuard)
  async adPlaylist(@Req() request: FastifyRequest) {
    const guest = request.user as AuthenticatedGuest;
    return this.playlist.getGuestCyclePlaylist(guest.locationId, guest.deviceId);
  }

  @Get("session")
  @UseGuards(GuestJwtAuthGuard)
  currentSession(@Req() request: FastifyRequest) {
    return this.portal.getCurrentSession(request.user as AuthenticatedGuest);
  }

  @Post("session/heartbeat")
  @UseGuards(GuestJwtAuthGuard)
  heartbeat(@Req() request: FastifyRequest) {
    return this.portal.heartbeat(request.user as AuthenticatedGuest);
  }

  @Post("session/disconnect")
  @UseGuards(GuestJwtAuthGuard)
  disconnect(@Req() request: FastifyRequest) {
    return this.portal.disconnect(request.user as AuthenticatedGuest);
  }
}
