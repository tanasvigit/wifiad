import { z } from "zod";

const productionUnsafeValue = /^(replace-with|changeme|change-me|example|default)/i;

const environmentSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    DATABASE_URL: z.string().url().startsWith("postgresql://"),
    REDIS_URL: z
      .string()
      .url()
      .regex(/^rediss?:\/\//, "must use redis:// or rediss://"),
    WEB_ORIGIN: z.string().min(1),
    ENABLE_SWAGGER: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),
    TRUST_PROXY: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().positive().default(2_592_000),
    COOKIE_SECRET: z.string().min(32),
    OTP_PEPPER: z.string().min(32),
    OTP_LENGTH: z.coerce.number().int().min(4).max(10).default(6),
    OTP_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(300),
    OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(15).default(60),
    OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
    OTP_MAX_REQUESTS_PER_DAY: z.coerce.number().int().min(1).max(100).default(10),
    AD_INTERVAL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(300),
    SESSION_DURATION_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(86_400)
      .default(1_800),
    PORTAL_HEARTBEAT_INTERVAL_SECONDS: z.coerce
      .number()
      .int()
      .min(5)
      .max(120)
      .default(15),
    PORTAL_HEARTBEAT_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(15)
      .max(300)
      .default(45),
    RENEWAL_GRACE_PERIOD_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(3_600)
      .default(300),
    RENEWAL_REMINDER_SECONDS: z.coerce
      .number()
      .int()
      .min(30)
      .max(1_800)
      .default(120),
    VAPID_PUBLIC_KEY: z.string().min(20).optional(),
    VAPID_PRIVATE_KEY: z.string().min(20).optional(),
    VAPID_SUBJECT: z.string().min(3).default("mailto:admin@wifi-ad.local"),
    DEV_FIXED_OTP: z
      .string()
      .regex(/^\d{4,10}$/)
      .optional(),
    SMS_PROVIDER: z.enum(["console", "twilio", "msg91", "fast2sms"]).default("console"),
    S3_ENDPOINT: z.string().url().optional(),
    S3_REGION: z.string().min(1).default("us-east-1"),
    S3_BUCKET: z.string().min(3).optional(),
    S3_ACCESS_KEY: z.string().min(1).optional(),
    S3_SECRET_KEY: z.string().min(1).optional(),
  })
  .superRefine((environment, context) => {
    if (environment.NODE_ENV !== "production") return;

    const origins = environment.WEB_ORIGIN.split(",").map((origin) => origin.trim());
    if (
      origins.some((origin) => {
        try {
          return new URL(origin).protocol !== "https:";
        } catch {
          return true;
        }
      })
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["WEB_ORIGIN"],
        message: "production origins must be valid HTTPS URLs",
      });
    }

    if (!environment.TRUST_PROXY) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["TRUST_PROXY"],
        message: "must be true behind the production reverse proxy",
      });
    }

    if (environment.ENABLE_SWAGGER) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ENABLE_SWAGGER"],
        message:
          "must be false in production unless an authenticated docs gateway is used",
      });
    }

    if (environment.DEV_FIXED_OTP) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["DEV_FIXED_OTP"],
        message: "must not be configured in production",
      });
    }

    if (environment.SMS_PROVIDER === "console") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["SMS_PROVIDER"],
        message: "console provider must not be used in production",
      });
    }

    const secrets = [
      "JWT_ACCESS_SECRET",
      "JWT_REFRESH_SECRET",
      "COOKIE_SECRET",
      "OTP_PEPPER",
    ] as const;
    for (const secret of secrets) {
      if (productionUnsafeValue.test(environment[secret])) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [secret],
          message: "must not use a placeholder value in production",
        });
      }
    }
  });

export type Environment = z.infer<typeof environmentSchema>;

export function validateEnvironment(config: Record<string, unknown>): Environment {
  const result = environmentSchema.safeParse(config);
  if (!result.success) {
    throw new Error(
      `Environment validation failed: ${result.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ")}`,
    );
  }

  return result.data;
}
