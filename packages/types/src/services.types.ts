export type MeterKind = 'electricity' | 'water' | 'hot_water' | 'gas' | 'heat' | 'other';
export type MeterUnit = 'kwh' | 'm3' | 'gcal' | 'unit';
export type MeterZone = 'total' | 'day' | 'night';
export type ServiceKind =
  | 'electricity'
  | 'gas'
  | 'gas_distribution'
  | 'water_supply'
  | 'water_drainage'
  | 'hot_water'
  | 'heating'
  | 'garbage'
  | 'maintenance'
  | 'internet'
  | 'intercom'
  | 'custom';
export type ServiceBilling = 'meter' | 'fixed' | 'per_unit';
export type ServiceUnitBasis = 'residents' | 'area_m2';

export interface IMeterItem {
  id: string;
  kind: MeterKind;
  name: string;
  unit: MeterUnit;
  zones: 1 | 2;
  sortOrder: number;
  archivedAt: string | null;
}

export interface IPriceRate {
  zone: MeterZone;
  upTo: number | null;
  rate: number;
}

export interface IServicePrice {
  id: string;
  validFrom: string;
  fixedAmount: number | null;
  rates: IPriceRate[];
}

export interface IServiceItem {
  id: string;
  kind: ServiceKind;
  name: string | null;
  billing: ServiceBilling;
  meterId: string | null;
  unitBasis: ServiceUnitBasis | null;
  sortOrder: number;
  archivedAt: string | null;
  /** Oldest first. */
  prices: IServicePrice[];
  /** The price in force today, if any. */
  currentPrice: IServicePrice | null;
}

export interface IPropertyServices {
  residents: number | null;
  areaM2: number | null;
  meters: IMeterItem[];
  services: IServiceItem[];
}
