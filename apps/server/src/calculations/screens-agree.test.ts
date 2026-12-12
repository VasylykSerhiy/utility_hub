/**
 * The property page (mapReadingToFrontend) and the dashboard (aggregateAllProperties)
 * must show the same money for the same readings and tariffs.
 */
import { describe, expect, it, vi } from 'vitest';

import { mapReadingToFrontend } from '../mappers/property.mappers';
import { aggregateAllProperties } from '../services/dashboard.service';

vi.mock('../db', () => ({ db: {} }));

const tariffRow = (id: string, start_date: string, rate: number) => ({
  id,
  property_id: 'p1',
  start_date,
  end_date: null,
  rate_electricity_single: rate,
  rate_electricity_day: 0,
  rate_electricity_night: 0,
  rate_water: 35,
  rate_gas: 7.96,
  fixed_internet: 200,
  fixed_maintenance: 450,
  fixed_gas_delivery: 60,
  created_at: null,
  updated_at: null,
});

const tariffs = [tariffRow('old', '1900-01-01', 4.32), tariffRow('new', '2026-11-01', 5)];

const readings = [
  { date: '2026-09-20T10:00:00.000Z', electricity_single: 10_000, water: 100, gas: 500 },
  { date: '2026-10-20T10:00:00.000Z', electricity_single: 10_100, water: 105, gas: 520 },
  { date: '2026-11-20T10:00:00.000Z', electricity_single: 10_250, water: 110, gas: 560 },
].map(r => ({ ...r, electricity_day: null, electricity_night: null }));

/** What view_readings_stats returns for reading i. */
const viewRow = (i: number) => {
  const r = readings[i];
  const p = readings[i - 1];
  return {
    id: `r${i}`,
    property_id: 'p1',
    created_at: null,
    ...r,
    prev_water: p?.water ?? null,
    prev_gas: p?.gas ?? null,
    prev_electricity_single: p?.electricity_single ?? null,
    prev_electricity_day: null,
    prev_electricity_night: null,
  };
};

const pageTotal = (i: number) => {
  const tariff = [...tariffs]
    .filter(t => t.start_date <= readings[i].date.slice(0, 10))
    .sort((a, b) => b.start_date.localeCompare(a.start_date))[0];
  return mapReadingToFrontend(viewRow(i), tariff, 'single').total;
};

describe('property page totals', () => {
  it('first reading costs nothing (no previous reading)', () => {
    expect(pageTotal(0)).toBe(0);
  });

  it('uses the tariff in force on the reading date', () => {
    // October: 100 × 4.32 + 5 × 35 + 20 × 7.96 + 710 = 432 + 175 + 159.2 + 710
    expect(pageTotal(1)).toBe(1476.2);
    // November, new price 5: 150 × 5 + 5 × 35 + 40 × 7.96 + 710 = 750 + 175 + 318.4 + 710
    expect(pageTotal(2)).toBe(1953.4);
  });
});

describe('dashboard totals', () => {
  const { monthlyStats } = aggregateAllProperties(
    [{ id: 'p1', name: 'Квартира', electricity_type: 'single', readings, tariffs }],
    12,
    '2026-12',
    '2026-11',
  );

  it('match the property page month by month', () => {
    expect(monthlyStats.get('2026-10')?.total).toBe(pageTotal(1));
    expect(monthlyStats.get('2026-11')?.total).toBe(pageTotal(2));
  });

  it('uses the new tariff after it starts, not the first tariff ever', () => {
    expect(monthlyStats.get('2026-11')?.electricity).toBe(750);
  });

  it('has nothing for the first reading', () => {
    expect(monthlyStats.has('2026-09')).toBe(false);
  });
});
