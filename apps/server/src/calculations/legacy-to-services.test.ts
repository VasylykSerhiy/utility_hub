import { describe, expect, it } from 'vitest';

import {
  convertProperty,
  type LegacyReading,
  type LegacyTariff,
  reconcileProperty,
} from './legacy-to-services';

let seq = 0;
const newId = () => `id-${++seq}`;

const reading = (id: string, date: string, values: Partial<LegacyReading>): LegacyReading => ({
  id,
  date: new Date(`${date}T00:00:00Z`),
  water: 0,
  gas: 0,
  electricity_single: null,
  electricity_day: null,
  electricity_night: null,
  ...values,
});

const tariff = (start_date: string, values: Partial<LegacyTariff> = {}): LegacyTariff => ({
  start_date,
  rate_electricity_single: 4.32,
  rate_electricity_day: null,
  rate_electricity_night: null,
  rate_water: 30.38,
  rate_gas: 0,
  fixed_internet: 250,
  fixed_maintenance: 0,
  fixed_gas_delivery: 0,
  ...values,
});

describe('convertProperty', () => {
  it('creates only the meters and services that are used', () => {
    const converted = convertProperty(
      { id: 'p', electricity_type: 'single' },
      [
        reading('r1', '2026-01-01', { electricity_single: 1000, water: 10 }),
        reading('r2', '2026-02-01', { electricity_single: 1100, water: 12 }),
      ],
      [tariff('2025-01-01')],
      newId,
    );
    expect(converted.meters.map(m => m.kind)).toEqual(['electricity', 'water']);
    expect(converted.services.map(s => s.kind)).toEqual([
      'electricity',
      'water_supply',
      'internet',
    ]);
  });

  it('merges tariffs that did not change a service price', () => {
    const converted = convertProperty(
      { id: 'p', electricity_type: 'single' },
      [reading('r1', '2026-01-01', { electricity_single: 1000, water: 10 })],
      [tariff('2025-01-01'), tariff('2026-06-01', { rate_water: 34.1 })],
      newId,
    );
    const prices = Object.fromEntries(converted.services.map(s => [s.kind, s.prices.length]));
    expect(prices).toEqual({ electricity: 1, water_supply: 2, internet: 1 });
  });

  it('keeps day and night values for two-zone readings', () => {
    const converted = convertProperty(
      { id: 'p', electricity_type: 'double' },
      [
        reading('r1', '2026-01-01', {
          electricity_single: 5,
          electricity_day: 100,
          electricity_night: 50,
        }),
      ],
      [],
      newId,
    );
    expect(converted.meters[0]?.zones).toBe(2);
    expect(converted.values.get('r1')?.map(v => v.zone)).toEqual(['day', 'night']);
  });
});

describe('reconcileProperty', () => {
  const check = (
    readings: LegacyReading[],
    tariffs: LegacyTariff[],
    type: 'single' | 'double' = 'single',
  ) =>
    reconcileProperty(
      readings,
      tariffs,
      convertProperty({ id: 'p', electricity_type: type }, readings, tariffs, newId),
    );

  it('gives the same money as the old model, to the kopeck', () => {
    const readings = [
      reading('r1', '2025-12-01', { electricity_single: 10_000, water: 100, gas: 500 }),
      reading('r2', '2026-01-01', { electricity_single: 10_213.4, water: 104.3, gas: 561.2 }),
      // Water meter replaced.
      reading('r3', '2026-02-01', {
        electricity_single: 10_402,
        water: 2.1,
        water_baseline: 0,
        water_old_final: 106.7,
        gas: 612,
      }),
      // Switched to a two-zone electricity meter.
      reading('r4', '2026-03-01', {
        electricity_day: 120,
        electricity_night: 64,
        electricity_baseline_day: 0,
        electricity_baseline_night: 0,
        electricity_old_final_single: 10_517,
        water: 5.9,
        gas: 640,
      }),
      reading('r5', '2026-04-01', {
        electricity_day: 301,
        electricity_night: 155,
        water: 9,
        gas: 655,
      }),
    ];
    const tariffs = [
      tariff('2025-01-01', { rate_gas: 7.96, fixed_maintenance: 450.17, fixed_gas_delivery: 60 }),
      tariff('2026-02-01', {
        rate_electricity_day: 4.32,
        rate_electricity_night: 2.16,
        rate_gas: 7.99,
        fixed_maintenance: 450.17,
        fixed_gas_delivery: 63.33,
      }),
    ];
    expect(check(readings, tariffs, 'double')).toEqual([]);
  });

  it('matches when there is no tariff yet, or the property has one reading', () => {
    expect(check([reading('r1', '2026-01-01', { electricity_single: 1 })], [])).toEqual([]);
    expect(
      check(
        [
          reading('r1', '2024-01-01', { electricity_single: 1 }),
          reading('r2', '2024-02-01', { electricity_single: 9 }),
        ],
        [tariff('2025-01-01')],
      ),
    ).toEqual([]);
  });

  it('reports a reading whose money differs', () => {
    // The old model counts 0 after a reading without a gas value; the new one counts from the last known value.
    const readings = [
      reading('r1', '2026-01-01', { gas: 100 }),
      reading('r2', '2026-02-01', { gas: null }),
      reading('r3', '2026-03-01', { gas: 130 }),
    ];
    const mismatches = check(readings, [tariff('2025-01-01', { rate_gas: 8, fixed_internet: 0 })]);
    expect(mismatches.map(m => [m.reading_id, m.old.gas, m.new.gas])).toEqual([['r3', 0, 240]]);
  });
});
