/** Configuration object. */
interface Config {
  api: {
    baseUrl: string;
    fetchOptions: object;
    historySlice: {
      enabled: boolean;
      days: number;
      maxSlices: number;
    };
    cache: {
      enabled: boolean;
      minAge: number;
      maxAge: number;
    };
  };
  endDateTime: Date;
  filters: {
    accuracyByZoom: boolean;
    maxSpeed: number | null;
    minAccuracy: number | null;
    minElevationChange: number;
  };
  ignorePingLocation: boolean;
  locale: string;
  map: {
    circle: {
      fillOpacity: number;
    };
    circleMarker: {
      radius: number;
    };
    fog: {
      radius: number;
    };
    heatmap: {
      radius: number;
    };
    blockSoftwareWebGL: boolean;
    directionArrows: boolean;
    layers: {
      fog: boolean;
      heatmap: boolean;
      last: boolean;
      line: boolean;
      poi: boolean;
      points: boolean;
    };
    maxNativeZoom: number;
    sampling: {
      enabled: boolean;
      maxZoom: number;
      minPoints: number;
      tolerancePixels: number;
    };
    controls: {
      /**
       * Scale bars on the map. `metric` and `imperial` are null by default,
       * which follows the `units` setting; set either to true or false to
       * show or hide that bar regardless of it.
       */
      scale: {
        metric: boolean | null;
        imperial: boolean | null;
        /** Widest the bar may be drawn, in pixels */
        maxWidth: number;
      };
    };
    culling: {
      /** Whether to restrict drawn geometry to the viewport */
      enabled: boolean;
      /** Only cull once the history is at least this many points */
      minPoints: number;
      /** Extra viewport-widths kept either side, so a small pan need not
       * rebuild */
      padding: number;
    };
    maxPointDistance: number | null;
    poiMarker: {
      fillOpacity: number;
      radius: number;
    };
    polyline: {
      /** Line opacity, 0 to 1 */
      opacity: number;
      /** Line width in pixels */
      weight: number;
    };
  };
  onLocationChange: {
    fitView: boolean;
    reloadHistory: boolean;
  };
  primaryColor: Color;
  router: {
    basePath: string;
  };
  selectedUser: User | null;
  selectedDevice: Device | null;
  showDistanceTravelled: boolean;
  startDateTime: Date;
  units: "metric" | "imperial" | null;
  verbose: boolean;
  bench: boolean;
}

/** Pinia state. */
interface State {
  isLoading: boolean;
  isInformationModalVisible: boolean;
  frontendVersion: string;
  recorderVersion: string;
  users: User[];
  devices: { User: Device[] };
  lastLocations: OTLocation[];
  locationHistory: LocationHistory;
  selectedUser: User | null;
  selectedDevice: Device | null;
  units: "metric" | "imperial" | null;
  layers: {
    fog: boolean;
    heatmap: boolean;
    last: boolean;
    line: boolean;
    poi: boolean;
    points: boolean;
  };
  startDateTime: string;
  endDateTime: string;
  map: {
    center: {
      lat: number;
      lng: number;
    };
    zoom: number;
  };
  distanceTravelled: number;
  elevationGain: number;
  elevationLoss: number;
  fitViewToggle: boolean;
  requestAbortController: AbortController | null;
}

/**
 * A location object as returned by the OwnTracks recorder.
 * https://owntracks.org/booklet/tech/json/#_typelocation
 */
