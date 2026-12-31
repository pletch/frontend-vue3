import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import createFetchMock from "vitest-fetch-mock";

import * as api from "@/api";
import { ApiError } from "@/api";

const fetchMocker = createFetchMock(vi);

describe("API", () => {
  beforeEach(() => {
    fetchMocker.enableMocks();
    fetchMocker.resetMocks();
  });

  test("getRecorderInfo", async () => {
    fetchMocker.mockResponse(JSON.stringify({ version: "1.2.3" }));

    const info = await api.getRecorderInfo();
    expect(info).toEqual({ version: "1.2.3", features: [] });

    expect(fetchMocker.mock.calls.length).toEqual(1);
    expect(fetchMocker.mock.calls[0][0]).toEqual(
      "http://localhost:3000/api/0/version"
    );
  });

  test("getRecorderInfo with features", async () => {
    fetchMocker.mockResponse(
      JSON.stringify({ version: "1.2.3", features: ["visits"] })
    );
    expect((await api.getRecorderInfo()).features).toEqual(["visits"]);
  });

  test("getVisits", async () => {
    const page = { visits: [], next: "1:2", until: 1 };
    fetchMocker.mockResponse(JSON.stringify(page));
    const place = { lat: 1.23456789, lng: -2 };

    expect(await api.getVisits("foo", "bar", place)).toEqual(page);
    await api.getVisits("foo", "bar", place, {
      cursor: "1:2",
      limit: 5,
      accuracy: 50,
    });
    expect(fetchMocker.mock.calls.map(([url]) => url)).toEqual([
      "http://localhost:3000/api/0/visits?user=foo&device=bar&lat=1.234568&lon=-2.000000",
      "http://localhost:3000/api/0/visits?user=foo&device=bar&lat=1.234568&lon=-2.000000&limit=5&accuracy=50&cursor=1%3A2",
    ]);
  });

  test("getUsers", async () => {
    fetchMocker.mockResponse(JSON.stringify({ results: ["foo", "bar"] }));

    const users = await api.getUsers();
    expect(users).toEqual(["foo", "bar"]);

    expect(fetchMocker.mock.calls.length).toEqual(1);
    expect(fetchMocker.mock.calls[0][0]).toEqual(
      "http://localhost:3000/api/0/list"
    );
  });

  test("getDevices", async () => {
    fetchMocker.mockResponses(
      JSON.stringify({ results: ["phone", "tablet"] }),
      JSON.stringify({ results: ["laptop"] })
    );

    const devices = await api.getDevices(["foo", "bar"]);
    expect(devices).toEqual({ foo: ["phone", "tablet"], bar: ["laptop"] });

    expect(fetchMocker.mock.calls.length).toEqual(2);
    expect(fetchMocker.mock.calls[0][0]).toEqual(
      "http://localhost:3000/api/0/list?user=foo"
    );
    expect(fetchMocker.mock.calls[1][0]).toEqual(
      "http://localhost:3000/api/0/list?user=bar"
    );
  });

  test("getLastLocations", async () => {
    const response = [
      {
        _type: "location",
        tid: "pp",
        lat: 51.47879,
        lon: -0.010677,
        tst: 0,
        _http: true,
        topic: "owntracks/ping/ping",
        username: "ping",
        device: "ping",
        ghash: "gcpuzg2",
        isotst: "1970-01-01T00:00:00Z",
        disptst: "1970-01-01 00:00:00",
      },
    ];
    fetchMocker.mockResponse(JSON.stringify(response));

    const lastLocation = await api.getLastLocations();
    expect(lastLocation).toEqual(response);

    expect(fetchMocker.mock.calls.length).toEqual(1);
    expect(fetchMocker.mock.calls[0][0]).toEqual(
      "http://localhost:3000/api/0/last"
    );
  });

  test("getLastLocations with user", async () => {
    const response = [
      // Other properties not relevant for testing
      {
        username: "foo",
        device: "phone",
      },
      {
        username: "foo",
        device: "tablet",
      },
    ];
    fetchMocker.mockResponse(JSON.stringify(response));

    const lastLocation = await api.getLastLocations("foo");
    expect(lastLocation).toEqual(response);

    expect(fetchMocker.mock.calls.length).toEqual(1);
    expect(fetchMocker.mock.calls[0][0]).toEqual(
      "http://localhost:3000/api/0/last?user=foo"
    );
  });

  test("getLastLocations with user and device", async () => {
    const response = [
      // Other properties not relevant for testing
      {
        username: "foo",
        device: "phone",
      },
    ];
    fetchMocker.mockResponse(JSON.stringify(response));

    const lastLocation = await api.getLastLocations("foo", "phone");
    expect(lastLocation).toEqual(response);

    expect(fetchMocker.mock.calls.length).toEqual(1);
    expect(fetchMocker.mock.calls[0][0]).toEqual(
      "http://localhost:3000/api/0/last?user=foo&device=phone"
    );
  });

  test("getUserDeviceLocationHistory", async () => {
    const response = {
      count: 1,
      data: [
        {
          batt: 100,
          lon: -0.010677,
          acc: 20,
          bs: 1,
          vac: 10,
          topic: "owntracks/foo/phone",
          lat: 51.47879,
          conn: "w",
          tst: 1568841029,
          alt: 31,
          _type: "location",
          tid: "AD",
          _http: true,
          ghash: "gcpv4k9",
          isorcv: "2019-09-18T21:10:29Z",
          isotst: "2019-09-18T21:10:29Z",
          disptst: "2019-09-18 21:10:29",
        },
      ],
      status: 200,
    };
    fetchMocker.mockResponse(JSON.stringify(response));

    const locationHistory = await api.getUserDeviceLocationHistory(
      "foo",
      "phone",
      "1970-01-01T00:00:00",
      "1970-12-31T23:59:59"
    );
    expect(locationHistory).toEqual(response.data);

    expect(fetchMocker.mock.calls.length).toEqual(1);
    expect(fetchMocker.mock.calls[0][0]).toEqual(
      "http://localhost:3000/api/0/locations?from=1970-01-01T00%3A00%3A00&to=1970-12-31T23%3A59%3A59&user=foo&device=phone&format=json&fields=_type%2Ctst%2Clat%2Clon%2Cacc%2Calt%2Cvel%2Cmotionactivities%2Ccc%2Clocality%2Cpoi%2Cimage%2Cimagename"
    );
  });

  test("getLocationHistory", async () => {
    fetchMocker.mockResponses(
      JSON.stringify({
        count: 1,
        data: [
          {
            topic: "owntracks/foo/phone",
          },
        ],
        status: 200,
      }),
      JSON.stringify({
        count: 1,
        data: [
          {
            topic: "owntracks/foo/tablet",
          },
        ],
        status: 200,
      }),
      JSON.stringify({
        count: 1,
        data: [
          {
            topic: "owntracks/bar/laptop",
          },
        ],
        status: 200,
      })
    );

    const locationHistory = await api.getLocationHistory(
      { foo: ["phone", "tablet"], bar: ["laptop"] },
      "1970-01-01T00:00:00",
      "1970-12-31T23:59:59"
    );
    expect(locationHistory).toEqual({
      foo: {
        phone: [{ topic: "owntracks/foo/phone" }],
        tablet: [{ topic: "owntracks/foo/tablet" }],
      },
      bar: { laptop: [{ topic: "owntracks/bar/laptop" }] },
    });

    expect(fetchMocker.mock.calls.length).toEqual(3);
    expect(fetchMocker.mock.calls[0][0]).toEqual(
      "http://localhost:3000/api/0/locations?from=1970-01-01T00%3A00%3A00&to=1970-12-31T23%3A59%3A59&user=foo&device=phone&format=json&fields=_type%2Ctst%2Clat%2Clon%2Cacc%2Calt%2Cvel%2Cmotionactivities%2Ccc%2Clocality%2Cpoi%2Cimage%2Cimagename"
    );
    expect(fetchMocker.mock.calls[1][0]).toEqual(
      "http://localhost:3000/api/0/locations?from=1970-01-01T00%3A00%3A00&to=1970-12-31T23%3A59%3A59&user=foo&device=tablet&format=json&fields=_type%2Ctst%2Clat%2Clon%2Cacc%2Calt%2Cvel%2Cmotionactivities%2Ccc%2Clocality%2Cpoi%2Cimage%2Cimagename"
    );
    expect(fetchMocker.mock.calls[2][0]).toEqual(
      "http://localhost:3000/api/0/locations?from=1970-01-01T00%3A00%3A00&to=1970-12-31T23%3A59%3A59&user=bar&device=laptop&format=json&fields=_type%2Ctst%2Clat%2Clon%2Cacc%2Calt%2Cvel%2Cmotionactivities%2Ccc%2Clocality%2Cpoi%2Cimage%2Cimagename"
    );
  });

  test("rejects with an ApiError when the network fails", async () => {
    fetchMocker.mockReject(new TypeError("Failed to fetch"));

    await expect(api.getUsers()).rejects.toBeInstanceOf(ApiError);
  });

  test("rejects with an ApiError on a non-OK status", async () => {
    fetchMocker.mockResponse("Not found", { status: 404 });

    await expect(api.getRecorderInfo()).rejects.toMatchObject({
      name: "ApiError",
      status: 404,
    });
  });

  test("rejects with an ApiError on a malformed body", async () => {
    fetchMocker.mockResponse("<html>not json</html>");

    await expect(api.getUsers()).rejects.toThrow(/invalid response/);
  });

  test("re-throws aborts unchanged so callers can recognise them", async () => {
    const abortError = new Error("The operation was aborted");
    abortError.name = "AbortError";
    fetchMocker.mockReject(abortError);

    await expect(api.getUsers()).rejects.toMatchObject({ name: "AbortError" });
  });

  test("never resolves to undefined on failure", async () => {
    fetchMocker.mockReject(new TypeError("Failed to fetch"));

    // The previous implementation swallowed the error and returned undefined,
    // so callers crashed on `response.json()` instead of seeing a failure.
    const result = await api.getLastLocations().catch(() => "rejected");
    expect(result).toBe("rejected");
  });

  test("still decodes correctly without a progress callback", async () => {
    const body = JSON.stringify({ count: 1, data: [{ tst: 7 }], status: 200 });
    fetchMocker.mockResponse(body);

    const result = await api.getUserDeviceLocationHistory(
      "foo",
      "phone",
      "1970-01-01T00:00:00",
      "1970-12-31T23:59:59"
    );
    expect(result).toEqual([{ tst: 7 }]);
  });

  test("decodes multi-byte characters split across chunks", async () => {
    const body = JSON.stringify({
      count: 1,
      data: [{ tst: 1, addr: "Ku\u00dfmaulstra\u00dfe \u2013 M\u00fcnchen" }],
      status: 200,
    });
    fetchMocker.mockResponse(body, {
      headers: {
        "content-length": String(new TextEncoder().encode(body).length),
      },
    });

    const result = await api.getUserDeviceLocationHistory(
      "foo",
      "phone",
      "1970-01-01T00:00:00",
      "1970-12-31T23:59:59",
      {},
      () => {}
    );
    expect(result[0].addr).toBe("Ku\u00dfmaulstra\u00dfe \u2013 M\u00fcnchen");
  });
});

