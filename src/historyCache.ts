/**
 * Keeps location history that has already been fetched in the browser.
 *
 * History is stored per device and UTC day in IndexedDB, so that overlapping
 * date ranges share what they have in common and only the days in between are
 * requested. Recent days are never stored, as a phone that was offline can
 * still add to them, and stored days expire so that later changes on the
 * recorder are picked up eventually.
 *
 * The cache is an optimization only: whenever it does not work, history is
 * fetched as if it did not exist.
 */

import config from "@/config";
import { DATE_TIME_FORMAT } from "@/constants";
import { log, LOG_WARNING } from "@/logging";
import { getApiUrl } from "@/util";
import moment from "moment";

const DB_NAME = "owntracks-history";
// Raised whenever `trim` keeps more fields, so that days stored without them are
// fetched again.
const DB_VERSION = 3;
const STORE = "days";
const DAY = 24 * 60 * 60;

/** The history of one device on one UTC day. */
interface CachedDay {
  /** Recorder the history came from. */
  api: string;
  user: User;
  device: Device;
  /** Days since the epoch. */
  day: number;
  /** When it was fetched, in seconds since the epoch. */
  fetchedAt: number;
  locations: OTLocation[];
}

/** Fetches one device's history for a period in UTC. */
export type HistoryFetcher = (
  start: string,
  end: string
) => Promise<OTLocation[]>;

const now = () => Date.now() / 1000;
const parse = (utc: string) =>
  moment.utc(utc, DATE_TIME_FORMAT, true).valueOf() / 1000;
const format = (seconds: number) =>
  moment.utc(seconds * 1000).format(DATE_TIME_FORMAT);

/** Settle a request as a promise. */
function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Wait until a transaction has been written. */
function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

/**
 * Open the database and drop the days that have expired.
 *
 * @returns The database, or null if the cache is turned off
 */
async function open(): Promise<IDBDatabase | null> {
  if (!config.api.cache.enabled) {
    // Leave nothing behind from when it was on.
    indexedDB.deleteDatabase(DB_NAME);
    return null;
  }
  const request = indexedDB.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (db.objectStoreNames.contains(STORE)) db.deleteObjectStore(STORE);
    db.createObjectStore(STORE, {
      keyPath: ["api", "user", "device", "day"],
    }).createIndex("fetchedAt", "fetchedAt");
  };
  const db = await done(request);
  // Do not hold up another tab that removes the database.
  db.onversionchange = () => db.close();

  const expired = IDBKeyRange.upperBound(now() - config.api.cache.maxAge * DAY);
  const cursors = db
    .transaction(STORE, "readwrite")
    .objectStore(STORE)
    .index("fetchedAt")
    .openCursor(expired);
  cursors.onsuccess = () => {
    cursors.result?.delete();
    cursors.result?.continue();
  };
  return db;
}

let database: Promise<IDBDatabase | null> | null = null;

/**
 * Get the database, opening it on first use.
 *
 * @returns The database, or null if there is no usable cache
 */
function getDatabase(): Promise<IDBDatabase | null> {
  database ??= open().catch((error) => {
    // Some browsers have no IndexedDB in private windows.
    log("CACHE", `Not available: ${error}`, LOG_WARNING);
    return null;
  });
  return database;
}

/** Keep only the fields the app reads from history; see `Track`. */
function trim(location: OTLocation): OTLocation {
  const { _type, tst, lat, lon, acc, alt, vel, motionactivities } = location;
  const { cc, locality, poi, image, imagename } = location;
  return {
    ...{ _type, tst, lat, lon, acc, alt, vel, motionactivities },
    ...(cc && { cc, locality }),
    ...(poi && { poi, image, imagename }),
  };
}

/**
 * Get one device's history, fetching only the days that are not stored yet.
 *
 * Days old enough to be stored are fetched whole even if the period starts or
 * ends within them, so that the next period can use them.
 *
 * @param user Username
 * @param device Device name
 * @param start Start date and time in UTC
 * @param end End date and time in UTC
 * @param fetchHistory Fetches a period from the recorder, sorted by time
 * @returns Locations within the period, oldest first
 */
