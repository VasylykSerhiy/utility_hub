import { describe, expect, it } from 'vitest';

import {
  type MeterValues,
  meterConsumption,
  type ReadingValues,
  readingConsumption,
  readingCosts,
  type TariffRates,
  tariffForDate,
} from './reading-cost';

const single = (electricity: number, water = 0, gas = 0): MeterValues => ({
  water,
  gas,
  electricity_single: electricity,
  electricity_day: null,
  electricity_night: null,
});

const double = (day: number, night: number, water = 0, gas = 0): MeterValues => ({
  water,
  gas,
  electricity_single: null,
  electricity_day: day,
  electricity_night: night,
});

const tariff = (overrides: Partial<TariffRates> = {}): TariffRates => ({
  rate_electricity_single: 4.32,
  rate_electricity_day: 0,
  rate_electricity_night: 0,
  rate_water: 35,
  rate_gas: 7.96,
  fixed_internet: 200,
  fixed_maintenance: 450,
  fixed_gas_delivery: 60,
  ...overrides,
});

describe('meterConsumption', () => {
  it('is the difference between two readings', () => {
    expect(meterConsumption(10_120, 10_000)).toBe(120);
  });

  it('is never negative', () => {
    expect(meterConsumption(9_000, 10_000)).toBe(0);
  });

  it('is 0 without a previous value or a current value', () => {
    expect(meterConsumption(500, null)).toBe(0);
    expect(meterConsumption(null, 500)).toBe(0);
  });

  it('counts from the new meter baseline after a replacement', () => {
    // New meter installed at 5, now shows 30.
    expect(meterConsumption(30, 10_000, 5)).toBe(25);
  });

  it('adds what the old meter used before it was removed', () => {
    // Old meter: 10 000 → 10 040 when removed; new meter: 0 → 30.
    expect(meterConsumption(30, 10_000, 0, 10_040)).toBe(70);
  });
});

describe('readingConsumption', () => {
  it('is all zeros for the first reading', () => {
    expect(readingConsumption(single(10_000, 500, 100), null)).toEqual({
      water: 0,
      gas: 0,
      electricity_single: 0,
      electricity_day: 0,
      electricity_night: 0,
    });
  });

  it('uses the replacement fields of the current reading', () => {
    const current: ReadingValues = { ...single(30, 510, 105), electricity_baseline_single: 0 };
    expect(readingConsumption(current, single(10_000, 500, 100))).toMatchObject({
      electricity_single: 30,
      water: 10,
      gas: 5,
    });
  });
});

describe('readingCosts', () => {
  it('costs nothing for the first reading, fixed costs included', () => {
    expect(readingCosts(single(10_000), null, tariff())).toEqual({
      water: 0,
      gas: 0,
      electricity: 0,
      fixed: 0,
      total: 0,
    });
  });

  it('costs nothing without a tariff', () => {
    expect(readingCosts(single(10_100), single(10_000), null).total).toBe(0);
  });

  it('single-zone electricity, water, gas and fixed costs', () => {
    // 120 kWh × 4.32 = 518.40; 6 m³ × 35 = 210; 40 m³ × 7.96 = 318.40; fixed 200 + 450 + 60 = 710.
    const costs = readingCosts(single(10_120, 106, 540), single(10_000, 100, 500), tariff());
    expect(costs).toEqual({
      electricity: 518.4,
      water: 210,
      gas: 318.4,
      fixed: 710,
      total: 1756.8,
    });
  });

  it('two-zone electricity uses the day and night prices', () => {
    const rates = tariff({
      rate_electricity_single: 0,
      rate_electricity_day: 4.32,
      rate_electricity_night: 2.16,
    });
    // 100 × 4.32 + 50 × 2.16 = 540
    const costs = readingCosts(double(5_100, 2_050), double(5_000, 2_000), rates);
    expect(costs.electricity).toBe(540);
  });

  it('two-zone reading ignores the single-zone price', () => {
    const rates = tariff({
      rate_electricity_single: 99,
      rate_electricity_day: 0,
      rate_electricity_night: 0,
    });
    expect(readingCosts(double(5_100, 2_050), double(5_000, 2_000), rates).electricity).toBe(0);
  });

  it('a lower reading counts as zero consumption, not a refund', () => {
    const costs = readingCosts(single(9_000, 100, 500), single(10_000, 100, 500), tariff());
    expect(costs.electricity).toBe(0);
    expect(costs.total).toBe(710);
  });

  it('treats missing prices as 0', () => {
    const rates = tariff({ rate_water: null, fixed_internet: null });
    const costs = readingCosts(single(10_000, 110), single(10_000, 100), rates);
    expect(costs.water).toBe(0);
    expect(costs.fixed).toBe(510);
  });

  it('rounds to kopecks', () => {
    const rates = tariff({
      rate_electricity_single: 4.3217,
      fixed_internet: 0,
      fixed_maintenance: 0,
      fixed_gas_delivery: 0,
    });
    // 3 × 4.3217 = 12.9651
    expect(readingCosts(single(10_003), single(10_000), rates).total).toBe(12.97);
  });
});

describe('tariffForDate', () => {
  const tariffs = [
    { id: 'b', start_date: '2026-06-01' },
    { id: 'a', start_date: '1900-01-01' },
    { id: 'c', start_date: '2026-12-01' },
  ];

  it('picks the latest tariff that started on or before the date', () => {
    expect(tariffForDate(tariffs, '2026-07-15')?.id).toBe('b');
    expect(tariffForDate(tariffs, '2026-12-01')?.id).toBe('c');
    expect(tariffForDate(tariffs, '2026-01-10')?.id).toBe('a');
  });

  it('accepts timestamps and Date objects', () => {
    expect(tariffForDate(tariffs, '2026-12-05T18:35:00.000Z')?.id).toBe('c');
    expect(tariffForDate(tariffs, new Date('2026-06-01T00:00:00Z'))?.id).toBe('b');
  });

  it('is null before the first tariff', () => {
    expect(tariffForDate([{ start_date: '2026-06-01' }], '2026-05-31')).toBeNull();
  });
});
