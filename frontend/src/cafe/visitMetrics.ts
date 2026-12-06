import { metricValue, usableMonthlyRent, type Concern } from '../cafeMetrics';
import type { Bin, MarketArea, Rental } from '../types';

const storageKey = 'data-tada:visit-rentals:v2';
type SavedRentals = Record<string, { scope: string; rentals: Rental[] }>;

export function readSavedRentals(): SavedRentals {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}') as SavedRentals;
    return Object.fromEntries(['demo', 'supabase'].flatMap(mode => {
      const entry = saved?.[mode];
      if (typeof entry?.scope !== 'string' || !Array.isArray(entry.rentals)) return [];
      return [[mode, { scope: entry.scope, rentals: entry.rentals.filter(rental => rental
        && typeof rental.id === 'string' && typeof rental.area_code === 'string' && typeof rental.title === 'string'
        && Number.isFinite(rental.latitude) && Number.isFinite(rental.longitude)) }]];
    }));
  } catch {
    return {};
  }
}

export function writeSavedRentals(saved: SavedRentals) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

type VisitMetrics = Record<Concern, number | null>;
export type VisitBudget = { rent: number | null; deposit: number | null };

export function rentalBudgetValues(rental: Rental): VisitBudget {
  return {
    rent: usableMonthlyRent(rental.monthly_rent_krw) ? rental.monthly_rent_krw / 10_000 : null,
    deposit: rental.deposit_krw != null && rental.deposit_krw >= 0 ? rental.deposit_krw / 10_000 : null,
  };
}

export function visitMetrics(area: MarketArea | undefined, quarter: string, cafes: number | undefined): VisitMetrics {
  return { sales: metricValue('sales', area, quarter), demand: metricValue('demand', area, quarter), competition: cafes ?? null };
}

export function byVisitPriority(a: VisitMetrics, b: VisitMetrics, concerns: Concern[]) {
  for (const concern of concerns) {
    const first = a[concern];
    const second = b[concern];
    if (first === second) continue;
    if (first == null) return 1;
    if (second == null) return -1;
    return concern === 'competition' ? first - second : second - first;
  }
  return 0;
}

export function mostCommon(bins: Bin[] | undefined): Bin[] {
  const observed = bins?.filter(bin => bin.value != null && bin.value > 0) ?? [];
  const maximum = Math.max(...observed.map(bin => bin.value!));
  return observed.filter(bin => bin.value === maximum);
}
