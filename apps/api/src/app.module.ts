import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ConfigModule } from "@nestjs/config";
import { ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { validateEnvironment } from "./config/environment";
import { DatabaseModule } from "./database/database.module";
import { RedisModule } from "./redis/redis.module";
import { RedisThrottlerStorage } from "./redis/redis-throttler.storage";
import { AuthModule } from "./modules/auth/auth.module";
import { AuditModule } from "./modules/audit/audit.module";
import { AppController } from "./app.controller";
import { JwtAuthGuard } from "./common/auth/jwt-auth.guard";
import { PermissionsGuard } from "./common/auth/permissions.guard";
import { DashboardModule } from "./modules/dashboard/dashboard.module";
import { PortalModule } from "./modules/portal/portal.module";
import { PlaybackModule } from "./modules/playback/playback.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { SessionsModule } from "./modules/sessions/sessions.module";
import { AdminOperationsModule } from "./modules/admin-operations/admin-operations.module";
import { RoutersModule } from "./modules/routers/routers.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    RedisModule,
    ThrottlerModule.forRootAsync({
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({
        throttlers: [{ ttl: 60_000, limit: 120, blockDuration: 60_000 }],
        storage,
      }),
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        redact: [
          "req.headers.authorization",
          "req.headers.cookie",
          "res.headers.set-cookie",
        ],
        transport:
          process.env.NODE_ENV === "production"
            ? undefined
            : { target: "pino-pretty", options: { singleLine: true } },
      },
    }),
    DatabaseModule,
    AuditModule,
    AuthModule,
    DashboardModule,
    PortalModule,
    PlaybackModule,
    AnalyticsModule,
    SessionsModule,
    RoutersModule,
    AdminOperationsModule,
  ],
  controllers: [AppController],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
