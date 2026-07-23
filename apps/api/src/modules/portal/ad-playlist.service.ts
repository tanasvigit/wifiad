import { Injectable } from "@nestjs/common";
import { PlaybackStatus, type Advertisement } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";

export type PlaylistBatch = {
  locationId: string;
  adSlotSeconds: number;
  sessionIntervalSeconds: number;
  /** Full ordered inventory. */
  allAdvertisements: Advertisement[];
  /** Ads in this response: full list for admin, rotated batch for guest cycle. */
  advertisements: Advertisement[];
  usedSeconds: number;
  remainingSeconds: number;
  cursorStart: number;
  nextCursor: number;
  totalAds: number;
  batchesPerFullRotation: number;
  nextCycleAds: number;
  nextCycleSeconds: number;
};

@Injectable()
export class AdPlaylistService {
  constructor(private readonly prisma: PrismaService) {}

  async getLocationSlot(locationId: string) {
    return this.prisma.location.findFirst({
      where: { id: locationId, deletedAt: null },
      select: {
        id: true,
        name: true,
        adSlotSeconds: true,
        sessionIntervalSeconds: true,
      },
    });
  }

  async listActiveAds(locationId: string) {
    const assignments = await this.prisma.locationAdvertisement.findMany({
      where: {
        locationId,
        isActive: true,
        advertisement: { status: "APPROVED", deletedAt: null },
      },
      include: { advertisement: true },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
    });
    return assignments.map((assignment) => assignment.advertisement);
  }

  /**
   * Pack ads from `cursor` until the watch window is full (playlist order).
   * Ads longer than the window are skipped so rotation can continue.
   */
  pickBatch(
    ads: Advertisement[],
    cursor: number,
    adSlotSeconds: number,
  ): { batch: Advertisement[]; cursorStart: number; nextCursor: number; usedSeconds: number } {
    if (ads.length === 0) {
      return { batch: [], cursorStart: 0, nextCursor: 0, usedSeconds: 0 };
    }
    const cursorStart = ((cursor % ads.length) + ads.length) % ads.length;
    const batch: Advertisement[] = [];
    let usedSeconds = 0;
    let consumed = 0;

    for (let i = 0; i < ads.length; i += 1) {
      const ad = ads[(cursorStart + i) % ads.length]!;
      if (ad.durationSeconds > adSlotSeconds) {
        if (batch.length === 0) {
          consumed += 1;
          continue;
        }
        break;
      }
      if (usedSeconds + ad.durationSeconds > adSlotSeconds) break;
      batch.push(ad);
      usedSeconds += ad.durationSeconds;
      consumed += 1;
    }

    if (batch.length === 0) {
      return {
        batch: [],
        cursorStart,
        nextCursor: (cursorStart + 1) % ads.length,
        usedSeconds: 0,
      };
    }

    return {
      batch,
      cursorStart,
      nextCursor: (cursorStart + consumed) % ads.length,
      usedSeconds,
    };
  }

  estimateBatchesPerRotation(ads: Advertisement[], adSlotSeconds: number) {
    if (ads.length === 0) return 0;
    let cursor = 0;
    let batches = 0;
    const guard = ads.length * 3;
    for (let i = 0; i < guard; i += 1) {
      const { batch, nextCursor } = this.pickBatch(ads, cursor, adSlotSeconds);
      if (batch.length === 0) break;
      batches += 1;
      cursor = nextCursor;
      if (cursor === 0) break;
    }
    return Math.max(1, batches);
  }

  /** Admin inventory view (all ads + rotation settings). */
  async getPlaylist(locationId: string): Promise<PlaylistBatch> {
    const location = await this.getLocationSlot(locationId);
    const allAdvertisements = location ? await this.listActiveAds(locationId) : [];
    const adSlotSeconds = location?.adSlotSeconds ?? 30;
    const sessionIntervalSeconds = location?.sessionIntervalSeconds ?? 120;
    const preview = this.pickBatch(allAdvertisements, 0, adSlotSeconds);
    return {
      locationId,
      adSlotSeconds,
      sessionIntervalSeconds,
      allAdvertisements,
      advertisements: allAdvertisements,
      usedSeconds: allAdvertisements.reduce((sum, ad) => sum + ad.durationSeconds, 0),
      remainingSeconds: Math.max(0, adSlotSeconds - preview.usedSeconds),
      cursorStart: 0,
      nextCursor: preview.nextCursor,
      totalAds: allAdvertisements.length,
      batchesPerFullRotation: this.estimateBatchesPerRotation(
        allAdvertisements,
        adSlotSeconds,
      ),
      nextCycleAds: preview.batch.length,
      nextCycleSeconds: preview.usedSeconds,
    };
  }

  /** Guest cycle: only the rotated batch that fits the watch window. */
  async getGuestCyclePlaylist(
    locationId: string,
    guestDeviceId: string,
  ): Promise<PlaylistBatch> {
    const location = await this.getLocationSlot(locationId);
    const allAdvertisements = location ? await this.listActiveAds(locationId) : [];
    const adSlotSeconds = location?.adSlotSeconds ?? 30;
    const sessionIntervalSeconds = location?.sessionIntervalSeconds ?? 120;
    const device = await this.prisma.guestDevice.findFirst({
      where: { id: guestDeviceId, deletedAt: null },
      select: { playlistCursor: true },
    });
    const cursor = device?.playlistCursor ?? 0;
    const picked = this.pickBatch(allAdvertisements, cursor, adSlotSeconds);

    return {
      locationId,
      adSlotSeconds,
      sessionIntervalSeconds,
      allAdvertisements,
      advertisements: picked.batch,
      usedSeconds: picked.usedSeconds,
      remainingSeconds: Math.max(0, adSlotSeconds - picked.usedSeconds),
      cursorStart: picked.cursorStart,
      nextCursor: picked.nextCursor,
      totalAds: allAdvertisements.length,
      batchesPerFullRotation: this.estimateBatchesPerRotation(
        allAdvertisements,
        adSlotSeconds,
      ),
      nextCycleAds: picked.batch.length,
      nextCycleSeconds: picked.usedSeconds,
    };
  }

  async advancePlaylistCursor(guestDeviceId: string, nextCursor: number) {
    await this.prisma.guestDevice.update({
      where: { id: guestDeviceId },
      data: { playlistCursor: nextCursor, lastSeenAt: new Date() },
    });
  }

  async completedAdIdsInCurrentCycle(guestUserId: string, advertisementIds: string[]) {
    if (advertisementIds.length === 0) return new Set<string>();
    const rows = await this.prisma.adPlayback.findMany({
      where: {
        guestUserId,
        advertisementId: { in: advertisementIds },
        status: PlaybackStatus.COMPLETED,
        networkSessionId: null,
      },
      select: { advertisementId: true },
      distinct: ["advertisementId"],
    });
    return new Set(rows.map((row) => row.advertisementId));
  }

  async abandonIncompleteStarts(guestUserId: string) {
    await this.prisma.adPlayback.updateMany({
      where: {
        guestUserId,
        networkSessionId: null,
        status: PlaybackStatus.STARTED,
      },
      data: { status: PlaybackStatus.ABANDONED },
    });
  }
}
