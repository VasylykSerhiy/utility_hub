import * as shared from '@workspace/utils/schemas/services';
import { describe, expect, it } from 'vitest';

import * as db from '../db/schema';

describe('shared lists match the database checks', () => {
  it.each([
    ['METER_KINDS', shared.METER_KINDS, db.METER_KINDS],
    ['METER_UNITS', shared.METER_UNITS, db.METER_UNITS],
    ['METER_ZONES', shared.METER_ZONES, db.METER_ZONES],
    ['SERVICE_KINDS', shared.SERVICE_KINDS, db.SERVICE_KINDS],
    ['SERVICE_BILLING', shared.SERVICE_BILLING, db.SERVICE_BILLING],
    ['SERVICE_UNIT_BASIS', shared.SERVICE_UNIT_BASIS, db.SERVICE_UNIT_BASIS],
  ] as const)('%s', (_name, fromShared, fromDb) => {
    expect([...fromShared]).toEqual([...fromDb]);
  });
});
