/**
 * Access rights against a real PostgreSQL: owner, admin member, viewer member, stranger.
 * Runs only when TEST_DATABASE_URL is set (CI starts a database for it). The database is
 * wiped: never point it at real data.
 *   $env:TEST_DATABASE_URL='postgres://utility:local@127.0.0.1:5433/utility_test'; pnpm test
 */
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { db, pool } from '../db';
import properties from '../services/property.service';
import services from '../services/property-services.service';
import readings from '../services/reading.service';

const url = process.env.TEST_DATABASE_URL;

const OWNER = '00000000-0000-4000-8000-000000000001';
const ADMIN = '00000000-0000-4000-8000-000000000002';
const VIEWER = '00000000-0000-4000-8000-000000000003';
const STRANGER = '00000000-0000-4000-8000-000000000004';
const HOME = '10000000-0000-4000-8000-000000000001';
const OTHER = '10000000-0000-4000-8000-000000000002';

/** The HTTP status a call fails with, or 200 when it succeeds. */
const statusOf = async (call: () => Promise<unknown>) => {
  try {
    await call();
    return 200;
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (!status) throw error;
    return status;
  }
};

const actor = (userId: string, propertyId = HOME) => ({ userId, propertyId });

describe.skipIf(!url)('access rights (real database)', () => {
  let otherMeter = '';
  let otherPrice = '';
  let homeMeter = '';

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../drizzle') });
    await db.execute(sql`truncate users, properties cascade`);
    await db.execute(sql`
      insert into users (id, name, email) values
        (${OWNER}, 'Owner', 'owner@example.test'),
        (${ADMIN}, 'Admin', 'admin@example.test'),
        (${VIEWER}, 'Viewer', 'viewer@example.test'),
        (${STRANGER}, 'Stranger', 'stranger@example.test')`);
    await db.execute(sql`
      insert into properties (id, user_id, name, electricity_type) values
        (${HOME}, ${OWNER}, 'Home', 'single'),
        (${OTHER}, ${STRANGER}, 'Other', 'single')`);
    await db.execute(sql`
      insert into property_members (property_id, user_id, role) values
        (${HOME}, ${ADMIN}, 'admin'),
        (${HOME}, ${VIEWER}, 'viewer')`);

    homeMeter = (
      await services.createMeter(actor(OWNER), {
        kind: 'water',
        name: 'Вода',
        unit: 'm3',
        zones: 1,
      })
    ).id;
    otherMeter = (
      await services.createMeter(actor(STRANGER, OTHER), {
        kind: 'gas',
        name: 'Газ',
        unit: 'm3',
        zones: 1,
      })
    ).id;
    await services.createService(actor(STRANGER, OTHER), {
      kind: 'internet',
      name: null,
      billing: 'fixed',
      meterId: null,
      unitBasis: null,
      price: { validFrom: '2026-01-01', fixedAmount: 200, rates: [] },
    });
    const other = await services.getPropertyServices(STRANGER, OTHER);
    otherPrice = other.services[0]?.prices[0]?.id ?? '';
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('services list', () => {
    it.each([
      ['owner', OWNER, 200],
      ['admin', ADMIN, 200],
      ['viewer', VIEWER, 200],
      ['stranger', STRANGER, 404],
    ])('%s gets %s', async (_name, user, expected) => {
      expect(await statusOf(() => services.getPropertyServices(user, HOME))).toBe(expected);
    });
  });

  describe('changing meters and services', () => {
    it.each([
      ['owner', OWNER, 200],
      ['admin', ADMIN, 200],
      ['viewer', VIEWER, 403],
      ['stranger', STRANGER, 403],
    ])('%s creating a meter gets %s', async (_name, user, expected) => {
      const call = () =>
        services.createMeter(actor(user), { kind: 'gas', name: 'Газ', unit: 'm3', zones: 1 });
      expect(await statusOf(call)).toBe(expected);
    });

    it('viewer cannot change residents or area', async () => {
      expect(
        await statusOf(() =>
          services.updatePropertyUnits(actor(VIEWER), { residents: 3, areaM2: 50 }),
        ),
      ).toBe(403);
    });

    it("a service cannot bill from another property's meter", async () => {
      const call = () =>
        services.createService(actor(OWNER), {
          kind: 'gas',
          name: null,
          billing: 'meter',
          meterId: otherMeter,
          unitBasis: null,
        });
      expect(await statusOf(call)).toBe(400);
    });

    it("another property's meter cannot be renamed or archived through this property", async () => {
      expect(
        await statusOf(() => services.updateMeter(actor(OWNER), otherMeter, { name: 'x' })),
      ).toBe(404);
      expect(await statusOf(() => services.archiveMeter(actor(OWNER), otherMeter))).toBe(404);
    });

    it('a meter in use cannot be archived', async () => {
      await services.createService(actor(OWNER), {
        kind: 'water_supply',
        name: null,
        billing: 'meter',
        meterId: homeMeter,
        unitBasis: null,
      });
      expect(await statusOf(() => services.archiveMeter(actor(OWNER), homeMeter))).toBe(409);
    });
  });

  describe('prices', () => {
    it("another property's price cannot be changed or deleted through this property", async () => {
      expect(otherPrice).not.toBe('');
      expect(
        await statusOf(() => services.updatePrice(actor(OWNER), otherPrice, { fixedAmount: 1 })),
      ).toBe(404);
      expect(await statusOf(() => services.deletePrice(actor(OWNER), otherPrice))).toBe(404);
    });

    it("new prices cannot include another property's service", async () => {
      const other = await services.getPropertyServices(STRANGER, OTHER);
      const call = () =>
        services.setPricesFromDate(actor(OWNER), {
          validFrom: '2026-06-01',
          prices: [{ serviceId: other.services[0]?.id ?? '', fixedAmount: 1, rates: [] }],
        });
      expect(await statusOf(call)).toBe(400);
    });

    it('a price on the same date replaces the old one', async () => {
      const own = await services.getPropertyServices(OWNER, HOME);
      const water = own.services.find(s => s.kind === 'water_supply');
      expect(water).toBeDefined();
      for (const rate of [30, 34.1]) {
        await services.setPricesFromDate(actor(OWNER), {
          validFrom: '2026-01-01',
          prices: [
            {
              serviceId: water?.id ?? '',
              fixedAmount: null,
              rates: [{ zone: 'total', upTo: null, rate }],
            },
          ],
        });
      }
      const after = await services.getPropertyServices(OWNER, HOME);
      const prices = after.services.find(s => s.id === water?.id)?.prices ?? [];
      expect(prices.map(p => [p.validFrom, p.rates[0]?.rate])).toEqual([['2026-01-01', 34.1]]);
    });
  });

  describe('readings and members (existing endpoints)', () => {
    it('stranger cannot list months', async () => {
      const call = () =>
        readings.getMonths({ userId: STRANGER, propertyId: HOME, page: 1, pageSize: 10 });
      expect(await statusOf(call)).toBe(404);
    });

    it('viewer cannot add a reading', async () => {
      const call = () =>
        readings.createMonth({
          userId: VIEWER,
          propertyId: HOME,
          data: {
            date: new Date('2026-02-01'),
            meters: { electricity: { type: 'single', single: 1 }, water: 1, gas: 0 },
            replacement: null,
          },
        });
      expect(await statusOf(call)).toBe(403);
    });

    it('only the owner sees the members list', async () => {
      expect(await statusOf(() => properties.getPropertyMembers(OWNER, HOME))).toBe(200);
      expect(await statusOf(() => properties.getPropertyMembers(ADMIN, HOME))).toBe(403);
      expect(await statusOf(() => properties.getPropertyMembers(VIEWER, HOME))).toBe(403);
    });
  });
});
