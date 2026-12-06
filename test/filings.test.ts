import { describe, expect, it } from "vitest";
import { filterFilings, parseRecentFilings, type Submissions } from "../src/filings.js";
import { fixtureJson } from "./helpers.js";

const submissions = fixtureJson<Submissions>("submissions_CIK0000320193.json");
const filings = parseRecentFilings(submissions);

describe("parseRecentFilings", () => {
  it("turns SEC's column arrays into one object per filing", () => {
    expect(filings).toHaveLength(submissions.filings.recent.accessionNumber.length);
    const tenK = filings.find((f) => f.accessionNumber === "0000320193-26-000026");
    expect(tenK).toMatchObject({
      form: "10-K",
      filingDate: "2026-11-03",
      reportDate: "2026-09-26",
      url: "https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/aapl-20260926.htm",
      indexUrl:
        "https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/0000320193-26-000026-index.htm",
    });
  });

  it("splits 8-K item lists", () => {
    const earnings = filings.find((f) => f.accessionNumber === "0000320193-26-000024");
    expect(earnings?.items).toEqual(["2.02", "9.01"]);
  });
});

describe("filterFilings", () => {
  it("filters by form, newest first, up to the limit", () => {
    const result = filterFilings(filings, { forms: ["8-K"], limit: 2 });
    expect(result).toHaveLength(2);
    expect(result.every((f) => f.form === "8-K")).toBe(true);
    expect(result[0]!.filingDate >= result[1]!.filingDate).toBe(true);
  });

  it("matches form names case-insensitively", () => {
    expect(filterFilings(filings, { forms: ["10-k"], limit: 5 })[0]?.form).toBe("10-K");
  });

  it("includes or excludes amendments on request", () => {
    const fake = [
      { ...filings[0]!, form: "10-K/A" },
      { ...filings[0]!, form: "10-K" },
    ];
    expect(filterFilings(fake, { forms: ["10-K"], limit: 10 })).toHaveLength(2);
    expect(filterFilings(fake, { forms: ["10-K"], includeAmendments: false, limit: 10 })).toHaveLength(1);
  });

  it("returns every form when no form is given, and honours since", () => {
    const all = filterFilings(filings, { forms: [], limit: 1000 });
    expect(all).toHaveLength(filings.length);
    const recent = filterFilings(filings, { since: "2026-11-01", limit: 1000 });
    expect(recent.length).toBeGreaterThan(0);
    expect(recent.every((f) => f.filingDate >= "2026-11-01")).toBe(true);
  });
});
