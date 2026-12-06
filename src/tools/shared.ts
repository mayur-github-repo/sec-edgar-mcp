import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ConfigError, SecApiError, UserInputError } from "../errors.js";
import type { SecClient } from "../sec-client.js";

export interface ToolContext {
  /** Throws ConfigError when SEC_USER_AGENT is missing, so each call explains the fix. */
  getClient(): SecClient;
}

export const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export function ok(text: string, structured?: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text }],
    ...(structured ? { structuredContent: structured } : {}),
  };
}

export function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

/** Runs a tool body and turns any thrown error into an MCP error result. */
export async function runTool(body: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof UserInputError || error instanceof ConfigError || error instanceof SecApiError) {
      return fail(error.message);
    }
    const message = error instanceof Error ? error.message : String(error);
    return fail(`Unexpected error: ${message}`);
  }
}
