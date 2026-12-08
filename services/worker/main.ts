import { Worker } from 'bullmq';

import { redisConnection, SmokeJob, smokeQueueName } from '../shared/smoke-queue';

const worker = new Worker<SmokeJob, string>(
  smokeQueueName,
  async (job) => job.data.fixtureId,
  { connection: { ...redisConnection, maxRetriesPerRequest: null } },
);

worker.on('ready', () => console.log('Local smoke worker ready'));
worker.on('completed', (job) => console.log(`Completed local smoke job ${job.id}`));
worker.on('failed', (job, error) => console.error(`Failed local smoke job ${job?.id}`, error));
worker.on('error', (error) => console.error(error));

function shutdown() {
  worker.close().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
