import { TtlCache } from "./cache.js";
import { SecApiError } from "./errors.js";
import { RateLimiter } from "./rate-limiter.js";

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export interface SecClientOptions {
  userAgent: string;
  fetch?: FetchFn;
  limiter?: RateLimiter;
  /** Retries for 429, 5xx and network errors. Default 2. */
  maxRetries?: number;
  /** Base delay between retries; multiplied by the attempt number. Default 1000 ms. */
  retryDelayMs?: number;
  /** Per-request timeout. Default 30 s. */
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface GetOptions {
  /** Keep the response in memory for this long. Omit to skip the cache. */
  cacheTtlMs?: number;
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/**
 * Thin HTTP client for sec.gov and data.sec.gov. Every request carries the
 * required User-Agent, goes through a 10 requests/second limiter, and is retried
 * on throttling or server errors. Responses can be cached in memory.
 */
export class SecClient {
  private readonly fetchFn: FetchFn;
  private readonly limiter: RateLimiter;
  private readonly cache = new TtlCache<Promise<unknown>>(200);
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly timeoutMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: SecClientOptions) {
    this.fetchFn = options.fetch ?? ((url, init) => fetch(url, init));
    this.limiter = options.limiter ?? new RateLimiter(10, 1000);
    this.maxRetries = options.maxRetries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 1000;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  getJson<T>(url: string, opts: GetOptions = {}): Promise<T> {
    return this.cached(`json:${url}`, opts, async () => {
      const response = await this.request(url, "application/json");
      try {
        return (await response.json()) as T;
      } catch {
        throw new SecApiError(`SEC returned a response that is not valid JSON (${url})`, url);
      }
    });
  }

  getText(url: string, opts: GetOptions = {}): Promise<string> {
    return this.cached(`text:${url}`, opts, async () => {
      const response = await this.request(url, "text/html, text/plain, */*");
      return response.text();
    });
  }

  private cached<T>(key: string, opts: GetOptions, load: () => Promise<T>): Promise<T> {
    if (!opts.cacheTtlMs) return load();
    const hit = this.cache.get(key);
    if (hit) return hit as Promise<T>;
    const pending = load();
    this.cache.set(key, pending, opts.cacheTtlMs);
    // Failed requests should not stay cached.
    pending.catch(() => this.cache.delete(key));
    return pending;
  }

  private async request(url: string, accept: string): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      await this.limiter.acquire();
      let response: Response;
      try {
        response = await this.fetchFn(url, {
          headers: { "User-Agent": this.options.userAgent, Accept: accept },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        if (attempt < this.maxRetries) {
          await this.sleep(this.retryDelayMs * (attempt + 1));
          continue;
        }
        const reason = error instanceof Error ? error.message : String(error);
        throw new SecApiError(`Could not reach SEC (${url}): ${reason}`, url);
      }

      if (response.ok) return response;

      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < this.maxRetries) {
        await response.body?.cancel();
        await this.sleep(this.retryDelayMs * (attempt + 1));
        continue;
      }
      throw new SecApiError(describeStatus(response.status, url), url, response.status);
    }
  }
}

function describeStatus(status: number, url: string): string {
  switch (status) {
    case 404:
      return `SEC has no data at ${url} (404 Not Found).`;
    case 403:
      return (
        `SEC refused the request (403 Forbidden). This usually means SEC_USER_AGENT ` +
        `does not identify you with a contact email, or the request rate was too high.`
      );
    case 429:
      return `SEC is throttling requests (429 Too Many Requests). Wait a few seconds and try again.`;
    default:
      return `SEC returned HTTP ${status} for ${url}.`;
  }
}
