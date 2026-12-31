import { defineStore } from "pinia";
import { ref, shallowRef, triggerRef, computed, reactive } from "vue";
import { useLocalStorage } from "@vueuse/core";
import config from "@/config";
import * as api from "@/api";
import { log, LOG_ERROR } from "@/logging";
import {
  distanceBetweenCoordinates,
  isIsoDateTime,
  getLocationHistoryCount,
  buildUserColorMap,
  getUserColor,
} from "@/util";
import * as bench from "@/bench";
import { buildDateSlices, mergeHistorySlice } from "@/history";
import { clearHistoryCache } from "@/historyCache";
import { OutlierDetector } from "@/outliers";
import { Track, tracksFromHistory } from "@/track";
import type { RawLocationHistory, TrackHistory } from "@/track";
import type {
  Bounds,
  Coordinate,
  LatLng,
  MapGeoData,
  PoiMarker,
  Segment,
} from "@/geo";
import { unwrapLongitude } from "@/geo";
import type { FetchProgress } from "@/api";

/** Byte and slice progress of the history request currently in flight. */
interface LoadProgress {
  received: number;
  total: number;
  reliable: boolean;
  slice: number;
  slices: number;
}

/** Per-device cursor used to extend the derivation one point at a time. */
interface DerivedCursor {
  coordinates: Coordinate[];
  inSegments: boolean;
  lastLatLng: LatLng | null;
  /** Previous point's longitude, unwrapped; see `unwrapLongitude`. */
  lastLon: number | null;
}

/** The derivation as it is built up; `devices` is internal bookkeeping. */
interface DerivedState {
  segments: Segment[];
  pointsByUser: Map<User, Coordinate[]>;
  pois: PoiMarker[];
  bounds: Bounds;
  count: number;
  devices: Map<string, DerivedCursor>;
}

/** Name of a toggleable map layer. */
export type LayerName = keyof Layers;

/** The visible map layers, persisted to local storage. */
interface Layers {
  fog: boolean;
  heatmap: boolean;
  last: boolean;
  line: boolean;
  poi: boolean;
  points: boolean;
  hideStale: boolean;
}

function formatInitialDate(date: Date | string): string {
  return (date instanceof Date ? date.toISOString() : date).slice(0, 19);
}

/**
 * A filter threshold chosen by the user, kept in local storage.
 *
 * @param key Local storage key
 * @returns The threshold, "off", or null when nothing was chosen
 */
function useThresholdChoice(key: string) {
  return useLocalStorage<number | "off" | null>(key, null, {
    // Spelled out rather than inferred: with a null default the guessed
    // serializer is a pass-through, which reads a stored threshold back as
    // the string "50" instead of the number.
    serializer: {
      read: (raw: string) => {
        if (raw === "off") return "off";
        const parsed = Number(raw);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
      },
      write: (value) => String(value),
    },
  });
}

// Zoom level from which the accuracy filter applies as set, when it follows the
// zoom level: about where a walk of a few kilometers fills the screen.
const FULL_ACCURACY_ZOOM = 13;

