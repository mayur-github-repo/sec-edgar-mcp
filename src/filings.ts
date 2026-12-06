import { padCik, type Company } from "./companies.js";
import { MINUTE, type SecClient } from "./sec-client.js";

export interface Submissions {
  cik: string;
  name: string;
  tickers?: string[];
  exchanges?: string[];
  sicDescription?: string;
  fiscalYearEnd?: string;
  stateOfIncorporation?: string;
  filings: {
    recent: {
      accessionNumber: string[];
      filingDate: string[];
      reportDate: string[];
      form: string[];
      items: string[];
      primaryDocument: string[];
      primaryDocDescription: string[];
    };
  };
}

export interface Filing {
  form: string;
  filingDate: string;
  reportDate: string;
  accessionNumber: string;
  description: string;
  /** 8-K item numbers, e.g. ["2.02", "9.01"]. */
  items: string[];
  primaryDocument: string;
  /** Direct link to the main document of the filing. */
  url: string;
  /** Link to the filing index page with all exhibits. */
  indexUrl: string;
}

export function submissionsUrl(cik: number): string {
  return `https://data.sec.gov/submissions/CIK${padCik(cik)}.json`;
}

export function archiveFolderUrl(cik: number, accessionNumber: string): string {
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${accessionNumber.replace(/-/g, "")}`;
}

export async function getSubmissions(client: SecClient, cik: number): Promise<Submissions> {
  return client.getJson<Submissions>(submissionsUrl(cik), { cacheTtlMs: 10 * MINUTE });
}

/**
 * SEC returns recent filings as parallel arrays (one array per column). This turns
 * them into one object per filing. The "recent" block holds the latest 1,000
 * filings or one year of filings, whichever is more.
 */
export function parseRecentFilings(submissions: Submissions): Filing[] {
  const recent = submissions.filings.recent;
  const cik = Number(submissions.cik);
  return recent.accessionNumber.map((accessionNumber, i) => {
    const primaryDocument = recent.primaryDocument[i] ?? "";
    const folder = archiveFolderUrl(cik, accessionNumber);
    return {
      form: recent.form[i] ?? "",
      filingDate: recent.filingDate[i] ?? "",
      reportDate: recent.reportDate[i] ?? "",
      accessionNumber,
      description: recent.primaryDocDescription[i] ?? "",
      items: (recent.items[i] ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      primaryDocument,
      url: primaryDocument ? `${folder}/${primaryDocument}` : `${folder}/${accessionNumber}-index.htm`,
      indexUrl: `${folder}/${accessionNumber}-index.htm`,
    };
  });
}

export interface FilingFilter {
  forms?: string[];
  /** When true, asking for "10-K" also returns "10-K/A". Default true. */
  includeAmendments?: boolean;
  /** ISO date; only filings on or after it. */
  since?: string;
  limit: number;
}

export function filterFilings(filings: Filing[], filter: FilingFilter): Filing[] {
  const wanted = filter.forms?.map((f) => f.trim().toUpperCase()).filter(Boolean) ?? [];
  const includeAmendments = filter.includeAmendments ?? true;
  return filings
    .filter((filing) => {
      if (filter.since && filing.filingDate < filter.since) return false;
      if (wanted.length === 0) return true;
      const form = filing.form.toUpperCase();
      return wanted.some((w) => form === w || (includeAmendments && form === `${w}/A`));
    })
    .slice(0, filter.limit);
}

/** Short names for the 8-K items people ask about most. */
export const EIGHT_K_ITEMS: Record<string, string> = {
  "1.01": "Entry into a material agreement",
  "1.02": "Termination of a material agreement",
  "1.05": "Material cybersecurity incident",
  "2.01": "Completion of acquisition or disposition",
  "2.02": "Results of operations and financial condition",
  "2.03": "Creation of a direct financial obligation",
  "2.05": "Exit or disposal costs",
  "2.06": "Material impairments",
  "3.01": "Delisting or listing rule notice",
  "4.01": "Change in auditor",
  "4.02": "Non-reliance on prior financial statements",
  "5.02": "Officer or director change",
  "5.03": "Amendment to articles or bylaws",
  "5.07": "Shareholder vote results",
  "7.01": "Regulation FD disclosure",
  "8.01": "Other events",
  "9.01": "Financial statements and exhibits",
};

export function companyFromSubmissions(submissions: Submissions, fallback: Company): Company {
  return {
    cik: fallback.cik,
    name: submissions.name || fallback.name,
    tickers: submissions.tickers?.length ? submissions.tickers : fallback.tickers,
  };
}
