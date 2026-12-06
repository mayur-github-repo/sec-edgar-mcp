import { describe, expect, it } from "vitest";
import { SecApiError } from "../src/errors.js";
import { RateLimiter } from "../src/rate-limiter.js";
import { SecClient, type FetchFn } from "../src/sec-client.js";
import { fixtureClient, fixtureFetch, TEST_USER_AGENT } from "./helpers.js";

function scriptedFetch(responses: (() => Response)[]): FetchFn & { count: number } {
  const fn = async () => {
    const next = responses[Math.min(fn.count, responses.length - 1)]!;
    fn.count++;
    return next();
  };
  fn.count = 0;
  return fn;
}

function client(fetch: FetchFn, maxRetries = 2): SecClient {
  return new SecClient({
    userAgent: TEST_USER_AGENT,
    fetch,
    limiter: new RateLimiter(1000, 1000),
    retryDelayMs: 0,
    maxRetries,
  });
}

describe("SecClient", () => {
  it("sends the configured User-Agent on every request", async () => {
    const fetch = fixtureFetch();
    await fixtureClient(fetch).getJson("https://www.sec.gov/files/company_tickers.json");
    expect(fetch.calls[0]?.headers["User-Agent"]).toBe(TEST_USER_AGENT);
  });

  it("serves cached responses without another request", async () => {
    const fetch = fixtureFetch();
    const sec = fixtureClient(fetch);
    const url = "https://www.sec.gov/files/company_tickers.json";
    const [a, b] = await Promise.all([
      sec.getJson(url, { cacheTtlMs: 60_000 }),
      sec.getJson(url, { cacheTtlMs: 60_000 }),
    ]);
    await sec.getJson(url, { cacheTtlMs: 60_000 });
    expect(a).toBe(b);
    expect(fetch.calls).toHaveLength(1);
  });

  it("retries after 429 and 5xx responses", async () => {
    const fetch = scriptedFetch([
      () => new Response("slow down", { status: 429 }),
      () => new Response("oops", { status: 503 }),
      () => Response.json({ ok: true }),
    ]);
    await expect(client(fetch).getJson("https://data.sec.gov/x.json")).resolves.toEqual({ ok: true });
    expect(fetch.count).toBe(3);
  });

  it("gives up after the retry budget and reports throttling", async () => {
    const fetch = scriptedFetch([() => new Response("slow down", { status: 429 })]);
    await expect(client(fetch, 1).getJson("https://data.sec.gov/x.json")).rejects.toThrow(/429/);
    expect(fetch.count).toBe(2);
  });

  it("does not retry a 404 and keeps the status on the error", async () => {
    const fetch = scriptedFetch([() => new Response("missing", { status: 404 })]);
    const error = await client(fetch).getJson("https://data.sec.gov/x.json").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SecApiError);
    expect((error as SecApiError).status).toBe(404);
    expect(fetch.count).toBe(1);
  });

  it("points at the User-Agent when SEC answers 403", async () => {
    const fetch = scriptedFetch([() => new Response("denied", { status: 403 })]);
    await expect(client(fetch).getJson("https://data.sec.gov/x.json")).rejects.toThrow(/SEC_USER_AGENT/);
  });

  it("retries network failures and then reports them", async () => {
    let count = 0;
    const fetch: FetchFn = async () => {
      count++;
      throw new TypeError("fetch failed");
    };
    await expect(client(fetch).getText("https://www.sec.gov/a.htm")).rejects.toThrow(/Could not reach SEC.*fetch failed/);
    expect(count).toBe(3);
  });

  it("does not cache failures", async () => {
    const fetch = scriptedFetch([() => new Response("no", { status: 404 }), () => Response.json({ ok: 1 })]);
    const sec = client(fetch);
    await expect(sec.getJson("https://data.sec.gov/y.json", { cacheTtlMs: 60_000 })).rejects.toThrow();
    await expect(sec.getJson("https://data.sec.gov/y.json", { cacheTtlMs: 60_000 })).resolves.toEqual({ ok: 1 });
  });

  it("reports invalid JSON clearly", async () => {
    const fetch = scriptedFetch([() => new Response("<html>maintenance</html>", { status: 200 })]);
    await expect(client(fetch).getJson("https://data.sec.gov/z.json")).rejects.toThrow(/not valid JSON/);
  });
});
