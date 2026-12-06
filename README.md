# sec-edgar-mcp

[![CI](https://github.com/mayur-github-repo/sec-edgar-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/mayur-github-repo/sec-edgar-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

An [MCP](https://modelcontextprotocol.io) server that gives Claude (or any MCP client) direct access to the SEC's free EDGAR API. Ask about a public company in plain English and Claude can look up its CIK, list its latest 10-K, 10-Q and 8-K filings, pull several years of revenue, net income, EPS and cash from its XBRL financial statements, compare companies side by side, and read the text of a filing. It runs locally over stdio, needs no API key and costs nothing to run. The only setup is a User-Agent string with your contact email, which the SEC asks every automated client to send.

## Demo

The questions are examples of what you might ask. The tool calls and results under them are real output from this server (SEC data as of December 2026, some columns trimmed to fit).

**You:** How have Microsoft's revenue and earnings grown over the last three years?

Claude calls `financial_facts`:

```json
{ "company": "MSFT", "years": 3 }
```

```
MICROSOFT CORP (MSFT), CIK 789019

| Fiscal year | Period end | Revenue           | Net income        | EPS (diluted)   | Cash and equivalents |
| ----------- | ---------- | ----------------- | ----------------- | --------------- | -------------------- |
| FY2026      | 2026-06-30 | $331.84B (+17.8%) | $133.75B (+31.3%) | $17.95 (+31.6%) | $20.93B (-30.8%)     |
| FY2025      | 2025-06-30 | $281.72B (+14.9%) | $101.83B (+15.5%) | $13.64 (+15.6%) | $30.24B (+65.1%)     |
| FY2024      | 2024-06-30 | $245.12B          | $88.14B           | $11.80          | $18.32B              |

Source: SEC XBRL company facts, us-gaap concepts (Revenue: RevenueFromContractWithCustomerExcludingAssessedTax; ...)
```

**You:** Compare net income for Apple, Microsoft and Alphabet.

Claude calls `compare_companies`:

```json
{ "companies": ["AAPL", "MSFT", "GOOGL"], "metric": "net_income", "years": 2 }
```

```
Net income, last 2 fiscal year(s)

| Company               | FY ends | FY2026   | FY2025   | Latest YoY |
| --------------------- | ------- | -------- | -------- | ---------- |
| Apple Inc. (AAPL)     | 09-26   | $132.18B | $112.01B | +18.0%     |
| MICROSOFT CORP (MSFT) | 06-30   | $133.75B | $101.83B | +31.3%     |
| Alphabet Inc. (GOOGL) | 12-31   | n/a      | $132.17B | +32.0%     |

Highest latest value: MICROSOFT CORP at $133.75B (FY2026).
```

Alphabet's fiscal year follows the calendar, so its FY2026 10-K is not out yet. The table shows that as `n/a` instead of mixing years.

**You:** What did Apple file recently, and what were the main risk factors in the last 10-K?

Claude calls `recent_filings`, then `filing_text` with the 10-K link from the first result:

```json
{ "company": "AAPL", "form_types": ["10-K", "8-K"], "limit": 3 }
```

```
Apple Inc. (AAPL), CIK 320193
Industry: Electronic Computers
Fiscal year ends: 09-25

| Filed      | Form | Period     | Description                                                   | Document |
| ---------- | ---- | ---------- | ------------------------------------------------------------- | -------- |
| 2026-11-09 | 8-K  | 2026-11-05 | 8.01 Other events; 9.01 Financial statements and exhibits     | https://www.sec.gov/Archives/edgar/data/320193/000114036126042798/ef20085077_8k.htm |
| 2026-11-03 | 10-K | 2026-09-26 | 10-K                                                          | https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/aapl-20260926.htm |
| 2026-11-02 | 8-K  | 2026-11-02 | 2.02 Results of operations and financial condition; 9.01 ...  | https://www.sec.gov/Archives/edgar/data/320193/000032019326000024/aapl-20261102.htm |
```

```json
{ "url": "https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/aapl-20260926.htm", "find": "Item 1A", "max_chars": 20000 }
```

The first match for "Item 1A" is the table of contents, so Claude calls again with the same `find` and an `offset` past it, then summarizes the risk factors section.

## Tools

All tools are read-only. A company can be given as a ticker (`AAPL`, `BRK.B`), a CIK (`320193`) or a name (`"nvidia"`).

| Tool | What it does | Inputs (defaults) |
| --- | --- | --- |
| `search_company` | Finds companies by ticker, CIK or name and returns CIK and tickers. | `query`, `limit` (10, max 25) |
| `recent_filings` | Lists recent filings with dates, period, 8-K item names and document links. | `company`, `form_types` (`["10-K","10-Q","8-K"]`, `[]` for all), `limit` (10, max 50), `since` (a date such as `2026-01-01`), `include_amendments` (true) |
| `financial_facts` | Annual figures from XBRL filings, one row per fiscal year, with year-over-year change. | `company`, `metrics` (revenue, net_income, eps_diluted, cash), `years` (5, max 10) |
| `compare_companies` | One metric for 2 to 5 companies side by side. | `companies`, `metric` (revenue), `years` (3, max 10) |
| `filing_text` | Main document of a filing as plain text, in pages. | `url`, or `company` + `accession_number`; `offset` (0), `max_chars` (20000, max 100000), `find` |

Metrics for `financial_facts` and `compare_companies`: `revenue`, `net_income`, `operating_income`, `eps_diluted`, `eps_basic`, `operating_cash_flow`, `cash`, `total_assets`, `total_liabilities`, `stockholders_equity`.

Each result has a readable markdown table for the model and the same data as `structuredContent` for clients that want JSON.

## Install

You need Node.js 18 or newer. Building from source needs Node 22 or newer, because the test tools require it.

```bash
git clone https://github.com/mayur-github-repo/sec-edgar-mcp.git
cd sec-edgar-mcp
npm install
npm run build
```

`npm install` also runs the build, so `dist/index.js` is ready after the first command. Use its absolute path in the client config below.

### Claude Desktop

Open Settings, then Developer, then Edit Config, and add the server to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "sec-edgar": {
      "command": "node",
      "args": ["/absolute/path/to/sec-edgar-mcp/dist/index.js"],
      "env": {
        "SEC_USER_AGENT": "Your Name you@example.com"
      }
    }
  }
}
```

Restart Claude Desktop, then ask one of the questions from the demo.

### Claude Code

```bash
claude mcp add sec-edgar -s user -e SEC_USER_AGENT="Your Name you@example.com" -- node /absolute/path/to/sec-edgar-mcp/dist/index.js
```

`-s user` makes it available in every project. Leave it out to add the server to the current project only. Check it with `claude mcp list`, or `/mcp` inside a session.

### Other clients

Any MCP client that can launch a stdio server works. To poke at the tools by hand, use the MCP Inspector:

```bash
SEC_USER_AGENT="Your Name you@example.com" npx @modelcontextprotocol/inspector node dist/index.js
```

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `SEC_USER_AGENT` | yes | Your name or app name and a contact email, for example `Jane Doe jane@example.com`. The SEC [requires this](https://www.sec.gov/os/accessing-edgar-data) and blocks requests without it. |

If the variable is missing, the server still starts, and every tool call returns an error that explains how to set it. That way the message shows up in the chat instead of as a server that failed to launch.

## How it works

```
Claude ──stdio──> McpServer (5 tools, zod input schemas)
                     │
                     ▼
                  SecClient ── rate limiter (10 req/s) ── in-memory cache ──> sec.gov / data.sec.gov
```

Company lookup uses `company_tickers.json` (about 10,000 rows), downloaded once and kept in memory for 24 hours. Share classes are grouped under one CIK. When two names match equally well, the larger company wins, based on the order of SEC's file.

Filings come from `data.sec.gov/submissions/CIK##########.json`, which returns recent filings as parallel arrays. The server turns them into rows, filters by form, and builds the document and index URLs in the EDGAR archive.

Financial data comes from `data.sec.gov/api/xbrl/companyfacts/CIK##########.json`, which holds every XBRL fact a company has filed. For each metric the server keeps full-year values from 10-K, 20-F and 40-F filings. A period has to be 350 to 380 days long, which drops the three-month Q4 figures that 10-Ks also report. The most recently filed value for each period wins, so restatements are picked up. Companies change tags over time, so each metric has a list of us-gaap concepts to fall back through. Alphabet, for example, tagged revenue as `RevenueFromContractWithCustomerExcludingAssessedTax` in its FY2022 to FY2024 10-Ks and as `Revenues` in its FY2025 10-K.

Fiscal years need care. A 10-K tags its prior-year comparatives with its own fiscal year, so the `fy` field on a fact does not say which year the number belongs to. The server finds the latest full-year period in each filing, maps that period end to the filing's fiscal year, and labels every value through that map.

`filing_text` only fetches URLs under `https://www.sec.gov/Archives/edgar/data/`. HTML and inline XBRL are converted to plain text without a parser dependency: the hidden XBRL header, scripts and styles are dropped, and table rows stay on one line. Long documents come back in pages, and the converted text is cached so paging does not download the file again.

Every request sends `SEC_USER_AGENT` and goes through a sliding-window limiter that allows at most 10 requests in any second (the SEC's published limit). Requests that get a 429 or 5xx response are retried with backoff. Submissions and company facts are cached for 10 minutes, so comparing companies or paging through a filing does not repeat requests.

## Limits

- Financial data covers us-gaap XBRL facts reported in USD. Companies that file under IFRS (many foreign issuers) or in another currency return no values, and the tool says so.
- `recent_filings` reads the "recent" block of the submissions API: the last 1,000 filings or the last year, whichever is more. For older filings, pass the document URL to `filing_text` directly.
- Values are as reported. The server does not adjust for stock splits, so EPS before a split is not comparable with EPS after it.

## Development

```bash
npm test               # vitest, runs offline against recorded fixtures
npm run test:coverage  # coverage report in coverage/
npm run typecheck      # tsc over src and test
npm run build          # compile to dist/
npm run smoke          # start dist/index.js over stdio and check tools/list
```

Tests never touch the network. `test/fixtures/` holds trimmed copies of real SEC responses (Apple, Microsoft and Alphabet company facts, Apple's submissions, a slice of the ticker list and one 8-K). To refresh them from the live API:

```bash
npm run build
SEC_USER_AGENT="Your Name you@example.com" npm run record-fixtures
```

`node scripts/smoke-stdio.mjs --live` makes a few real calls through the built server, which is a quick end-to-end check after a change.

## License

[MIT](LICENSE)
