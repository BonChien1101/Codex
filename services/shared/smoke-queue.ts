export const smokeQueueName = 'local-smoke';

export interface SmokeJob {
  fixtureId: string;
}

export const redisConnection = {
  host: process.env.REDIS_HOST ?? '127.0.0.1',
  port: 6379,
};
