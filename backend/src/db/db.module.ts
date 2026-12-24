import { Global, Inject, Injectable, Module, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import { APP_CONFIG } from "../common/config/config.module";
import type { AppConfig } from "../common/config/config";
import { runMigrations } from "./migration-runner";
import { logErrorEvent } from "../common/logging/logger";

export const DB = Symbol("DB");
export const PG_POOL = Symbol("PG_POOL");

export type Database = NodePgDatabase<typeof schema>;

@Injectable()
export class MigrationService implements OnModuleInit {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async onModuleInit(): Promise<void> {
    await runMigrations(this.config.directUrl);
  }
}

@Injectable()
export class DatabaseLifecycleService implements OnModuleDestroy {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Pool => {
        const pool = new Pool({
          connectionString: config.databaseUrl,
          max: 5,
          // Fail fast instead of letting a stalled serverless invocation hit
          // the platform function timeout.
          connectionTimeoutMillis: 10_000,
        });
        pool.on("error", (error) => {
          logErrorEvent({
            event: "db_pool_error",
            errorName: error.name,
          });
        });
        return pool;
      },
    },
    {
      provide: DB,
      inject: [PG_POOL],
      useFactory: (pool: Pool): Database => drizzle(pool, { schema }),
    },
    MigrationService,
    DatabaseLifecycleService,
  ],
  exports: [DB, PG_POOL],
})
export class DbModule {}
