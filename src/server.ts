import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerCompareCompanies } from "./tools/compare-companies.js";
import { registerFilingText } from "./tools/filing-text.js";
import { registerFinancialFacts } from "./tools/financial-facts.js";
import { registerRecentFilings } from "./tools/recent-filings.js";
import { registerSearchCompany } from "./tools/search-company.js";
import type { ToolContext } from "./tools/shared.js";

const pkg = createRequire(import.meta.url)("../package.json") as { version: string };

export const SERVER_NAME = "sec-edgar-mcp";
export const SERVER_VERSION = pkg.version;

export function createServer(ctx: ToolContext): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Tools for public company data from the SEC EDGAR API. Companies can be given as " +
        "ticker, CIK or name. Use search_company if a name is ambiguous, recent_filings to " +
        "list filings, financial_facts for annual figures, compare_companies for side-by-side " +
        "numbers and filing_text to read a filing.",
    },
  );
  registerSearchCompany(server, ctx);
  registerRecentFilings(server, ctx);
  registerFinancialFacts(server, ctx);
  registerCompareCompanies(server, ctx);
  registerFilingText(server, ctx);
  return server;
}
