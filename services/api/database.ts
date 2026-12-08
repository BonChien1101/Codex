import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';

@Injectable()
export class Database extends Pool implements OnApplicationShutdown {
  constructor() {
    super({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 2000,
      statement_timeout: 2000,
    });
    const logger = new Logger(Database.name);
    this.on('error', (error) => logger.error(error));
  }

  onApplicationShutdown() {
    return this.end();
  }
}
