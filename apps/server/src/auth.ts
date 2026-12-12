import bcrypt from 'bcryptjs';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { hashPassword, verifyPassword } from 'better-auth/crypto';

import { db } from './db';
import { accounts, sessions, users, verifications } from './db/schema';
import { resetPasswordEmail, sendEmailInBackground, verifyEmailEmail } from './email';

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
      // Accounts imported from Supabase (2026-12) keep their bcrypt hashes until the next password change.
      verify: ({ hash, password }) =>
        hash.startsWith('$2') ? bcrypt.compare(password, hash) : verifyPassword({ hash, password }),
    },
    sendResetPassword: ({ user, url }) => {
      sendEmailInBackground(resetPasswordEmail(user.email, url));
      return Promise.resolve();
    },
    // A new password signs the account out everywhere else.
    revokeSessionsOnPasswordReset: true,
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: ({ user, url }) => {
      sendEmailInBackground(verifyEmailEmail(user.email, url));
      return Promise.resolve();
    },
  },
  socialProviders:
    googleClientId && googleClientSecret
      ? { google: { clientId: googleClientId, clientSecret: googleClientSecret } }
      : {},
  advanced: {
    cookiePrefix: process.env.AUTH_COOKIE_PREFIX || 'utility-hub',
    database: { generateId: 'uuid' },
    // The API is reachable only through Nginx Proxy Manager, which sets X-Real-IP
    // to the caller's address and overwrites any value the client sent.
    // X-Forwarded-For is appended to instead, so a client could make it
    // multi-valued and push every sign-in into one shared rate-limit bucket.
    ipAddress: { ipAddressHeaders: ['x-real-ip'] },
    ...(cookieDomain && { crossSubDomainCookies: { enabled: true, domain: cookieDomain } }),
  },
});

export type AuthUser = typeof auth.$Infer.Session.user;
