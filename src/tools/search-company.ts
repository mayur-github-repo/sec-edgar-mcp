import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadCompanies, searchCompanies } from "../companies.js";
import { markdownTable } from "../format.js";
import { ok, READ_ONLY_ANNOTATIONS, runTool, type ToolContext } from "./shared.js";

export function registerSearchCompany(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "search_company",
    {
      title: "Search companies",
      description:
        "Find SEC-registered public companies by ticker, CIK or name and return their CIK " +
        "(the SEC's company id) and tickers. Use it when a company name is ambiguous or " +
        "before calling other tools with an unfamiliar company.",
      inputSchema: {
        query: z.string().min(1).max(100).describe('Ticker, CIK or part of the name, e.g. "MSFT", "320193" or "nvidia"'),
        limit: z.number().int().min(1).max(25).default(10).describe("Maximum number of matches"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    ({ query, limit }) =>
      runTool(async () => {
        const companies = await loadCompanies(ctx.getClient());
        const matches = searchCompanies(companies, query, limit);
        if (matches.length === 0) {
          return ok(`No SEC-registered company matches "${query}".`, { query, matches: [] });
        }
        const table = markdownTable(
          ["Company", "Tickers", "CIK"],
          matches.map((m) => [m.name, m.tickers.join(", "), String(m.cik)]),
        );
        return ok(`${matches.length} match(es) for "${query}":\n\n${table}`, {
          query,
          matches: matches.map(({ cik, name, tickers }) => ({ cik, name, tickers })),
        });
      }),
  );
}
