import { randomUUID } from 'node:crypto';

import {
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Queue } from 'bullmq';

import {
  hasConfiguredRedis,
  redisConnection,
  SmokeJob,
  smokeQueueName,
} from '../shared/smoke-queue';
import { Database } from './database';

interface Fixture {
  id: string;
  message: string;
}

@Injectable()
export class SmokeService implements OnApplicationShutdown {
  private readonly logger = new Logger(SmokeService.name);
  private readonly queue: Queue<SmokeJob, string> | null;
  private readonly fallbackJobs = new Map<string, string>();

  constructor(private readonly database: Database) {
    if (hasConfiguredRedis) {
      this.queue = new Queue<SmokeJob, string>(smokeQueueName, {
        connection: {
          ...redisConnection,
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
        },
        defaultJobOptions: { removeOnComplete: 100, removeOnFail: 100 },
      });
      this.queue.on('error', (error) => this.logger.error(error));
    } else {
      this.queue = null;
    }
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
    if (!this.queue) {
      if (this.fallbackJobs.size >= 100) {
        const oldest = this.fallbackJobs.keys().next().value;
        if (oldest) this.fallbackJobs.delete(oldest);
      }
      this.fallbackJobs.set(id, fixtureId);
      return { id };
    }
    await this.queue.add('check-fixture', { fixtureId }, { jobId: id });
    return { id };
  }

  async jobStatus(id: string) {
    if (!this.queue) {
      const result = this.fallbackJobs.get(id);
      if (!result) {
        throw new NotFoundException('Smoke job not found');
      }
      return { id, status: 'completed', result };
    }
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
    if (this.queue) {
      await this.queue.close();
    }
  }
}
