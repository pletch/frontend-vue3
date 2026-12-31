import { describe, expect, test } from "vitest";

import { findNearestLocation } from "@/nearest";
import { tracksFromHistory } from "@/track";

// Ten pixels per degree keeps the distances easy to read.
/** @param {import("@/geo").Coordinate} coordinate */
const project = ([lng, lat]) => ({ x: lng * 10, y: lat * 10 });

/**
 * @param {any} history
 * @param {Partial<import("@/nearest").NearestOptions>} [options]
 */
const find = (history, options = {}) =>
  findNearestLocation(tracksFromHistory(history), {
    click: [0, 0],
    tolerance: 5,
    project,
    isFiltered: () => false,
    isHidden: () => false,
    ...options,
  });

/**
 * @param {number} tst
 * @param {number} lon
 * @param {number} lat
 * @param {object} [extra]
 */
const at = (tst, lon, lat, extra = {}) => ({ tst, lon, lat, ...extra });

describe("findNearestLocation", () => {
  test("picks the closest location across users and devices", () => {
    const match = find({
      alice: { phone: [at(1, 0.4, 0)], watch: [at(2, 0.3, 0)] },
      bob: { phone: [at(3, 5, 5), at(4, 0.1, 0)] },
    });
    expect(match?.track.user).toBe("bob");
    expect(match?.track.device).toBe("phone");
    expect(match?.index).toBe(1);
  });

  test("null when nothing is within the tolerance", () => {
    expect(find({ alice: { phone: [at(1, 0.6, 0)] } })).toBeNull();
    expect(find({})).toBeNull();
  });

  test("the newest of several identical positions wins", () => {
    const match = find({
      alice: { phone: [at(1, 0, 0), at(9, 0, 0)], watch: [at(5, 0, 0)] },
    });
    expect(match?.track.device).toBe("phone");
    expect(match?.index).toBe(1);
  });

  test("skips locations the filters leave out", () => {
    const history = {
      alice: { phone: [at(1, 0.2, 0), at(2, 0, 0, { acc: 100 })] },
    };
    expect(
      find(history, { isFiltered: (track, i) => track.acc[i] > 50 })?.index
    ).toBe(0);
    expect(find(history)?.index).toBe(1);
  });

  test("skips hidden users", () => {
    const history = { alice: { phone: [at(1, 0, 0)] } };
    expect(find(history, { isHidden: (u) => u === "alice" })).toBeNull();
  });

  test("matches across the antimeridian, in the turn clicked", () => {
    const match = find(
      { alice: { phone: [at(1, -179.9, 0)] } },
      { click: [180.1, 0] }
    );
    expect(match?.index).toBe(0);
    expect(match?.coordinate[0]).toBeCloseTo(180.1);
  });
});
