// Tests never use the database from .env.local: integration tests get TEST_DATABASE_URL,
// everything else a placeholder (a pg Pool only connects on its first query).
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://unused:unused@127.0.0.1:1/unused';
