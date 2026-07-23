import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { AdvertisementMediaType, AdvertisementStatus, MembershipScope } from "@prisma/client";

export class UpdateOrganizationDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateLocationDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  timezone?: string;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(300)
  adSlotSeconds?: number;

  /** Wi-Fi access length between ad watch cycles (seconds). */
  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(3600)
  sessionIntervalSeconds?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateLocationDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  timezone?: string;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(300)
  adSlotSeconds?: number;

  /** Wi-Fi access length between ad watch cycles (seconds). */
  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(3600)
  sessionIntervalSeconds?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateStaffDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  displayName!: string;

  @IsUUID()
  roleId!: string;

  @IsEnum(MembershipScope)
  scope!: MembershipScope;

  @IsOptional()
  @IsUUID()
  locationId?: string;
}

export class UpdateStaffDto {
  @IsOptional()
  @IsUUID()
  roleId?: string;

  @IsOptional()
  @IsEnum(MembershipScope)
  scope?: MembershipScope;

  @IsOptional()
  @IsUUID()
  locationId?: string;
}

export class CreateCampaignDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateCampaignDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateAdvertisementDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsEnum(AdvertisementMediaType)
  mediaType!: AdvertisementMediaType;

  @IsString()
  @MaxLength(2048)
  @Matches(/^(https?:\/\/|\/)/i, {
    message: "mediaUrl must be an absolute URL or a path starting with /",
  })
  mediaUrl!: string;

  @IsInt()
  @Min(5)
  @Max(600)
  durationSeconds!: number;

  @IsOptional()
  @IsUUID()
  campaignId?: string;

  @IsOptional()
  @IsUUID()
  locationId?: string;

  @IsOptional()
  @IsEnum(AdvertisementStatus)
  status?: AdvertisementStatus;
}

export class UpdateAdvertisementDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsEnum(AdvertisementMediaType)
  mediaType?: AdvertisementMediaType;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  @Matches(/^(https?:\/\/|\/)/i, {
    message: "mediaUrl must be an absolute URL or a path starting with /",
  })
  mediaUrl?: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(600)
  durationSeconds?: number;

  @IsOptional()
  @IsEnum(AdvertisementStatus)
  status?: AdvertisementStatus;

  @IsOptional()
  @IsUUID()
  campaignId?: string | null;

  /** Move this ad to another location playlist. */
  @IsOptional()
  @IsUUID()
  locationId?: string;

  /** Playlist priority (higher = earlier in rotation). */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  priority?: number;

  /** Pause/resume on the location playlist without archiving. */
  @IsOptional()
  @IsBoolean()
  playlistActive?: boolean;
}

export class ReorderAdvertisementsDto {
  @IsUUID()
  locationId!: string;

  /** Ordered IDs — first item plays first in the guest playlist. */
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID("4", { each: true })
  advertisementIds!: string[];
}