export async function getCachedHistory(
  user: User,
  device: Device,
  start: string,
  end: string,
  fetchHistory: HistoryFetcher
): Promise<OTLocation[]> {
  const from = parse(start);
  const to = parse(end);
  const firstDay = Math.floor(from / DAY);
  const lastDay = Math.floor(to / DAY);
  // The first day that is too recent to be stored.
  const recentDay = Math.floor(now() / DAY - config.api.cache.minAge);

  const db = await getDatabase();
  if (!db || !(from <= to) || firstDay >= recentDay) {
    return fetchHistory(start, end);
  }

  const api = getApiUrl("/").href;
  const days = new Map<number, OTLocation[]>();
  try {
    const stored: CachedDay[] = await done(
      db
        .transaction(STORE)
        .objectStore(STORE)
        .getAll(
          IDBKeyRange.bound(
            [api, user, device, firstDay],
            [api, user, device, lastDay]
          )
        )
    );
    const oldest = now() - config.api.cache.maxAge * DAY;
    stored.forEach(({ day, fetchedAt, locations }) => {
      if (fetchedAt > oldest && day < recentDay) days.set(day, locations);
    });
  } catch (error) {
    log("CACHE", `Could not read: ${error}`, LOG_WARNING);
  }

  // Runs of consecutive missing days, each fetched with a single request.
  const runs: { first: number; last: number }[] = [];
  for (let day = firstDay; day <= lastDay; day++) {
    if (days.has(day)) continue;
    const run = runs[runs.length - 1];
    if (run?.last === day - 1) run.last = day;
    else runs.push({ first: day, last: day });
  }
  log(
    "CACHE",
    `${user}/${device}: ${days.size} days stored, ${runs.length} requests`
  );

  await Promise.all(
    runs.map(async ({ first, last }) => {
      const locations = await fetchHistory(
        format(first < recentDay ? first * DAY : Math.max(first * DAY, from)),
        format(
          last < recentDay
            ? (last + 1) * DAY - 1
            : Math.min((last + 1) * DAY - 1, to)
        )
      );
      for (let day = first; day <= last; day++) days.set(day, []);
      locations.forEach((location) => {
        const day = Math.floor(location.tst / DAY);
        if (day >= first && day <= last) days.get(day)?.push(trim(location));
      });
      // Not waited for. Later reads are queued behind it by the browser.
      store(
        db,
        Array.from({ length: last - first + 1 }, (_, i) => first + i)
          .filter((day) => day < recentDay)
          .map((day) => ({
            api,
            user,
            device,
            day,
            fetchedAt: now(),
            locations: days.get(day) ?? [],
          }))
      );
    })
  );

  const result: OTLocation[] = [];
  for (let day = firstDay; day <= lastDay; day++) {
    days.get(day)?.forEach((location) => {
      if (location.tst >= from && location.tst <= to) result.push(location);
    });
  }
  return result;
}

/**
 * Store fetched days. A failure, such as a full disk, only costs a request.
 *
 * @param db Database
 * @param entries Days to store
 */
async function store(db: IDBDatabase, entries: CachedDay[]): Promise<void> {
  if (entries.length === 0) return;
  try {
    const transaction = db.transaction(STORE, "readwrite");
    entries.forEach((entry) => transaction.objectStore(STORE).put(entry));
    await committed(transaction);
  } catch (error) {
    log("CACHE", `Could not store: ${error}`, LOG_WARNING);
  }
}

/** Remove everything stored, so that it is fetched again. */
export async function clearHistoryCache(): Promise<void> {
  const db = await getDatabase();
  if (!db) return;
  const transaction = db.transaction(STORE, "readwrite");
  transaction.objectStore(STORE).clear();
  await committed(transaction);
}
