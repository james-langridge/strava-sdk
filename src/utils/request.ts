/**
 * Time limits for requests to Strava
 */

/** The time limit of a request without its own limit, in ms */
export const DEFAULT_TIMEOUT = 30 * 1000;

/**
 * The time limit of a request for tokens, in ms. Strava can renew the tokens
 * and answer late. A client that stops listening too early loses the new
 * refresh token, and Strava no longer accepts the old one.
 */
export const TOKEN_TIMEOUT = 2 * 60 * 1000;

/** The longest time that a timer in Node.js can wait, in ms */
const MAX_TIMEOUT = 2 ** 31 - 1;

export function assertValidTimeout(timeout: number): void {
  const isValid =
    Number.isInteger(timeout) && timeout > 0 && timeout <= MAX_TIMEOUT;

  if (!isValid) {
    throw new Error(
      `timeout must be a positive whole number of ms, at most ${MAX_TIMEOUT}`,
    );
  }
}

/**
 * Sends one request. If the complete answer does not arrive within the time
 * limit, the request or the read of the answer rejects with a "TimeoutError".
 */
export function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeout: number,
): Promise<Response> {
  const signal = AbortSignal.timeout(timeout);
  return fetch(url, { ...options, signal });
}
