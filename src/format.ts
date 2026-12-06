const SCALES: [number, string][] = [
  [1e12, "T"],
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "K"],
];

/** 391035000000 -> "$391.04B", -1200000 -> "-$1.20M", 6.08 (per share) -> "$6.08". */
export function formatValue(value: number, unit: string): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (unit === "USD/shares") return `${sign}$${abs.toFixed(2)}`;
  if (unit !== "USD") return `${value.toLocaleString("en-US")} ${unit}`;
  for (const [size, suffix] of SCALES) {
    if (abs >= size) return `${sign}$${(abs / size).toFixed(2)}${suffix}`;
  }
  return `${sign}$${abs.toFixed(0)}`;
}

/** Percent change from `previous` to `current`, or undefined when it is not meaningful. */
export function percentChange(current: number, previous: number): string | undefined {
  if (previous === 0 || Math.sign(previous) !== Math.sign(current)) return undefined;
  const change = ((current - previous) / Math.abs(previous)) * 100;
  return `${change >= 0 ? "+" : ""}${change.toFixed(1)}%`;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function markdownTable(headers: string[], rows: string[][]): string {
  const lines = [
    `| ${headers.map(escapeCell).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(escapeCell).join(" | ")} |`),
  ];
  return lines.join("\n");
}

export function describeCompany(company: { name: string; tickers: string[]; cik: number }): string {
  const tickers = company.tickers.length ? ` (${company.tickers.join(", ")})` : "";
  return `${company.name}${tickers}, CIK ${company.cik}`;
}
