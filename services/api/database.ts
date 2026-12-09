import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';

@Injectable()
export class Database extends Pool implements OnApplicationShutdown {
  constructor() {
    const url = process.env.DATABASE_URL ?? '';
    const useSsl =
      process.env.DATABASE_SSL === 'true' ||
      /[?&]sslmode=(require|verify-full|verify-ca)\b/i.test(url);
    super({
      connectionString: url || undefined,
      connectionTimeoutMillis: 10_000,
      statement_timeout: 15_000,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });
    const logger = new Logger(Database.name);
    this.on('error', (error) => logger.error(error));
  }

  onApplicationShutdown() {
    return this.end();
  }
}
