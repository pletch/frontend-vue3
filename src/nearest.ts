/**
 * Finding the recorded location behind a click on the points layer.
 *
 * The layer draws one MultiPoint per user, so a click reports which user was
 * hit but not which location. That is resolved here against the history.
 */

import { unwrapLongitude } from "@/geo";
import type { Coordinate } from "@/geo";
import type { Track, TrackHistory } from "@/track";

/** A position on screen, in pixels. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** The location behind a click. */
export interface NearestMatch {
  track: Track;
  index: number;
  /** Where it is drawn, in the same turn of the world as the click. */
  coordinate: Coordinate;
}

/** What to search for, and which locations to consider. */
export interface NearestOptions {
  /** Longitude and latitude clicked. */
  click: Coordinate;
  /** Furthest a match may be from the click, in pixels. */
  tolerance: number;
  /** Converts a coordinate to its position on screen. */
  project: (coordinate: Coordinate) => ScreenPoint;
  /** Accuracy filter in effect, or null when off. */
  minAccuracy: number | null;
  /** Whether a user's points are left off the map. */
  isHidden: (user: User) => boolean;
}

/**
 * Find the recorded location closest to a click.
 *
 * Searches the full history rather than the sampled points that are drawn, so
 * at low zoom the match can be a location that sampling merged into its
 * neighbor. Among equally close locations the newest wins.
 *
 * @param history Loaded history
 * @param options What to search for
 * @returns Closest location, or null when none is within the tolerance
 */
export function findNearestLocation(
  history: TrackHistory,
  { click, tolerance, project, minAccuracy, isHidden }: NearestOptions
): NearestMatch | null {
  const origin = project(click);
  let best: NearestMatch | null = null;
  let bestDistance = tolerance;
  let bestTst = -Infinity;

  for (const user of Object.keys(history)) {
    if (isHidden(user)) continue;
    for (const track of Object.values(history[user])) {
      for (let i = 0; i < track.length; i++) {
        // An unreported accuracy is NaN, which never compares greater, so
        // those locations are kept just as they are on the map.
        if (minAccuracy !== null && track.acc[i] > minAccuracy) continue;
        // Tracks crossing the antimeridian are drawn past 180 degrees, and
        // the map repeats, so compare in the turn that was clicked.
        const coordinate: Coordinate = [
          unwrapLongitude(track.lon[i], click[0]),
          track.lat[i],
        ];
        const point = project(coordinate);
        const distance = Math.hypot(point.x - origin.x, point.y - origin.y);
        if (
          distance < bestDistance ||
          (distance === bestDistance && track.tst[i] >= bestTst)
        ) {
          best = { track, index: i, coordinate };
          bestDistance = distance;
          bestTst = track.tst[i];
        }
      }
    }
  }

  return best;
}
