#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readUserAgent } from "./config.js";
import { ConfigError } from "./errors.js";
import { SecClient } from "./sec-client.js";
import { createServer, SERVER_NAME, SERVER_VERSION } from "./server.js";

let client: SecClient | undefined;

function getClient(): SecClient {
  // Read lazily: if SEC_USER_AGENT is missing the server still starts, and every tool
  // call returns the fix, which the user sees in chat instead of a dead server.
  client ??= new SecClient({ userAgent: readUserAgent() });
  return client;
}

async function main(): Promise<void> {
  try {
    readUserAgent();
  } catch (error) {
    if (error instanceof ConfigError) console.error(`[${SERVER_NAME}] ${error.message}`);
  }
  const server = createServer({ getClient });
  await server.connect(new StdioServerTransport());
  // stdout carries the protocol, so status goes to stderr.
  console.error(`[${SERVER_NAME}] v${SERVER_VERSION} ready on stdio`);
}

main().catch((error: unknown) => {
  console.error(`[${SERVER_NAME}] failed to start:`, error);
  process.exit(1);
});
