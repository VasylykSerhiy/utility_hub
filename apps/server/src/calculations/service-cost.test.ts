import { describe, expect, it } from 'vitest';

import {
  applyDiscounts,
  legacyBreakdown,
  type MeterReadingValue,
  priceForDay,
  propertyServiceCosts,
  type ServiceDef,
  type ServiceReading,
  tieredAmount,
} from './service-cost';

const reading = (id: string, date: string, values: MeterReadingValue[]): ServiceReading => ({
  id,
  date,
  values,
});
const v = (meter_id: string, value: number, extra: Partial<MeterReadingValue> = {}) => ({
  meter_id,
  zone: 'total' as const,
  value,
  ...extra,
});

const meterService = (
  id: string,
  meter_id: string,
  rate: number,
  extra: Partial<ServiceDef> = {},
): ServiceDef => ({
  id,
  kind: 'water_supply',
  billing: 'meter',
  meter_id,
  unit_basis: null,
  active_months: null,
  prices: [
    { valid_from: '2025-01-01', fixed_amount: null, rates: [{ zone: 'total', up_to: null, rate }] },
  ],
  discounts: [],
  ...extra,
});

const fixedService = (id: string, amount: number, extra: Partial<ServiceDef> = {}): ServiceDef => ({
  id,
  kind: 'internet',
  billing: 'fixed',
  meter_id: null,
  unit_basis: null,
  active_months: null,
  prices: [{ valid_from: '2025-01-01', fixed_amount: amount, rates: [] }],
  discounts: [],
  ...extra,
});

const amounts = (costs: ReturnType<typeof propertyServiceCosts>) =>
  costs.map(c => Object.fromEntries(c.services.map(s => [s.service_id, s.amount])));

describe('tieredAmount', () => {
  it('is quantity × rate for a plain price', () => {
    expect(tieredAmount(10, [{ zone: 'total', up_to: null, rate: 4.32 }])).toBeCloseTo(43.2);
  });

  it('charges each tier for its own part', () => {
    const tiers = [
      { zone: 'total' as const, up_to: null, rate: 3 },
      { zone: 'total' as const, up_to: 100, rate: 2 },
    ];
    expect(tieredAmount(80, tiers)).toBe(160);
    expect(tieredAmount(150, tiers)).toBe(100 * 2 + 50 * 3);
  });

  it('is 0 without rates', () => {
    expect(tieredAmount(50, [])).toBe(0);
  });
});

describe('priceForDay', () => {
  const prices = [
    { valid_from: '2026-06-01', fixed_amount: 2, rates: [] },
    { valid_from: '2025-01-01', fixed_amount: 1, rates: [] },
  ];
  it('takes the latest price on or before the day', () => {
    expect(priceForDay(prices, '2026-05-31')?.fixed_amount).toBe(1);
    expect(priceForDay(prices, '2026-06-01')?.fixed_amount).toBe(2);
  });
  it('is null before the first price', () => {
    expect(priceForDay(prices, '2024-12-31')).toBeNull();
  });
});

describe('applyDiscounts', () => {
  it('applies percents, then amounts, only between their dates', () => {
    const discounts = [
      { kind: 'percent' as const, value: 25, valid_from: '2026-01-01', valid_to: '2026-12-31' },
      { kind: 'amount' as const, value: 10, valid_from: '2026-03-01', valid_to: null },
    ];
    expect(applyDiscounts(200, discounts, '2026-02-01')).toBe(150);
    expect(applyDiscounts(200, discounts, '2026-04-01')).toBe(140);
    expect(applyDiscounts(200, discounts, '2027-01-01')).toBe(190);
  });

  it('never goes below 0', () => {
    expect(
      applyDiscounts(
        50,
        [{ kind: 'amount', value: 80, valid_from: '2026-01-01', valid_to: null }],
        '2026-02-01',
      ),
    ).toBe(0);
  });
});

