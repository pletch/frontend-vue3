import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { createPinia, setActivePinia } from "pinia";

const DAY = 24 * 60 * 60;
const today = Date.UTC(2026, 5, 30, 12) / 1000;

/**
 * Format a time for the API.
 *
 * @param {number} tst Seconds since the epoch
 * @returns {string} UTC date and time
 */
const utc = (tst) => new Date(tst * 1000).toISOString().slice(0, 19);
/**
 * Seconds since the epoch of a time in June 2026.
 *
 * @param {number} day Day of the month
 * @param {number} [hour] Hour
 * @returns {number} Seconds since the epoch
 */
const june = (day, hour = 0) => Date.UTC(2026, 5, day, hour) / 1000;

/**
 * Load the cache with a configuration, as opening the page would.
 *
 * @param {Partial<Config["api"]["cache"]>} [cache] Cache configuration
 * @returns The module, freshly evaluated
 */
async function openPage(cache = {}) {
  vi.resetModules();
  window.owntracks = { config: { api: { cache } } };
  return import("@/historyCache");
}

/**
 * A recorder with one location every six hours.
 *
 * @returns Fetcher that records the periods requested from it
 */
function recorder() {
  return vi.fn(async (/** @type {string} */ start, /** @type {string} */ end) => {
    const from = Date.parse(`${start}Z`) / 1000;
    const to = Date.parse(`${end}Z`) / 1000;
    /** @type {OTLocation[]} */
    const locations = [];
    for (let tst = Math.ceil(from / 21600) * 21600; tst <= to; tst += 21600) {
      locations.push({ _type: "location", tst, lat: 1, lon: 2, batt: 50 });
    }
    return locations;
  });
}

/**
 * The times that should be returned for a period.
 *
 * @param {number} from Start
 * @param {number} to End
 * @returns {number[]} Timestamps
 */
function expected(from, to) {
  const result = [];
  for (let tst = Math.ceil(from / 21600) * 21600; tst <= to; tst += 21600) {
    result.push(tst);
  }
  return result;
}

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("IDBKeyRange", IDBKeyRange);
  // Only the clock, as fake-indexeddb relies on real timers.
  vi.useFakeTimers({ toFake: ["Date"], now: today * 1000 });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.owntracks = undefined;
});

