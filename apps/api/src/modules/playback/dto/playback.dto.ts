import { IsInt, IsUUID, Max, Min } from "class-validator";

export class StartPlaybackDto {
  @IsUUID()
  advertisementId!: string;
}

export class PlaybackHeartbeatDto {
  @IsUUID()
  playbackId!: string;

  @IsInt()
  @Min(0)
  watchedSeconds!: number;
}

export class CompletePlaybackDto {
  @IsUUID()
  playbackId!: string;

  @IsInt()
  @Min(0)
  @Max(100)
  percentComplete!: number;
}

export class ClickPlaybackDto {
  @IsUUID()
  playbackId!: string;
}
