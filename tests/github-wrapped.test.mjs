import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createWrappedDataService } from "../src/lib/github-wrapped.ts";

class MemoryCache {
  records = new Map();
  async get(key) { return this.records.get(key) ?? null; }
  async set(key, value, savedAt = Date.now()) {
    const record = { key, value, savedAt, expiresAt: savedAt + 60 * 60 * 1000 };
    this.records.set(key, record);
    return record;
  }
  async clear() { this.records.clear(); }
  async availability() { return "indexeddb"; }
}

const headers = (remaining = 4999, extra = {}) => ({
  "x-ratelimit-limit": "5000",
  "x-ratelimit-remaining": String(remaining),
  "x-ratelimit-reset": "2000000000",
  ...extra,
});

function response(body, status = 200, responseHeaders = headers()) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}

function fixtureFetch({ users = ["octocat"], fail } = {}) {
  const calls = [];
  const fetcher = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    if (fail) {
      const result = fail(url, calls.length);
      if (result) return result;
    }
    const username = url.pathname.split("/")[2];
    if (url.pathname === `/users/${username}`) {
      if (!users.includes(username)) return response({ message: "Not Found" }, 404);
      return response({ login: username, name: "Octo Cat", avatar_url: "https://example.test/avatar.png", public_repos: 1 });
    }
    if (url.pathname === `/users/${username}/repos`) {
      return response([{ id: 1, name: "hello-world", html_url: "https://github.com/octocat/hello-world", description: null, language: "JavaScript", stargazers_count: 3, pushed_at: "2025-01-01T00:00:00Z", default_branch: "main", owner: { login: username }, visibility: "public", fork: false, archived: false }]);
    }
    if (url.pathname.endsWith("/languages")) return response({ JavaScript: 300, TypeScript: 100 });
    if (url.pathname.endsWith("/commits")) {
      const year = new URLSearchParams(url.search).get("since").slice(0, 4);
      return response([{ author: { login: username }, commit: { author: { date: `${year}-01-01T10:00:00Z` } } }]);
    }
    throw new Error(`Unexpected request ${url}`);
  };
  return { calls, fetcher };
}

test("first collection fetches profile, repositories, languages, and year commits once", async () => {
  const { calls, fetcher } = fixtureFetch();
  const service = createWrappedDataService({ cache: new MemoryCache(), fetcher, now: () => Date.UTC(2026, 0, 2) });
  const result = await service.load("octocat", 2025);
  assert.equal(calls.length, 4);
  assert.equal(result.data.commitsFound, 1);
  assert.equal(result.data.monthlyCommits[0], 1);
  assert.equal(result.data.activityAvailable, true);
});

test("fresh cache hit makes no requests; changing year only fetches year-specific commits", async () => {
  const { calls, fetcher } = fixtureFetch();
  const service = createWrappedDataService({ cache: new MemoryCache(), fetcher });
  await service.load("octocat", 2025);
  assert.equal(calls.length, 4);
  await service.load("octocat", 2025);
  assert.equal(calls.length, 4);
  await service.load("octocat", 2024);
  assert.equal(calls.length, 5);
  assert.equal(calls.at(-1).pathname.endsWith("/commits"), true);
});

test("cache expires after one hour and a recreated service reuses persisted cache", async () => {
  const cache = new MemoryCache();
  const { calls, fetcher } = fixtureFetch();
  let now = 1_000_000;
  await createWrappedDataService({ cache, fetcher, now: () => now }).load("octocat", 2025);
  const afterFirst = calls.length;
  await createWrappedDataService({ cache, fetcher, now: () => now + 30_000 }).load("octocat", 2025);
  assert.equal(calls.length, afterFirst);
  now += 60 * 60 * 1000 + 1;
  await createWrappedDataService({ cache, fetcher, now: () => now }).load("octocat", 2025);
  assert.equal(calls.length, afterFirst + 4);
});

test("simultaneous loads deduplicate by username and year", async () => {
  const { calls, fetcher } = fixtureFetch();
  const service = createWrappedDataService({ cache: new MemoryCache(), fetcher: async (...args) => { await new Promise((resolve) => setTimeout(resolve, 5)); return fetcher(...args); } });
  const [left, right] = await Promise.all([service.load("octocat", 2025), service.load("octocat", 2025)]);
  assert.equal(calls.length, 4);
  assert.deepEqual(left.data, right.data);
});

test("stale aggregate snapshot is returned with age when a refresh hits the primary limit", async () => {
  const cache = new MemoryCache();
  const working = fixtureFetch();
  let now = 1_000_000;
  await createWrappedDataService({ cache, fetcher: working.fetcher, now: () => now }).load("octocat", 2025);
  now += 2 * 60 * 60 * 1000;
  const limited = fixtureFetch({ fail: (url) => url.pathname === "/users/octocat" ? response({ message: "API rate limit exceeded" }, 403, headers(0)) : null });
  const result = await createWrappedDataService({ cache, fetcher: limited.fetcher, now: () => now }).load("octocat", 2025, { refresh: true });
  assert.equal(limited.calls.length, 1);
  assert.equal(result.cacheStatus, "blocked");
  assert.equal(result.cacheAgeMs, 2 * 60 * 60 * 1000);
  assert.equal(result.rateLimit.status, "primary-exhausted");
});

