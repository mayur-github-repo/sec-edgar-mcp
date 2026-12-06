import { describe, expect, it } from "vitest";
import { describeCompany, formatValue, markdownTable, percentChange } from "../src/format.js";

describe("formatValue", () => {
  it("scales dollar amounts", () => {
    expect(formatValue(391_035_000_000, "USD")).toBe("$391.04B");
    expect(formatValue(2_500_000_000_000, "USD")).toBe("$2.50T");
    expect(formatValue(-1_200_000, "USD")).toBe("-$1.20M");
    expect(formatValue(950, "USD")).toBe("$950");
  });

  it("shows per-share values with cents", () => {
    expect(formatValue(6.08, "USD/shares")).toBe("$6.08");
    expect(formatValue(-0.5, "USD/shares")).toBe("-$0.50");
  });
});

describe("percentChange", () => {
  it("computes growth and decline", () => {
    expect(percentChange(110, 100)).toBe("+10.0%");
    expect(percentChange(90, 100)).toBe("-10.0%");
  });

  it("skips changes that are not meaningful", () => {
    expect(percentChange(10, 0)).toBeUndefined();
    expect(percentChange(10, -5)).toBeUndefined();
  });
});

describe("markdownTable", () => {
  it("escapes pipes inside cells", () => {
    expect(markdownTable(["A", "B"], [["x|y", "z"]])).toBe("| A | B |\n| --- | --- |\n| x\\|y | z |");
  });
});

describe("describeCompany", () => {
  it("lists tickers when there are any", () => {
    expect(describeCompany({ name: "Apple Inc.", tickers: ["AAPL"], cik: 320193 })).toBe("Apple Inc. (AAPL), CIK 320193");
    expect(describeCompany({ name: "CIK 5", tickers: [], cik: 5 })).toBe("CIK 5, CIK 5");
  });
});
