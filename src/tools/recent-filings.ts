import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveCompany } from "../companies.js";
import {
  companyFromSubmissions,
  EIGHT_K_ITEMS,
  filterFilings,
  getSubmissions,
  parseRecentFilings,
  type Filing,
} from "../filings.js";
import { describeCompany, markdownTable } from "../format.js";
import { ok, READ_ONLY_ANNOTATIONS, runTool, type ToolContext } from "./shared.js";

const DEFAULT_FORMS = ["10-K", "10-Q", "8-K"];

function summarize(filing: Filing): string {
  if (filing.items.length > 0) {
    return filing.items
      .map((item) => (EIGHT_K_ITEMS[item] ? `${item} ${EIGHT_K_ITEMS[item]}` : item))
      .join("; ");
  }
  return filing.description || filing.form;
}

export function registerRecentFilings(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "recent_filings",
    {
      title: "Recent SEC filings",
      description:
        "List a company's recent SEC filings (annual 10-K, quarterly 10-Q, current-event 8-K " +
        "and any other form) with filing dates, 8-K item descriptions and links to the documents. " +
        "Pass a returned link to filing_text to read a filing.",
      inputSchema: {
        company: z.string().min(1).max(100).describe("Ticker, CIK or company name"),
        form_types: z
          .array(z.string().min(1).max(20))
          .max(10)
          .default(DEFAULT_FORMS)
          .describe('Form types to include, e.g. ["10-K"] or ["8-K", "DEF 14A"]. Empty list means every form.'),
        limit: z.number().int().min(1).max(50).default(10).describe("Maximum number of filings"),
        since: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
          .optional()
          .describe("Only filings on or after this date (YYYY-MM-DD)"),
        include_amendments: z
          .boolean()
          .default(true)
          .describe('Also return amendments such as "10-K/A" when asking for "10-K"'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    ({ company, form_types, limit, since, include_amendments }) =>
      runTool(async () => {
        const client = ctx.getClient();
        const resolved = await resolveCompany(client, company);
        const submissions = await getSubmissions(client, resolved.cik);
        const info = companyFromSubmissions(submissions, resolved);
        const filings = filterFilings(parseRecentFilings(submissions), {
          forms: form_types,
          includeAmendments: include_amendments,
          since,
          limit,
        });

        const formsLabel = form_types.length ? form_types.join(", ") : "all forms";
        const header = [
          describeCompany(info),
          submissions.sicDescription ? `Industry: ${submissions.sicDescription}` : undefined,
          submissions.fiscalYearEnd
            ? `Fiscal year ends: ${submissions.fiscalYearEnd.slice(0, 2)}-${submissions.fiscalYearEnd.slice(2)}`
            : undefined,
        ]
          .filter(Boolean)
          .join("\n");

        const structured = {
          company: info,
          forms: form_types,
          filings: filings.map((f) => ({
            form: f.form,
            filingDate: f.filingDate,
            reportDate: f.reportDate,
            accessionNumber: f.accessionNumber,
            description: summarize(f),
            url: f.url,
            indexUrl: f.indexUrl,
          })),
        };

        if (filings.length === 0) {
          return ok(`${header}\n\nNo recent filings of type ${formsLabel}${since ? ` since ${since}` : ""}.`, structured);
        }

        const table = markdownTable(
          ["Filed", "Form", "Period", "Description", "Accession", "Document"],
          filings.map((f) => [
            f.filingDate,
            f.form,
            f.reportDate || "-",
            summarize(f),
            f.accessionNumber,
            f.url,
          ]),
        );
        return ok(`${header}\n\nLatest ${filings.length} filing(s), ${formsLabel}:\n\n${table}`, structured);
      }),
  );
}
