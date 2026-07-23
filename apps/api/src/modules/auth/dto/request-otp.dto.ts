import { IsOptional, IsString, IsUUID, Matches, MaxLength } from "class-validator";

export class RequestOtpDto {
  @IsUUID()
  locationId!: string;

  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/, {
    message: "mobile must be an E.164 phone number",
  })
  mobile!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  deviceFingerprint?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  macAddress?: string;
}
