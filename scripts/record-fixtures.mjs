#!/usr/bin/env node
// Re-records the test fixtures from the live SEC API and trims them so the repo stays
// small. Run `npm run build` first. Usage:
//   SEC_USER_AGENT="Your Name you@example.com" npm run record-fixtures
import { mkdir, writeFile } from "node:fs/promises";
import { METRICS } from "../dist/facts.js";
import { SecClient } from "../dist/sec-client.js";

const userAgent = process.env.SEC_USER_AGENT;
if (!userAgent) {
  console.error("Set SEC_USER_AGENT first.");
  process.exit(1);
}
const client = new SecClient({ userAgent });
const dir = new URL("../test/fixtures/", import.meta.url);
await mkdir(dir, { recursive: true });

async function save(name, data) {
  const body = typeof data === "string" ? data : JSON.stringify(data, null, 1) + "\n";
  await writeFile(new URL(name, dir), body);
  console.log(`wrote test/fixtures/${name} (${body.length} bytes)`);
}

// company_tickers.json: the 40 largest companies plus a few rows the tests rely on.
const tickers = await client.getJson("https://www.sec.gov/files/company_tickers.json");
const extra = new Set(["BRK-A", "BRK-B", "APLE", "AMZN", "META"]);
const rows = Object.values(tickers).filter((row, i) => i < 40 || extra.has(row.ticker));
await save("company_tickers.json", Object.fromEntries(rows.map((row, i) => [String(i), row])));

// Submissions for Apple: header fields plus the latest 80 filings.
const sub = await client.getJson("https://data.sec.gov/submissions/CIK0000320193.json");
const recent = Object.fromEntries(
  Object.entries(sub.filings.recent).map(([key, values]) => [key, values.slice(0, 80)]),
);
const { cik, name, tickers: subTickers, exchanges, sicDescription, fiscalYearEnd, stateOfIncorporation } = sub;
await save("submissions_CIK0000320193.json", {
  cik, name, tickers: subTickers, exchanges, sicDescription, fiscalYearEnd, stateOfIncorporation,
  filings: { recent, files: [] },
});

// Company facts: only the concepts this server reads, and only periods since 2018.
const concepts = new Set(Object.values(METRICS).flatMap((m) => m.concepts));
for (const cikPadded of ["0000320193", "0000789019", "0001652044"]) {
  const facts = await client.getJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cikPadded}.json`);
  const gaap = {};
  for (const [concept, body] of Object.entries(facts.facts["us-gaap"] ?? {})) {
    if (!concepts.has(concept)) continue;
    const units = {};
    for (const [unit, entries] of Object.entries(body.units)) {
      const kept = entries.filter((e) => e.end >= "2018-01-01");
      if (kept.length) units[unit] = kept;
    }
    gaap[concept] = { label: body.label, units };
  }
  await save(`companyfacts_CIK${cikPadded}.json`, {
    cik: facts.cik, entityName: facts.entityName, facts: { "us-gaap": gaap },
  });
}

// One small filing document (Apple's Q4 FY2026 earnings 8-K) for filing_text tests.
const html = await client.getText(
  "https://www.sec.gov/Archives/edgar/data/320193/000032019326000024/aapl-20261102.htm",
);
await save("aapl-20261102.htm", html);
