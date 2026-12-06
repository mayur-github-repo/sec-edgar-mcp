const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  bull: "*",
  middot: "*",
  hellip: "...",
  copy: "(c)",
  reg: "(R)",
  trade: "(TM)",
  sect: "Section ",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const point = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      if (point === 160) return " ";
      return Number.isFinite(point) && point > 0 && point < 0x110000 ? String.fromCodePoint(point) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

const BLOCK_TAGS =
  "p|div|br|tr|li|h[1-6]|table|section|article|header|footer|blockquote|pre|hr|ul|ol|title";

/**
 * Converts an EDGAR HTML document (including inline XBRL) to readable plain text.
 * No HTML parser dependency: EDGAR documents are machine generated and regular
 * enough that a few targeted replacements do the job.
 */
export function htmlToText(html: string): string {
  let text = html
    // Inline XBRL keeps its machine-readable header in a hidden block; drop it.
    .replace(/<ix:header[\s\S]*?<\/ix:header>/gi, " ")
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    // Table cells become tab separated so rows stay on one line.
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(new RegExp(`<\\/?(?:${BLOCK_TAGS})\\b[^>]*>`, "gi"), "\n")
    .replace(/<[^>]+>/g, "");

  text = decodeEntities(text)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t\f\v]*\t[ \t\f\v]*/g, "\t")
    .replace(/[ \f\v]+/g, " ")
    .replace(/\t+/g, "\t")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    // EDGAR wraps almost every line in its own <div>, so blank lines carry no meaning.
    // One newline per block keeps the text compact for the model.
    .replace(/\n{2,}/g, "\n");

  return text.trim();
}
