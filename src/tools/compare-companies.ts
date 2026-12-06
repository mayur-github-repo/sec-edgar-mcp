import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveCompany, type Company } from "../companies.js";
import { annualSeries, getCompanyFacts, METRICS, type MetricSeries } from "../facts.js";
import { formatValue, markdownTable, percentChange } from "../format.js";
import { METRIC_HELP, metricSchema } from "./financial-facts.js";
import { ok, READ_ONLY_ANNOTATIONS, runTool, type ToolContext } from "./shared.js";

interface CompanyResult {
  query: string;
  company?: Company;
  series?: MetricSeries;
  error?: string;
}

export function registerCompareCompanies(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "compare_companies",
    {
      title: "Compare companies",
      description:
        "Compare one annual financial metric across 2 to 5 companies side by side, " +
        `newest fiscal year first. Metrics: ${METRIC_HELP}. Fiscal years end on different ` +
        "dates for different companies; the table shows each company's year-end.",
      inputSchema: {
        companies: z
          .array(z.string().min(1).max(100))
          .min(2)
          .max(5)
          .describe('Tickers, CIKs or names, e.g. ["AAPL", "MSFT", "GOOGL"]'),
        metric: metricSchema.default("revenue").describe("Metric to compare"),
        years: z.number().int().min(1).max(10).default(3).describe("Number of most recent fiscal years"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    ({ companies, metric, years }) =>
      runTool(async () => {
        const client = ctx.getClient();
        const definition = METRICS[metric];

        const results: CompanyResult[] = await Promise.all(
          companies.map(async (query): Promise<CompanyResult> => {
            try {
              const company = await resolveCompany(client, query);
              const facts = await getCompanyFacts(client, company.cik);
              return {
                query,
                company: { ...company, name: facts.entityName || company.name },
                series: annualSeries(facts, metric, years),
              };
            } catch (error) {
              return { query, error: error instanceof Error ? error.message : String(error) };
            }
          }),
        );

        const usable = results.filter((r) => r.series && r.series.values.length > 0);
        const fiscalYears = [
          ...new Set(usable.flatMap((r) => r.series!.values.map((v) => v.fiscalYear))),
        ]
          .sort((a, b) => b - a)
          .slice(0, years);

        const rows = usable.map((r) => {
          const values = r.series!.values;
          const latest = values[0]!;
          const prior = values.find((v) => v.fiscalYear === latest.fiscalYear - 1);
          const change = prior ? percentChange(latest.value, prior.value) : undefined;
          return [
            `${r.company!.name} (${r.company!.tickers[0] ?? r.company!.cik})`,
            latest.periodEnd.slice(5),
            ...fiscalYears.map((year) => {
              const value = values.find((v) => v.fiscalYear === year);
              return value ? formatValue(value.value, definition.unit) : "n/a";
            }),
            change ?? "n/a",
          ];
        });

        const lines: string[] = [`${definition.label}, last ${years} fiscal year(s)`];
        if (rows.length > 0) {
          lines.push(
            "",
            markdownTable(
              ["Company", "FY ends", ...fiscalYears.map((y) => `FY${y}`), "Latest YoY"],
              rows,
            ),
          );
          const leader = [...usable].sort((a, b) => b.series!.values[0]!.value - a.series!.values[0]!.value)[0]!;
          lines.push(
            "",
            `Highest latest value: ${leader.company!.name} at ${formatValue(leader.series!.values[0]!.value, definition.unit)} (FY${leader.series!.values[0]!.fiscalYear}).`,
          );
        }
        const problems = results.filter((r) => !r.series || r.series.values.length === 0);
        for (const p of problems) {
          lines.push(
            p.error
              ? `${p.query}: ${p.error}`
              : `${p.company?.name ?? p.query}: no annual ${definition.label.toLowerCase()} in USD reported.`,
          );
        }

        return ok(lines.join("\n"), {
          metric,
          label: definition.label,
          unit: definition.unit,
          fiscalYears,
          results: results.map((r) => ({
            query: r.query,
            company: r.company,
            values: r.series?.values ?? [],
            error: r.error,
          })),
        });
      }),
  );
}
