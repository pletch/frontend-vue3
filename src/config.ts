import deepmerge from "deepmerge";

const endDateTime = new Date();
endDateTime.setHours(23, 59, 59, 0);

const startDateTime = new Date(endDateTime);
startDateTime.setMonth(startDateTime.getMonth() - 1);
startDateTime.setHours(0, 0, 0, 0);

const DEFAULT_CONFIG: Config = {
  api: {
    baseUrl: `${window.location.protocol}//${window.location.host}`,
    fetchOptions: {},
    // Request long date ranges in slices so results appear progressively
    // rather than all at once when the whole body has arrived.
    historySlice: {
      enabled: true,
      days: 7,
      maxSlices: 32,
    },
    // Keep fetched history in the browser. Both ages are in days.
    cache: {
      enabled: true,
      minAge: 7,
      maxAge: 30,
    },
  },
  endDateTime,
  filters: {
    accuracyByZoom: false,
    maxSpeed: null,
    minAccuracy: null,
    minElevationChange: 5,
  },
  ignorePingLocation: true,
  locale: "en-US",
  map: {
    circle: {
      fillOpacity: 0.2,
    },
    circleMarker: {
      radius: 4,
    },
    fog: {
      radius: 200,
    },
    heatmap: {
      radius: 25,
    },
    blockSoftwareWebGL: false,
    directionArrows: true,
    layers: {
      fog: false,
      heatmap: false,
      last: true,
      line: true,
      poi: true,
      points: false,
    },
    maxNativeZoom: 19,
    sampling: {
      enabled: true,
      maxZoom: 15,
      minPoints: 5000,
      tolerancePixels: 1.5,
    },
    culling: {
      enabled: true,
      minPoints: 5000,
      padding: 0.5,
    },
    controls: {
      scale: {
        metric: null,
        imperial: null,
        maxWidth: 100,
      },
    },
    maxPointDistance: null,
    poiMarker: {
      fillOpacity: 0.2,
      radius: 12,
    },
    polyline: {
      opacity: 0.8,
      weight: 3,
    },
  },
  onLocationChange: {
    fitView: false,
    reloadHistory: false,
  },
  primaryColor: "#3f51b5",
  router: {
    basePath: "/",
  },
  selectedDevice: null,
  selectedUser: null,
  showDistanceTravelled: true,
  startDateTime,
  units: null,
  verbose: false,
  bench: false,
};

// Use deepmerge to combine the default and user-defined configuration.
// This enables the user to use a fairly small config object which only
// needs to contain actual changes, not all default values - and these
// stay up-to-date automatically.
// There might not be a user-defined config, default to an empty object.
// The user config is a partial override of the defaults, so the merged result
// is a complete `Config` even though the override is not.
export default deepmerge(
  DEFAULT_CONFIG,
  (window.owntracks || {}).config || {}
) as Config;
