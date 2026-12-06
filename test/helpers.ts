import { readFileSync } from "node:fs";
import { RateLimiter } from "../src/rate-limiter.js";
import { SecClient, type FetchFn } from "../src/sec-client.js";

const FIXTURES = new URL("./fixtures/", import.meta.url);

export function fixtureText(name: string): string {
  return readFileSync(new URL(name, FIXTURES), "utf8");
}

export function fixtureJson<T = unknown>(name: string): T {
  return JSON.parse(fixtureText(name)) as T;
}

/** Maps SEC URLs to recorded files. Anything else gets a 404, like SEC does. */
const ROUTES: Record<string, string> = {
  "https://www.sec.gov/files/company_tickers.json": "company_tickers.json",
  "https://data.sec.gov/submissions/CIK0000320193.json": "submissions_CIK0000320193.json",
  "https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json": "companyfacts_CIK0000320193.json",
  "https://data.sec.gov/api/xbrl/companyfacts/CIK0000789019.json": "companyfacts_CIK0000789019.json",
  "https://data.sec.gov/api/xbrl/companyfacts/CIK0001652044.json": "companyfacts_CIK0001652044.json",
  "https://www.sec.gov/Archives/edgar/data/320193/000032019326000024/aapl-20261102.htm": "aapl-20261102.htm",
};

export interface RecordedCall {
  url: string;
  headers: Record<string, string>;
}

export function fixtureFetch(): FetchFn & { calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
    const file = ROUTES[url];
    if (!file) return new Response("Not Found", { status: 404 });
    return new Response(fixtureText(file), { status: 200 });
  };
  return Object.assign(fn, { calls });
}

export const TEST_USER_AGENT = "sec-edgar-mcp tests test@example.com";

/** A client wired to the fixtures, with no real waiting between requests. */
export function fixtureClient(fetch: FetchFn = fixtureFetch()): SecClient {
  return new SecClient({
    userAgent: TEST_USER_AGENT,
    fetch,
    limiter: new RateLimiter(1000, 1000),
    retryDelayMs: 0,
  });
}
