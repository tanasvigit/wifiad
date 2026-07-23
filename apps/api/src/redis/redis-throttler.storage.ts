import { Injectable } from "@nestjs/common";
import type { ThrottlerStorage } from "@nestjs/throttler";
import { RedisService } from "./redis.service";

const incrementScript = `
  local blockKey = KEYS[1] .. ":block"
  local blockTtl = redis.call("PTTL", blockKey)
  if blockTtl > 0 then
    return { 0, 0, 1, blockTtl }
  end

  local hits = redis.call("INCR", KEYS[1])
  if hits == 1 then
    redis.call("PEXPIRE", KEYS[1], ARGV[1])
  end
  local ttl = redis.call("PTTL", KEYS[1])
  if hits > tonumber(ARGV[2]) then
    redis.call("SET", blockKey, "1", "PX", ARGV[3])
    return { hits, ttl, 1, tonumber(ARGV[3]) }
  end

  return { hits, ttl, 0, 0 }
`;

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly redis: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
  ): Promise<{
    totalHits: number;
    timeToExpire: number;
    isBlocked: boolean;
    timeToBlockExpire: number;
  }> {
    const record = await this.redis.client.eval(
      incrementScript,
      1,
      `throttle:${key}`,
      ttl,
      limit,
      blockDuration,
    );
    const [totalHits, timeToExpire, isBlocked, timeToBlockExpire] = record as [
      number,
      number,
      number,
      number,
    ];

    return {
      totalHits,
      timeToExpire,
      isBlocked: isBlocked === 1,
      timeToBlockExpire,
    };
  }
}
