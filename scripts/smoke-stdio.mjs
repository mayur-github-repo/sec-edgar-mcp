#!/usr/bin/env node
// Starts the built server over stdio, checks that tools/list answers, and with
// --live also makes real calls to SEC. Usage:
//   SEC_USER_AGENT="Your Name you@example.com" node scripts/smoke-stdio.mjs [--live]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const live = process.argv.includes("--live");
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/index.js"],
  env: {
    ...process.env,
    SEC_USER_AGENT: process.env.SEC_USER_AGENT ?? "sec-edgar-mcp smoke test smoke@example.com",
  },
  stderr: "inherit",
});
const client = new Client({ name: "smoke-test", version: "0.0.0" });

await client.connect(transport);
const { tools } = await client.listTools();
console.log(`tools/list returned ${tools.length} tools: ${tools.map((t) => t.name).join(", ")}`);
if (tools.length !== 5) {
  console.error("Expected 5 tools");
  process.exit(1);
}

if (live) {
  const calls = [
    ["search_company", { query: "nvidia", limit: 3 }],
    ["recent_filings", { company: "AAPL", form_types: ["10-K", "8-K"], limit: 3 }],
    ["financial_facts", { company: "MSFT", years: 3 }],
    ["compare_companies", { companies: ["AAPL", "MSFT", "GOOGL"], metric: "net_income", years: 2 }],
  ];
  for (const [name, args] of calls) {
    const result = await client.callTool({ name, arguments: args });
    console.log(`\n### ${name} ${JSON.stringify(args)}${result.isError ? " (ERROR)" : ""}\n`);
    console.log(result.content[0].text);
    if (result.isError) process.exitCode = 1;
  }
}

await client.close();