describe('propertyServiceCosts', () => {
  it('charges nothing for the first reading', () => {
    const costs = propertyServiceCosts(
      [reading('r1', '2026-01-01', [v('w', 100)])],
      [meterService('water', 'w', 30), fixedService('net', 250)],
    );
    expect(costs[0]?.total).toBe(0);
  });

  it('bills two services from one meter', () => {
    const costs = propertyServiceCosts(
      [reading('r1', '2026-01-01', [v('w', 100)]), reading('r2', '2026-02-01', [v('w', 105)])],
      [meterService('supply', 'w', 30), meterService('drain', 'w', 20, { kind: 'water_drainage' })],
    );
    expect(amounts(costs)[1]).toEqual({ supply: 150, drain: 100 });
    expect(costs[1]?.total).toBe(250);
  });

  it('counts from the last known value when a reading skipped the meter', () => {
    const costs = propertyServiceCosts(
      [
        reading('r1', '2026-01-01', [v('w', 100)]),
        reading('r2', '2026-02-01', []),
        reading('r3', '2026-03-01', [v('w', 109)]),
      ],
      [meterService('water', 'w', 10)],
    );
    expect(amounts(costs).map(a => a.water)).toEqual([0, 0, 90]);
  });

  it('handles a meter replacement', () => {
    const costs = propertyServiceCosts(
      [
        reading('r1', '2026-01-01', [v('w', 990)]),
        reading('r2', '2026-02-01', [v('w', 4, { old_meter_final: 995, new_meter_start: 0 })]),
      ],
      [meterService('water', 'w', 10)],
    );
    expect(amounts(costs)[1]?.water).toBe(90);
  });

  it('charges day and night at their own rates', () => {
    const service: ServiceDef = meterService('el', 'e', 0, {
      kind: 'electricity',
      prices: [
        {
          valid_from: '2025-01-01',
          fixed_amount: null,
          rates: [
            { zone: 'day', up_to: null, rate: 4.32 },
            { zone: 'night', up_to: null, rate: 2.16 },
          ],
        },
      ],
    });
    const costs = propertyServiceCosts(
      [
        reading('r1', '2026-01-01', [
          v('e', 1000, { zone: 'day' }),
          v('e', 500, { zone: 'night' }),
        ]),
        reading('r2', '2026-02-01', [
          v('e', 1100, { zone: 'day' }),
          v('e', 550, { zone: 'night' }),
        ]),
      ],
      [service],
    );
    expect(amounts(costs)[1]?.el).toBe(100 * 4.32 + 50 * 2.16);
  });

  it('charges seasonal services only in their months', () => {
    const heating = fixedService('heat', 1200, {
      kind: 'heating',
      active_months: [10, 11, 12, 1, 2, 3, 4],
    });
    const costs = propertyServiceCosts(
      [
        reading('r1', '2026-03-01', []),
        reading('r2', '2026-04-01', []),
        reading('r3', '2026-05-01', []),
      ],
      [heating],
    );
    expect(amounts(costs).map(a => a.heat)).toEqual([0, 1200, 0]);
  });

  it('multiplies per-unit prices by residents or area', () => {
    const garbage: ServiceDef = {
      ...fixedService('garbage', 0, { kind: 'garbage' }),
      billing: 'per_unit',
      unit_basis: 'residents',
      prices: [
        {
          valid_from: '2025-01-01',
          fixed_amount: null,
          rates: [{ zone: 'total', up_to: null, rate: 45.5 }],
        },
      ],
    };
    const costs = propertyServiceCosts(
      [reading('r1', '2026-01-01', []), reading('r2', '2026-02-01', [])],
      [garbage],
      { residents: 3, area_m2: null },
    );
    expect(amounts(costs)[1]?.garbage).toBe(136.5);
  });

  it('uses the price in force on the reading date', () => {
    const net = fixedService('net', 0, {
      prices: [
        { valid_from: '2025-01-01', fixed_amount: 200, rates: [] },
        { valid_from: '2026-02-01', fixed_amount: 250, rates: [] },
      ],
    });
    const costs = propertyServiceCosts(
      [
        reading('r1', '2026-01-01', []),
        reading('r2', '2026-01-15', []),
        reading('r3', '2026-02-01', []),
      ],
      [net],
    );
    expect(amounts(costs).map(a => a.net)).toEqual([0, 200, 250]);
  });
});

describe('legacyBreakdown', () => {
  it('groups services into the old water / gas / electricity / fixed parts', () => {
    const services = [
      meterService('water', 'w', 30),
      meterService('gas', 'g', 8, { kind: 'gas' }),
      fixedService('net', 250),
      fixedService('dist', 60, { kind: 'gas_distribution' }),
    ];
    const costs = propertyServiceCosts(
      [
        reading('r1', '2026-01-01', [v('w', 10), v('g', 100)]),
        reading('r2', '2026-02-01', [v('w', 12), v('g', 110)]),
      ],
      services,
    );
    const second = costs[1];
    if (!second) throw new Error('no second reading');
    expect(legacyBreakdown(second, services)).toEqual({
      water: 60,
      gas: 80,
      electricity: 0,
      fixed: 310,
      total: 450,
    });
  });
});
