import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveCompany } from "../companies.js";
import {
  annualSeries,
  DEFAULT_METRICS,
  getCompanyFacts,
  METRIC_KEYS,
  type MetricSeries,
} from "../facts.js";
import { describeCompany, formatValue, markdownTable, percentChange } from "../format.js";
import { ok, READ_ONLY_ANNOTATIONS, runTool, type ToolContext } from "./shared.js";

export const metricSchema = z.enum(METRIC_KEYS);

export const METRIC_HELP =
  "revenue, net_income, operating_income, eps_diluted, eps_basic, operating_cash_flow, " +
  "cash, total_assets, total_liabilities, stockholders_equity";

/** Rows are fiscal years (newest first), columns are metrics. */
export function seriesTable(series: MetricSeries[]): string {
  const years = [...new Set(series.flatMap((s) => s.values.map((v) => v.fiscalYear)))].sort((a, b) => b - a);
  const rows = years.map((year) => {
    const periodEnd = series.flatMap((s) => s.values).find((v) => v.fiscalYear === year)?.periodEnd ?? "";
    const cells = series.map((s) => {
      const index = s.values.findIndex((v) => v.fiscalYear === year);
      const current = s.values[index];
      if (!current) return "n/a";
      const previous = s.values[index + 1];
      const change =
        previous && previous.fiscalYear === year - 1 ? percentChange(current.value, previous.value) : undefined;
      return change ? `${formatValue(current.value, s.unit)} (${change})` : formatValue(current.value, s.unit);
    });
    return [`FY${year}`, periodEnd, ...cells];
  });
  return markdownTable(["Fiscal year", "Period end", ...series.map((s) => s.label)], rows);
}

export function registerFinancialFacts(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "financial_facts",
    {
      title: "Annual financial data",
      description:
        "Get a company's annual financial figures from its XBRL filings with the SEC: " +
        `${METRIC_HELP}. Returns one row per fiscal year with year-over-year change. ` +
        "Values are as reported in 10-K (or 20-F/40-F) filings, in US dollars.",
      inputSchema: {
        company: z.string().min(1).max(100).describe("Ticker, CIK or company name"),
        metrics: z
          .array(metricSchema)
          .min(1)
          .max(10)
          .default(DEFAULT_METRICS)
          .describe("Metrics to return. Defaults to revenue, net_income, eps_diluted and cash."),
        years: z.number().int().min(1).max(10).default(5).describe("Number of most recent fiscal years"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    ({ company, metrics, years }) =>
      runTool(async () => {
        const client = ctx.getClient();
        const resolved = await resolveCompany(client, company);
        const facts = await getCompanyFacts(client, resolved.cik);
        const unique = [...new Set(metrics)];
        const series = unique.map((metric) => annualSeries(facts, metric, years));
        const name = describeCompany({ ...resolved, name: facts.entityName || resolved.name });

        const missing = series.filter((s) => s.values.length === 0).map((s) => s.label);
        const found = series.filter((s) => s.values.length > 0);
        if (found.length === 0) {
          return ok(
            `${name}\n\nNo annual US-GAAP values in USD were found for: ${missing.join(", ")}. ` +
              "The company may report under IFRS or in another currency.",
            { company: resolved, series },
          );
        }

        const concepts = found
          .map((s) => `${s.label}: ${[...new Set(s.values.map((v) => v.concept))].join(", ")}`)
          .join("; ");
        const notes = [
          `Source: SEC XBRL company facts, us-gaap concepts (${concepts}).`,
          missing.length ? `Not reported: ${missing.join(", ")}.` : undefined,
        ]
          .filter(Boolean)
          .join("\n");

        return ok(`${name}\n\n${seriesTable(found)}\n\n${notes}`, {
          company: { ...resolved, name: facts.entityName || resolved.name },
          series,
        });
      }),
  );
}
