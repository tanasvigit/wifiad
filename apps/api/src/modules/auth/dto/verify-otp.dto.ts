import { IsEmail, IsOptional, IsString, IsUUID, Matches, MaxLength } from "class-validator";

export class VerifyOtpDto {
  @IsUUID()
  locationId!: string;

  @IsUUID()
  challengeId!: string;

  @IsString()
  @Matches(/^\d{4,10}$/)
  code!: string;

  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/)
  mobile!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  email?: string;

  @IsString()
  @MaxLength(255)
  deviceFingerprint!: string;

  @IsString()
  @MaxLength(32)
  macAddress!: string;
}