describe("streaming progress", () => {
  /**
   * Stub fetch with a response whose body is delivered in chunks.
   *
   * The fetch mock used elsewhere has no streaming body, so it exercises the
   * non-streaming fallback rather than this path.
   *
   * @param {String} text Response body
   * @param {Object} [options] Options
   * @param {number} [options.chunkSize] Bytes per chunk
   * @param {string | null} [options.contentLength] Content-Length to report
   * @returns {Uint8Array} The encoded body
   */
  function stubStreamingFetch(text, { chunkSize = 8, contentLength } = {}) {
    const encoded = new TextEncoder().encode(text);
    /** @type {Uint8Array[]} */
    const chunks = [];
    for (let i = 0; i < encoded.length; i += chunkSize) {
      chunks.push(encoded.slice(i, i + chunkSize));
    }

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: {
          /** @param {string} name Header name */
          get: (name) =>
            name.toLowerCase() === "content-length"
              ? contentLength === undefined
                ? String(encoded.length)
                : contentLength
              : null,
        },
        body: {
          getReader() {
            let index = 0;
            return {
              read: async () =>
                index < chunks.length
                  ? { done: false, value: chunks[index++] }
                  : { done: true, value: undefined },
            };
          },
        },
        json: async () => JSON.parse(text),
      }))
    );
    return encoded;
  }

  /**
   * Fetch a history with a progress collector attached.
   *
   * @returns Result and collected progress chunks
   */
  async function fetchHistory() {
    /** @type {import("@/api").FetchProgress[]} */
    const chunks = [];
    const data = await api.getUserDeviceLocationHistory(
      "foo",
      "phone",
      "1970-01-01T00:00:00",
      "1970-12-31T23:59:59",
      {},
      (chunk) => chunks.push(chunk)
    );
    return { data, chunks };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("received bytes are deltas summing to the whole body", async () => {
    const body = JSON.stringify({ count: 1, data: [{ tst: 1 }], status: 200 });
    const encoded = stubStreamingFetch(body);

    const { data, chunks } = await fetchHistory();
    expect(data).toEqual([{ tst: 1 }]);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.reduce((n, c) => n + c.received, 0)).toBe(encoded.length);
  });

  test("the total is contributed exactly once", async () => {
    const body = JSON.stringify({ count: 1, data: [{ tst: 1 }], status: 200 });
    const encoded = stubStreamingFetch(body);

    const { chunks } = await fetchHistory();
    // Aggregating across requests requires a delta, not a repeated total.
    expect(chunks.reduce((n, c) => n + c.total, 0)).toBe(encoded.length);
    expect(chunks.filter((c) => c.total > 0)).toHaveLength(1);
  });

  test("progress is reliable when content-length matches", async () => {
    stubStreamingFetch(JSON.stringify({ count: 0, data: [], status: 200 }));
    const { chunks } = await fetchHistory();
    expect(chunks.every((c) => c.reliable)).toBe(true);
  });

  test("progress is unreliable without a content-length", async () => {
    stubStreamingFetch(JSON.stringify({ count: 0, data: [], status: 200 }), {
      contentLength: null,
    });
    const { chunks } = await fetchHistory();
    expect(chunks.every((c) => c.reliable === false)).toBe(true);
    expect(chunks.reduce((n, c) => n + c.total, 0)).toBe(0);
  });

  test("progress goes unreliable when the body exceeds it", async () => {
    // A compressed response declares the wire length but yields more decoded
    // bytes, which would otherwise drive the bar past 100%.
    stubStreamingFetch(JSON.stringify({ count: 0, data: [], status: 200 }), {
      contentLength: "5",
    });
    const { chunks } = await fetchHistory();
    expect(chunks[chunks.length - 1].reliable).toBe(false);
  });

  test("decodes multi-byte characters split across chunks", async () => {
    const addr = "Kußmaulstraße – München";
    const body = JSON.stringify({
      count: 1,
      data: [{ tst: 1, addr }],
      status: 200,
    });
    // A chunk size of 3 guarantees multi-byte sequences are split.
    stubStreamingFetch(body, { chunkSize: 3 });

    const { data } = await fetchHistory();
    expect(data[0].addr).toBe(addr);
  });
});
