/**
 * Market data service — all indicators sourced from the Bank of Canada Valet API.
 *
 * Why BoC Valet:
 *   - Official Canadian central bank source (defensible, capstone-grade)
 *   - No API key, no signup, no rate-limit headache
 *   - Daily refresh cadence matches a dashboard's needs
 *   - Uniform JSON shape across every series → one generic fetcher
 *
 * Adding an indicator = one entry in the INDICATORS map below.
 */

const VALET_BASE = 'https://www.bankofcanada.ca/valet';
const CACHE_TTL_MS = 5 * 60 * 1000;        // 5 minutes
const FETCH_TIMEOUT_MS = 8000;
const HISTORY_RECENT = 90;                  // points to keep per series

export interface MarketPoint {
  date: string;          // ISO yyyy-mm-dd
  value: number;
}

export interface MarketSeries {
  key: string;           // our stable id, e.g. 'fx-cad-usd'
  seriesCode: string;    // BoC Valet series code
  name: string;
  category: 'fx' | 'rates' | 'bonds' | 'commodities';
  unit: string;
  points: MarketPoint[];
  latest: number;
  previous: number;
  change: number;
  changePercent: number;
  source: 'Bank of Canada';
  asOf: string;          // ISO date of latest observation
  fetchedAt: string;     // ISO timestamp this server fetched
}

// ── indicator registry ─────────────────────────────────────────────────────
// Verified high-confidence: FXCADUSD, FXCADEUR, FXCADGBP, FXCADJPY (standard FX naming).
// Spot-verify the others against a live curl before depending on them in prod
// (see VERIFICATION block at the bottom of this file).
interface IndicatorDef {
  seriesCode: string;
  name: string;
  category: MarketSeries['category'];
  unit: string;
}

const INDICATORS: Record<string, IndicatorDef> = {
  // ── FX ────────────────────────────────────────────────────────────────────
  'fx-cad-usd':       { seriesCode: 'FXCADUSD', name: 'CAD to USD', category: 'fx', unit: 'USD per CAD' },
  'fx-cad-eur':       { seriesCode: 'FXCADEUR', name: 'CAD to EUR', category: 'fx', unit: 'EUR per CAD' },
  'fx-cad-gbp':       { seriesCode: 'FXCADGBP', name: 'CAD to GBP', category: 'fx', unit: 'GBP per CAD' },
  'fx-cad-jpy':       { seriesCode: 'FXCADJPY', name: 'CAD to JPY', category: 'fx', unit: 'JPY per CAD' },
  'fx-cad-cny':       { seriesCode: 'FXCADCNY', name: 'CAD to CNY', category: 'fx', unit: 'CNY per CAD' },

  // ── Rates ─────────────────────────────────────────────────────────────────
  'rate-overnight':   { seriesCode: 'CBC20210',    name: 'BoC overnight rate target', category: 'rates', unit: '%' },
  'rate-prime':       { seriesCode: 'V80691311',   name: 'Chartered bank prime rate', category: 'rates', unit: '%' },

  // ── Bond yields (Government of Canada benchmark, daily) ───────────────────
  'bond-2yr':         { seriesCode: 'BD.CDN.2YR.DQ.YLD',  name: '2-year GoC bond yield',  category: 'bonds', unit: '%' },
  'bond-5yr':         { seriesCode: 'BD.CDN.5YR.DQ.YLD',  name: '5-year GoC bond yield',  category: 'bonds', unit: '%' },
  'bond-10yr':        { seriesCode: 'BD.CDN.10YR.DQ.YLD', name: '10-year GoC bond yield', category: 'bonds', unit: '%' },
};

export type IndicatorKey = keyof typeof INDICATORS;

export function isValidIndicator(k: string): k is IndicatorKey {
  return k in INDICATORS;
}

export function listIndicators(): Array<{ key: string } & IndicatorDef> {
  return Object.entries(INDICATORS).map(([key, def]) => ({ key, ...def }));
}

// ── core fetcher ───────────────────────────────────────────────────────────
async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchValetSeries(key: string, def: IndicatorDef): Promise<MarketSeries> {
  const url = `${VALET_BASE}/observations/${def.seriesCode}/json?recent=${HISTORY_RECENT}`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) {
    throw new Error(`BoC Valet returned ${res.status} for ${def.seriesCode}`);
  }
  const json: any = await res.json();

  const observations: any[] = json?.observations ?? [];
  const points: MarketPoint[] = observations
    .map(o => {
      const cell = o[def.seriesCode];
      const v = cell ? parseFloat(cell.v) : NaN;
      return { date: o.d as string, value: v };
    })
    .filter(p => Number.isFinite(p.value));

  if (points.length < 2) {
    throw new Error(`Insufficient data for ${def.seriesCode} (got ${points.length} points)`);
  }

  const latest = points[points.length - 1].value;
  const previous = points[points.length - 2].value;
  const change = latest - previous;
  const changePercent = previous !== 0 ? (change / previous) * 100 : 0;

  return {
    key,
    seriesCode: def.seriesCode,
    name: def.name,
    category: def.category,
    unit: def.unit,
    points,
    latest,
    previous,
    change,
    changePercent,
    source: 'Bank of Canada',
    asOf: points[points.length - 1].date,
    fetchedAt: new Date().toISOString(),
  };
}

// ── cache layer ────────────────────────────────────────────────────────────
type CacheEntry = { fetchedAt: number; data: MarketSeries };
const cache = new Map<string, CacheEntry>();

export async function getIndicator(key: IndicatorKey): Promise<{ data: MarketSeries; cached: boolean }> {
  const def = INDICATORS[key];
  if (!def) throw new Error(`Unknown indicator: ${key}`);

  const hit = cache.get(key);
  if (hit && Date.now() - hit.fetchedAt < CACHE_TTL_MS) {
    return { data: hit.data, cached: true };
  }
  const data = await fetchValetSeries(key, def);
  cache.set(key, { fetchedAt: Date.now(), data });
  return { data, cached: false };
}

export interface DashboardBundle {
  indicators: Record<string, MarketSeries>;
  errors: Record<string, string>;
  generatedAt: string;
}

export async function getDashboardBundle(): Promise<DashboardBundle> {
  const keys = Object.keys(INDICATORS) as IndicatorKey[];
  const results = await Promise.allSettled(keys.map(k => getIndicator(k)));

  const indicators: Record<string, MarketSeries> = {};
  const errors: Record<string, string> = {};

  results.forEach((r, i) => {
    const key = keys[i];
    if (r.status === 'fulfilled') indicators[key] = r.value.data;
    else errors[key] = r.reason?.message ?? 'unknown error';
  });

  return {
    indicators,
    errors,
    generatedAt: new Date().toISOString(),
  };
}

/* ───────────────────────────────────────────────────────────────────────────
 * VERIFICATION — run these from your terminal before depending on a series:
 *
 *   curl -s "https://www.bankofcanada.ca/valet/observations/CBC20210/json?recent=1" | jq
 *   curl -s "https://www.bankofcanada.ca/valet/observations/V80691311/json?recent=1" | jq
 *   curl -s "https://www.bankofcanada.ca/valet/observations/BD.CDN.5YR.DQ.YLD/json?recent=1" | jq
 *
 * If any series 404s or returns no observations, search the catalogue:
 *   curl -s "https://www.bankofcanada.ca/valet/lists/series/json" | jq '.series | keys[] | select(test("PRIME|prime"))'
 *
 * The catalogue lists every available series with its current code and label.
 * ─────────────────────────────────────────────────────────────────────────── */