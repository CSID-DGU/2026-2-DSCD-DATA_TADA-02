import type { ConcernKey, Profile } from './concerns.mjs';
import type { Detail, MarketArea } from './types';

export type Grade = 'good' | 'fair' | 'caution' | 'missing';
export type Indicators = {
  averageSales: number | null; averageSalesChange: number | null; closureRate: number | null; dailyTransactions: number | null;
  ageShare: number | null; timeShare: number | null; dayShare: number | null; people: number | null;
  monthlyRent: number | null; rentRatio: number | null; outlook: number | null;
};
export type ScreenResult = {
  code: string; item: MarketArea; values: Indicators; percentiles: Record<keyof Indicators, number | null>;
  scores: Record<ConcernKey, number | null>; total: number | null;
};
export const MIN_STORES: number;
export const MIN_RENT_SAMPLES: number;
export const PRIORITY_WEIGHTS: number[];
export const GRADE_LABELS: Record<Grade, string>;
export function won(krw: number): string;
export function topShare(percentile: number): number;
export function quarterDays(quarter: string): number;
export function ranker(values: (number | null)[]): (value: number | null) => number | null;
export function grade(score: number | null): Grade;
export function indicators(item: MarketArea, profile: Profile): Indicators;
export function concernScores(percentiles: Record<keyof Indicators, number | null>): Record<ConcernKey, number | null>;
export function totalScore(scores: Record<ConcernKey, number | null>, concerns: ConcernKey[]): number | null;
export function screenAreas(items: MarketArea[], profile: Profile, districtByCode: Map<string, string>): {
  poolSize: number; excludedCount: number; byCode: Map<string, ScreenResult>; ranked: ScreenResult[];
};
export function concernInsight(key: ConcernKey, result: ScreenResult, profile: Profile, quarter: string): { value: string; text: string };
export function cautions(result: ScreenResult, profile: Profile): string[];
export function bestByConcern(results: ScreenResult[], keys: ConcernKey[]): { key: ConcernKey; code: string | null }[];
export function fieldChecklist(detail: Detail, result: ScreenResult | undefined, profile: Profile): string[];
