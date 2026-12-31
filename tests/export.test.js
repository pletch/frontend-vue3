import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import createFetchMock from "vitest-fetch-mock";
import moment from "moment";

import { exportFileName, exportHistory } from "@/export";

const fetchMocker = createFetchMock(vi);

const start = "2026-05-01T00:00:00";
const end = "2026-05-31T23:59:59";
const local = (/** @type {string} */ utc) =>
  moment.utc(utc).local().format("YYYYMMDD-HHmm");

describe("exportFileName", () => {
  test("names the device and the period in local time", () => {
    expect(
      exportFileName({ user: "alice", device: "phone" }, start, end, "gpx")
    ).toBe(`owntracks_alice_phone_${local(start)}_${local(end)}.gpx`);
  });

  test("replaces characters that are not allowed in file names", () => {
    const target = { user: "a/b: c", device: "../é" };
    expect(exportFileName(target, start, end, "csv")).toMatch(
      /^owntracks_a-b-c_\.\.-é_/
    );
  });
});

describe("exportHistory", () => {
  /** @type {string[]} */
  let saved;

  beforeEach(() => {
    saved = [];
    vi.useFakeTimers();
    fetchMocker.enableMocks();
    fetchMocker.resetMocks();
    // Neither is implemented by jsdom.
    URL.createObjectURL = vi.fn(() => "blob:test");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
      /** @this {HTMLAnchorElement} */
      function () {
        saved.push(this.download);
      }
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    fetchMocker.disableMocks();
  });

  test("saves one file per device, in the requested format", async () => {
    fetchMocker.mockResponse("<gpx/>");
    await exportHistory(
      [
        { user: "alice", device: "phone" },
        { user: "bob", device: "tablet" },
      ],
      start,
      end,
      "gpx"
    );

    const urls = fetchMocker.mock.calls.map((call) => new URL(`${call[0]}`));
    expect(urls.map((url) => Object.fromEntries(url.searchParams))).toEqual([
      { from: start, to: end, user: "alice", device: "phone", format: "gpx" },
      { from: start, to: end, user: "bob", device: "tablet", format: "gpx" },
    ]);
    expect(saved).toHaveLength(2);
    expect(saved[0]).toContain("alice_phone");
    expect(saved[1]).toContain("bob_tablet");
  });

  test("rejects without saving when the recorder reports an error", async () => {
    fetchMocker.mockResponse("unrecognized format", { status: 400 });
    await expect(
      exportHistory([{ user: "alice", device: "phone" }], start, end, "gpx")
    ).rejects.toThrow("HTTP 400");
    expect(saved).toEqual([]);
  });
});
