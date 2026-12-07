export type Section = 'profitability' | 'competition' | 'demand' | 'rent' | 'location';
export type Area = {
  code: string; name: string; district: string; administrative_dong: string; category: string;
  latitude: number; longitude: number; area_m2: number; radius_m: number;
};
export type Metrics = {
  total_sales_krw: number | null; store_count: number; transaction_count: number | null;
  average_sales_krw: number | null; transactions_per_store: number | null; average_payment_krw: number | null;
  sales_yoy_pct: number | null; stores_yoy_pct: number | null; average_sales_yoy_pct: number | null;
  transactions_yoy_pct: number | null;
  competition_type: string;
};
export type Rental = {
  id: string; area_code: string; title: string; latitude: number; longitude: number;
  monthly_rent_krw: number | null; deposit_krw: number | null; area_m2: number | null;
  floor: string | null; maintenance_fee_krw: number | null; observed_at: string; source_url: string | null;
  source_name: string | null; is_transfer: boolean; is_demo: boolean;
};
export type MenuItem = { name: string; price_krw: number | null; source_url: string | null; source_date: string | null };
export type Store = {
  id: string; name: string; latitude: number; longitude: number; distance_m: number | null;
  menu: MenuItem[]; observed_at: string; source_url: string | null; address: string | null; brand: string | null;
};
export type Observation = { quarter: string; total_sales_krw: number | null; store_count: number; transaction_count: number | null;
  average_sales_krw: number | null; sales_yoy_pct: number | null; stores_yoy_pct: number | null };
export type ComparisonItem = { area: Area; metrics: Metrics | null; rentals: Rental[]; missing_reason: string | null; observations: Observation[] };
export type Meta = { data_mode: string; data_version: string; quarter: string; warning: string };
export type Comparison = { meta: Meta; items: ComparisonItem[] };
export type Bin = { label: string; value: number | null; share_pct: number | null };
export type Distribution = { unit: string; total?: number | null; age_basis: string; weekday_basis: string; time_basis: string; age: Bin[]; weekday: Bin[]; time: Bin[] };
export type SalesDayType = { days: number; sales_share_pct: number | null; average_payment_krw: number | null };
export type SalesByDayType = { weekday: SalesDayType; weekend: SalesDayType };
export type Detail = {
  meta: Meta; area: Area; current: Metrics | null; observations: Observation[];
  forecast: { model_version: string; interval_method: string; coverage_validated: boolean; points: {
    quarter: string; total_sales_krw: number | null; average_sales_krw: number | null; sales_yoy_pct: number | null; stores_yoy_pct: number | null;
    lower80_krw: number | null; upper80_krw: number | null; lower90_krw: number | null; upper90_krw: number | null;
  }[] } | null;
  demand: Record<string, Distribution>; sales_by_day_type?: SalesByDayType | null;
  rentals: Rental[]; stores: Store[]; missing_reason: string | null;
};
export type MarketArea = Metrics & {
  area_code: string; opened_store_count: number | null; closed_store_count: number | null; franchise_store_count: number | null;
  worker_count: number | null; resident_count: number | null;
  transaction_shares: { age: (number | null)[]; time: (number | null)[]; weekday: (number | null)[] } | null;
  forecast_average_sales_change_pct: number | null; rent_sample_count: number; rent_per_m2_krw: number | null;
  annual_outlook: AnnualOutlook | null;
};
export type AnnualOutlook = {
  start_quarter: string; end_quarter: string; group: string; sample_count: number;
  last_year_sales_krw: number; sales_low_krw: number; sales_high_krw: number;
  last_year_average_sales_krw: number; average_low_krw: number; average_high_krw: number;
  coverage_pct: number; average_coverage_pct: number;
};
export type MarketOverview = { meta: Meta; items: MarketArea[] };
export type AreaSummary = { area_code: string; text: string };
export type Explanation = {
  status: 'completed' | 'running' | 'disabled' | 'unavailable' | 'failed'; cache_key: string; cache_hit: boolean;
  message: string | null; retry_after_seconds: number | null; prompt_version: string; model: string | null;
  content: { summary: string; blocks: { title: string; text: string; evidence_ids: string[] }[]; caveats: string[]; area_summaries?: AreaSummary[] } | null;
  evidence: { facts?: Record<string, unknown> };
};
export type Config = { data_mode: string; llm_enabled: boolean; llm_auth_required: boolean; demo_area_codes: string[]; quarters: string[] };
