import { Client } from 'pg';

import { db, pool } from './index';
import { accounts, users } from './schema';

type SupabaseUser = {
  id: string;
  email: string;
  encrypted_password: string | null;
  email_confirmed_at: Date | null;
  raw_user_meta_data: Record<string, string> | null;
  created_at: Date;
  updated_at: Date | null;
};

type SupabaseIdentity = {
  user_id: string;
  provider: string;
  provider_id: string;
  created_at: Date | null;
};

const main = async () => {
  const sourceUrl = process.env.SUPABASE_DB_URL;
  if (!sourceUrl) throw new Error('Missing SUPABASE_DB_URL');

  const source = new Client({ connectionString: sourceUrl });
  await source.connect();
  try {
    const { rows: sourceUsers } = await source.query<SupabaseUser>(
      `select id, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at
       from auth.users where email is not null and deleted_at is null`,
    );
    const { rows: identities } = await source.query<SupabaseIdentity>(
      'select user_id, provider, provider_id, created_at from auth.identities',
    );

    let importedUsers = 0;
    let importedAccounts = 0;

    for (const u of sourceUsers) {
      const meta = u.raw_user_meta_data ?? {};
      const inserted = await db
        .insert(users)
        .values({
          id: u.id,
          name: meta.full_name || meta.name || u.email.split('@')[0],
          email: u.email.toLowerCase(),
          emailVerified: u.email_confirmed_at !== null,
          image: meta.avatar_url || meta.picture || null,
          createdAt: u.created_at,
          updatedAt: u.updated_at ?? u.created_at,
        })
        .onConflictDoNothing()
        .returning({ id: users.id });
      importedUsers += inserted.length;

      const userAccounts = identities
        .filter(i => i.user_id === u.id)
        .map(i =>
          i.provider === 'email'
            ? {
                userId: u.id,
                providerId: 'credential',
                accountId: u.id,
                password: u.encrypted_password,
                createdAt: i.created_at ?? u.created_at,
              }
            : {
                userId: u.id,
                providerId: i.provider,
                accountId: i.provider_id,
                createdAt: i.created_at ?? u.created_at,
              },
        )
        .filter(a => a.providerId !== 'credential' || a.password);

      if (userAccounts.length > 0) {
        const insertedAccounts = await db
          .insert(accounts)
          .values(userAccounts)
          .onConflictDoNothing()
          .returning({ id: accounts.id });
        importedAccounts += insertedAccounts.length;
      }
    }

    console.log(
      `Supabase users: ${sourceUsers.length}, identities: ${identities.length}; ` +
        `imported users: ${importedUsers}, accounts: ${importedAccounts}`,
    );
  } finally {
    await source.end();
    await pool.end();
  }
};

main().catch(error => {
  console.error('Import failed:', error);
  process.exitCode = 1;
});
