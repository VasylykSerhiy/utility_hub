import bcrypt from 'bcryptjs';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { hashPassword, verifyPassword } from 'better-auth/crypto';

import { db } from './db';
import { accounts, sessions, users, verifications } from './db/schema';

const splitList = (value: string | undefined) =>
  value
    ?.split(',')
    .map(item => item.trim())
    .filter(Boolean) ?? [];

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
const cookieDomain = process.env.AUTH_COOKIE_DOMAIN;

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: splitList(process.env.ALLOWED_ORIGINS),
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: { user: users, session: sessions, account: accounts, verification: verifications },
  }),
  emailAndPassword: {
    enabled: true,
    password: {
      hash: hashPassword,
      // Accounts imported from Supabase keep their bcrypt hashes.
      verify: ({ hash, password }) =>
        hash.startsWith('$2') ? bcrypt.compare(password, hash) : verifyPassword({ hash, password }),
    },
  },
  socialProviders:
    googleClientId && googleClientSecret
      ? { google: { clientId: googleClientId, clientSecret: googleClientSecret } }
      : {},
  advanced: {
    cookiePrefix: process.env.AUTH_COOKIE_PREFIX || 'utility-hub',
    database: { generateId: 'uuid' },
    ...(cookieDomain && { crossSubDomainCookies: { enabled: true, domain: cookieDomain } }),
  },
});

export type AuthUser = typeof auth.$Infer.Session.user;
