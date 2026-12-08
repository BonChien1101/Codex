import { randomUUID } from 'node:crypto';

import {
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Queue } from 'bullmq';

import { redisConnection, SmokeJob, smokeQueueName } from '../shared/smoke-queue';
import { Database } from './database';

interface Fixture {
  id: string;
  message: string;
}

@Injectable()
export class SmokeService implements OnApplicationShutdown {
  private readonly logger = new Logger(SmokeService.name);
  private readonly queue = new Queue<SmokeJob, string>(smokeQueueName, {
    connection: { ...redisConnection, enableOfflineQueue: false, maxRetriesPerRequest: 1 },
    defaultJobOptions: { removeOnComplete: 100, removeOnFail: 100 },
  });

  constructor(private readonly database: Database) {
    this.queue.on('error', (error) => this.logger.error(error));
  }

  async getFixture(): Promise<Fixture> {
    const { rows: [fixture] } = await this.database.query<Fixture>(
      'SELECT id, message FROM local_fixtures WHERE key = $1',
      ['welcome'],
    );
    if (!fixture) {
      throw new ServiceUnavailableException('Local fixture is missing');
    }
    return fixture;
  }

  async enqueue() {
    const { id: fixtureId } = await this.getFixture();
    const id = randomUUID();
    await this.queue.add('check-fixture', { fixtureId }, { jobId: id });
    return { id };
  }

  async jobStatus(id: string) {
    const status = await this.queue.getJobState(id);
    if (status === 'unknown') {
      throw new NotFoundException('Smoke job not found');
    }
    if (status !== 'completed') {
      return { id, status };
    }
    const job = await this.queue.getJob(id);
    if (!job) {
      throw new NotFoundException('Smoke job not found');
    }
    return { id, status, result: job.returnvalue };
  }

  async onApplicationShutdown() {
    await this.queue.close();
  }
}
