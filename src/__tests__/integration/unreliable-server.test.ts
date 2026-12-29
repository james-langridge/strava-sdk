import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StravaApi, StravaClient } from "../../core";
import { MemoryStorage } from "../../storage";

const keys = { clientId: "id", clientSecret: "secret" };

// These tests use a real local server, because a fake fetch cannot show what
// happens when an answer breaks off.
describe("Strava is unreliable", () => {
  const originalFetch = globalThis.fetch;
  let server: Server;
  let answer: RequestListener;

  beforeEach(async () => {
    server = createServer((req, res) => answer(req, res));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const port = (server.address() as AddressInfo).port;
    globalThis.fetch = (url, options) => {
      const path = String(url).replace("https://www.strava.com", "");
      return originalFetch(`http://127.0.0.1:${port}${path}`, options);
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    server.closeAllConnections?.();
    server.close();
  });

  // Sends the status and the start of the text, and then breaks the connection.
  function breakOffWith(status: number): RequestListener {
    return (req, res) => {
      res.writeHead(status, { "Content-Length": 99 });
      res.write("{");
      setTimeout(() => req.socket.destroy(), 50);
    };
  }

  it("keeps the status and the rate limits if the error text stalls", async () => {
    const onRateLimit = vi.fn();
    const api = new StravaApi({ ...keys, timeout: 200, onRateLimit });
    answer = (_req, res) => {
      res.writeHead(429, {
        "X-RateLimit-Usage": "100,500",
        "X-RateLimit-Limit": "100,1000",
      });
      res.write("{");
    };

    await expect(api.getActivity("1", "token")).rejects.toMatchObject({
      statusCode: 429,
      isRetryable: true,
      retryAfter: 900,
    });
    expect(onRateLimit).toHaveBeenCalledTimes(1);
  });

  it("keeps the status if the connection breaks in the error text", async () => {
    const api = new StravaApi(keys);
    answer = breakOffWith(503);

    await expect(api.getActivity("1", "token")).rejects.toMatchObject({
      statusCode: 503,
      isRetryable: true,
    });
  });

  it("keeps the status of a token refresh if the error text breaks", async () => {
    const api = new StravaApi(keys);
    answer = breakOffWith(400);

    await expect(api.refreshAccessToken("refresh")).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("keeps the stored tokens if a refresh answers without tokens", async () => {
    const storage = new MemoryStorage();
    const client = new StravaClient({
      ...keys,
      redirectUri: "http://localhost",
      storage,
    });
    await storage.saveTokens("9", {
      athleteId: "9",
      accessToken: "old",
      refreshToken: "old-refresh",
      expiresAt: new Date(0),
    });
    answer = (_req, res) => res.end("{}");

    const request = client.getActivityWithRefresh("1", "9");

    await expect(request).rejects.toThrow("Token refresh answer has no tokens");
    const stored = await storage.getTokens("9");
    expect(stored?.refreshToken).toBe("old-refresh");
  });

  describe("callbacks", () => {
    const update = { description: "Sunny" };

    it("keeps the result if onApiCall is slower than the time limit", async () => {
      const onApiCall = () =>
        new Promise<void>((done) => setTimeout(done, 400));
      const api = new StravaApi({ ...keys, timeout: 200, onApiCall });
      answer = (_req, res) => res.end('{"id":1}');

      const result = await api.updateActivity("1", "token", update);

      expect(result).toEqual({ id: 1 });
    });

    it("keeps the result and logs the failure if onApiCall rejects", async () => {
      const logger = {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      };
      const failure = new Error("metrics are down");
      const onApiCall = vi.fn().mockRejectedValue(failure);
      const api = new StravaApi({ ...keys, logger, onApiCall });
      answer = (_req, res) => res.end('{"id":1}');

      const result = await api.updateActivity("1", "token", update);

      expect(result).toEqual({ id: 1 });
      expect(logger.error).toHaveBeenCalledWith(
        "A monitoring callback failed",
        { error: failure },
      );
    });

    it("sends the next request if the callbacks never end", async () => {
      const neverEnds = () => new Promise<void>(() => {});
      const api = new StravaApi({
        ...keys,
        rateLimiting: { minTime: 1 },
        onApiCall: neverEnds,
        onRateLimit: neverEnds,
      });
      answer = (req, res) => {
        if (req.url?.endsWith("/1")) {
          res.writeHead(429, {
            "X-RateLimit-Usage": "1,1",
            "X-RateLimit-Limit": "2,2",
          });
        }
        res.end('{"id":2}');
      };

      const first = api.getActivity("1", "token");
      const second = api.getActivity("2", "token");

      await expect(first).rejects.toMatchObject({ statusCode: 429 });
      await expect(second).resolves.toEqual({ id: 2 });
    });

    it("runs onApiCall once for each failed request", async () => {
      const onApiCall = vi.fn();
      const api = new StravaApi({
        ...keys,
        rateLimiting: { minTime: 1 },
        timeout: 200,
        onApiCall,
      });
      answer = (req, res) => {
        if (req.url?.endsWith("/1")) {
          res.writeHead(503);
          res.end("down");
        }
      };

      await api.getActivity("1", "token").catch(() => {});
      await api.getActivity("2", "token").catch(() => {});

      const calls = onApiCall.mock.calls.map(([info]) => info);
      expect(calls).toHaveLength(2);
      expect(calls[0]).toMatchObject({ statusCode: 503, error: undefined });
      expect(calls[1].statusCode).toBeUndefined();
      expect(calls[1].error).toContain("timeout");
    });
  });

  it("gives a code exchange 2 minutes and a webhook request 30 seconds", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const client = new StravaClient({
      ...keys,
      redirectUri: "http://localhost",
      storage: new MemoryStorage(),
    });
    answer = (_req, res) => res.end('{"athlete":{"id":1}}');
    await client.oauth.exchangeCode("code");
    answer = (_req, res) => res.end("[]");
    await client.webhooks.viewSubscription();

    expect(timeout.mock.calls).toEqual([[120000], [30000]]);
  });
});
