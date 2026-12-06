import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveCompany } from "../companies.js";
import { UserInputError } from "../errors.js";
import { getSubmissions, parseRecentFilings } from "../filings.js";
import { htmlToText } from "../html-to-text.js";
import { MINUTE } from "../sec-client.js";
import { ok, READ_ONLY_ANNOTATIONS, runTool, type ToolContext } from "./shared.js";

const ARCHIVE_PREFIX = "https://www.sec.gov/Archives/edgar/data/";

/** Only EDGAR archive documents may be fetched, so the tool cannot be used to hit other hosts. */
export function assertEdgarUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UserInputError(`"${raw}" is not a valid URL.`);
  }
  if (!url.href.startsWith(ARCHIVE_PREFIX)) {
    throw new UserInputError(`Only SEC EDGAR documents under ${ARCHIVE_PREFIX} can be read.`);
  }
  if (/\.(pdf|jpg|jpeg|png|gif|zip|xlsx?)$/i.test(url.pathname)) {
    throw new UserInputError("That document is not text or HTML, so it cannot be read here.");
  }
  return url;
}

export interface TextWindow {
  text: string;
  start: number;
  end: number;
  total: number;
  found?: boolean;
}

/** Cuts a window out of a long document, optionally jumping to the first match of `find`. */
export function textWindow(full: string, offset: number, maxChars: number, find?: string): TextWindow {
  let start = Math.min(offset, full.length);
  let found: boolean | undefined;
  if (find) {
    const index = full.toLowerCase().indexOf(find.toLowerCase(), start);
    found = index >= 0;
    if (found) start = index;
  }
  const end = Math.min(start + maxChars, full.length);
  return { text: full.slice(start, end), start, end, total: full.length, found };
}

export function registerFilingText(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "filing_text",
    {
      title: "Read a filing",
      description:
        "Fetch the main document of an SEC filing as plain text, in pages. Pass either the " +
        "document url from recent_filings, or company plus accession_number. Use find to jump " +
        'to a section (e.g. "Item 1A" or "Risk Factors"). If the first match is the table of ' +
        "contents, call again with the same find and an offset just past that match. " +
        "Use offset to keep reading.",
      inputSchema: {
        url: z.string().max(500).optional().describe("Document URL under https://www.sec.gov/Archives/edgar/data/"),
        company: z.string().min(1).max(100).optional().describe("Ticker, CIK or name (with accession_number)"),
        accession_number: z
          .string()
          .regex(/^\d{10}-\d{2}-\d{6}$/, "Use the form 0000320193-24-000123")
          .optional()
          .describe("Accession number from recent_filings (with company)"),
        offset: z.number().int().min(0).default(0).describe("Character position to start reading from"),
        max_chars: z.number().int().min(1000).max(100_000).default(20_000).describe("Characters to return"),
        find: z
          .string()
          .min(2)
          .max(200)
          .optional()
          .describe("Start at the first case-insensitive match of this text at or after offset"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    ({ url, company, accession_number, offset, max_chars, find }) =>
      runTool(async () => {
        const client = ctx.getClient();
        let documentUrl: URL;
        let label: string;

        if (url) {
          documentUrl = assertEdgarUrl(url);
          label = documentUrl.pathname.split("/").pop() ?? documentUrl.href;
        } else if (company && accession_number) {
          const resolved = await resolveCompany(client, company);
          const filing = parseRecentFilings(await getSubmissions(client, resolved.cik)).find(
            (f) => f.accessionNumber === accession_number,
          );
          if (!filing) {
            throw new UserInputError(
              `Accession ${accession_number} is not among ${resolved.name}'s recent filings. ` +
                "Pass the document url instead.",
            );
          }
          documentUrl = assertEdgarUrl(filing.url);
          label = `${resolved.name} ${filing.form} filed ${filing.filingDate}`;
        } else {
          throw new UserInputError("Pass either url, or both company and accession_number.");
        }

        const raw = await client.getText(documentUrl.href, { cacheTtlMs: 10 * MINUTE });
        const looksLikeMarkup = /\.(html?|xml)$/i.test(documentUrl.pathname) || /<html|<body|<div|<p[\s>]/i.test(raw.slice(0, 5000));
        const full = looksLikeMarkup ? htmlToText(raw) : raw.trim();
        const window = textWindow(full, offset, max_chars, find);

        const status = [
          `${label}`,
          `Source: ${documentUrl.href}`,
          `Characters ${window.start}-${window.end} of ${window.total}.`,
          find && window.found === false ? `"${find}" was not found after offset ${offset}; showing from ${window.start}.` : undefined,
          window.end < window.total ? `More text follows: call again with offset=${window.end}.` : "End of document.",
        ]
          .filter(Boolean)
          .join("\n");

        return ok(`${status}\n\n---\n\n${window.text}`, {
          url: documentUrl.href,
          start: window.start,
          end: window.end,
          total: window.total,
          nextOffset: window.end < window.total ? window.end : null,
        });
      }),
  );
}
