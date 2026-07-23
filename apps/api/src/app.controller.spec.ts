import { ServiceUnavailableException } from "@nestjs/common";
import { AppController } from "./app.controller";
import type { PrismaService } from "./database/prisma.service";
import type { RedisService } from "./redis/redis.service";

describe("AppController", () => {
  const database = {
    $queryRawUnsafe: jest.fn(),
  };
  const redis = {
    client: {
      ping: jest.fn(),
    },
  };
  const controller = new AppController(
    database as unknown as PrismaService,
    redis as unknown as RedisService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("reports liveness without checking dependencies", () => {
    expect(controller.health()).toEqual(
      expect.objectContaining({ status: "ok", timestamp: expect.any(String) }),
    );
    expect(database.$queryRawUnsafe).not.toHaveBeenCalled();
  });

  it("reports ready when PostgreSQL and Redis are reachable", async () => {
    database.$queryRawUnsafe.mockResolvedValue([{ "?column?": 1 }]);
    redis.client.ping.mockResolvedValue("PONG");

    await expect(controller.ready()).resolves.toEqual(
      expect.objectContaining({
        status: "ready",
        timestamp: expect.any(String),
      }),
    );
  });

  it("returns 503 when a required dependency is unavailable", async () => {
    database.$queryRawUnsafe.mockRejectedValue(new Error("database unavailable"));

    await expect(controller.ready()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
