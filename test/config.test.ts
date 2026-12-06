import { describe, expect, it } from "vitest";
import { readUserAgent } from "../src/config.js";
import { ConfigError } from "../src/errors.js";

describe("readUserAgent", () => {
  it("returns the trimmed value when it has a contact email", () => {
    expect(readUserAgent({ SEC_USER_AGENT: "  Jane Doe jane@example.com " })).toBe("Jane Doe jane@example.com");
  });

  it("explains how to fix a missing variable", () => {
    expect(() => readUserAgent({})).toThrow(ConfigError);
    expect(() => readUserAgent({})).toThrow(/SEC_USER_AGENT is not set.*jane@example.com/);
  });

  it("treats a blank value as missing", () => {
    expect(() => readUserAgent({ SEC_USER_AGENT: "   " })).toThrow(/is not set/);
  });

  it("rejects a value without an email address", () => {
    expect(() => readUserAgent({ SEC_USER_AGENT: "my-app" })).toThrow(/must include a contact email/);
  });
});
