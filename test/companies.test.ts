import { describe, expect, it } from "vitest";
import { loadCompanies, padCik, resolveCompany, searchCompanies } from "../src/companies.js";
import { UserInputError } from "../src/errors.js";
import { fixtureClient, fixtureFetch } from "./helpers.js";

describe("padCik", () => {
  it("pads to ten digits", () => {
    expect(padCik(320193)).toBe("0000320193");
  });
});

describe("loadCompanies", () => {
  it("groups share classes under one CIK", async () => {
    const companies = await loadCompanies(fixtureClient());
    const berkshire = companies.find((c) => c.cik === 1067983);
    expect(berkshire?.tickers).toEqual(["BRK-B", "BRK-A"]);
  });

  it("downloads the ticker list once per session", async () => {
    const fetch = fixtureFetch();
    const client = fixtureClient(fetch);
    await loadCompanies(client);
    await resolveCompany(client, "MSFT");
    await resolveCompany(client, "nvidia");
    expect(fetch.calls.filter((c) => c.url.endsWith("company_tickers.json"))).toHaveLength(1);
  });
});

describe("searchCompanies", () => {
  it("ranks an exact ticker first", async () => {
    const companies = await loadCompanies(fixtureClient());
    expect(searchCompanies(companies, "msft")[0]?.name).toBe("MICROSOFT CORP");
  });

  it("accepts BRK.B style tickers", async () => {
    const companies = await loadCompanies(fixtureClient());
    expect(searchCompanies(companies, "brk.b")[0]?.cik).toBe(1067983);
  });

  it("prefers the larger company when names tie", async () => {
    const companies = await loadCompanies(fixtureClient());
    const results = searchCompanies(companies, "apple");
    expect(results.map((r) => r.name)).toEqual(["Apple Inc.", "Apple Hospitality REIT, Inc."]);
  });

  it("finds companies by a word inside the name", async () => {
    const companies = await loadCompanies(fixtureClient());
    expect(searchCompanies(companies, "hospitality")[0]?.tickers).toEqual(["APLE"]);
  });

  it("respects the limit and ignores empty queries", async () => {
    const companies = await loadCompanies(fixtureClient());
    expect(searchCompanies(companies, "a", 3)).toHaveLength(3);
    expect(searchCompanies(companies, "   ")).toEqual([]);
  });
});

describe("resolveCompany", () => {
  it("resolves tickers, names and CIKs", async () => {
    const client = fixtureClient();
    expect((await resolveCompany(client, "aapl")).cik).toBe(320193);
    expect((await resolveCompany(client, "Microsoft")).tickers).toEqual(["MSFT"]);
    expect((await resolveCompany(client, "0001652044")).name).toBe("Alphabet Inc.");
  });

  it("accepts a CIK that has no ticker", async () => {
    expect(await resolveCompany(fixtureClient(), "1234567")).toEqual({
      cik: 1234567,
      name: "CIK 1234567",
      tickers: [],
    });
  });

  it("suggests search_company when nothing matches", async () => {
    const promise = resolveCompany(fixtureClient(), "Totally Unknown Widgets");
    await expect(promise).rejects.toBeInstanceOf(UserInputError);
    await expect(resolveCompany(fixtureClient(), "Totally Unknown Widgets")).rejects.toThrow(/search_company/);
  });
});
