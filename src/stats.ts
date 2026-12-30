import type { DateRange } from "@/dateRange";
import type { Track } from "@/track";

/** One plotted value: the average of a group of points, and its extremes. */
export interface StatsPoint {
  tst: number;
  mean: number;
  min: number;
  max: number;
}

/** One measurement of a track, reduced for plotting. */
export interface StatsSeries {
  points: StatsPoint[];
  /** Extremes and average of the recorded values, not of the reduced ones. */
  min: number;
  max: number;
  mean: number;
}

/**
 * Reduce one column of a track to a bounded number of points.
 *
 * Long histories are grouped into equal spans of time. Each group keeps its
 * extremes next to its average, so a short peak stays visible however many
 * points it is averaged with. Short histories are returned point by point.
 *
 * @param track Track to read
 * @param column Measurement to reduce
 * @param maxPoints Most points to return
 * @returns The reduced series, or null if the measurement was never recorded
 */
export const summarize = (
  track: Track,
  column: "alt" | "vel",
  maxPoints: number,
): StatsSeries | null => {
  const { length, tst } = track;
  const values = track[column];
  if (length === 0) return null;

  const start = tst[0];
  const span = tst[length - 1] - start || 1;
  const points: StatsPoint[] = [];
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;
  let group = -1;
  let groupCount = 0;

  for (let i = 0; i < length; i++) {
    const value = values[i];
    if (Number.isNaN(value)) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
    sum += value;
    count++;

    const next =
      length <= maxPoints
        ? i
        : Math.min(
            maxPoints - 1,
            Math.floor(((tst[i] - start) / span) * maxPoints),
          );
    if (next !== group) {
      group = next;
      groupCount = 1;
      points.push({ tst: tst[i], mean: value, min: value, max: value });
      continue;
    }
    groupCount++;
    const point = points[points.length - 1];
    point.tst += (tst[i] - point.tst) / groupCount;
    point.mean += (value - point.mean) / groupCount;
    point.min = Math.min(point.min, value);
    point.max = Math.max(point.max, value);
  }

  return count > 0 ? { points, min, max, mean: sum / count } : null;
};

/**
 * Find the recorded point closest to an instant.
 *
 * @param track Track to search, which must not be empty
 * @param tst Timestamp to look for
 * @returns Index of the nearest point
 */
export const nearestIndex = (track: Track, tst: number): number => {
  const after = Math.min(track.indexFor(tst), track.length - 1);
  if (after === 0) return 0;
  const before = after - 1;
  return tst - track.tst[before] <= track.tst[after] - tst ? before : after;
};

/**
 * Turn a selected span of a track into a date range.
 *
 * @param track Track the selection was made on
 * @param from One edge of the selection, as a timestamp
 * @param to The other edge, on either side of the first
 * @returns The range in whole seconds, or null if it holds fewer than the two
 *   points needed to draw anything
 */
export const selectedRange = (
  track: Track,
  from: number,
  to: number,
): DateRange | null => {
  const start = Math.floor(Math.min(from, to));
  const end = Math.ceil(Math.max(from, to));
  const first = track.indexFor(start);
  if (first + 1 >= track.length || track.tst[first + 1] > end) return null;
  return [new Date(start * 1000), new Date(end * 1000)];
};