describe("getCachedHistory", () => {
  /**
   * Load a period and return its timestamps.
   *
   * @param {Awaited<ReturnType<typeof openPage>>} page Cache module
   * @param {ReturnType<typeof recorder>} fetchHistory Recorder
   * @param {number} from Start
   * @param {number} to End
   * @param {string} [device] Device name
   */
  const load = async (page, fetchHistory, from, to, device = "phone") =>
    (
      await page.getCachedHistory(
        "alice",
        device,
        utc(from),
        utc(to),
        fetchHistory
      )
    ).map(({ tst }) => tst);

  test("requests stored days only once, also after a reload", async () => {
    const fetchHistory = recorder();
    const first = await load(await openPage(), fetchHistory, june(1), june(5));
    expect(fetchHistory).toHaveBeenCalledTimes(1);

    const again = await load(await openPage(), fetchHistory, june(1), june(5));
    expect(fetchHistory).toHaveBeenCalledTimes(1);
    expect(first).toEqual(expected(june(1), june(5)));
    expect(again).toEqual(first);
  });

  test("requests only the days that are missing", async () => {
    const page = await openPage();
    const fetchHistory = recorder();
    await load(page, fetchHistory, june(5), june(6, 23));
    fetchHistory.mockClear();

    const tsts = await load(page, fetchHistory, june(3), june(9, 23));
    expect(fetchHistory.mock.calls).toEqual([
      ["2026-06-03T00:00:00", "2026-06-04T23:59:59"],
      ["2026-06-07T00:00:00", "2026-06-09T23:59:59"],
    ]);
    expect(tsts).toEqual(expected(june(3), june(9, 23)));
  });

  test("fetches whole days but returns only the period", async () => {
    const page = await openPage();
    const fetchHistory = recorder();
    const tsts = await load(page, fetchHistory, june(3, 5), june(4, 13));
    expect(fetchHistory.mock.calls).toEqual([
      ["2026-06-03T00:00:00", "2026-06-04T23:59:59"],
    ]);
    expect(tsts).toEqual(expected(june(3, 5), june(4, 13)));
  });

  test("always requests recent days, as given", async () => {
    const page = await openPage();
    const fetchHistory = recorder();
    await load(page, fetchHistory, june(20), june(30, 10));
    fetchHistory.mockClear();

    const tsts = await load(page, fetchHistory, june(20), june(30, 10));
    // The 22nd ended seven and a half days ago, the 23rd six and a half.
    expect(fetchHistory.mock.calls).toEqual([
      ["2026-06-23T00:00:00", "2026-06-30T10:00:00"],
    ]);
    expect(tsts).toEqual(expected(june(20), june(30, 10)));
  });

  test("remembers days without any locations", async () => {
    const page = await openPage();
    const fetchHistory = recorder();
    fetchHistory.mockResolvedValue([]);
    await load(page, fetchHistory, june(1), june(2));
    await load(page, fetchHistory, june(1), june(2));
    expect(fetchHistory).toHaveBeenCalledTimes(1);
  });

  test("keeps devices apart", async () => {
    const page = await openPage();
    const fetchHistory = recorder();
    await load(page, fetchHistory, june(1), june(2));
    await load(page, fetchHistory, june(1), june(2), "tablet");
    expect(fetchHistory).toHaveBeenCalledTimes(2);
  });

  test("requests a day again once it has expired", async () => {
    const fetchHistory = recorder();
    await load(await openPage(), fetchHistory, june(1), june(2));
    vi.setSystemTime((today + 31 * DAY) * 1000);
    await load(await openPage(), fetchHistory, june(1), june(2));
    expect(fetchHistory).toHaveBeenCalledTimes(2);
  });

  test("does not store a failed request", async () => {
    const page = await openPage();
    const failing = recorder();
    failing.mockRejectedValue(new Error("offline"));
    await expect(load(page, failing, june(1), june(2))).rejects.toThrow(
      "offline"
    );
    const fetchHistory = recorder();
    await load(page, fetchHistory, june(1), june(2));
    expect(fetchHistory).toHaveBeenCalledTimes(1);
  });

  test("keeps places and the photos of points of interest", async () => {
    const page = await openPage();
    const fetchHistory = recorder();
    const photo = {
      ...{ poi: "Lunch", image: "/9j/4A==", imagename: "IMG_1" },
      ...{ cc: "FR", locality: "Tours" },
    };
    fetchHistory.mockResolvedValue([
      { _type: "location", tst: june(1, 12), lat: 1, lon: 2, ...photo },
    ]);
    const get = () =>
      page.getCachedHistory(
        "alice",
        "phone",
        utc(june(1)),
        utc(june(2)),
        fetchHistory
      );
    await get();
    expect(await get()).toMatchObject([photo]);
    expect(fetchHistory).toHaveBeenCalledTimes(1);
  });

  test("starts over when upgrading from the first version", async () => {
    // A day as stored before photos were kept.
    await new Promise((resolve) => {
      const request = indexedDB.open("owntracks-history", 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore("days", {
          keyPath: ["api", "user", "device", "day"],
        });
        store.createIndex("fetchedAt", "fetchedAt");
        store.put({
          api: "http://localhost:3000/",
          user: "alice",
          device: "phone",
          day: june(1) / DAY,
          fetchedAt: today,
          locations: [],
        });
      };
      request.onsuccess = () => {
        request.result.close();
        resolve(undefined);
      };
    });
    const fetchHistory = recorder();
    const tsts = await load(
      await openPage(),
      fetchHistory,
      june(1),
      june(1, 23)
    );
    expect(fetchHistory).toHaveBeenCalledTimes(1);
    expect(tsts).toHaveLength(4);
  });

  test("starts over after clearing", async () => {
    const page = await openPage();
    const fetchHistory = recorder();
    await load(page, fetchHistory, june(1), june(2));
    await page.clearHistoryCache();
    await load(page, fetchHistory, june(1), june(2));
    expect(fetchHistory).toHaveBeenCalledTimes(2);
  });

  test("turning it off removes what was stored", async () => {
    const fetchHistory = recorder();
    await load(await openPage(), fetchHistory, june(1), june(2));
    const off = await openPage({ enabled: false });
    await load(off, fetchHistory, june(1, 3), june(2));
    expect(fetchHistory.mock.lastCall).toEqual([
      "2026-06-01T03:00:00",
      "2026-06-02T00:00:00",
    ]);
    // Lets the removal finish.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await indexedDB.databases()).toEqual([]);
  });

  test("fetches as given when the browser has no IndexedDB", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const fetchHistory = recorder();
    const page = await openPage();
    const tsts = await load(page, fetchHistory, june(1, 3), june(2));
    expect(fetchHistory.mock.calls).toEqual([
      ["2026-06-01T03:00:00", "2026-06-02T00:00:00"],
    ]);
    expect(tsts).toEqual(expected(june(1, 3), june(2)));
  });
});

describe("replacing a load that is still running", () => {
  test("keeps the newest one cancelable and its history unmixed", async () => {
    await openPage({ enabled: false });
    const { useLocationStore } = await import("@/store/location");
    setActivePinia(createPinia());
    const store = useLocationStore();
    store.devices = { alice: ["phone"] };

    // A recorder that takes a moment and honors aborts.
    vi.stubGlobal(
      "fetch",
      (/** @type {string} */ href, /** @type {RequestInit} */ { signal }) =>
        new Promise((resolve, reject) => {
          const from = new URL(href).searchParams.get("from");
          const tst = Date.parse(`${from}Z`) / 1000;
          const data = [{ _type: "location", tst, lat: 1, lon: 2 }];
          setTimeout(() => resolve(new Response(JSON.stringify({ data }))), 10);
          signal?.addEventListener("abort", () => reject(signal.reason));
        })
    );
    /**
     * Show two weeks, which take two requests.
     *
     * @param {number} day First day in June
     */
    const show = (day) => {
      store.startDateTime = utc(june(day));
      store.endDateTime = utc(june(day + 14));
      return store.getLocationHistory();
    };
    const pause = () => new Promise((resolve) => setTimeout(resolve, 2));

    const loads = [show(15)];
    await pause();
    loads.push(show(8));
    await pause();
    expect(store.requestAbortController).not.toBe(null);
    expect(store.isLoading).toBe(true);
    loads.push(show(1));
    await Promise.all(loads);

    const { tst, length } = store.locationHistory.alice.phone;
    expect([...tst.slice(0, length)]).toEqual([june(1), june(8)]);
    expect(store.isLoading).toBe(false);
  });
});
