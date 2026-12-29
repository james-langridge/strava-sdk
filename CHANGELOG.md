# Changelog

This file lists what changes for the users of the package. The version numbers follow [Semantic Versioning](https://semver.org/). Before 1.0.0, a new minor version can change existing behavior.

## 0.2.0 (2026-12-29)

### Changed

- Each `client.api` request now has a time limit of 30 seconds. Set `httpClient.timeout` for another limit. The option existed before, but the SDK ignored it. A request that reaches the limit rejects with a `TimeoutError`, and Strava can still have applied an update.
- `exchangeCode` and the token refresh have a fixed limit of 2 minutes, and all other requests of `client.oauth` and `client.webhooks` have 30 seconds. Strava can renew the tokens and answer late. A client that stops listening too early loses the new refresh token.
- `httpClient.timeout` must be a positive whole number of at most 2147483647. Other values throw an error when you create the client.
- The SDK no longer waits for `onApiCall` and `onRateLimit`. If one of them fails, the SDK writes the failure to the logger, and the request keeps its result.
- `onApiCall` now runs once for a failed request, with the status code. Before, it ran twice, and the second call had no status code.
- `errorCode` and `isRetryable` now depend on the status code of the answer. Words in the answer count only if there is no status code, or to recognize a token problem in an answer with the status 400.

### Fixed

- A failed request now has the text of Strava's answer as its error message, with at most 500 characters. Before, the message was always "Unknown error occurred".
- A refused token refresh now throws a `StravaApiError` with `statusCode` and `isRetryable`. Before, it threw a plain `Error` without a status code. The message is the same.
- An error answer whose text breaks off now keeps its status code.
- A token refresh whose answer contains no tokens now throws an error. Before, the SDK stored the missing tokens over the old ones.

## 0.1.5 (2025-10-02)

- Added: the option `rateLimiting.minTime`, the time between two requests.

## 0.1.4 (2025-10-02)

- Fixed: the default rate limits now match the standard limits of Strava, 100 requests in 15 minutes and 1,000 requests in a day.

## 0.1.3 (2025-10-02)

- Added: `RateLimitError` with the usage of the rate limits.

## 0.1.2 (2025-10-02)

- Added: `listAthleteActivities`.

## 0.1.1 (2025-10-01)

- Fixed: the file extensions of the build output.

## 0.1.0 (2025-10-01)

- First version, with OAuth, API client, rate limiting, webhooks, token storage and Express integration.
