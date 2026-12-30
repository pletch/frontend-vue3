import { describe, expect, test } from "vitest";

import { nearestIndex, selectedRange, summarize } from "@/stats";
import { Track } from "@/track";

/**
 * @param {number} length
 * @param {(i: number) => Partial<OTLocation>} values
 */
const trackOf = (length, values) => {
  const track = new Track("alice", "phone");
  for (let i = 0; i < length; i++) {
    track.push({
      _type: "location",
      tst: i * 10,
      lat: 0,
      lon: 0,
      ...values(i),
    });
  }
  return track;
};

describe("summarize", () => {
  test("returns short tracks point by point", () => {
    const series = summarize(
      trackOf(3, (i) => ({ vel: i * 10 })),
      "vel",
      300,
    );
    expect(series?.points.map((point) => point.mean)).toEqual([0, 10, 20]);
    expect(series).toMatchObject({ min: 0, max: 20, mean: 10 });
  });

  test("bounds long tracks and keeps a single-point peak", () => {
    const series = summarize(
      trackOf(6000, (i) => ({ vel: i === 3001 ? 180 : 40 })),
      "vel",
      300,
    );
    expect(series?.points.length).toBeLessThanOrEqual(300);
    expect(series?.max).toBe(180);
    const peak = series?.points.find((point) => point.max === 180);
    expect(peak?.min).toBe(40);
    expect(peak?.mean).toBeLessThan(60);
  });

  test("skips points without the measurement", () => {
    const series = summarize(
      trackOf(4, (i) => (i % 2 ? { alt: 100 } : {})),
      "alt",
      300,
    );
    expect(series?.points.map((point) => point.tst)).toEqual([10, 30]);
    expect(series?.mean).toBe(100);
  });

  test("returns null when nothing was recorded", () => {
    expect(
      summarize(
        trackOf(5, () => ({ vel: 1 })),
        "alt",
        300,
      ),
    ).toBe(null);
    expect(summarize(new Track(), "vel", 300)).toBe(null);
  });
});

test("nearestIndex finds the closest point and stays in range", () => {
  const track = trackOf(3, () => ({}));
  expect([-50, 4, 6, 14, 999].map((tst) => nearestIndex(track, tst))).toEqual([
    0, 0, 1, 1, 2,
  ]);
});

describe("selectedRange", () => {
  const track = trackOf(10, () => ({}));

  test("accepts a selection dragged in either direction", () => {
    const expected = [new Date(15_000), new Date(43_000)];
    expect(selectedRange(track, 15.4, 42.2)).toEqual(expected);
    expect(selectedRange(track, 42.2, 15.4)).toEqual(expected);
  });

  test("rejects a selection without two points", () => {
    expect(selectedRange(track, 11, 19)).toBe(null);
    expect(selectedRange(track, 11, 29)).toBe(null);
    expect(selectedRange(track, 85, 200)).toBe(null);
  });
});