export const useLocationStore = defineStore("location", () => {
  // State
  const isLoading = ref(false);
  // Set when talking to the recorder fails, so the UI can say so rather than
  // showing an empty map.
  const loadError = ref<string | null>(null);
  // Byte-level progress of the history request, aggregated across the
  // per-device requests that make it up.
  const loadProgress = ref<LoadProgress>({
    received: 0,
    total: 0,
    reliable: false,
    slice: 0,
    slices: 0,
  });
  const isInformationModalVisible = ref(false);
  // Shared so that interacting with the map can dismiss the mobile nav panel,
  // which would otherwise cover what the user just tapped.
  const isMobileNavOpen = ref(false);
  const frontendVersion = ref(import.meta.env.PACKAGE_VERSION);
  const recorderVersion = ref("");
  const recorderFeatures = ref<string[]>([]);
  // The place last asked about with "When was I last here?".
  const visitPlace = ref<{ lat: number; lng: number } | null>(null);
  const users = ref<User[]>([]);
  const devices = ref<Record<User, Device[]>>({});
  const lastLocations = shallowRef<OTLocation[]>([]);
  // Held in a shallowRef so that reading the history does not pay the cost of
  // wrapping every location object in a reactive Proxy. Nested changes are
  // signalled with `triggerRef` rather than by deep reactivity.
  const locationHistory = shallowRef<TrackHistory>({});
  // Bumped only when the history is replaced wholesale, so consumers can
  // distinguish "a new data set" from "one more point arrived".
  const historyReloadVersion = ref(0);
  // An empty selection means "all users". Device selection only applies when
  // exactly one user is selected, since devices are scoped to a user.
  const selectedUsers = ref<User[]>(
    config.selectedUser !== null ? [config.selectedUser] : []
  );
  const selectedDevice = ref<Device | null>(
    config.selectedUser !== null ? config.selectedDevice : null
  );

  // Retained so that everything keyed on a single selected user keeps working;
  // it is only meaningful when exactly one user is selected.
  const selectedUser = computed(() =>
    selectedUsers.value.length === 1 ? selectedUsers.value[0] : null
  );

  /**
   * Whether a user is currently shown.
   *
   * @param {User} user Username
   * @returns {Boolean} True if shown
   */
  function isUserSelected(user: User): boolean {
    return (
      selectedUsers.value.length === 0 || selectedUsers.value.includes(user)
    );
  }
  // `units` and `layers` follow the same rule as the accuracy filter: what is
  // persisted is the choice the user made, never the configured default.
  // Storing the effective value writes the configuration into the browser on
  // first load, after which every later change to it is silently ignored.

  // Nothing has ever written this from the interface - there is no units
  // control - so any value already in storage is a frozen configuration
  // default rather than a choice, and a new key is the honest way to stop
  // honouring it. `setUnits` is what makes a choice.
  const storedUnitsChoice = useLocalStorage<"metric" | "imperial" | null>(
    "owntracks-units-choice",
    null,
    { writeDefaults: false }
  );
  /** What the user picked, or null when they have picked nothing. */
  const unitsChoice = computed(() => storedUnitsChoice.value);
  const units = computed(() => storedUnitsChoice.value ?? config.units);
  // Nothing reads the old key any more; do not leave it behind.
  localStorage.removeItem("owntracks-units");

  /** Layer visibility as configured, before any choice the user has made. */
  function configuredLayers(): Layers {
    return { ...config.map.layers, hideStale: false };
  }

  /**
   * Reduce a stored layer snapshot to the choices it actually represents.
   *
   * Earlier versions persisted every layer, so an existing installation holds
   * a full snapshot taken from whatever the configuration said the first time
   * the app was opened. Dropping the entries that match the configuration
   * turns that back into a set of choices: a layer the user really did turn
   * off stays off, and one they never touched follows the configuration
   * again.
   *
   * A layer toggled off and back on collapses to "no choice", which renders
   * identically. Runs on every load and is idempotent.
   */
  function migrateStoredLayers(): void {
    const stored = layersChoice.value;
    if (!stored || typeof stored !== "object") return;

    const configured = configuredLayers();
    const chosen: Partial<Layers> = {};
    (Object.keys(stored) as (keyof Layers)[]).forEach((layer) => {
      if (
        layer in configured &&
        stored[layer] !== undefined &&
        stored[layer] !== configured[layer]
      ) {
        chosen[layer] = stored[layer];
      }
    });

    if (Object.keys(chosen).length !== Object.keys(stored).length) {
      layersChoice.value = chosen;
    }
  }

  // Only the layers the user has actually toggled. Everything else follows
  // the configuration, so a layer added to the schema later shows up for
  // existing installations instead of being missing from their snapshot.
  const layersChoice = useLocalStorage<Partial<Layers>>(
    "owntracks-layers",
    {},
    { writeDefaults: false }
  );
  migrateStoredLayers();
  const layers = computed<Layers>(() => ({
    ...configuredLayers(),
    ...layersChoice.value,
  }));
  const startDateTime = ref(formatInitialDate(config.startDateTime));
  const endDateTime = ref(formatInitialDate(config.endDateTime));
  const map = reactive({
    center: {
      lat: 0,
      lng: 0,
    },
    zoom: 19,
  });
  const distanceTravelled = ref(0);
  const elevationGain = ref(0);
  const elevationLoss = ref(0);
  const requestAbortController = ref<AbortController | null>(null);
  const fitViewToggle = ref(false);
  const realTimeUpdatesEnabled = ref(true);
  const playbackPoint = ref<OTLocation | null>(null);

  // Automatically tick the endDateTime forward if real-time updates are enabled
  setInterval(() => {
    if (realTimeUpdatesEnabled.value) {
      endDateTime.value = new Date().toISOString().slice(0, 19);
    }
  }, 10000); // tick every 10s

  // How far behind the displayed window a user's last fix may fall before the
  // "hide stale users" filter drops them.
  const STALE_THRESHOLD_MS = 2 * 24 * 60 * 60 * 1000;

  /**
   * The instant staleness is measured back from.
   *
   * The end of the displayed window, not the wall clock: when looking at a
   * range that ended last month, every fix in it is old relative to now, so
   * measuring against `now` would hide everyone. Clamped to the present so
   * that an end date set in the future does not loosen the filter instead.
   *
   * @returns {Number} Reference time in milliseconds
   */
  function staleCutoff(): number {
    const now = Date.now();
    const end = Date.parse(endDateTime.value);
    return Number.isNaN(end) ? now : Math.min(end, now);
  }

  // Getters
  const filteredLastLocations = computed(() => {
    const locations = lastLocations.value.filter((location) =>
      isUserSelected(location.username ?? "")
    );
    // If the stale filter is disabled, or users are explicitly selected,
    // show everything that is selected.
    if (!layers.value.hideStale || selectedUsers.value.length > 0) {
      return locations;
    }
    const cutoff = staleCutoff() - STALE_THRESHOLD_MS;
    return locations.filter((location) => {
      // A fix with no timestamp cannot be judged, so it is kept.
      if (!location.tst) return true;
      return location.tst * 1000 >= cutoff;
    });
  });

  // Usernames whose every last known fix was dropped by the stale filter, so
  // that views describing what is on the map (the legend) can leave them out
  // as well. Empty whenever the filter is not doing anything.
  const staleFilteredUsers = computed(() => {
    const excluded = new Set<User>();
    if (!layers.value.hideStale || selectedUsers.value.length > 0) {
      return excluded;
    }
    const shown = new Set(
      filteredLastLocations.value.map((location) => location.username)
    );
    lastLocations.value.forEach((location) => {
      // A user with several devices stays listed as long as one of them is
      // still fresh.
      if (location.username && !shown.has(location.username)) {
        excluded.add(location.username);
      }
    });
    return excluded;
  });

  // The accuracy filter is a live control rather than a fixed setting: the
  // useful threshold depends on what is being looked at, and a city walk and
  // a motorway drive do not want the same one.
  //
  // The stored value is the user's explicit choice, kept apart from the
  // effective threshold: `null` means they have not made one, and
  // `filters.minAccuracy` still applies. Persisting the effective value
  // instead would write the configured one into the browser on first load and
  // then quietly ignore every later change to the configuration - a real
  // problem for a setting people tune against their own data. "off" is a
  // choice, and a different thing from having chosen nothing.
  const minAccuracyChoice = useThresholdChoice("owntracks-min-accuracy");
  const maxSpeedChoice = useThresholdChoice("owntracks-max-speed");

  /** The threshold in effect: the user's choice, else the configured one. */
  const minAccuracy = computed<number | null>(() => {
    if (minAccuracyChoice.value === null) return config.filters.minAccuracy;
    return minAccuracyChoice.value === "off" ? null : minAccuracyChoice.value;
  });

  const accuracyByZoomChoice = useLocalStorage<boolean | null>(
    "owntracks-accuracy-by-zoom",
    null,
    {
      serializer: {
        read: (raw: string) =>
          raw === "true" ? true : raw === "false" ? false : null,
        write: (value) => String(value),
      },
    }
  );

  /** Whether the accuracy filter gets looser when zooming out. */
  const accuracyByZoom = computed(
    () => accuracyByZoomChoice.value ?? config.filters.accuracyByZoom
  );

  // Zoom level of the map, or null until it is known.
  const filterZoom = ref<number | null>(null);

  /**
   * The accuracy threshold for what is drawn.
   *
   * Zooming out by one level halves the size of an inaccuracy on screen, so
   * the threshold doubles.
   */
  const drawnMinAccuracy = computed<number | null>(() => {
    const strictest = minAccuracy.value;
    if (strictest === null || !accuracyByZoom.value) return strictest;
    const zoom = Math.floor(filterZoom.value ?? FULL_ACCURACY_ZOOM);
    return strictest * 2 ** Math.max(0, FULL_ACCURACY_ZOOM - zoom);
  });

  /** The highest speed believed, in km/h, found in the same way. */
  const maxSpeed = computed<number | null>(() => {
    if (maxSpeedChoice.value === null) return config.filters.maxSpeed || null;
    return maxSpeedChoice.value === "off" ? null : maxSpeedChoice.value;
  });

  /**
   * Re-derive everything that depends on the filters.
   *
   * The derivation is a single pass over the history, so this costs one
   * rebuild rather than a reload: no request is made and the history itself
   * is untouched.
   */
  function applyFilters(): void {
    rebuildDerived();
    if (config.showDistanceTravelled) {
      updateTravelStats(locationHistory.value);
    }
  }

  /**
   * Apply a new accuracy threshold.
   *
   * @param {Number | null} value Threshold in metres, or null for no filter
   */
  function setMinAccuracy(value: number | null): void {
    const next = value !== null && value > 0 ? value : null;
    if (next === minAccuracy.value) return;
    minAccuracyChoice.value = next === null ? "off" : next;
    applyFilters();
  }

  /**
   * Let the accuracy filter follow the zoom level, or stop it from doing so.
   *
   * The totals always use the threshold as set, so they are not affected.
   *
   * @param value Whether to follow the zoom level
   */
  function setAccuracyByZoom(value: boolean): void {
    const before = drawnMinAccuracy.value;
    accuracyByZoomChoice.value = value;
    if (drawnMinAccuracy.value !== before) rebuildDerived();
  }

  /**
   * Tell the filters the zoom level of the map.
   *
   * @param zoom Zoom level
   * @returns True if that changed which locations are drawn
   */
  function setFilterZoom(zoom: number): boolean {
    const before = drawnMinAccuracy.value;
    filterZoom.value = zoom;
    if (drawnMinAccuracy.value === before) return false;
    rebuildDerived();
    return true;
  }

  /**
   * Apply a new speed limit for recognizing outliers.
   *
   * @param value Speed in km/h, or null for no filter
   */
  function setMaxSpeed(value: number | null): void {
    const next = value !== null && value > 0 ? value : null;
    if (next === maxSpeed.value) return;
    maxSpeedChoice.value = next === null ? "off" : next;
    applyFilters();
  }

  // Outliers are found per track. Rebuilding the derivation starts over.
  let outlierDetectors = new WeakMap<Track, OutlierDetector>();

  /** Whether a location is less accurate than a threshold. */
  function isInaccurate(
    track: Track,
    index: number,
    threshold: number | null
  ): boolean {
    // NaN marks an unreported accuracy, and NaN comparisons are false, so an
    // unreported value is kept just as a missing field used to be.
    return threshold !== null && track.acc[index] > threshold;
  }

  /**
   * Whether the filters leave a location out of the map.
   *
   * @param track Track holding the location
   * @param index Index of the location within the track
   * @returns True if it is left out
   */
  function isFiltered(track: Track, index: number): boolean {
    return (
      isInaccurate(track, index, drawnMinAccuracy.value) ||
      Boolean(outlierDetectors.get(track)?.outliers.has(index))
    );
  }

  /**
   * Look for outliers among locations added to the end of a track.
   *
   * @param track Track that was extended
   * @param from Index of the first added location
   * @param to Index after the last one
   * @returns True if a location before `from` turned out to be an outlier, in
   *   which case what was derived from it has to be rebuilt
   */
  function findOutliers(track: Track, from: number, to: number): boolean {
    if (maxSpeed.value === null) return false;
    let detector = outlierDetectors.get(track);
    if (!detector) {
      detector = new OutlierDetector(track, maxSpeed.value);
      outlierDetectors.set(track, detector);
    }
    let outdated = false;
    for (let i = from; i < to; i++) {
      // Inaccurate locations say nothing about the ones around them.
      if (isInaccurate(track, i, drawnMinAccuracy.value)) continue;
      const earliest = detector.add(i);
      if (earliest !== null && earliest < from) outdated = true;
    }
    return outdated;
  }

  // Configuration that shapes the derivation. Read once: the user config is
  // merged at module evaluation time and does not change at runtime.
  const maxPointDistance =
    typeof config.map.maxPointDistance === "number" &&
    config.map.maxPointDistance > 0
      ? config.map.maxPointDistance
      : null;

  /**
   * Create an empty derivation state.
   *
   * `devices` holds the per-device cursor needed to extend the derivation one
   * point at a time; it is internal and never published.
   *
   * @returns {Object} Fresh derivation state
   */
  function createDerivedState(): DerivedState {
    return {
      segments: [],
      pointsByUser: new Map(),
      pois: [],
      bounds: {
        minLat: Infinity,
        minLng: Infinity,
        maxLat: -Infinity,
        maxLng: -Infinity,
      },
      count: 0,
      devices: new Map(),
    };
  }

  /**
   * An empty derivation, so `mapGeoData` is never null.
   *
   * @returns Empty derived data
   */
  function emptyMapGeoData(): MapGeoData {
    return {
      segments: [],
      pointsByUser: new Map(),
      pois: [],
      bounds: null,
      count: 0,
    };
  }

  let derived = createDerivedState();

  /**
   * Everything the map needs: line segments, per-user coordinate arrays, POIs
   * and bounds, with coordinates as `[lng, lat]` to match GeoJSON order.
   *
   * This is maintained incrementally rather than recomputed, so that a single
   * incoming location costs a constant amount of work instead of a full pass
   * over the history. A fresh wrapper object is published on every change so
   * that watchers comparing by identity still fire.
   */
  const mapGeoData = shallowRef<MapGeoData>(emptyMapGeoData());

  /** Publish the current derivation state to `mapGeoData`. */
  function publishDerived(): void {
    mapGeoData.value = {
      segments: derived.segments,
      pointsByUser: derived.pointsByUser,
      pois: derived.pois,
      bounds: derived.count > 0 ? { ...derived.bounds } : null,
      count: derived.count,
    };
  }

  /**
   * Extend the derivation with one point of a track, assumed to come after
   * everything already recorded for that device.
   *
   * @param {Track} track Track holding the point
   * @param {Number} index Index of the point within the track
   */
  function extendDerived(track: Track, index: number): void {
    if (isFiltered(track, index)) return;

    const lat = track.lat[index];
    const rawLon = track.lon[index];
    const { user, device } = track;
    const key = `${user}\u0000${device}`;
    let cursor = derived.devices.get(key);
    if (!cursor) {
      cursor = {
        coordinates: [],
        inSegments: false,
        lastLatLng: null,
        lastLon: null,
      };
      derived.devices.set(key, cursor);
    }

    // Kept continuous with the point before it, so a track crossing the
    // antimeridian is drawn across the seam rather than back around the
    // world. The offset carries across a broken segment on purpose: the whole
    // device track stays in one longitude frame.
    const lon = unwrapLongitude(rawLon, cursor.lastLon);

    // Break the line rather than drawing across a large jump.
    if (
      maxPointDistance !== null &&
      cursor.lastLatLng !== null &&
      distanceBetweenCoordinates(cursor.lastLatLng, { lat, lng: lon }) >
        maxPointDistance
    ) {
      cursor.coordinates = [];
      cursor.inSegments = false;
    }

    const coordinate: Coordinate = [lon, lat];
    cursor.coordinates.push(coordinate);
    // A segment only becomes a line once it has a second point.
    if (!cursor.inSegments && cursor.coordinates.length === 2) {
      derived.segments.push({ user, device, coordinates: cursor.coordinates });
      cursor.inSegments = true;
    }

    let userPoints = derived.pointsByUser.get(user);
    if (!userPoints) {
      userPoints = [];
      derived.pointsByUser.set(user, userPoints);
    }
    userPoints.push(coordinate);

    const { bounds } = derived;
    if (lat < bounds.minLat) bounds.minLat = lat;
    if (lat > bounds.maxLat) bounds.maxLat = lat;
    if (lon < bounds.minLng) bounds.minLng = lon;
    if (lon > bounds.maxLng) bounds.maxLng = lon;

    const poi = track.poi.get(index);
    if (poi) {
      derived.pois.push({ user, poi, coordinate, track, index });
    }

    cursor.lastLatLng = { lat, lng: lon };
    cursor.lastLon = lon;
    derived.count += 1;
  }

  /** Rebuild the derivation from scratch over the whole history. */
  function rebuildDerived(): void {
    bench.mark("store:rebuildDerived");
    derived = createDerivedState();
    outlierDetectors = new WeakMap();
    const history = locationHistory.value;

    Object.keys(history).forEach((user) => {
      Object.keys(history[user]).forEach((device) => {
        const track = history[user][device];
        findOutliers(track, 0, track.length);
        for (let i = 0; i < track.length; i++) {
          extendDerived(track, i);
        }
      });
    });

    bench.measure("store:rebuildDerived", derived.count);
    publishDerived();
  }

  // Publish the (empty) initial state so consumers never see `null`.
  publishDerived();

  /**
   * Distinct colour per known user, so the map, markers and legend agree.
   *
   * @returns {Function} Lookup returning the colour for a username
   */
  const userColor = computed(() => {
    const colors = buildUserColorMap(users.value);
    return (user: User): Color => colors.get(user) || getUserColor(user);
  });

  /**
   * The track for the current single-user, single-device selection.
   *
   * A fresh wrapper is returned on every recompute: the track itself is
   * mutated in place, so its identity never changes and consumers comparing by
   * identity would otherwise never see new points.
   *
   * @returns {{track: Track|null, length: Number}} Current track and its size
   */
  const selectedDeviceHistory = computed(() => {
    const user = selectedUser.value;
    const device = selectedDevice.value;
    const userHistory = user ? locationHistory.value[user] : null;
    const track = (userHistory && device && userHistory[device]) || null;
    return { track, length: track ? track.length : 0 };
  });

  /** Devices of the selected users, whether they have been anywhere or not. */
  const selectedDevices = computed(() =>
    Object.entries(devices.value).flatMap(([user, names]) =>
      isUserSelected(user)
        ? names
            .filter(
              (device) =>
                !selectedDevice.value || selectedDevice.value === device
            )
            .map((device) => ({ user, device }))
        : []
    )
  );

  /** Whether the recorder can search for visits to a place. */
  const canSearchVisits = computed(() =>
    recorderFeatures.value.includes("visits")
  );

  // Devices whose history is on the map, for exporting what is shown.
  const shownDevices = computed(() =>
    Object.entries(locationHistory.value).flatMap(([user, byDevice]) =>
      isUserSelected(user) && !staleFilteredUsers.value.has(user)
        ? Object.keys(byDevice)
            .filter(
              (device) =>
                byDevice[device].length > 0 &&
                (!selectedDevice.value || selectedDevice.value === device)
            )
            .map((device) => ({ user, device }))
        : []
    )
  );

  // Actions
  /**
   * Replace the whole history from a raw API response.
   *
   * @param {Object} history Raw history keyed by user, then device
   */
  function setLocationHistory(history: RawLocationHistory): void {
    locationHistory.value = tracksFromHistory(history);
    notifyHistoryChanged(true);
  }

  /**
   * Signal that the location history changed.
   *
   * `locationHistory` is a shallowRef, so nested mutations do not notify on
   * their own. Call this after any change to it.
   *
   * @param {Boolean} [replaced] True if the whole history was replaced
   */
  function notifyHistoryChanged(replaced = false): void {
    triggerRef(locationHistory);
    rebuildDerived();
    if (replaced) {
      historyReloadVersion.value += 1;
    }
  }

  function populateStateFromQuery(query: QueryParams): void {
    // Both coordinates are parsed. Previously each branch assigned its own
    // value through unparsed and parsed only the other one, leaving a string
    // in the map state that every consumer then had to defend against.
    if (query.lat && !isNaN(parseFloat(query.lat))) {
      map.center.lat = parseFloat(query.lat);
    }
    if (query.lng && !isNaN(parseFloat(query.lng))) {
      map.center.lng = parseFloat(query.lng);
    }
    if (query.zoom && !isNaN(parseInt(query.zoom))) {
      map.zoom = parseInt(query.zoom);
    }
    if (query.start && isIsoDateTime(query.start)) {
      startDateTime.value = query.start;
    }
    if (query.end && isIsoDateTime(query.end)) {
      endDateTime.value = query.end;
    }
    if (query.users) {
      selectedUsers.value = query.users.split(",").filter(Boolean);
    } else if (query.user) {
      // The single-user parameter predates multi-select; keep reading it.
      selectedUsers.value = [query.user];
    }
    if (query.device) {
      selectedDevice.value = query.device;
    }
    if (query.layers) {
      const activeLayers = query.layers.split(",");
      const chosen: Partial<Layers> = {};
      (Object.keys(configuredLayers()) as (keyof Layers)[]).forEach((layer) => {
        chosen[layer] = activeLayers.includes(layer);
      });
      layersChoice.value = { ...layersChoice.value, ...chosen };
    }

    // A shared link to a past window should stay on that window. Leaving
    // real-time updates on would let the ticker drag the end date to the
    // present and silently widen the range.
    if (new Date(`${endDateTime.value}Z`) < new Date()) {
      realTimeUpdatesEnabled.value = false;
    }
  }

  async function loadData() {
    loadError.value = null;
    try {
      await Promise.all([getUsers(), getRecorderVersion()]);
      await getDevices();
      await Promise.all([getLastLocations(), getLocationHistory()]);
    } catch (caught) {
      const error = caught as Error;
      if (error.name === "AbortError") {
        return;
      }
      log("STORE", error, LOG_ERROR);
      loadError.value = error.message || String(error);
      isLoading.value = false;
      return;
    }
    await connectWebsocket();
  }

  async function reloadData() {
    loadError.value = null;
    try {
      await Promise.all([getLastLocations(), getLocationHistory()]);
    } catch (caught) {
      const error = caught as Error;
      if (error.name === "AbortError") {
        return;
      }
      log("STORE", error, LOG_ERROR);
      loadError.value = error.message || String(error);
      isLoading.value = false;
    }
  }

  /** Fetch the shown history again instead of using the stored copy. */
  async function reloadWithoutCache() {
    try {
      await clearHistoryCache();
    } catch (error) {
      log("STORE", error, LOG_ERROR);
    }
    await reloadData();
  }

  /** Clear the current error and try loading everything again. */
  async function retryLoadData() {
    loadError.value = null;
    await loadData();
  }

  /**
   * Insert a single incoming location into the history.
   *
   * The common case is a point newer than everything already held, which
   * appends and extends the derivation in constant time. Anything else is
   * placed by binary search and forces a rebuild, since it invalidates the
   * tail of the derivation.
   *
   * @param {OTLocation} location Location to insert
   */
  function appendLocationToHistory(location: OTLocation): void {
    const { username, device } = location;
    if (!username || !device) {
      // Without both we cannot file the point against a track.
      return;
    }
    const history = locationHistory.value;
    if (!history[username]) {
      history[username] = {};
    }
    let track = history[username][device];
    if (!track) {
      track = new Track(username, device);
      history[username][device] = track;
    }

    if (location.tst > track.lastTst()) {
      const index = track.push(location);
      triggerRef(locationHistory);
      if (findOutliers(track, index, index + 1)) {
        rebuildDerived();
        return;
      }
      bench.mark("store:extendDerived");
      extendDerived(track, index);
      bench.measure("store:extendDerived", 1);
      publishDerived();
      return;
    }

    const index = track.indexFor(location.tst);
    if (index < track.length && track.tst[index] === location.tst) {
      track.set(index, location);
    } else {
      track.insert(index, location);
    }
    triggerRef(locationHistory);
    rebuildDerived();
  }

  /**
   * Append a freshly fetched slice of history.
   *
   * Slices arrive oldest first, so their points extend the derivation rather
   * than invalidating it, keeping the cost proportional to what arrived.
   *
   * @param {Object} slice History for the same devices, covering a later range
   */
  function appendHistorySlice(slice: RawLocationHistory): number {
    bench.mark("store:appendHistorySlice");
    const ranges = mergeHistorySlice(locationHistory.value, slice);

    const added = ranges.reduce((sum, { from, to }) => sum + to - from, 0);
    // Every range has to be examined, so this cannot stop at the first match.
    const outdated = ranges.filter(({ track, from, to }) =>
      findOutliers(track, from, to)
    );

    triggerRef(locationHistory);
    if (outdated.length > 0) {
      rebuildDerived();
    } else {
      ranges.forEach(({ track, from, to }) => {
        for (let i = from; i < to; i++) {
          extendDerived(track, i);
        }
      });
      publishDerived();
    }
    bench.measure("store:appendHistorySlice", added);
    return added;
  }

  async function connectWebsocket() {
    api.connectWebsocket(async (location) => {
      if (!realTimeUpdatesEnabled.value) return;

      if (location && location._type === "location") {
        const index = lastLocations.value.findIndex(
          (l) =>
            l.username === location.username && l.device === location.device
        );
        if (index !== -1) {
          // shallowRef: replace the array rather than mutating in place.
          const next = lastLocations.value.slice();
          next[index] = { ...next[index], ...location };
          lastLocations.value = next;
        } else {
          await getLastLocations();
        }

        // Append the new location to the history so lines update instantly,
        // without re-fetching or re-sorting the whole range.
        appendLocationToHistory(location);
      } else {
        await getLastLocations();
      }

      if (config.onLocationChange.reloadHistory) {
        await getLocationHistory();
      }
    });
  }

  async function getUsers() {
    users.value = await api.getUsers();
  }

  async function getDevices() {
    devices.value = await api.getDevices(users.value);
  }

  async function getLastLocations() {
    // The API takes at most one user, so a multi-user selection is fetched in
    // full and narrowed here.
    const single = selectedUsers.value.length === 1;
    let locations = await api.getLastLocations(
      single ? selectedUsers.value[0] : null,
      single ? selectedDevice.value : null
    );
    if (config.ignorePingLocation) {
      locations = locations.filter(
        (l) => !(l.username === "ping" && l.device === "ping")
      );
    }
    lastLocations.value = locations;
  }

  async function getLocationHistory() {
    isLoading.value = true;
    let targetDevices: Record<User, Device[]>;
    if (selectedUsers.value.length === 1 && selectedDevice.value) {
      targetDevices = { [selectedUsers.value[0]]: [selectedDevice.value] };
    } else if (selectedUsers.value.length > 0) {
      targetDevices = {};
      selectedUsers.value.forEach((user) => {
        if (devices.value[user]) {
          targetDevices[user] = devices.value[user];
        }
      });
    } else {
      targetDevices = devices.value;
    }

    if (requestAbortController.value) {
      requestAbortController.value.abort();
    }
    const controller = new AbortController();
    requestAbortController.value = controller;

    const sliceConfig = config.api.historySlice || {};
    const slices = sliceConfig.enabled
      ? buildDateSlices(
          startDateTime.value,
          endDateTime.value,
          sliceConfig.days,
          sliceConfig.maxSlices
        )
      : [{ from: startDateTime.value, to: endDateTime.value }];

    let received = 0;
    let total = 0;
    let reliable = true;
    let completed = 0;
    loadProgress.value = {
      received: 0,
      total: 0,
      reliable: false,
      slice: 0,
      slices: slices.length,
    };

    /**
     * Aggregate progress across the requests making up one load.
     *
     * The byte total is only meaningful if every request reported a usable
     * one; the slice count always is.
     *
     * @param {Object} chunk Progress for one chunk
     */
    const onProgress = (chunk: FetchProgress) => {
      received += chunk.received;
      total += chunk.total;
      reliable = reliable && chunk.reliable;
      loadProgress.value = {
        received,
        total: reliable ? total : 0,
        reliable,
        slice: completed,
        slices: slices.length,
      };
    };

    const options = { signal: controller.signal };

    try {
      if (slices.length === 1) {
        const history = await bench.timeAsync(
          "api:getLocationHistory",
          () =>
            api.getLocationHistory(
              targetDevices,
              slices[0].from,
              slices[0].to,
              options,
              onProgress
            ),
          getLocationHistoryCount
        );
        // Cached history arrives without a request that could be aborted.
        controller.signal.throwIfAborted();
        bench.time("store:assignLocationHistory", () => {
          setLocationHistory(history);
        });
      } else {
        // Start from empty and grow, so the map draws each slice as it lands
        // instead of staying blank until everything has arrived.
        locationHistory.value = {};
        notifyHistoryChanged(true);

        let fitted = false;
        for (const slice of slices) {
          const partial = await bench.timeAsync(
            "api:getLocationHistorySlice",
            () =>
              api.getLocationHistory(
                targetDevices,
                slice.from,
                slice.to,
                options,
                onProgress
              ),
            getLocationHistoryCount
          );
          controller.signal.throwIfAborted();
          const added = appendHistorySlice(partial);
          completed += 1;

          // Fit once as soon as there is something to look at, and again at
          // the end so the view ends up framing the whole range.
          if ((!fitted && added > 0) || completed === slices.length) {
            fitted = true;
            historyReloadVersion.value += 1;
          }
          loadProgress.value = {
            ...loadProgress.value,
            slice: completed,
            slices: slices.length,
          };
        }
      }

      if (config.showDistanceTravelled) {
        updateTravelStats(locationHistory.value);
      }
    } catch (caught) {
      const error = caught as Error;
      if (error.name !== "AbortError") {
        log("STORE", error, LOG_ERROR);
        loadError.value = error.message || String(error);
      }
    } finally {
      // Leave these alone when a newer load has already taken over.
      if (requestAbortController.value === controller) {
        requestAbortController.value = null;
        isLoading.value = false;
      }
    }
  }

  /**
   * Find the locations of a track that count towards totals.
   *
   * Filtered separately from the map, whose accuracy threshold can depend on
   * the zoom level. Totals should not.
   *
   * @param track Track to filter
   * @returns Indices of the locations the filters leave
   */
  function usedLocations(track: Track): number[] {
    const accurate: number[] = [];
    for (let i = 0; i < track.length; i++) {
      if (!isInaccurate(track, i, minAccuracy.value)) accurate.push(i);
    }
    if (maxSpeed.value === null) return accurate;
    const detector = new OutlierDetector(track, maxSpeed.value);
    accurate.forEach((i) => detector.add(i));
    return accurate.filter((i) => !detector.outliers.has(i));
  }

  function updateTravelStats(history: TrackHistory): void {
    const start = Date.now();
    let dist = 0;
    let gain = 0;
    let loss = 0;

    Object.keys(history).forEach((user) => {
      Object.keys(history[user]).forEach((device) => {
        const track = history[user][device];
        let lastLatLng = null;
        // The altitude that changes are measured from. It only moves once a
        // change reaches the threshold, so GPS jitter does not add up while a
        // slow climb still does. Locations without an altitude are skipped
        // rather than read as sea level.
        let referenceAlt: number | null = null;

        for (const i of usedLocations(track)) {
          const latLng = { lat: track.lat[i], lng: track.lon[i] };

          if (lastLatLng !== null) {
            const distance = distanceBetweenCoordinates(lastLatLng, latLng);
            if (maxPointDistance === null || distance <= maxPointDistance) {
              dist += distance;
            } else {
              // The track is broken here, so the climb across it is unknown.
              referenceAlt = null;
            }
          }
          lastLatLng = latLng;

          const alt = track.alt[i];
          if (!Number.isNaN(alt)) {
            const elevationChange = alt - (referenceAlt ?? alt);
            if (
              referenceAlt === null ||
              Math.abs(elevationChange) >= config.filters.minElevationChange
            ) {
              if (elevationChange >= 0) gain += elevationChange;
              else loss += -elevationChange;
              referenceAlt = alt;
            }
          }
        }
      });
    });

    distanceTravelled.value = dist;
    elevationGain.value = gain;
    elevationLoss.value = loss;

    const end = Date.now();
    const count = getLocationHistoryCount(history);
    bench.record("store:updateTravelStats", end - start, count);
    log("PERFORMANCE", () => {
      const duration = (end - start) / 1000;
      return `[updateTravelStats] Took ${duration}s for ${count} locations`;
    });
  }

  function triggerFitView() {
    fitViewToggle.value = !fitViewToggle.value;
  }

  async function getRecorderVersion() {
    const { version, features } = await api.getRecorderInfo();
    recorderVersion.value = version;
    recorderFeatures.value = features;
  }

  /**
   * Replace the set of shown users.
   *
   * @param {User[]} value Usernames, empty for all
   */
  async function setSelectedUsers(value: User[]): Promise<void> {
    const next = [...new Set(value)];
    // A device belongs to one user, so any other selection clears it.
    if (next.length !== 1 || next[0] !== selectedUsers.value[0]) {
      selectedDevice.value = null;
    }
    selectedUsers.value = next;
    await reloadData();
  }

  /**
   * Show or hide a single user without disturbing the rest of the selection.
   *
   * @param {User} user Username
   * @param {Boolean} selected Whether the user should be shown
   */
  async function toggleSelectedUser(
    user: User,
    selected: boolean
  ): Promise<void> {
    const next = selectedUsers.value.filter((u) => u !== user);
    if (selected) {
      next.push(user);
    }
    await setSelectedUsers(next);
  }

  async function setSelectedUser(user: User | null): Promise<void> {
    await setSelectedUsers(user === null ? [] : [user]);
  }

  async function setSelectedDevice(device: Device | null): Promise<void> {
    selectedDevice.value = device;
    await reloadData();
  }

  async function setStartDateTime(val: string): Promise<void> {
    startDateTime.value = val;
    await reloadData();
  }

  async function setEndDateTime(val: string): Promise<void> {
    endDateTime.value = val;
    await reloadData();
  }

  function setUnits(val: "metric" | "imperial" | null): void {
    storedUnitsChoice.value = val;
  }

  function setMapLayerVisibility({
    layer,
    visibility,
  }: {
    layer: keyof Layers;
    visibility: boolean;
  }): void {
    layersChoice.value = { ...layersChoice.value, [layer]: visibility };
  }

  function setMapCenter(center: LatLng): void {
    map.center = center;
  }

  function setMapZoom(zoom: number): void {
    map.zoom = zoom;
  }

  return {
    isLoading,
    loadError,
    loadProgress,
    isInformationModalVisible,
    isMobileNavOpen,
    frontendVersion,
    recorderVersion,
    users,
    devices,
    lastLocations,
    filteredLastLocations,
    staleFilteredUsers,
    locationHistory,
    historyReloadVersion,
    selectedDeviceHistory,
    shownDevices,
    selectedDevices,
    canSearchVisits,
    visitPlace,
    userColor,
    selectedUser,
    selectedUsers,
    isUserSelected,
    selectedDevice,
    units,
    unitsChoice,
    minAccuracy,
    setMinAccuracy,
    accuracyByZoom,
    setAccuracyByZoom,
    drawnMinAccuracy,
    setFilterZoom,
    maxSpeed,
    setMaxSpeed,
    isFiltered,
    usedLocations,
    layers,
    startDateTime,
    endDateTime,
    map,
    distanceTravelled,
    elevationGain,
    elevationLoss,
    requestAbortController,
    fitViewToggle,
    realTimeUpdatesEnabled,
    playbackPoint,
    mapGeoData,
    notifyHistoryChanged,
    setLocationHistory,
    appendLocationToHistory,
    appendHistorySlice,
    populateStateFromQuery,
    loadData,
    reloadData,
    reloadWithoutCache,
    retryLoadData,
    connectWebsocket,
    getUsers,
    getDevices,
    getLastLocations,
    getLocationHistory,
    updateTravelStats,
    triggerFitView,
    getRecorderVersion,
    setSelectedUser,
    setSelectedUsers,
    toggleSelectedUser,
    setSelectedDevice,
    setStartDateTime,
    setEndDateTime,
    setUnits,
    setMapLayerVisibility,
    setMapCenter,
    setMapZoom,
  };
});
