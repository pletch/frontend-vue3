import moment from "moment";

/** A start and end instant. Calendar boundaries are taken in local time. */
export type DateRange = [Date, Date];

/**
 * Count the calendar months a range covers exactly.
 *
 * Seconds are ignored at the end, since the picker works in minutes.
 *
 * @param range Range to measure
 * @returns Number of months, or 0 if the range is not made of whole months
 */
export const wholeMonths = ([start, end]: DateRange): number => {
  const first = moment(start);
  const last = moment(end);
  if (
    last.isBefore(first) ||
    !first.isSame(first.clone().startOf("month"), "second") ||
    !last.isSame(last.clone().endOf("month"), "minute")
  ) {
    return 0;
  }
  return (last.year() - first.year()) * 12 + last.month() - first.month() + 1;
};

/**
 * Step a range by its own length.
 *
 * Ranges made of whole calendar months step by that many months, so they stay
 * aligned although months differ in length. Anything else steps by its exact
 * duration.
 *
 * @param range Range to step
 * @param direction -1 for backwards, 1 for forwards
 * @returns The adjacent range
 */
export const shiftRange = (range: DateRange, direction: number): DateRange => {
  const [start, end] = range;
  const months = wholeMonths(range) * direction;
  if (months !== 0) {
    return [
      moment(start).add(months, "months").startOf("month").toDate(),
      moment(end)
        .startOf("month")
        .add(months, "months")
        .endOf("month")
        .startOf("second")
        .toDate(),
    ];
  }
  const shiftMs = (end.getTime() - start.getTime()) * direction;
  return [
    new Date(start.getTime() + shiftMs),
    new Date(end.getTime() + shiftMs),
  ];
};

/**
 * Extend a range to cover its first and last day completely.
 *
 * @param range Range to extend
 * @returns Range from the start of the first day to the end of the last
 */
export const wholeDays = ([start, end]: DateRange): DateRange => [
  moment(start).startOf("day").toDate(),
  moment(end).endOf("day").startOf("second").toDate(),
];

/**
 * Move the end of a range to the present.
 *
 * A start later today would leave the range inverted, so it falls back to the
 * start of the day.
 *
 * @param range Range to change
 * @param now The present
 * @returns Range ending now
 */
export const endingNow = (
  [start]: DateRange,
  now: Date = new Date()
): DateRange => [
  start < now ? start : moment(now).startOf("day").toDate(),
  now,
];
