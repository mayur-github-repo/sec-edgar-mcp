import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readUserAgent } from "../src/config.js";
import { SecClient } from "../src/sec-client.js";
import { createServer } from "../src/server.js";
import { fixtureClient, fixtureFetch, type RecordedCall } from "./helpers.js";

let client: Client;
let calls: RecordedCall[];

async function connect(getClient: Parameters<typeof createServer>[0]["getClient"]): Promise<Client> {
  const server = createServer({ getClient });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const c = new Client({ name: "test", version: "0.0.0" });
  await c.connect(clientTransport);
  return c;
}

async function call(name: string, args: Record<string, unknown>): Promise<CallToolResult & { text: string }> {
  const result = (await client.callTool({ name, arguments: args })) as CallToolResult;
  const first = result.content[0];
  return { ...result, text: first?.type === "text" ? first.text : "" };
}

beforeEach(async () => {
  const fetch = fixtureFetch();
  calls = fetch.calls;
  const sec = fixtureClient(fetch);
  client = await connect(() => sec);
});

afterEach(async () => {
  await client.close();
});

describe("tools/list", () => {
  it("exposes five read-only tools with input schemas", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      "search_company",
      "recent_filings",
      "financial_facts",
      "compare_companies",
      "filing_text",
    ]);
    for (const tool of tools) {
      expect(tool.description).toBeTruthy();
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.annotations?.readOnlyHint).toBe(true);
    }
    const compare = tools.find((t) => t.name === "compare_companies")!;
    expect(compare.inputSchema.required).toEqual(["companies"]);
  });
});

describe("search_company", () => {
  it("returns a table and structured matches", async () => {
    const result = await call("search_company", { query: "apple", limit: 5 });
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain("| Apple Inc. | AAPL | 320193 |");
    expect(result.structuredContent).toMatchObject({
      matches: [{ cik: 320193, name: "Apple Inc.", tickers: ["AAPL"] }, { tickers: ["APLE"] }],
    });
  });

  it("says so when nothing matches", async () => {
    const result = await call("search_company", { query: "zzzz-nothing" });
    expect(result.isError).toBeFalsy();
    expect(result.text).toMatch(/No SEC-registered company/);
  });
});

describe("recent_filings", () => {
  it("lists filtered filings with 8-K item names and links", async () => {
    const result = await call("recent_filings", { company: "AAPL", form_types: ["8-K"], limit: 3 });
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain("Apple Inc. (AAPL), CIK 320193");
    expect(result.text).toContain("Fiscal year ends: 09-");
    expect(result.text).toContain("2.02 Results of operations and financial condition");
    const filings = (result.structuredContent as { filings: { form: string; url: string }[] }).filings;
    expect(filings).toHaveLength(3);
    expect(filings.every((f) => f.form.startsWith("8-K") && f.url.startsWith("https://www.sec.gov/Archives/"))).toBe(true);
  });

  it("defaults to 10-K, 10-Q and 8-K", async () => {
    const result = await call("recent_filings", { company: "Apple" });
    const forms = (result.structuredContent as { filings: { form: string }[] }).filings.map((f) => f.form);
    expect(forms.length).toBeGreaterThan(0);
    expect(forms.length).toBeLessThanOrEqual(10);
    expect(forms.every((f) => ["10-K", "10-Q", "8-K", "10-K/A", "10-Q/A", "8-K/A"].includes(f))).toBe(true);
  });

  it("returns an error result for an unknown company", async () => {
    const result = await call("recent_filings", { company: "No Such Company Anywhere" });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/No company matches/);
  });
});

