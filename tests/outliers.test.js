import { beforeEach, describe, expect, test } from "vitest";
import { createPinia, setActivePinia } from "pinia";

import { OutlierDetector } from "@/outliers";
import { useLocationStore } from "@/store/location";
import { Track } from "@/track";

/**
 * Build locations from kilometers along a meridian, a minute apart.
 *
 * @param {number[]} kilometers Position of each location
 * @param {number} [interval] Seconds between locations
 * @returns {OTLocation[]} Locations
 */
const along = (kilometers, interval = 60) =>
  kilometers.map((km, i) => ({
    _type: "location",
    username: "alice",
    device: "phone",
    tst: 1000 + i * interval,
    lat: km / 111.195,
    lon: 5,
    acc: 10,
  }));

/**
 * Find the outliers among positions.
 *
 * @param {number[]} kilometers Position of each location
 * @param {number} [interval] Seconds between locations
 * @returns {number[]} Indices of the outliers
 */
function outliers(kilometers, interval) {
  const track = Track.from("alice", "phone", along(kilometers, interval));
  const detector = new OutlierDetector(track, 300);
  kilometers.forEach((_, i) => detector.add(i));
  return [...detector.outliers];
}

describe("OutlierDetector", () => {
  test("finds a jump that returns", () => {
    expect(outliers([0, 1, 50, 2, 3])).toEqual([2]);
  });

  test("finds several wrong locations in a row", () => {
    expect(outliers([0, 1, 50, 50.1, 50, 2, 3])).toEqual([2, 3, 4]);
    expect(outliers([0, 1, 50, -80, 2, 3])).toEqual([2, 3]);
  });

  test("finds a jump whose way back was slow enough", () => {
    const track = new Track("alice", "phone");
    // 5 km in 10 seconds, but back only after 10 minutes.
    [
      [0, 0],
      [60, 0.2],
      [70, 5],
      [670, 0.3],
    ].forEach(([tst, km]) => track.push({ ...along([km])[0], tst }));
    const detector = new OutlierDetector(track, 300);
    [0, 1, 2, 3].forEach((i) => detector.add(i));
    expect([...detector.outliers]).toEqual([2]);
  });

  test("keeps travel below the limit", () => {
    expect(outliers([0, 4, 8, 12, 8, 4, 0])).toEqual([]);
  });

  test("keeps a jump that does not return", () => {
    expect(outliers([0, 1, 50, 51, 52, 53])).toEqual([]);
  });

  test("takes a jump for real after a while", () => {
    const away = Array(10).fill(50);
    expect(outliers([0, ...away, 0.1, 0.2])).toEqual([]);
  });

  test("ignores small differences between rapid fixes", () => {
    // 90 meters within a second is 324 km/h.
    expect(outliers([0, 0.09, 0, 0.09, 0], 1)).toEqual([]);
  });

  test("handles several locations with the same time", () => {
    expect(outliers([0, 50, 0.01], 0)).toEqual([1]);
  });
});

describe("the outlier filter", () => {
  /** @type {ReturnType<typeof useLocationStore>} */
  let store;
  const locations = along([0, 1, 50, 2, 3, 60, 61, 4, 5]);

  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    store = useLocationStore();
  });

  /** @param {OTLocation[]} data */
  const load = (data) => store.setLocationHistory({ alice: { phone: data } });

  test("is off unless chosen or configured", () => {
    load(locations);
    expect(store.maxSpeed).toBe(null);
    expect(store.mapGeoData.count).toBe(9);
  });

  test("leaves outliers out of the map and the totals", () => {
    load(locations);
    store.setMaxSpeed(300);
    expect(store.mapGeoData.count).toBe(6);
    expect(store.mapGeoData.bounds?.maxLat).toBeCloseTo(5 / 111.195);
    expect(store.distanceTravelled).toBeCloseTo(5000, -1);

    store.setMaxSpeed(null);
    expect(store.mapGeoData.count).toBe(9);
  });

  test("gives the same result live, in slices and all at once", () => {
    store.setMaxSpeed(300);
    load(locations);
    const { segments, pointsByUser, bounds } = store.mapGeoData;

    load([]);
    locations.forEach((l) => store.appendLocationToHistory(l));
    expect(store.mapGeoData).toMatchObject({ segments, pointsByUser, bounds });

    // Every way of cutting the history in two, including through a jump.
    for (let cut = 1; cut < locations.length; cut++) {
      load([]);
      store.appendHistorySlice({ alice: { phone: locations.slice(0, cut) } });
      store.appendHistorySlice({ alice: { phone: locations.slice(cut) } });
      expect(store.mapGeoData).toMatchObject({
        segments,
        pointsByUser,
        bounds,
      });
    }
  });

  test("shows a live jump until the return proves it wrong", () => {
    store.setMaxSpeed(300);
    load(locations.slice(0, 2));
    store.appendLocationToHistory(locations[2]);
    expect(store.mapGeoData.count).toBe(3);
    store.appendLocationToHistory(locations[3]);
    expect(store.mapGeoData.count).toBe(3);
    expect(store.isFiltered(store.locationHistory.alice.phone, 2)).toBe(true);
  });

  test("does not judge by locations the accuracy filter drops", () => {
    const [a, b, c, d] = along([0, 50, 50, 1]);
    load([a, { ...b, acc: 5000 }, { ...c, acc: 5000 }, d]);
    store.setMinAccuracy(100);
    store.setMaxSpeed(300);
    expect(store.mapGeoData.count).toBe(2);
    expect(store.isFiltered(store.locationHistory.alice.phone, 3)).toBe(false);
  });
});
