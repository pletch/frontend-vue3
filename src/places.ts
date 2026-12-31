/**
 * Counting the cities and countries a track has been to.
 *
 * They come from the recorder, which looks up the address of each location if
 * reverse geocoding is set up. Nothing is looked up here.
 */

import type { Track } from "@/track";

/** Seconds to stay in a city for it to count as visited. */
const MIN_STAY = 15 * 60;

/** A country and the cities seen in it, by name. */
export interface VisitedCountry {
  /** Two-letter country code. */
  code: string;
  /** Cities stayed in for a while. */
  cities: string[];
  /** Cities only passed through. */
  passed: string[];
}

/** A track and the indices of its locations to take into account. */
export interface PlacesInput {
  track: Track;
  used: number[];
}

/**
 * Find the countries and cities that tracks have been to.
 *
 * The time in a city runs from the first to the last of consecutive locations
 * there, so it holds even if nothing was recorded while staying put.
 *
 * @param inputs Tracks to go through
 * @returns Countries ordered by code, with their cities ordered by name
 */
export function findPlaces(inputs: PlacesInput[]): VisitedCountry[] {
  // Longest stay in seconds per city, per country.
  const countries = new Map<string, Map<string, number>>();

  inputs.forEach(({ track, used }) => {
    let current = 0;
    let since = 0;
    for (const index of used) {
      const id = track.place[index];
      // Locations without an address do not interrupt a stay.
      if (id === 0) continue;
      const tst = track.tst[index];
      if (id !== current) {
        current = id;
        since = tst;
      }
      const { code, city } = track.placeAt(index);
      let cities = countries.get(code);
      if (!cities) {
        cities = new Map();
        countries.set(code, cities);
      }
      if (city) {
        cities.set(city, Math.max(cities.get(city) ?? 0, tst - since));
      }
    }
  });

  return [...countries]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, cities]) => {
      const names = [...cities.keys()].sort((a, b) => a.localeCompare(b));
      const stayed = (city: string) => (cities.get(city) ?? 0) >= MIN_STAY;
      return {
        code,
        cities: names.filter(stayed),
        passed: names.filter((city) => !stayed(city)),
      };
    });
}

/**
 * Get the name of a country.
 *
 * @param code Two-letter country code
 * @param locale Language to name it in
 * @returns Name, or the code if it is not known
 */
export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames(locale, { type: "region" }).of(code) ?? code;
  } catch {
    // Not a valid code.
    return code;
  }
}
