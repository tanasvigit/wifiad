import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { Public } from "./common/public.decorator";
import { PrismaService } from "./database/prisma.service";
import { RedisService } from "./redis/redis.service";

@Controller()
export class AppController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get("health")
  health() {
    return { status: "ok", timestamp: new Date().toISOString() };
  }

  @Public()
  @Get("ready")
  async ready() {
    try {
      await Promise.all([
        this.prisma.$queryRawUnsafe("SELECT 1"),
        this.redis.client.ping(),
      ]);
    } catch {
      throw new ServiceUnavailableException({
        status: "unavailable",
        dependencies: ["database", "redis"],
      });
    }

    return { status: "ready", timestamp: new Date().toISOString() };
  }
}
