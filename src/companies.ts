import { UserInputError } from "./errors.js";
import { HOUR, type SecClient } from "./sec-client.js";

export const COMPANY_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";

export interface Company {
  cik: number;
  name: string;
  /** All tickers SEC lists for this CIK, most prominent first. */
  tickers: string[];
}

export interface CompanyMatch extends Company {
  score: number;
}

interface TickerRow {
  cik_str: number;
  ticker: string;
  title: string;
}

/** Zero-pads a CIK to the 10 digits that data.sec.gov URLs expect. */
export function padCik(cik: number): string {
  return String(cik).padStart(10, "0");
}

/** BRK.B, brk-b and BRK/B all become BRKB. */
function normalizeTicker(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Downloads SEC's ticker list (about 10,000 rows) and groups it by CIK. The list is
 * cached for 24 hours, so only the first lookup of a session hits the network.
 */
export async function loadCompanies(client: SecClient): Promise<Company[]> {
  const raw = await client.getJson<Record<string, TickerRow>>(COMPANY_TICKERS_URL, {
    cacheTtlMs: 24 * HOUR,
  });
  const byCik = new Map<number, Company>();
  for (const row of Object.values(raw)) {
    const existing = byCik.get(row.cik_str);
    if (existing) {
      existing.tickers.push(row.ticker);
    } else {
      byCik.set(row.cik_str, { cik: row.cik_str, name: row.title, tickers: [row.ticker] });
    }
  }
  // SEC orders the file roughly by size, so array order is a useful tie-breaker.
  return [...byCik.values()];
}

function scoreCompany(company: Company, query: string): number {
  const ticker = normalizeTicker(query);
  if (ticker && company.tickers.some((t) => normalizeTicker(t) === ticker)) return 100;
  if (/^\d+$/.test(query) && Number(query) === company.cik) return 100;

  const q = normalizeName(query);
  if (!q) return 0;
  const name = normalizeName(company.name);
  if (name === q) return 90;
  if (name.startsWith(q + " ") || name.startsWith(q)) return 70;
  if (name.split(" ").some((word) => word.startsWith(q)) || name.includes(" " + q)) return 50;
  if (name.includes(q)) return 30;
  return 0;
}

/** Ranks companies against a ticker, CIK or name fragment. */
export function searchCompanies(
  companies: Company[],
  query: string,
  limit = 10,
): CompanyMatch[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const matches: { match: CompanyMatch; order: number }[] = [];
  companies.forEach((company, order) => {
    const score = scoreCompany(company, trimmed);
    if (score > 0) matches.push({ match: { ...company, score }, order });
  });
  matches.sort((a, b) => b.match.score - a.match.score || a.order - b.order);
  return matches.slice(0, limit).map((m) => m.match);
}

/**
 * Turns whatever the caller typed (ticker, CIK or company name) into one company.
 * A bare number is accepted as a CIK even when it has no ticker, because many SEC
 * filers (funds, private issuers) are not in the ticker list.
 */
export async function resolveCompany(client: SecClient, query: string): Promise<Company> {
  const trimmed = query.trim();
  if (!trimmed) throw new UserInputError("Company is empty. Pass a ticker, CIK or company name.");

  const companies = await loadCompanies(client);

  if (/^\d{1,10}$/.test(trimmed)) {
    const cik = Number(trimmed);
    return companies.find((c) => c.cik === cik) ?? { cik, name: `CIK ${cik}`, tickers: [] };
  }

  const [best] = searchCompanies(companies, trimmed, 1);
  if (!best || best.score < 50) {
    throw new UserInputError(
      `No company matches "${trimmed}". Use search_company to find the right ticker or CIK.`,
    );
  }
  const { score: _score, ...company } = best;
  return company;
}
