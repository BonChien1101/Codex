export const smokeQueueName = 'local-smoke';

export interface SmokeJob {
  fixtureId: string;
}

export const hasConfiguredRedis = Boolean(
  process.env.REDIS_URL || process.env.REDIS_HOST,
);

function buildRedisConnection() {
  const rawUrl = process.env.REDIS_URL?.trim();
  if (rawUrl) {
    const parsed = new URL(rawUrl);
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 6379,
      ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
      ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
      ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
    };
  }
  return {
    host: process.env.REDIS_HOST ?? '127.0.0.1',
    port: process.env.REDIS_PORT ? Number(process.env.REDIS_PORT) : 6379,
  };
}

export const redisConnection = buildRedisConnection();
