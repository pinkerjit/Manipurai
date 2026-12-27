/**
 * Google Cloud SQL (PostgreSQL) Connection Pool
 * Supports both structured SQL_* variables and DB_* / CLOUD_SQL_INSTANCE_CONNECTION_NAME aliases.
 * Connects lazily on first query with connection pooling and safe idle-drop handling.
 * Never exposes database credentials to frontend code.
 */

import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function resolveDbEnv() {
  const host = process.env['SQL_HOST'] || process.env['DB_HOST'];
  const user = process.env['SQL_USER'] || process.env['DB_USER'];
  const password = process.env['SQL_PASSWORD'] || process.env['DB_PASSWORD'];
  const database = process.env['SQL_DB_NAME'] || process.env['DB_NAME'];
  const port = Number(process.env['SQL_PORT'] || process.env['DB_PORT'] || 5432);
  const max = Math.max(2, Math.min(30, Number(process.env['DB_POOL_MAX'] || 10)));
  const useSsl = String(process.env['DB_SSL'] || '').toLowerCase() === 'true';
  return {
    host,
    user,
    password,
    database,
    port: Number.isFinite(port) && port > 0 ? port : 5432,
    max: Number.isFinite(max) ? max : 10,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    instanceConnectionName: process.env['CLOUD_SQL_INSTANCE_CONNECTION_NAME'] || null,
  };
}

export const isSqlConfigured = () => {
  const cfg = resolveDbEnv();
  return Boolean(cfg.host && cfg.user && cfg.password && cfg.database);
};

export const getDatabaseConnectionDiagnostics = () => {
  const cfg = resolveDbEnv();
  return {
    dialect: 'postgresql' as const,
    configured: Boolean(cfg.host && cfg.user && cfg.password && cfg.database),
    poolMax: cfg.max,
    sslEnabled: Boolean(cfg.ssl),
    cloudSqlInstanceConfigured: Boolean(cfg.instanceConnectionName),
  };
};

export const createPool = () => {
  if (!global._postgresPool) {
    const cfg = resolveDbEnv();
    global._postgresPool = new Pool({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      ssl: cfg.ssl,
      max: cfg.max,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });

    global._postgresPool.on('error', (err: any) => {
      const msg = String(err?.message || '');
      const isBenignIdleDrop =
        msg.includes('Connection terminated') ||
        msg.includes('terminating connection') ||
        err?.code === 'ECONNRESET' ||
        err?.code === '57P01';
      if (isBenignIdleDrop) {
        return;
      }
      console.error('[DB:Pool] Non-transient pool error:', msg);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