test("403 secondary and 429 Retry-After stop the request queue", async (t) => {
  for (const [name, status, responseHeaders, expected, retryMs] of [
    ["secondary", 403, headers(42, { "retry-after": "90" }), "secondary-limited", 90_000],
    ["429", 429, headers(42, { "retry-after": "120" }), "secondary-limited", 120_000],
  ]) {
    await t.test(name, async () => {
      const cache = new MemoryCache();
      const { calls, fetcher } = fixtureFetch({ fail: (url) => url.pathname.endsWith("/commits") ? response({ message: "slow down" }, status, responseHeaders) : null });
      const result = await createWrappedDataService({ cache, fetcher, now: () => 1_000_000 }).load("octocat", 2025);
      assert.equal(calls.length, 4);
      assert.equal(result.rateLimit.status, expected);
      assert.equal(result.rateLimit.retryAfterAt, 1_000_000 + retryMs);
      assert.equal(result.data.partial, true);
    });
  }
});

test("partial missing historical activity is labeled unknown and does not claim zero commits", async () => {
  const { fetcher } = fixtureFetch({ fail: (url) => url.pathname.endsWith("/commits") ? response({ message: "Forbidden" }, 403, headers(0)) : null });
  const result = await createWrappedDataService({ cache: new MemoryCache(), fetcher }).load("octocat", 2025);
  assert.equal(result.data.activityAvailable, false);
  assert.equal(result.data.commitsFound, 0);
  assert.equal(result.data.mostActiveMonth, null);
  assert.equal(result.data.partial, true);
});

test("users have separate profile and aggregate caches", async () => {
  const { calls, fetcher } = fixtureFetch({ users: ["octocat", "hubot"] });
  const service = createWrappedDataService({ cache: new MemoryCache(), fetcher });
  await service.load("octocat", 2025);
  await service.load("hubot", 2025);
  await service.load("octocat", 2025);
  assert.equal(calls.length, 8);
  assert.equal(calls.filter((url) => url.pathname === "/users/octocat").length, 1);
  assert.equal(calls.filter((url) => url.pathname === "/users/hubot").length, 1);
});

test("request with unavailable rate headers is disclosed; network errors are not retried", async () => {
  const ordinary = fixtureFetch();
  const fetchWithoutRateHeaders = async (...args) => {
    const result = await ordinary.fetcher(...args);
    return new Response(await result.text(), { status: result.status, headers: {} });
  };
  const data = await createWrappedDataService({ cache: new MemoryCache(), fetcher: fetchWithoutRateHeaders }).load("octocat", 2025);
  assert.equal(data.rateLimit.status, "headers-unavailable");

  let networkCalls = 0;
  const networkService = createWrappedDataService({ cache: new MemoryCache(), fetcher: async () => { networkCalls += 1; throw new TypeError("offline"); } });
  await assert.rejects(networkService.load("octocat", 2025));
  assert.equal(networkCalls, 1);
  assert.equal((await networkService.readRateLimit()).status, "network-error");
});

test("video snapshot rendering path is independent of the GitHub data service", async () => {
  const { calls, fetcher } = fixtureFetch();
  const service = createWrappedDataService({ cache: new MemoryCache(), fetcher });
  const { data } = await service.load("octocat", 2025);
  const snapshot = structuredClone(data);
  const apiCallsBeforeRender = calls.length;
  const component = await readFile(new URL("../src/components/github-wrapped.tsx", import.meta.url), "utf8");
  const exportStart = component.indexOf("const exportVideo = useCallback");
  const exportEnd = component.indexOf("const coverageLabel", exportStart);
  assert.ok(exportStart >= 0 && exportEnd > exportStart);
  const videoExport = component.slice(exportStart, exportEnd);
  assert.doesNotMatch(videoExport, /fetch\s*\(|loadWrappedData\s*\(/);
  assert.equal(snapshot.username, "octocat");
  assert.equal(calls.length, apiCallsBeforeRender);
});

test("multiple Generate clicks are guarded by the component submission lock", async () => {
  const component = await readFile(new URL("../src/components/github-wrapped.tsx", import.meta.url), "utf8");
  assert.match(component, /if\s*\(loadingLockRef\.current\)\s*return/);
  assert.match(component, /loadingLockRef\.current\s*=\s*true/);
  assert.match(component, /finally\s*\{\s*loadingLockRef\.current\s*=\s*false/);
});
