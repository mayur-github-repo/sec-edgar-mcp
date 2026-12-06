import { padCik } from "./companies.js";
import { SecApiError, UserInputError } from "./errors.js";
import { MINUTE, type SecClient } from "./sec-client.js";

export interface FactEntry {
  start?: string;
  end: string;
  val: number;
  accn: string;
  fy: number;
  fp: string;
  form: string;
  filed: string;
  frame?: string;
}

export interface CompanyFacts {
  cik: number;
  entityName: string;
  facts: Record<string, Record<string, { label?: string; units: Record<string, FactEntry[]> }>>;
}

export type MetricKind = "duration" | "instant";

export interface MetricDefinition {
  label: string;
  /** us-gaap concepts to try, most preferred first. Companies switch tags over the years. */
  concepts: string[];
  unit: "USD" | "USD/shares";
  kind: MetricKind;
}

export const METRICS = {
  revenue: {
    label: "Revenue",
    concepts: [
      "Revenues",
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "RevenueFromContractWithCustomerIncludingAssessedTax",
      "SalesRevenueNet",
      "SalesRevenueGoodsNet",
    ],
    unit: "USD",
    kind: "duration",
  },
  net_income: {
    label: "Net income",
    concepts: ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"],
    unit: "USD",
    kind: "duration",
  },
  operating_income: {
    label: "Operating income",
    concepts: ["OperatingIncomeLoss"],
    unit: "USD",
    kind: "duration",
  },
  eps_diluted: {
    label: "EPS (diluted)",
    concepts: ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted"],
    unit: "USD/shares",
    kind: "duration",
  },
  eps_basic: {
    label: "EPS (basic)",
    concepts: ["EarningsPerShareBasic", "EarningsPerShareBasicAndDiluted"],
    unit: "USD/shares",
    kind: "duration",
  },
  operating_cash_flow: {
    label: "Operating cash flow",
    concepts: [
      "NetCashProvidedByUsedInOperatingActivities",
      "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ],
    unit: "USD",
    kind: "duration",
  },
  cash: {
    label: "Cash and equivalents",
    concepts: [
      "CashAndCashEquivalentsAtCarryingValue",
      "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
      "Cash",
    ],
    unit: "USD",
    kind: "instant",
  },
  total_assets: {
    label: "Total assets",
    concepts: ["Assets"],
    unit: "USD",
    kind: "instant",
  },
  total_liabilities: {
    label: "Total liabilities",
    concepts: ["Liabilities"],
    unit: "USD",
    kind: "instant",
  },
  stockholders_equity: {
    label: "Stockholders' equity",
    concepts: [
      "StockholdersEquity",
      "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
    ],
    unit: "USD",
    kind: "instant",
  },
} satisfies Record<string, MetricDefinition>;

export type MetricKey = keyof typeof METRICS;
export const METRIC_KEYS = Object.keys(METRICS) as [MetricKey, ...MetricKey[]];
export const DEFAULT_METRICS: MetricKey[] = ["revenue", "net_income", "eps_diluted", "cash"];

const ANNUAL_FORMS = new Set(["10-K", "10-K/A", "20-F", "20-F/A", "40-F", "40-F/A"]);

export interface AnnualValue {
  /** Fiscal year as the company labels it in its annual report. */
  fiscalYear: number;
  periodStart?: string;
  periodEnd: string;
  value: number;
  concept: string;
  form: string;
  filed: string;
  accessionNumber: string;
}

export interface MetricSeries {
  metric: MetricKey;
  label: string;
  unit: string;
  values: AnnualValue[];
}

export function companyFactsUrl(cik: number): string {
  return `https://data.sec.gov/api/xbrl/companyfacts/CIK${padCik(cik)}.json`;
}

export async function getCompanyFacts(client: SecClient, cik: number): Promise<CompanyFacts> {
  try {
    return await client.getJson<CompanyFacts>(companyFactsUrl(cik), { cacheTtlMs: 10 * MINUTE });
  } catch (error) {
    if (error instanceof SecApiError && error.status === 404) {
      throw new UserInputError(
        `SEC has no XBRL financial data for CIK ${cik}. Funds, trusts and very small ` +
          `or foreign filers often do not file XBRL financial statements.`,
      );
    }
    throw error;
  }
}

function daysBetween(start: string, end: string): number {
  return (Date.parse(end) - Date.parse(start)) / 86_400_000;
}

function isFullYear(entry: FactEntry, kind: MetricKind): boolean {
  if (!ANNUAL_FORMS.has(entry.form) || entry.fp !== "FY") return false;
  if (kind === "instant") return entry.start === undefined;
  if (!entry.start) return false;
  // 52/53-week fiscal years run 364 or 371 days. This also drops the three-month
  // fourth-quarter figures that many 10-Ks report next to the full year.
  const days = daysBetween(entry.start, entry.end);
  return days >= 350 && days <= 380;
}

const fiscalYearCache = new WeakMap<CompanyFacts, (periodEnd: string) => number>();

/**
 * Works out which fiscal year a period end belongs to, as the company labels it.
 *
 * Every annual report tags its own year and the prior years (as comparatives) with the
 * fiscal year of the report, so the tag on a single fact is not enough. Instead, for
 * each filing, the latest full-year period it reports is its own fiscal year. Mapping
 * those period ends to the filing's fiscal year gives an exact label for every year
 * the company filed a 10-K for. Older periods fall back to the company's usual gap
 * between calendar year and fiscal year.
 */
export function fiscalYearResolver(facts: CompanyFacts): (periodEnd: string) => number {
  const cached = fiscalYearCache.get(facts);
  if (cached) return cached;

  const ownPeriod = new Map<string, { end: string; fy: number }>();
  for (const taxonomy of Object.values(facts.facts)) {
    for (const concept of Object.values(taxonomy)) {
      for (const entries of Object.values(concept.units)) {
        for (const entry of entries) {
          if (!isFullYear(entry, "duration")) continue;
          const current = ownPeriod.get(entry.accn);
          if (!current || entry.end > current.end) ownPeriod.set(entry.accn, { end: entry.end, fy: entry.fy });
        }
      }
    }
  }

  const byEnd = new Map<string, number>();
  const offsets = new Map<number, number>();
  for (const { end, fy } of ownPeriod.values()) {
    byEnd.set(end, fy);
    const offset = fy - Number(end.slice(0, 4));
    offsets.set(offset, (offsets.get(offset) ?? 0) + 1);
  }
  const usualOffset = [...offsets.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;

  const resolve = (periodEnd: string) => byEnd.get(periodEnd) ?? Number(periodEnd.slice(0, 4)) + usualOffset;
  fiscalYearCache.set(facts, resolve);
  return resolve;
}

/**
 * Builds one value per fiscal year for a metric from SEC's companyfacts data.
 *
 * - Only full-year figures from annual reports count (10-K, 20-F, 40-F, amendments).
 * - The same period shows up in several filings (as the current year, then as a
 *   comparative). The most recently filed value wins, so restatements are picked up.
 * - When a company changed concepts (for example Revenues to
 *   RevenueFromContractWithCustomerExcludingAssessedTax in 2018), each year uses the
 *   most preferred concept that has a value for it.
 */
export function annualSeries(facts: CompanyFacts, metric: MetricKey, years: number): MetricSeries {
  const definition: MetricDefinition = METRICS[metric];
  const gaap = facts.facts["us-gaap"] ?? {};
  const fiscalYearOf = fiscalYearResolver(facts);
  const byPeriodEnd = new Map<string, AnnualValue>();

  for (const concept of definition.concepts) {
    const latestByEnd = new Map<string, FactEntry>();
    for (const entry of gaap[concept]?.units[definition.unit] ?? []) {
      if (!isFullYear(entry, definition.kind)) continue;
      const seen = latestByEnd.get(entry.end);
      if (!seen || entry.filed > seen.filed) latestByEnd.set(entry.end, entry);
    }

    for (const [end, latest] of latestByEnd) {
      if (byPeriodEnd.has(end)) continue; // a more preferred concept already covers it
      byPeriodEnd.set(end, {
        fiscalYear: fiscalYearOf(end),
        periodStart: latest.start,
        periodEnd: end,
        value: latest.val,
        concept,
        form: latest.form,
        filed: latest.filed,
        accessionNumber: latest.accn,
      });
    }
  }

  // Keep one value per fiscal year (the later period end wins if two collide, which
  // can happen after a fiscal year-end change), newest first.
  const byYear = new Map<number, AnnualValue>();
  for (const value of byPeriodEnd.values()) {
    const existing = byYear.get(value.fiscalYear);
    if (!existing || value.periodEnd > existing.periodEnd) byYear.set(value.fiscalYear, value);
  }
  const values = [...byYear.values()]
    .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))
    .slice(0, years);

  return { metric, label: definition.label, unit: definition.unit, values };
}
