import { MembershipScope, PrismaClient } from "@prisma/client";
import * as argon2 from "argon2";

const prisma = new PrismaClient();

const roles = [
  ["SUPER_ADMIN", "Super Admin"],
  ["ORGANIZATION_ADMIN", "Organization Admin"],
  ["LOCATION_ADMIN", "Location Admin"],
  ["MARKETING_MANAGER", "Marketing Manager"],
  ["SUPPORT_EXECUTIVE", "Support Executive"],
  ["VIEWER", "Viewer"],
] as const;

const permissions = [
  "organizations:read",
  "organizations:write",
  "locations:read",
  "locations:write",
  "users:read",
  "users:write",
  "advertisements:read",
  "advertisements:write",
  "routers:read",
  "routers:write",
  "analytics:read",
  "audit:read",
] as const;

const demoAdminMobile = process.env.SEED_ADMIN_MOBILE ?? "+918297760885";
const demoAdminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@wifi-ad.local";
const demoAdminPassword =
  process.env.SEED_ADMIN_PASSWORD ??
  (process.env.NODE_ENV === "production" ? undefined : "Admin@12345");

async function main(): Promise<void> {
  if (!demoAdminPassword) {
    throw new Error("SEED_ADMIN_PASSWORD must be set when seeding production data");
  }
  const passwordHash = await argon2.hash(demoAdminPassword);
  for (const [code, name] of roles) {
    await prisma.role.upsert({
      where: { code },
      create: { code, name, isSystem: true },
      update: { name, isSystem: true, deletedAt: null },
    });
  }

  for (const code of permissions) {
    await prisma.permission.upsert({
      where: { code },
      create: { code },
      update: { deletedAt: null },
    });
  }

  const allPermissions = await prisma.permission.findMany({
    where: { code: { in: [...permissions] } },
  });
  const matrix: Record<string, readonly string[]> = {
    SUPER_ADMIN: permissions,
    ORGANIZATION_ADMIN: [
      "organizations:read",
      "locations:read",
      "locations:write",
      "users:read",
      "users:write",
      "analytics:read",
      "audit:read",
    ],
    LOCATION_ADMIN: [
      "locations:read",
      "locations:write",
      "users:read",
      "users:write",
      "analytics:read",
      "audit:read",
    ],
    MARKETING_MANAGER: [
      "advertisements:read",
      "advertisements:write",
      "analytics:read",
    ],
    SUPPORT_EXECUTIVE: ["users:read", "analytics:read"],
    VIEWER: ["organizations:read", "locations:read", "analytics:read", "audit:read"],
  };
  for (const [roleCode, permissionCodes] of Object.entries(matrix)) {
    const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
    const ids = allPermissions.filter((permission) =>
      permissionCodes.includes(permission.code),
    );
    await prisma.rolePermission.createMany({
      data: ids.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
      skipDuplicates: true,
    });
  }

  const organization = await prisma.organization.upsert({
    where: { slug: "demo" },
    create: { slug: "demo", name: "Demo Organization" },
    update: { name: "Demo Organization", isActive: true, deletedAt: null },
  });

  const location = await prisma.location.upsert({
    where: {
      organizationId_code: { organizationId: organization.id, code: "hq" },
    },
    create: {
      id: "6f7eb7cd-04cc-468a-a47a-8b6c89e00b11",
      organizationId: organization.id,
      code: "hq",
      name: "Headquarters",
      timezone: "Asia/Kolkata",
      adSlotSeconds: 30,
      sessionIntervalSeconds: 120,
    },
    update: {
      name: "Headquarters",
      timezone: "Asia/Kolkata",
      deletedAt: null,
      adSlotSeconds: 30,
      sessionIntervalSeconds: 120,
    },
  });

  const imageAd = await prisma.advertisement.upsert({
    where: { id: "00000000-0000-4000-8000-000000000001" },
    create: {
      id: "00000000-0000-4000-8000-000000000001",
      organizationId: organization.id,
      name: "Welcome Image",
      mediaType: "IMAGE",
      mediaUrl: "/portal/ads/welcome.svg",
      durationSeconds: 8,
      status: "APPROVED",
    },
    update: {
      status: "APPROVED",
      deletedAt: null,
      mediaUrl: "/portal/ads/welcome.svg",
      mediaType: "IMAGE",
      durationSeconds: 8,
    },
  });
  await prisma.locationAdvertisement.upsert({
    where: {
      locationId_advertisementId: {
        locationId: location.id,
        advertisementId: imageAd.id,
      },
    },
    create: { locationId: location.id, advertisementId: imageAd.id, priority: 100 },
    update: { isActive: true, priority: 100 },
  });

  const adminUser = await prisma.adminUser.upsert({
    where: { email: demoAdminEmail },
    create: {
      email: demoAdminEmail,
      passwordHash,
      displayName: "Demo Admin",
      mobile: demoAdminMobile,
    },
    update: {
      displayName: "Demo Admin",
      passwordHash,
      mobile: demoAdminMobile,
      isActive: true,
      deletedAt: null,
    },
  });

  const superAdminRole = await prisma.role.findUniqueOrThrow({
    where: { code: "SUPER_ADMIN" },
  });
  const existingMembership = await prisma.membership.findFirst({
    where: {
      adminUserId: adminUser.id,
      organizationId: organization.id,
      roleId: superAdminRole.id,
      locationId: null,
      deletedAt: null,
    },
  });
  if (!existingMembership) {
    await prisma.membership.create({
      data: {
        adminUserId: adminUser.id,
        organizationId: organization.id,
        roleId: superAdminRole.id,
        scope: MembershipScope.ORGANIZATION,
      },
    });
  }

  console.log(
    `Portal URL: /portal/?locationId=${location.id}&mac=00:11:22:33:44:55`,
  );
  console.log(`Location ${location.code} → ${location.id}`);
}

void main()
  .then(() => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exitCode = 1;
  });
