import { describe, expect, test } from "vitest";
import moment from "moment";

import { endingNow, shiftRange, wholeDays, wholeMonths } from "@/dateRange";

/**
 * @param {string} start Local time
 * @param {string} end Local time
 * @returns {import("@/dateRange").DateRange}
 */
const range = (start, end) => [new Date(start), new Date(end)];

/** @param {import("@/dateRange").DateRange} value */
const show = (value) =>
  value.map((date) => moment(date).format("YYYY-MM-DD HH:mm:ss"));

describe("wholeMonths", () => {
  test("counts complete calendar months", () => {
    expect(wholeMonths(range("2026-02-01T00:00", "2026-02-28T23:59:59"))).toBe(
      1
    );
    expect(wholeMonths(range("2025-11-01T00:00", "2026-01-31T23:59:59"))).toBe(
      3
    );
  });

  test("rejects partial months", () => {
    expect(wholeMonths(range("2026-12-01T00:00", "2026-12-29T23:59:59"))).toBe(
      0
    );
    expect(wholeMonths(range("2026-12-01T00:01", "2026-12-31T23:59:59"))).toBe(
      0
    );
    // The end of a month that is not the last one of a leap year's February.
    expect(wholeMonths(range("2028-02-01T00:00", "2028-02-28T23:59:59"))).toBe(
      0
    );
  });
});

describe("shiftRange", () => {
  test("keeps months aligned across different lengths", () => {
    const march = range("2028-03-01T00:00", "2028-03-31T23:59:59");
    const february = shiftRange(march, -1);
    expect(show(february)).toEqual([
      "2028-02-01 00:00:00",
      "2028-02-29 23:59:59",
    ]);
    expect(show(shiftRange(february, 1))).toEqual(show(march));
  });

  test("steps several months by their full length", () => {
    const quarter = range("2026-07-01T00:00", "2026-09-30T23:59:59");
    expect(show(shiftRange(quarter, -1))).toEqual([
      "2026-04-01 00:00:00",
      "2026-06-30 23:59:59",
    ]);
  });

  test("steps other ranges by their duration", () => {
    const hours = range("2026-06-10T08:00", "2026-06-10T12:00");
    expect(show(shiftRange(hours, 1))).toEqual([
      "2026-06-10 12:00:00",
      "2026-06-10 16:00:00",
    ]);
  });
});

test("wholeDays covers the first and last day", () => {
  expect(
    show(wholeDays(range("2026-11-05T09:15", "2026-11-07T00:00")))
  ).toEqual(["2026-11-05 00:00:00", "2026-11-07 23:59:59"]);
});

describe("endingNow", () => {
  const now = new Date("2026-11-07T10:30");

  test("keeps the start", () => {
    expect(
      show(endingNow(range("2026-11-05T09:15", "2026-11-06T00:00"), now))
    ).toEqual(["2026-11-05 09:15:00", "2026-11-07 10:30:00"]);
  });

  test("does not invert a range starting later today", () => {
    expect(
      show(endingNow(range("2026-11-07T12:00", "2026-11-07T23:59"), now))
    ).toEqual(["2026-11-07 00:00:00", "2026-11-07 10:30:00"]);
  });
});
