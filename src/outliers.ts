/**
 * Recognizing locations a device cannot have been at.
 *
 * A wrong fix, typically from a Wi-Fi network that has moved, looks like a
 * jump at an impossible speed followed by a return. The speed alone does not
 * say which side of a jump is wrong, so locations only count as outliers once
 * the track has come back to where it was before them.
 */

import type { Track } from "@/track";
import { distanceBetweenCoordinates } from "@/util";

// Fixes a second apart can differ by this much without being wrong, which
// would otherwise read as a high speed.
const MIN_DISTANCE = 100;

// How many locations to wait for a return. After that the jump is taken to be
// real, so that a gap in the track cannot hide everything that follows.
const MAX_AWAY = 10;

/** Finds the outliers of one track, whose locations are added in order. */
export class OutlierDetector {
  /** Indices of the outliers found so far. */
  readonly outliers = new Set<number>();

  /** The last location that is not in doubt. */
  private trusted: number | null = null;
  /** Locations since a jump away from it. */
  private away: number[] = [];

  /**
   * @param track Track to examine
   * @param maxSpeed Highest speed to believe, in km/h
   */
  constructor(
    private readonly track: Track,
    private readonly maxSpeed: number
  ) {}

  /**
   * Take the next location into account.
   *
   * @param index Index of the location, after all those added before
   * @returns Index of the earliest outlier this reveals, or null
   */
  add(index: number): number | null {
    if (this.trusted === null) {
      this.trusted = index;
      return null;
    }
    const last = this.away[this.away.length - 1];
    const fromTrusted = this.distance(this.trusted, index);
    const plausible = this.isPlausible(this.trusted, index, fromTrusted);

    if (last === undefined) {
      if (plausible) this.trusted = index;
      else this.away.push(index);
      return null;
    }

    const fromLast = this.distance(last, index);
    const returned =
      plausible &&
      (fromTrusted < fromLast || !this.isPlausible(last, index, fromLast));
    const revealed = returned ? this.away[0] : null;
    if (returned) {
      this.away.forEach((outlier) => this.outliers.add(outlier));
    } else {
      this.away.push(index);
    }
    if (returned || this.away.length >= MAX_AWAY) {
      this.trusted = index;
      this.away = [];
    }
    return revealed;
  }

  private distance(a: number, b: number): number {
    const { lat, lon } = this.track;
    return distanceBetweenCoordinates(
      { lat: lat[a], lng: lon[a] },
      { lat: lat[b], lng: lon[b] }
    );
  }

  private isPlausible(a: number, b: number, distance: number): boolean {
    const seconds = Math.max(this.track.tst[b] - this.track.tst[a], 1);
    return (
      distance <= MIN_DISTANCE || (distance / seconds) * 3.6 <= this.maxSpeed
    );
  }
}
