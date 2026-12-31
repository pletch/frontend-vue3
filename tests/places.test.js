import { describe, expect, test } from "vitest";

import { countryName, findPlaces } from "@/places";
import { Track } from "@/track";

/**
 * Find the places of a track.
 *
 * @param {[number, string?, string?][]} stops Minute, country code and city
 * @param {number[]} [used] Indices to take into account, by default all
 */
const find = (stops, used = stops.map((_, i) => i)) => {
  const track = Track.from(
    "alice",
    "phone",
    stops.map(([minute, cc, locality]) => ({
      _type: "location",
      tst: minute * 60,
      lat: 1,
      lon: 2,
      cc,
      locality,
    }))
  );
  return findPlaces([{ track, used }]);
};

describe("findPlaces", () => {
  test("tells cities stayed in from those passed through", () => {
    expect(
      find([
        [0, "FR", "Nantes"],
        [60, "FR", "Nantes"],
        [70, "FR", "Angers"],
        [75, "FR", "Angers"],
        [80, "FR", "Tours"],
      ])
    ).toEqual([
      { code: "FR", cities: ["Nantes"], passed: ["Angers", "Tours"] },
    ]);
  });

  test("does not add up separate short visits", () => {
    const [{ cities }] = find([
      [0, "FR", "Angers"],
      [10, "FR", "Angers"],
      [20, "FR", "Tours"],
      [30, "FR", "Angers"],
      [40, "FR", "Angers"],
    ]);
    expect(cities).toEqual([]);
  });

  test("a location without an address does not end a stay", () => {
    const [{ cities }] = find([[0, "FR", "Tours"], [10], [20, "FR", "Tours"]]);
    expect(cities).toEqual(["Tours"]);
  });

  test("keeps cities of the same name in different countries apart", () => {
    expect(
      find([
        [0, "GB", "Boston"],
        [20, "GB", "Boston"],
        [900, "US", "Boston"],
        [920, "US", "Boston"],
      ]).map(({ code, cities }) => [code, cities])
    ).toEqual([
      ["GB", ["Boston"]],
      ["US", ["Boston"]],
    ]);
  });

  test("counts countries without a known city, in any case", () => {
    expect(
      find([
        [0, "de"],
        [1, "DE"],
      ])
    ).toEqual([{ code: "DE", cities: [], passed: [] }]);
    expect(find([[0], [1]])).toEqual([]);
  });

  test("ignores locations that are filtered out", () => {
    const stops = /** @type {[number, string, string][]} */ ([
      [0, "FR", "Tours"],
      [10, "BR", "Recife"],
      [20, "FR", "Tours"],
    ]);
    expect(find(stops, [0, 2])).toEqual([
      { code: "FR", cities: ["Tours"], passed: [] },
    ]);
  });
});

test("countryName falls back to the code", () => {
  expect(countryName("FR", "de-DE")).toBe("Frankreich");
  expect(countryName("not a code", "en-US")).toBe("not a code");
});
