import { validateEnvironment } from "./environment";

const baseEnvironment = {
  DATABASE_URL: "postgresql://user:password@localhost:5432/database",
  REDIS_URL: "redis://localhost:6379",
  WEB_ORIGIN: "http://localhost:3000",
  JWT_ACCESS_SECRET: "a".repeat(32),
  JWT_REFRESH_SECRET: "b".repeat(32),
  COOKIE_SECRET: "c".repeat(32),
  OTP_PEPPER: "d".repeat(32),
};

describe("validateEnvironment", () => {
  it("applies secure defaults and parses boolean values", () => {
    const config = validateEnvironment({
      ...baseEnvironment,
      TRUST_PROXY: "true",
    });

    expect(config.TRUST_PROXY).toBe(true);
    expect(config.OTP_LENGTH).toBe(6);
    expect(config.JWT_ACCESS_TTL_SECONDS).toBe(900);
  });

  it("rejects inadequate signing material", () => {
    expect(() =>
      validateEnvironment({
        ...baseEnvironment,
        JWT_ACCESS_SECRET: "too-short",
      }),
    ).toThrow("Environment validation failed");
  });

  it("rejects unsafe production settings", () => {
    expect(() =>
      validateEnvironment({
        ...baseEnvironment,
        NODE_ENV: "production",
        TRUST_PROXY: "false",
        WEB_ORIGIN: "http://admin.example.com",
        DEV_FIXED_OTP: "123456",
      }),
    ).toThrow("Environment validation failed");
  });

  it("accepts a hardened production configuration", () => {
    const config = validateEnvironment({
      ...baseEnvironment,
      NODE_ENV: "production",
      TRUST_PROXY: "true",
      WEB_ORIGIN: "https://admin.example.com,https://portal.example.com",
      ENABLE_SWAGGER: "false",
      SMS_PROVIDER: "twilio",
    });

    expect(config.NODE_ENV).toBe("production");
    expect(config.TRUST_PROXY).toBe(true);
  });
});
