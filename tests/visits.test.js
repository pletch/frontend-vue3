import { describe, expect, test, vi } from "vitest";

import { humanReadableDuration } from "@/util";
import { searchVisits } from "@/visits";

/** @param {number} to */
const visit = (to) => ({ from: to - 1, to, ongoing: false });

/**
 * A recorder with a page of answers per cursor and device.
 *
 * @param {Record<string, import("@/visits").VisitsPage[]>} pages
 */
const recorder = (pages) =>
  vi.fn(
    async (
      /** @type {string} */ user,
      /** @type {string} */ device,
      /** @type {string | undefined} */ cursor
    ) => pages[device][Number(cursor ?? 0)]
  );

/** @param {string[]} names */
const devices = (...names) =>
  names.map((device) => ({ user: "alice", device }));

describe("searchVisits", () => {
  test("continues until everything has been searched", async () => {
    const fetchVisits = recorder({
      phone: [
        { visits: [visit(90)], next: "1", until: 80 },
        { visits: [], next: "2", until: 50 },
        { visits: [visit(20)] },
      ],
    });
    const progress = vi.fn();
    const found = [];
    for await (const { to } of searchVisits(
      devices("phone"),
      fetchVisits,
      progress
    )) {
      found.push(to);
    }
    expect(found).toEqual([90, 20]);
    expect(progress.mock.calls.flat()).toEqual([90, 50, 20]);
  });

  test("puts the visits of several devices in order", async () => {
    const fetchVisits = recorder({
      phone: [
        { visits: [visit(90)], next: "1", until: 60 },
        { visits: [visit(30)] },
      ],
      tablet: [{ visits: [visit(70), visit(40), visit(10)] }],
    });
    const found = [];
    for await (const { to, device } of searchVisits(
      devices("phone", "tablet"),
      fetchVisits
    )) {
      found.push(`${device} ${to}`);
    }
    expect(found).toEqual([
      "phone 90",
      "tablet 70",
      "tablet 40",
      "phone 30",
      "tablet 10",
    ]);
  });

  test("asks for no more than is needed", async () => {
    const fetchVisits = recorder({
      phone: [{ visits: [visit(90), visit(80)], next: "1", until: 70 }],
    });
    const search = searchVisits(devices("phone"), fetchVisits);
    await search.next();
    await search.next();
    expect(fetchVisits).toHaveBeenCalledTimes(1);
  });

  test("finds nothing without devices", async () => {
    expect((await searchVisits([], recorder({})).next()).done).toBe(true);
  });
});

test("humanReadableDuration", () => {
  const minutes = (/** @type {number} */ n) =>
    humanReadableDuration(n * 60, "en-US");
  expect([0, 5, 60, 125, 1440, 1445, 3000].map(minutes)).toEqual([
    "0 min",
    "5 min",
    "1 hr",
    "2 hr 5 min",
    "1 day",
    "1 day",
    "2 days 2 hr",
  ]);
});
