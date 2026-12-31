/**
 * Finding out when somebody was last at a place.
 *
 * The recorder does the searching, one device at a time and only for a short
 * while per request, so this keeps asking and puts the answers in order.
 */

/** A stay at the place, or a moment there when passing by. */
export interface Visit {
  /** First and last time a location was recorded there, in epoch seconds. */
  from: number;
  to: number;
  /** Whether nothing has been recorded elsewhere since. */
  ongoing: boolean;
}

/** A visit and who made it. */
export interface DeviceVisit extends Visit {
  user: User;
  device: Device;
}

/** What the recorder answers to one request. */
export interface VisitsPage {
  /** Most recent first. */
  visits: Visit[];
  /** Where to continue, absent when everything has been searched. */
  next?: string;
  /** With `next`: visits still to come ended then or before. */
  until?: number;
}

/** Ask the recorder for the visits of a device, from a cursor on. */
export type FetchVisits = (
  user: User,
  device: Device,
  cursor?: string
) => Promise<VisitsPage>;

interface Source {
  user: User;
  device: Device;
  found: Visit[];
  next?: string;
  /** No visit that is yet to be fetched ended after this. */
  until: number;
  complete: boolean;
}

/** When the next visit of a device ended, at the latest. */
const latest = ({ found, until }: Source): number => found[0]?.to ?? until;

/**
 * Go through the visits of several devices, most recent first.
 *
 * @param devices Devices to search
 * @param fetchVisits Asks the recorder
 * @param [onProgress] Called with the time down to which there is nothing left
 *   to find, in epoch seconds
 * @yields Visits
 */
export async function* searchVisits(
  devices: { user: User; device: Device }[],
  fetchVisits: FetchVisits,
  onProgress?: (until: number) => void
): AsyncGenerator<DeviceVisit, void, undefined> {
  let sources: Source[] = devices.map(({ user, device }) => ({
    user,
    device,
    found: [],
    until: Infinity,
    complete: false,
  }));

  for (;;) {
    sources = sources.filter((s) => s.found.length > 0 || !s.complete);
    if (sources.length === 0) return;

    // Only the device that can have the most recent visit needs a request.
    const source = sources.reduce((a, b) => (latest(b) > latest(a) ? b : a));
    const visit = source.found.shift();
    if (visit) {
      yield { ...visit, user: source.user, device: source.device };
      continue;
    }

    const page = await fetchVisits(source.user, source.device, source.next);
    source.found = page.visits;
    source.next = page.next;
    source.until = page.until ?? -Infinity;
    source.complete = !page.next;

    const until = Math.max(...sources.map(latest));
    if (Number.isFinite(until)) onProgress?.(until);
  }
}
