import { ConfigError } from "./errors.js";

export const USER_AGENT_ENV = "SEC_USER_AGENT";

const EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]+/;

const HOW_TO_FIX =
  `Set ${USER_AGENT_ENV} to your name or app name plus a contact email, for example ` +
  `${USER_AGENT_ENV}="Jane Doe jane@example.com". The SEC asks every automated client to ` +
  `identify itself this way: https://www.sec.gov/os/accessing-edgar-data`;

/**
 * Reads the User-Agent the SEC requires. Throws a ConfigError that explains the fix
 * when the variable is missing or has no contact email in it.
 */
export function readUserAgent(env: NodeJS.ProcessEnv = process.env): string {
  const value = env[USER_AGENT_ENV]?.trim();
  if (!value) {
    throw new ConfigError(`${USER_AGENT_ENV} is not set. ${HOW_TO_FIX}`);
  }
  if (!EMAIL_PATTERN.test(value)) {
    throw new ConfigError(`${USER_AGENT_ENV} must include a contact email. ${HOW_TO_FIX}`);
  }
  return value;
}
