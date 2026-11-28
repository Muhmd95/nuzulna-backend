import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '../../generated/prisma/client.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { ConfigurationService } from '../configuration/configuration.service.js';
import pg from 'pg';

const { Pool } = pg;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  private readonly pool: pg.Pool;

  constructor(
    @Inject(ConfigurationService)
    configurationService: ConfigurationService,
  ) {
    const pool = new Pool({
      connectionString: configurationService.databaseUrl,
      max: configurationService.dbPoolMax,
      idleTimeoutMillis: configurationService.dbPoolIdleTimeoutMs,
      connectionTimeoutMillis: configurationService.dbPoolConnectionTimeoutMs,
    });
    const adapter = new PrismaPg(pool);

    super({ adapter });
    this.pool = pool;
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    await this.pool.end();
  }
}
