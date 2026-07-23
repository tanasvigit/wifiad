import { IsOptional, IsString, IsUUID, Matches } from "class-validator";

export class VerifyAdminOtpDto {
  @IsUUID()
  challengeId!: string;

  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/)
  mobile!: string;

  @IsString()
  @Matches(/^\d{4,10}$/)
  code!: string;

  @IsOptional()
  @IsUUID()
  membershipId?: string;
}
