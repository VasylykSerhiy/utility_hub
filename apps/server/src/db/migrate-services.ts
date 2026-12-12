/**
 * Moves every property from the old model (meter columns on `readings`, `tariffs`) to
 * meters → services → prices, in one transaction, and checks to the kopeck that every
 * reading costs the same as before. Any difference rolls everything back.
 *
 *   node dist/db/migrate-services.js             dry run: does everything, then rolls back
 *   node dist/db/migrate-services.js --apply     commits if every reading matches
 *   add --rebuild to replace data already in the new tables (allowed until the app writes
 *   to them itself; until then they hold nothing but what this script made)
 *
 * Prints ids, dates and amounts only.
 */

import { randomUUID } from 'node:crypto';
import { asc, count, eq } from 'drizzle-orm';

import {
  type ConvertedProperty,
  compareWithLegacy,
  convertProperty,
  type LegacyReading,
  type LegacyTariff,
  type Mismatch,
  reconcileProperty,
} from '../calculations/legacy-to-services';
import { propertyServiceCosts } from '../calculations/service-cost';
import { loadPropertyServiceModel } from '../services/service-model.service';
import { db, pool } from './index';
import {
  meters,
  properties,
  readings,
  readingValues,
  servicePriceRates,
  servicePrices,
  services,
  tariffs,
} from './schema';

const apply = process.argv.includes('--apply');
const rebuild = process.argv.includes('--rebuild');

class Rollback extends Error {}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

interface PropertyMismatch extends Mismatch {
  property_id: string;
  stage: 'convert' | 'stored';
}

const stats = { properties: 0, readings: 0, meters: 0, services: 0, prices: 0, values: 0 };
const mismatches: PropertyMismatch[] = [];

async function clearNewTables(tx: Tx) {
  const [m] = await tx.select({ n: count() }).from(meters);
  const [s] = await tx.select({ n: count() }).from(services);
  if ((m?.n ?? 0) + (s?.n ?? 0) === 0) return;
  if (!rebuild) {
    throw new Error(
      'The new tables already have data. Run with --rebuild to replace it, or stop here.',
    );
  }
  await tx.delete(services);
  await tx.delete(meters);
}

async function insertConverted(tx: Tx, propertyId: string, converted: ConvertedProperty) {
  if (converted.meters.length) {
    await tx.insert(meters).values(converted.meters.map(m => ({ ...m, property_id: propertyId })));
  }
  for (const s of converted.services) {
    await tx.insert(services).values({
      id: s.id,
      property_id: propertyId,
      kind: s.kind,
      name: s.name,
      billing: s.billing,
      meter_id: s.meter_id,
      sort_order: s.sort_order,
    });
    for (const p of s.prices) {
      const priceId = randomUUID();
      await tx.insert(servicePrices).values({
        id: priceId,
        service_id: s.id,
        valid_from: p.valid_from,
        fixed_amount: p.fixed_amount,
      });
      if (p.rates.length) {
        await tx.insert(servicePriceRates).values(p.rates.map(r => ({ ...r, price_id: priceId })));
      }
      stats.prices++;
    }
  }
  const valueRows = [...converted.values.entries()].flatMap(([readingId, list]) =>
    list.map(v => ({ ...v, reading_id: readingId })),
  );
  for (let i = 0; i < valueRows.length; i += 500) {
    await tx.insert(readingValues).values(valueRows.slice(i, i + 500));
  }
  stats.values += valueRows.length;
}

async function migrateProperty(
  tx: Tx,
  property: { id: string; electricity_type: 'single' | 'double' },
) {
  const readingRows = (await tx
    .select()
    .from(readings)
    .where(eq(readings.property_id, property.id))
    .orderBy(asc(readings.date))) as LegacyReading[];
  const tariffRows = (await tx
    .select()
    .from(tariffs)
    .where(eq(tariffs.property_id, property.id))
    .orderBy(asc(tariffs.start_date))) as LegacyTariff[];

  const converted = convertProperty(property, readingRows, tariffRows, randomUUID);
  const note = (stage: PropertyMismatch['stage']) => (m: Mismatch) =>
    mismatches.push({ ...m, property_id: property.id, stage });
  reconcileProperty(readingRows, tariffRows, converted).forEach(note('convert'));

  await insertConverted(tx, property.id, converted);

  // Check again from what is now stored, so numeric rounding in the database is covered.
  const stored = await loadPropertyServiceModel(tx, property.id);
  const fresh = propertyServiceCosts(stored.readings, stored.services);
  compareWithLegacy(readingRows, tariffRows, fresh, stored.services).forEach(note('stored'));

  stats.properties++;
  stats.readings += readingRows.length;
  stats.meters += converted.meters.length;
  stats.services += converted.services.length;
}

function report() {
  console.log(JSON.stringify(stats));
  if (!mismatches.length) {
    console.log('Every reading costs the same in both models.');
    return;
  }
  console.log(`${mismatches.length} reading(s) differ:`);
  for (const m of mismatches) {
    console.log(
      `  ${m.stage} property=${m.property_id} reading=${m.reading_id} date=${m.date}` +
        ` old=${JSON.stringify(m.old)} new=${JSON.stringify(m.new)}`,
    );
  }
  process.exitCode = 2;
}

async function main() {
  try {
    await db.transaction(async tx => {
      await clearNewTables(tx);
      const propertyRows = await tx
        .select({ id: properties.id, electricity_type: properties.electricity_type })
        .from(properties);
      for (const property of propertyRows) await migrateProperty(tx, property);
      if (mismatches.length) throw new Rollback('mismatches');
      if (!apply) throw new Rollback('dry run');
    });
    console.log('Committed.');
    report();
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
    console.log(`Rolled back (${error.message}). Nothing was changed.`);
    report();
  }
}

main()
  .catch(error => {
    console.error('Migration of services failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
