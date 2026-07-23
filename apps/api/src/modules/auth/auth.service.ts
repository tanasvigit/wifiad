import { ConflictException, Injectable, UnauthorizedException } from "@nestjs/common";
import { ThrottlerException } from "@nestjs/throttler";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import * as argon2 from "argon2";
import {
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { OtpPurpose, OtpStatus, SessionStatus } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import type {
  AuthenticatedAdmin,
  AuthenticatedGuest,
  RequestMetadata,
} from "../../common/auth/auth.types";
import { ConsoleSmsProvider } from "./sms.provider";
import type { RequestOtpDto } from "./dto/request-otp.dto";
import type { VerifyOtpDto } from "./dto/verify-otp.dto";
import type { RequestAdminOtpDto } from "./dto/request-admin-otp.dto";
import type { VerifyAdminOtpDto } from "./dto/verify-admin-otp.dto";
import type { PasswordLoginDto } from "./dto/password-login.dto";

interface OtpMetadata {
  locationId: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly smsProvider: ConsoleSmsProvider,
  ) {}

  async requestGuestOtp(
    dto: RequestOtpDto,
    metadata: RequestMetadata,
  ): Promise<{
    challengeId: string;
    expiresAt: Date;
    resendAvailableAt: Date;
  }> {
    const location = await this.prisma.location.findFirst({
      where: {
        id: dto.locationId,
        isActive: true,
        deletedAt: null,
        organization: { isActive: true, deletedAt: null },
      },
      select: { id: true },
    });
    if (!location) {
      throw new UnauthorizedException(
        "Location is unavailable. Open the portal link from this venue (locationId may be outdated).",
      );
    }

    const now = new Date();
    const dayStart = new Date(now);
    dayStart.setUTCHours(0, 0, 0, 0);
    const maxRequests = this.config.getOrThrow<number>("OTP_MAX_REQUESTS_PER_DAY");
    const count = await this.prisma.otpChallenge.count({
      where: {
        mobile: dto.mobile,
        purpose: OtpPurpose.GUEST_ACCESS,
        createdAt: { gte: dayStart },
      },
    });
    if (count >= maxRequests) {
      throw new ThrottlerException("OTP request limit reached");
    }

    const activeChallenge = await this.prisma.otpChallenge.findFirst({
      where: {
        mobile: dto.mobile,
        purpose: OtpPurpose.GUEST_ACCESS,
        status: OtpStatus.PENDING,
        expiresAt: { gt: now },
        deletedAt: null,
      },
      orderBy: { createdAt: "desc" },
    });
    if (activeChallenge && activeChallenge.resendAvailableAt > now) {
      throw new ConflictException("OTP resend cooldown is active");
    }

    const otp = this.createOtp();
    const expiresAt = new Date(
      now.getTime() + this.config.getOrThrow<number>("OTP_TTL_SECONDS") * 1000,
    );
    const resendAvailableAt = new Date(
      now.getTime() +
        this.config.getOrThrow<number>("OTP_RESEND_COOLDOWN_SECONDS") * 1000,
    );
    const record = await this.prisma.$transaction(async (tx) => {
      if (activeChallenge) {
        await tx.otpChallenge.update({
          where: { id: activeChallenge.id },
          data: { status: OtpStatus.CANCELLED },
        });
      }
      return tx.otpChallenge.create({
        data: {
          purpose: OtpPurpose.GUEST_ACCESS,
          mobile: dto.mobile,
          codeHash: this.hashOtp(otp),
          expiresAt,
          resendAvailableAt,
          maxAttempts: this.config.getOrThrow<number>("OTP_MAX_ATTEMPTS"),
          ipAddress: metadata.ipAddress,
          deviceFingerprint: dto.deviceFingerprint,
          metadata: { locationId: dto.locationId },
        },
      });
    });

    await this.smsProvider.sendOtp({
      mobile: dto.mobile,
      code: otp,
      expiresInSeconds: this.config.getOrThrow<number>("OTP_TTL_SECONDS"),
    });
    return { challengeId: record.id, expiresAt, resendAvailableAt };
  }

  async verifyGuestOtp(
    dto: VerifyOtpDto,
    metadata: RequestMetadata,
  ): Promise<{ accessToken: string; expiresIn: number }> {
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        id: dto.challengeId,
        mobile: dto.mobile,
        purpose: OtpPurpose.GUEST_ACCESS,
        deletedAt: null,
      },
    });
    if (!challenge) throw new UnauthorizedException("Invalid OTP challenge");
    const now = new Date();
    const metadataValue = challenge.metadata as unknown as OtpMetadata;
    const valid =
      challenge.status === OtpStatus.PENDING &&
      challenge.expiresAt > now &&
      metadataValue.locationId === dto.locationId &&
      this.constantTimeEquals(challenge.codeHash, this.hashOtp(dto.code));

    await this.prisma.$transaction(async (tx) => {
      await tx.otpAttempt.create({
        data: {
          challengeId: challenge.id,
          succeeded: valid,
          ipAddress: metadata.ipAddress,
        },
      });
      if (!valid) {
        const attemptCount = challenge.attemptCount + 1;
        await tx.otpChallenge.update({
          where: { id: challenge.id },
          data: {
            attemptCount,
            status:
              attemptCount >= challenge.maxAttempts
                ? OtpStatus.LOCKED
                : challenge.expiresAt <= now
                  ? OtpStatus.EXPIRED
                  : OtpStatus.PENDING,
          },
        });
        return;
      }

      await tx.otpChallenge.update({
        where: { id: challenge.id },
        data: { status: OtpStatus.VERIFIED, verifiedAt: now },
      });
    });
    if (!valid) throw new UnauthorizedException("Invalid or expired OTP");

    const location = await this.prisma.location.findFirstOrThrow({
      where: {
        id: dto.locationId,
        isActive: true,
        deletedAt: null,
        organization: { isActive: true, deletedAt: null },
      },
      select: { organizationId: true },
    });
    const guest = await this.prisma.guestUser.upsert({
      where: {
        organizationId_mobile: {
          organizationId: location.organizationId,
          mobile: dto.mobile,
        },
      },
      create: {
        organizationId: location.organizationId,
        mobile: dto.mobile,
        name: dto.name,
        email: dto.email,
      },
      update: {
        name: dto.name ?? undefined,
        email: dto.email ?? undefined,
        updatedAt: now,
      },
    });
    const existingDevice = await this.prisma.guestDevice.findFirst({
      where: {
        guestUserId: guest.id,
        macAddress: dto.macAddress,
      },
      orderBy: { lastSeenAt: "desc" },
    });
    const device =
      existingDevice ??
      (await this.prisma.guestDevice.create({
        data: {
          guestUserId: guest.id,
          macAddress: dto.macAddress,
          fingerprint: dto.deviceFingerprint,
          lastIpAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
        },
      }));
    if (existingDevice) {
      await this.prisma.guestDevice.update({
        where: { id: existingDevice.id },
        data: {
          fingerprint: dto.deviceFingerprint,
          lastIpAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          lastSeenAt: now,
        },
      });
    }

    // Fresh login must always watch an ad before internet access is granted.
    await this.prisma.networkSession.updateMany({
      where: {
        guestUserId: guest.id,
        guestDeviceId: device.id,
        locationId: dto.locationId,
        status: SessionStatus.ACTIVE,
      },
      data: { status: SessionStatus.REVOKED, revokedAt: now },
    });

    await this.prisma.loginEvent.create({
      data: {
        guestUserId: guest.id,
        eventType: "OTP_VERIFIED",
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
      },
    });

    const expiresIn = this.config.getOrThrow<number>("JWT_ACCESS_TTL_SECONDS");
    return {
      accessToken: await this.jwt.signAsync(
        {
          sub: guest.id,
          organizationId: location.organizationId,
          locationId: dto.locationId,
          deviceId: device.id,
          tokenType: "guest",
        } satisfies AuthenticatedGuest,
        {
          expiresIn,
          secret: this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
        },
      ),
      expiresIn,
    };
  }

  async requestAdminOtp(
    dto: RequestAdminOtpDto,
    metadata: RequestMetadata,
  ): Promise<{ challengeId: string; expiresAt: Date; resendAvailableAt: Date }> {
    const adminUser = await this.prisma.adminUser.findFirst({
      where: { mobile: dto.mobile, isActive: true, deletedAt: null },
      select: { id: true },
    });
    // Do not disclose whether a staff account exists.
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + this.config.getOrThrow<number>("OTP_TTL_SECONDS") * 1000,
    );
    const resendAvailableAt = new Date(
      now.getTime() +
        this.config.getOrThrow<number>("OTP_RESEND_COOLDOWN_SECONDS") * 1000,
    );
    const otp = this.createOtp();
    const challenge = await this.prisma.otpChallenge.create({
      data: {
        purpose: OtpPurpose.ADMIN_LOGIN,
        mobile: dto.mobile,
        codeHash: this.hashOtp(otp),
        expiresAt,
        resendAvailableAt,
        maxAttempts: this.config.getOrThrow<number>("OTP_MAX_ATTEMPTS"),
        ipAddress: metadata.ipAddress,
        metadata: { adminUserId: adminUser?.id ?? null },
      },
    });
    if (adminUser) {
      await this.smsProvider.sendOtp({
        mobile: dto.mobile,
        code: otp,
        expiresInSeconds: this.config.getOrThrow<number>("OTP_TTL_SECONDS"),
      });
    }
    return { challengeId: challenge.id, expiresAt, resendAvailableAt };
  }

  async verifyAdminOtp(
    dto: VerifyAdminOtpDto,
    metadata: RequestMetadata,
  ): Promise<
    | {
        requiresMembershipSelection: true;
        memberships: Array<{
          id: string;
          organizationId: string;
          organizationName: string;
          locationId: string | null;
          roleName: string;
        }>;
      }
    | {
        requiresMembershipSelection: false;
        accessToken: string;
        refreshToken: string;
        refreshExpiresAt: Date;
      }
  > {
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        id: dto.challengeId,
        mobile: dto.mobile,
        purpose: OtpPurpose.ADMIN_LOGIN,
        deletedAt: null,
      },
    });
    if (
      !challenge ||
      challenge.status !== OtpStatus.PENDING ||
      challenge.expiresAt <= new Date()
    ) {
      throw new UnauthorizedException("Invalid or expired OTP");
    }
    const valid = this.constantTimeEquals(challenge.codeHash, this.hashOtp(dto.code));
    await this.prisma.$transaction(async (tx) => {
      await tx.otpAttempt.create({
        data: {
          challengeId: challenge.id,
          succeeded: valid,
          ipAddress: metadata.ipAddress,
        },
      });
      await tx.otpChallenge.update({
        where: { id: challenge.id },
        data: valid
          ? { status: OtpStatus.VERIFIED, verifiedAt: new Date() }
          : { attemptCount: { increment: 1 } },
      });
    });
    if (!valid) throw new UnauthorizedException("Invalid or expired OTP");
    const adminUser = await this.prisma.adminUser.findFirst({
      where: { mobile: dto.mobile, isActive: true, deletedAt: null },
      select: { id: true },
    });
    if (!adminUser) throw new UnauthorizedException("Invalid or expired OTP");
    const memberships = await this.prisma.membership.findMany({
      where: {
        adminUserId: adminUser.id,
        deletedAt: null,
        organization: { isActive: true, deletedAt: null },
      },
      include: {
        organization: { select: { name: true } },
        role: { select: { name: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    if (!memberships.length) throw new UnauthorizedException("No active membership");
    if (!dto.membershipId && memberships.length > 1) {
      return {
        requiresMembershipSelection: true,
        memberships: memberships.map((membership) => ({
          id: membership.id,
          organizationId: membership.organizationId,
          organizationName: membership.organization.name,
          locationId: membership.locationId,
          roleName: membership.role.name,
        })),
      };
    }
    const membershipId = dto.membershipId ?? memberships[0]!.id;
    const tokens = await this.issueAdminTokens(adminUser.id, membershipId, metadata);
    return { requiresMembershipSelection: false, ...tokens };
  }

  async loginWithPassword(
    dto: PasswordLoginDto,
    metadata: RequestMetadata,
  ): Promise<{ accessToken: string; refreshToken: string; refreshExpiresAt: Date }> {
    const adminUser = await this.prisma.adminUser.findFirst({
      where: { email: dto.email.toLowerCase(), isActive: true, deletedAt: null },
      select: { id: true, passwordHash: true },
    });
    const valid =
      !!adminUser?.passwordHash &&
      (await argon2.verify(adminUser.passwordHash, dto.password));
    if (!valid) throw new UnauthorizedException("Invalid email or password");

    const membership = await this.prisma.membership.findFirst({
      where: {
        adminUserId: adminUser.id,
        deletedAt: null,
        organization: { isActive: true, deletedAt: null },
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (!membership) throw new UnauthorizedException("No active administration access");

    await this.prisma.adminUser.update({
      where: { id: adminUser.id },
      data: { lastLoginAt: new Date() },
    });
    return this.issueAdminTokens(adminUser.id, membership.id, metadata);
  }

  async revokeRefreshToken(rawToken: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: this.hashRefreshToken(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async getAdminProfile(adminUserId: string) {
    return this.prisma.adminUser.findFirstOrThrow({
      where: { id: adminUserId, isActive: true, deletedAt: null },
      select: {
        id: true,
        email: true,
        displayName: true,
        memberships: {
          where: { deletedAt: null },
          select: {
            id: true,
            organizationId: true,
            locationId: true,
            role: { select: { code: true, name: true } },
            organization: { select: { name: true } },
          },
        },
      },
    });
  }

  async verifyAccessToken(
    token: string,
  ): Promise<AuthenticatedAdmin | AuthenticatedGuest> {
    try {
      return await this.jwt.verifyAsync<AuthenticatedAdmin>(token, {
        secret: this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
      });
    } catch {
      throw new UnauthorizedException("Invalid or expired access token");
    }
  }

  async issueAdminTokens(
    adminUserId: string,
    membershipId: string,
    metadata: RequestMetadata,
    familyId: string = randomUUID(),
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    refreshExpiresAt: Date;
  }> {
    const membership = await this.prisma.membership.findFirstOrThrow({
      where: {
        id: membershipId,
        adminUserId,
        deletedAt: null,
        adminUser: { isActive: true, deletedAt: null },
        organization: { isActive: true, deletedAt: null },
      },
      include: {
        adminUser: true,
        role: { include: { permissions: { include: { permission: true } } } },
      },
    });
    const accessTtl = this.config.getOrThrow<number>("JWT_ACCESS_TTL_SECONDS");
    const refreshExpiresAt = new Date(
      Date.now() + this.config.getOrThrow<number>("JWT_REFRESH_TTL_SECONDS") * 1000,
    );
    const refreshToken = randomBytes(48).toString("base64url");
    await this.prisma.refreshToken.create({
      data: {
        adminUserId,
        membershipId,
        familyId,
        tokenHash: this.hashRefreshToken(refreshToken),
        expiresAt: refreshExpiresAt,
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
      },
    });
    const accessToken = await this.jwt.signAsync(
      {
        sub: adminUserId,
        email: membership.adminUser.email,
        organizationId: membership.organizationId,
        membershipId,
        permissions: membership.role.permissions.map((entry) => entry.permission.code),
        tokenType: "access",
      } satisfies AuthenticatedAdmin,
      {
        expiresIn: accessTtl,
        secret: this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
      },
    );
    return { accessToken, refreshToken, refreshExpiresAt };
  }

  async rotateAdminRefreshToken(
    rawToken: string,
    metadata: RequestMetadata,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    refreshExpiresAt: Date;
  }> {
    const token = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hashRefreshToken(rawToken) },
    });
    if (!token || token.expiresAt <= new Date())
      throw new UnauthorizedException("Invalid refresh token");
    if (token.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: token.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException("Refresh-token replay detected");
    }
    await this.prisma.refreshToken.update({
      where: { id: token.id },
      data: { revokedAt: new Date() },
    });
    const result = await this.issueAdminTokens(
      token.adminUserId,
      token.membershipId,
      metadata,
      token.familyId,
    );
    const replacement = await this.prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: this.hashRefreshToken(result.refreshToken) },
    });
    await this.prisma.refreshToken.update({
      where: { id: token.id },
      data: { replacedById: replacement.id },
    });
    return result;
  }

  private createOtp(): string {
    const fixedOtp = this.config.get<string | undefined>("DEV_FIXED_OTP");
    if (fixedOtp) {
      if (this.config.getOrThrow<string>("NODE_ENV") === "production") {
        throw new Error("DEV_FIXED_OTP cannot be enabled in production");
      }
      return fixedOtp;
    }
    const length = this.config.getOrThrow<number>("OTP_LENGTH");
    const lower = 10 ** (length - 1);
    return randomInt(lower, 10 ** length).toString();
  }

  private hashOtp(code: string): string {
    return createHmac("sha256", this.config.getOrThrow<string>("OTP_PEPPER"))
      .update(code)
      .digest("hex");
  }

  private hashRefreshToken(token: string): string {
    return createHmac("sha256", this.config.getOrThrow<string>("JWT_REFRESH_SECRET"))
      .update(token)
      .digest("hex");
  }

  private constantTimeEquals(left: string, right: string): boolean {
    const a = Buffer.from(left);
    const b = Buffer.from(right);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
