import '../env';

import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import * as schema from './schema';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('Missing DATABASE_URL');
}

export const pool = new Pool({ connectionString, max: 10 });

export const db = drizzle(pool, { schema });

export type Database = typeof db;
