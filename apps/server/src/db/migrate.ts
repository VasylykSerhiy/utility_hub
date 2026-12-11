import path from 'node:path';

import { migrate } from 'drizzle-orm/node-postgres/migrator';

import { db, pool } from './index';

const migrationsFolder = path.resolve(__dirname, '../../drizzle');

migrate(db, { migrationsFolder })
  .then(() => {
    console.log('Migrations applied');
  })
  .catch(error => {
    console.error('Migration failed:', error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