interface OTLocation {
  _http?: boolean;
  /**
   * In this case always "location"
   * https://owntracks.org/booklet/tech/json/#types
   */
  _type: string;
  /** Accuracy in meters */
  acc?: number;
  /** Altitude above sea level in meters */
  alt?: number;
  /** Device battery level in percent */
  batt?: number;
  /**
   * Battery status (iOS only)
   *
   * - `0` = unknown
   * - `1` = unplugged
   * - `2` = charging
   * - `3` = full
   */
  bs?: number;
  /** Course over ground in degrees (iOS only) */
  cog?: number;
  /**
   * Internet connectivity status (route to host) when the message is created
   *
   * - `"w"` = phone is connected to a WiFi connection
   * - `"o"` = phone is offline
   * - `"m"` = mobile data
   */
  conn?: string;
  /**
   * Identifies the time at which the message is constructed, as opposed to
   * `tst` which is the timestamp of the GPS fix.
   *
   * The recorder sends epoch seconds; declared as a string too because the
   * popup that reads it has always accepted both.
   */
  created_at?: number | string;
  /** Device name */
  device?: Device;
  /** Timestamp in a readable format */
  disptst?: string;
  /** Base64-encoded face image (device icon) */
  face?: string;
  /**
   * Geohash of the location
   * https://en.wikipedia.org/wiki/Geohash
   */
  ghash?: string;
  /**
   * A list of regions the device is currently in, e.g. ["Home", "Garage"].
   * Might be empty.
   */
  inregions?: string[];
  /**
   * A list of region IDs the device is currently in, e.g. ["6da9cf"].
   * Might be empty.
   */
  inrids?: string[];
  /**
   * No idea; some kind of timestamp as well - figure it out yourself. :)
   * https://github.com/owntracks/recorder/blob/df009f791a845012e9cce24923e6203a079ca1ed/storage.c#L659
   * https://github.com/owntracks/recorder/blob/df009f791a845012e9cce24923e6203a079ca1ed/storage.c#L704
   */
  isorcv?: string;
  /** ISO 8601 timestamp */
  isotst?: string;
  /** ISO 8601 timestamp in local time */
  isolocal?: string;
  /** tzdb time zone name */
  tzname?: string;
  /** Latitude in degrees */
  lat: number;
  /** Longitude in degrees */
  lon: number;
  /** Friendly device name */
  name?: string;
  /**
   * Motion activities reported by the device, e.g. ["walking"]. Drives the
   * activity glyph on markers and during playback.
   */
  motionactivities?: string[];
  /** Reverse geocoded address */
  addr?: string;
  /** Country code, from reverse geocoding */
  cc?: string;
  /** City, from reverse geocoding */
  locality?: string;
  /** Point of interest name */
  poi?: string;
  /** Base64-encoded thumbnail of a photo sent with a point of interest */
  image?: string;
  /** File name of that photo */
  imagename?: string;
  /**
   * Trigger for the location report
   *
   * - `"p"` = ping issued randomly by background task
   * - `"c"` = circular region enter/leave event
   * - `"b"` = beacon region enter/leave event (iOS only)
   * - `"r"` = response to a reportLocation cmd message
   * - `"u"` = manual publish requested by the user
   * - `"t"` = timer based publish in move move (iOS only)
   * - `"v"` = updated by Settings/Privacy/Location Services/System Services/
   *   Frequent Locations monitoring (iOS only)
   */
  t?: string;
  /** Tracker ID used to display the initials of a user */
  tid?: string;
  /**
   * Original publish topic
   * https://owntracks.org/booklet/tech/json/#topics
   */
  topic?: string;
  /** UNIX epoch timestamp of the location fix in seconds */
  tst: number;
  /** User */
  username?: User;
  /** Vertical accuracy of the alt element in meters */
  vac?: number;
  /** Velocity in km/h */
  vel?: number;
  /** SSID, if available, is the unique name of the WLAN. */
  SSID?: string;
  /** BSSID, if available, identifies the access point. */
  BSSID?: string;
}

/** URL query parameters (prior to any parsing so it's all strings). */
interface QueryParams {
  /** Map center latitude */
  lat?: string;
  /** Map center longitude */
  lng?: string;
  /** Start date and time of selected time range */
  start?: string;
  /** End date and time of selected time range */
  end?: string;
  /** Map zoom level */
  zoom?: string;
  /** Selected user, superseded by `users` but still read */
  user?: string;
  /** Comma-separated list of selected users */
  users?: string;
  /** Selected device */
  device?: string;
  /** Comma-separated list of active layers */
  layers?: string;
}

/** Callback for new WebSocket location messages. */
interface WebSocketLocationCallback {
  (location: OTLocation): void;
}

/** Function for lazy evaluation of log messages. */
interface LogMessageFunction {
  (): string;
}

/** A CSS color. */
type Color = string;

/** A user's name. */
type User = string;

/** A device's name. */
type Device = string;

/** Multiple location histories mapped to user and devices. */
type LocationHistory = { User: { Device: OTLocation[] } };

/**
 * Globals the app attaches to `window`.
 *
 * `owntracks.config` is set by the deployment's `config/config.js`, which is
 * loaded before the bundle and is not part of the build. The others are only
 * present when benchmarking is enabled.
 */
interface Window {
  owntracks?: {
    config?: DeepPartial<Config>;
  };
  /** Benchmark runner, present only when benchmarking is enabled. */
  __otBench?: unknown;
  /** Location store, present only when benchmarking is enabled. */
  __otStore?: unknown;
  /** MapLibre map instance, present only when benchmarking is enabled. */
  __otMap?: unknown;
}

/** Recursively optional, for user-supplied configuration overrides. */
type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};
