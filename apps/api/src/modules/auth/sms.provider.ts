import { Injectable, Logger } from "@nestjs/common";

export interface SmsProvider {
  sendOtp(input: {
    mobile: string;
    code: string;
    expiresInSeconds: number;
  }): Promise<void>;
}

@Injectable()
export class ConsoleSmsProvider implements SmsProvider {
  private readonly logger = new Logger(ConsoleSmsProvider.name);

  async sendOtp(input: {
    mobile: string;
    code: string;
    expiresInSeconds: number;
  }): Promise<void> {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Console SMS provider is prohibited in production");
    }
    this.logger.warn(
      { mobile: input.mobile, expiresInSeconds: input.expiresInSeconds },
      `Development OTP: ${input.code}`,
    );
  }
}
