import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import { Public } from "../../common/public.decorator";
import { AuthService } from "./auth.service";
import { RequestOtpDto } from "./dto/request-otp.dto";
import { VerifyOtpDto } from "./dto/verify-otp.dto";
import { RequestAdminOtpDto } from "./dto/request-admin-otp.dto";
import { VerifyAdminOtpDto } from "./dto/verify-admin-otp.dto";
import { PasswordLoginDto } from "./dto/password-login.dto";
import type { AuthenticatedAdmin } from "../../common/auth/auth.types";

@ApiTags("Authentication")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("otp/request")
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: "Request a guest captive-portal OTP" })
  requestOtp(@Body() dto: RequestOtpDto, @Req() request: FastifyRequest) {
    return this.authService.requestGuestOtp(dto, {
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });
  }

  @Post("otp/verify")
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Verify a guest captive-portal OTP" })
  verifyOtp(@Body() dto: VerifyOtpDto, @Req() request: FastifyRequest) {
    return this.authService.verifyGuestOtp(dto, {
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });
  }

  @Post("admin/login")
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Sign in to administration with email and password" })
  async loginWithPassword(
    @Body() dto: PasswordLoginDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.authService.loginWithPassword(dto, {
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });
    reply.setCookie("refresh_token", result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/api/v1/auth",
      expires: result.refreshExpiresAt,
    });
    return { accessToken: result.accessToken, refreshExpiresAt: result.refreshExpiresAt };
  }

  @Post("admin/otp/request")
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: "Request a staff administration OTP" })
  requestAdminOtp(@Body() dto: RequestAdminOtpDto, @Req() request: FastifyRequest) {
    return this.authService.requestAdminOtp(dto, {
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });
  }

  @Post("admin/otp/verify")
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Verify a staff OTP and create a session" })
  async verifyAdminOtp(
    @Body() dto: VerifyAdminOtpDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.authService.verifyAdminOtp(dto, {
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });
    if (!result.requiresMembershipSelection) {
      reply.setCookie("refresh_token", result.refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/api/v1/auth",
        expires: result.refreshExpiresAt,
      });
    }
    return result.requiresMembershipSelection
      ? result
      : { accessToken: result.accessToken, refreshExpiresAt: result.refreshExpiresAt };
  }

  @Post("refresh")
  @Public()
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const rawToken = request.cookies.refresh_token;
    if (!rawToken) throw new UnauthorizedException("Missing refresh token");
    const result = await this.authService.rotateAdminRefreshToken(rawToken, {
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });
    reply.setCookie("refresh_token", result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/api/v1/auth",
      expires: result.refreshExpiresAt,
    });
    return {
      accessToken: result.accessToken,
      refreshExpiresAt: result.refreshExpiresAt,
    };
  }

  @Post("logout")
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const rawToken = request.cookies.refresh_token;
    if (rawToken) await this.authService.revokeRefreshToken(rawToken);
    reply.clearCookie("refresh_token", { path: "/api/v1/auth" });
  }

  @Get("me")
  me(@Req() request: FastifyRequest) {
    return this.authService.getAdminProfile((request.user as AuthenticatedAdmin).sub);
  }
}
