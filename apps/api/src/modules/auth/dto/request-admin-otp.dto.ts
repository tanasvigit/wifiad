import { IsString, Matches } from "class-validator";

export class RequestAdminOtpDto {
  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/, {
    message: "mobile must be an E.164 phone number",
  })
  mobile!: string;
}