describe("financial_facts", () => {
  it("returns a fiscal-year table with year-over-year change", async () => {
    const result = await call("financial_facts", { company: "MSFT", metrics: ["revenue", "eps_diluted"], years: 2 });
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain("| Fiscal year | Period end | Revenue | EPS (diluted) |");
    expect(result.text).toContain("| FY2026 | 2026-06-30 | $331.84B (+17.8%) | $17.95 (+31.6%) |");
    expect(result.text).toContain("| FY2025 | 2025-06-30 | $281.72B | $13.64 |");
    expect(result.text).toContain("RevenueFromContractWithCustomerExcludingAssessedTax");
  });

  it("explains when a company has no XBRL data", async () => {
    // BRK is in the ticker fixture but has no companyfacts fixture, so the fake SEC returns 404.
    const result = await call("financial_facts", { company: "BRK-B" });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/no XBRL financial data/);
  });

  it("rejects unknown metrics through the schema", async () => {
    const result = await call("financial_facts", { company: "AAPL", metrics: ["ebitda"] });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/metrics/);
  });
});

describe("compare_companies", () => {
  it("lines companies up by fiscal year", async () => {
    const result = await call("compare_companies", {
      companies: ["AAPL", "MSFT", "GOOGL"],
      metric: "net_income",
      years: 2,
    });
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain("| Company | FY ends | FY2026 | FY2025 | Latest YoY |");
    expect(result.text).toContain("| Apple Inc. (AAPL) | 09-26 | $132.18B | $112.01B | +18.0% |");
    expect(result.text).toContain("| Alphabet Inc. (GOOGL) | 12-31 | n/a | $132.17B | +32.0% |");
    expect(result.text).toContain("Highest latest value: MICROSOFT CORP");
  });

  it("reports a failing company without failing the whole comparison", async () => {
    const result = await call("compare_companies", { companies: ["AAPL", "Nonexistent Holdings Zzz"] });
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain("Apple Inc. (AAPL)");
    expect(result.text).toMatch(/Nonexistent Holdings Zzz: No company matches/);
  });

  it("needs at least two companies", async () => {
    const result = await call("compare_companies", { companies: ["AAPL"] });
    expect(result.isError).toBe(true);
  });
});

describe("filing_text", () => {
  const url = "https://www.sec.gov/Archives/edgar/data/320193/000032019326000024/aapl-20261102.htm";

  it("reads a filing in pages", async () => {
    const first = await call("filing_text", { url, max_chars: 1000 });
    expect(first.isError).toBeFalsy();
    expect(first.text).toContain("FORM 8-K");
    expect(first.text).toContain("Characters 0-1000 of");
    expect(first.text).toContain("call again with offset=1000");
    const next = await call("filing_text", { url, offset: 1000, max_chars: 1000 });
    expect(next.text).toContain("Characters 1000-2000 of");
    // The document is cached between pages.
    expect(calls.filter((c) => c.url === url)).toHaveLength(1);
  });

  it("jumps to a section with find", async () => {
    const result = await call("filing_text", { url, find: "item 2.02", max_chars: 1000 });
    expect(result.text).toMatch(/---\n\nItem 2\.02/);
  });

  it("looks a filing up by company and accession number", async () => {
    const result = await call("filing_text", { company: "AAPL", accession_number: "0000320193-26-000024" });
    expect(result.isError).toBeFalsy();
    expect(result.text).toContain("Apple Inc. 8-K filed 2026-11-02");
  });

  it("refuses URLs outside the EDGAR archive", async () => {
    const result = await call("filing_text", { url: "https://example.com/Archives/edgar/data/1/a.htm" });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/Only SEC EDGAR documents/);
    expect(calls).toHaveLength(0);
  });

  it("needs a url or a company and accession number", async () => {
    const result = await call("filing_text", { company: "AAPL" });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/Pass either url/);
  });
});

describe("missing SEC_USER_AGENT", () => {
  it("returns the setup instructions from every tool call", async () => {
    const unconfigured = await connect(() => new SecClient({ userAgent: readUserAgent({}) }));
    const result = (await unconfigured.callTool({ name: "search_company", arguments: { query: "AAPL" } })) as CallToolResult;
    expect(result.isError).toBe(true);
    expect(result.content[0]).toMatchObject({ type: "text", text: expect.stringMatching(/SEC_USER_AGENT is not set/) });
    await unconfigured.close();
  });
});
