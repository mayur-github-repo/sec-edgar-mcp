import { describe, expect, it } from "vitest";
import { annualSeries, fiscalYearResolver, type CompanyFacts, type FactEntry } from "../src/facts.js";
import { fixtureJson } from "./helpers.js";

const apple = fixtureJson<CompanyFacts>("companyfacts_CIK0000320193.json");
const alphabet = fixtureJson<CompanyFacts>("companyfacts_CIK0001652044.json");

function entry(partial: Partial<FactEntry> & Pick<FactEntry, "end" | "val" | "fy" | "filed">): FactEntry {
  return { accn: `accn-${partial.fy}`, fp: "FY", form: "10-K", ...partial };
}

function facts(concepts: Record<string, FactEntry[]>, unit = "USD"): CompanyFacts {
  return {
    cik: 1,
    entityName: "Example Corp",
    facts: {
      "us-gaap": Object.fromEntries(
        Object.entries(concepts).map(([name, entries]) => [name, { units: { [unit]: entries } }]),
      ),
    },
  };
}

describe("annualSeries with recorded SEC data", () => {
  it("returns Apple's reported annual revenue, newest first", () => {
    const series = annualSeries(apple, "revenue", 3);
    expect(series.values.map((v) => [v.fiscalYear, v.periodEnd, v.value])).toEqual([
      [2026, "2026-09-26", 478_834_000_000],
      [2025, "2025-09-27", 416_161_000_000],
      [2024, "2024-09-28", 391_035_000_000],
    ]);
    expect(series.values[0]?.concept).toBe("RevenueFromContractWithCustomerExcludingAssessedTax");
  });

  it("reads per-share values in USD/shares", () => {
    const eps = annualSeries(apple, "eps_diluted", 2);
    expect(eps.unit).toBe("USD/shares");
    expect(eps.values.map((v) => v.value)).toEqual([8.98, 7.46]);
  });

  it("reads balance-sheet values at the fiscal year end", () => {
    const cash = annualSeries(apple, "cash", 1);
    expect(cash.values[0]).toMatchObject({ fiscalYear: 2026, periodEnd: "2026-09-26", value: 36_305_000_000 });
    expect(cash.values[0]?.periodStart).toBeUndefined();
  });

  it("labels years correctly when the company switched revenue concepts", () => {
    // Alphabet tagged revenue with RevenueFromContract... until FY2024 and with
    // Revenues afterwards, and restated earlier years under the new tag.
    const series = annualSeries(alphabet, "revenue", 4);
    expect(series.values.map((v) => [v.fiscalYear, v.value])).toEqual([
      [2025, 402_836_000_000],
      [2024, 350_018_000_000],
      [2023, 307_394_000_000],
      [2022, 282_836_000_000],
    ]);
  });
});

describe("annualSeries rules", () => {
  it("ignores quarterly figures and the three-month Q4 figure inside a 10-K", () => {
    const data = facts({
      Revenues: [
        entry({ start: "2024-01-01", end: "2024-12-31", val: 400, fy: 2024, filed: "2025-02-01" }),
        entry({ start: "2024-10-01", end: "2024-12-31", val: 110, fy: 2024, filed: "2025-02-01" }),
        entry({ start: "2024-07-01", end: "2024-09-30", val: 100, fy: 2024, fp: "Q3", form: "10-Q", filed: "2024-11-01" }),
      ],
    });
    expect(annualSeries(data, "revenue", 5).values.map((v) => v.value)).toEqual([400]);
  });

  it("uses the latest filed value so restatements win", () => {
    const data = facts({
      Revenues: [
        entry({ start: "2023-01-01", end: "2023-12-31", val: 300, fy: 2023, filed: "2024-02-01", accn: "a23" }),
        entry({ start: "2024-01-01", end: "2024-12-31", val: 400, fy: 2024, filed: "2025-02-01", accn: "a24" }),
        entry({ start: "2023-01-01", end: "2023-12-31", val: 290, fy: 2024, filed: "2025-02-01", accn: "a24" }),
      ],
    });
    const values = annualSeries(data, "revenue", 5).values;
    expect(values.map((v) => [v.fiscalYear, v.value])).toEqual([
      [2024, 400],
      [2023, 290],
    ]);
  });

  it("falls back to older concepts for years the preferred concept lacks", () => {
    const data = facts({
      Revenues: [entry({ start: "2024-01-01", end: "2024-12-31", val: 400, fy: 2024, filed: "2025-02-01" })],
      SalesRevenueNet: [
        entry({ start: "2016-01-01", end: "2016-12-31", val: 200, fy: 2016, filed: "2017-02-01" }),
        entry({ start: "2024-01-01", end: "2024-12-31", val: 999, fy: 2024, filed: "2025-02-01" }),
      ],
    });
    const values = annualSeries(data, "revenue", 5).values;
    expect(values.map((v) => [v.fiscalYear, v.value, v.concept])).toEqual([
      [2024, 400, "Revenues"],
      [2016, 200, "SalesRevenueNet"],
    ]);
  });

  it("returns an empty series when nothing is reported", () => {
    expect(annualSeries(facts({}), "net_income", 5).values).toEqual([]);
  });
});

describe("fiscalYearResolver", () => {
  it("maps each annual report's own period end to its fiscal year", () => {
    // A retailer whose fiscal 2024 ends on 2025-02-01.
    const data = facts({
      Revenues: [
        entry({ start: "2024-02-04", end: "2025-02-01", val: 1, fy: 2024, filed: "2025-03-20", accn: "k24" }),
        entry({ start: "2023-01-29", end: "2024-02-03", val: 1, fy: 2024, filed: "2025-03-20", accn: "k24" }),
        entry({ start: "2023-01-29", end: "2024-02-03", val: 1, fy: 2023, filed: "2024-03-20", accn: "k23" }),
      ],
    });
    const fiscalYearOf = fiscalYearResolver(data);
    expect(fiscalYearOf("2025-02-01")).toBe(2024);
    expect(fiscalYearOf("2024-02-03")).toBe(2023);
    // Not covered by any filing: use the usual offset (calendar year minus one here).
    expect(fiscalYearOf("2019-02-02")).toBe(2018);
  });
});
