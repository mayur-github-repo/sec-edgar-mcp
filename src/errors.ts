/** A problem with what the caller asked for (unknown ticker, bad URL, and so on). */
export class UserInputError extends Error {
  override name = "UserInputError";
}

/** The server is not configured correctly (for example SEC_USER_AGENT is missing). */
export class ConfigError extends Error {
  override name = "ConfigError";
}

/** SEC returned an error status or the request failed. */
export class SecApiError extends Error {
  override name = "SecApiError";
  constructor(
    message: string,
    readonly url: string,
    readonly status?: number,
  ) {
    super(message);
  }
}
