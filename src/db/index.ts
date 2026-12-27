import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const BASE_POOL_OPTIONS = {
  max: 12,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10_000,
  allowExitOnIdle: true,
};

function isExpectedIdleDisconnect(err: Error & { code?: string }): boolean {
  return (
    err.code === '57P01' ||
    err.code === 'ECONNRESET' ||
    err.code === 'ETIMEDOUT' ||
    err.code === 'EPIPE' ||
    /connection terminated unexpectedly|server closed the connection/i.test(err.message)
  );
}

export const createPool = () => {
  if (!global._postgresPool) {
    const sqlHost = process.env['SQL_HOST'];
    if (sqlHost) {
      global._postgresPool = new Pool({
        host: sqlHost,
        user: process.env['SQL_USER'],
        password: process.env['SQL_PASSWORD'],
        database: process.env['SQL_DB_NAME'],
        ...BASE_POOL_OPTIONS,
      });
    } else if (process.env['DATABASE_URL']) {
      global._postgresPool = new Pool({
        connectionString: process.env['DATABASE_URL'],
        ...BASE_POOL_OPTIONS,
      });
    } else {
      global._postgresPool = new Pool({
        host: process.env['SQL_HOST'],
        user: process.env['SQL_USER'],
        password: process.env['SQL_PASSWORD'],
        database: process.env['SQL_DB_NAME'],
        ...BASE_POOL_OPTIONS,
      });
    }

    global._postgresPool.on('error', (err: Error & { code?: string }) => {
      // Cloud SQL / proxies routinely drop idle connections; pg.Pool automatically
      // discards the dead client and creates a fresh connection on the next query.
      if (isExpectedIdleDisconnect(err)) {
        console.warn(`SQL pool recycled an idle connection (${err.code ?? err.message}).`);
        return;
      }
      console.error(`Unexpected SQL pool error: ${err.message}`);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
export const pgPool = pool;
