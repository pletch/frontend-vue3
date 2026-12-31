<template>
  <div class="h-full w-full relative">
    <div
      v-if="!webglSupported"
      class="absolute inset-0 flex items-center justify-center bg-gray-100 dark:bg-gray-800 p-8 z-50"
    >
      <div
        class="bg-white dark:bg-gray-900 p-8 rounded-xl shadow-2xl max-w-lg text-center border border-gray-200 dark:border-gray-700"
      >
        <div
          class="w-16 h-16 bg-red-100 dark:bg-red-900/30 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4"
        >
          <MonitorXIcon class="w-8 h-8" />
        </div>
        <h2 class="text-2xl font-bold text-gray-900 dark:text-white mb-2">
          {{ $t("WebGL required") }}
        </h2>
        <p class="text-gray-600 dark:text-gray-400 mb-6 leading-relaxed">
          {{ $t("This browser does not appear to support WebGL.") }}
        </p>
        <div
          class="bg-blue-50 dark:bg-blue-900/20 text-blue-800 dark:text-blue-300 p-4 rounded-lg text-sm text-left"
        >
          <strong class="block mb-1 font-semibold">
            {{ $t("How to fix this") }}
          </strong>
          <ul class="list-disc pl-5 space-y-1">
            <li>
              {{ $t("Enable hardware acceleration in your browser settings.") }}
            </li>
            <li>{{ $t("Ensure your graphics drivers are up to date.") }}</li>
            <li>
              {{ $t("Try a current version of Chrome, Firefox or Safari.") }}
            </li>
          </ul>
        </div>
      </div>
    </div>
    <template v-else>
      <div class="absolute inset-0 h-full w-full" ref="mapContainer"></div>
      <div
        v-if="
          webglIsSoftware &&
          !softwareWarningDismissed &&
          !locationStore.isLoading
        "
        :class="softwareWarningClass"
        role="status"
      >
        <TriangleAlertIcon class="w-4 h-4 mt-0.5 shrink-0" />
        <span class="flex-1">
          {{ $t("Software rendering: performance will be limited.") }}
        </span>
        <button
          type="button"
          :class="softwareWarningDismissClass"
          :title="$t('Dismiss')"
          @click="softwareWarningDismissed = true"
        >
          <XIcon class="w-4 h-4" />
        </button>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import {
  ref,
  onMounted,
  onUnmounted,
  watch,
  computed,
  h,
  render,
  getCurrentInstance,
} from "vue";
// MapLibre's JavaScript is 285 KB gzipped - roughly three quarters of the
// bundle - so it is fetched as its own chunk rather than blocking the first
// paint. `main.js` starts that fetch as the app boots, so it downloads
// alongside the shell rather than after it, and `onMounted` below waits for
// it. Only the types are needed at module scope.
//
// The stylesheet stays a static import, and is worth the 10 KB it costs on
// the critical path. Loaded dynamically it is appended to the head after the
// application's own stylesheet, which inverts the cascade: MapLibre's
// `.maplibregl-map { position: relative }` then beats Tailwind's `.absolute`
// on the map container, and the map collapses to nothing.
import "maplibre-gl/dist/maplibre-gl.css";
import type MapLibreGL from "maplibre-gl";
import type {
  Map as MapLibreMap,
  Marker as MapLibreMarker,
  Popup as MapLibrePopup,
  MapLayerMouseEvent,
  GeoJSONSource,
  LngLat,
} from "maplibre-gl";

let maplibregl: typeof MapLibreGL;
import { useLocationStore } from "@/store/location";
import config from "@/config";
import { useDark } from "@vueuse/core";
import { useI18n } from "vue-i18n";
import {
  humanReadableSpeed,
  humanReadableAltitude,
  getUnitSystem,
} from "@/util";
import * as bench from "@/bench";
import type { Bounds, Coordinate, MapGeoData, PoiMarker } from "@/geo";
import type { Component } from "vue";

/** A glyph and colour describing a device's current motion activity. */
interface ActivityIcon {
  icon: Component;
  colorClass: string;
}

/** A GeoJSON FeatureCollection, in the shape MapLibre's sources accept. */
type FeatureCollection = GeoJSON.FeatureCollection;
import { toleranceForZoom } from "@/simplify";
import { createSampler } from "@/sampler";
import { padBounds, containsBounds, cullPath, cullPoints } from "@/cull";
import { createFog } from "@/fog";
import type { Fog } from "@/fog";
import { findNearestLocation } from "@/nearest";
import { drawThumbnail, THUMBNAIL_PIXEL_RATIO } from "@/thumbnail";
import LDeviceLocationPopup from "@/components/LDeviceLocationPopup.vue";
import {
  PersonStandingIcon,
  BikeIcon,
  CarIcon,
  MonitorXIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-vue-next";

const mapContainer = ref<HTMLElement | null>(null);
let map: MapLibreMap | null = null;
let fog: Fog | null = null;
const locationStore = useLocationStore();
const { t } = useI18n();

const SOFTWARE_RENDERERS = ["swiftshader", "llvmpipe", "software"];

/**
 * Detect WebGL availability and whether it is hardware accelerated.
 *
 * A software renderer still draws the map correctly, just slowly, so it is
 * reported separately from "no WebGL at all" rather than being treated as an
 * outright failure.
 *
 * @returns {{supported: Boolean, software: Boolean}} Detection result
 */
const checkWebGLSupport = () => {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ||
      canvas.getContext("webgl") ||
      canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return { supported: false, software: false };

    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    if (debugInfo) {
      const renderer = gl
        .getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
        .toLowerCase();
      if (SOFTWARE_RENDERERS.some((name) => renderer.includes(name))) {
        return { supported: true, software: true };
      }
    }
    return { supported: true, software: false };
  } catch {
    return { supported: false, software: false };
  }
};

const webgl = checkWebGLSupport();
// Software rendering is slow but usable. Block on it only when the config asks
// us to; benchmarking always needs the real map, so it opts in implicitly.
const blockSoftwareWebGL = config.map.blockSoftwareWebGL && !bench.isEnabled();
const webglSupported =
  webgl.supported && !(webgl.software && blockSoftwareWebGL);
const webglIsSoftware = webgl.supported && webgl.software;
const softwareWarningDismissed = ref(false);

const softwareWarningClass = [
  "absolute top-2 left-1/2 -translate-x-1/2 z-10",
  "max-w-md w-[calc(100%-1rem)] flex items-start gap-2",
  "rounded-lg border px-3 py-2 text-sm shadow-md",
  "border-amber-300 bg-amber-50 text-amber-900",
  "dark:border-amber-700 dark:bg-amber-900/90 dark:text-amber-100",
].join(" ");

const softwareWarningDismissClass = [
  "touch-target shrink-0 rounded p-0.5",
  "hover:bg-amber-200/70 dark:hover:bg-amber-800/70",
  "focus-visible:outline focus-visible:outline-2",
  "focus-visible:outline-offset-1",
].join(" ");
const isDark = useDark();
const instance = getCurrentInstance() as NonNullable<
  ReturnType<typeof getCurrentInstance>
>;

const currentStyle = computed(() =>
  isDark.value
    ? "https://tiles.openfreemap.org/styles/dark"
    : "https://tiles.openfreemap.org/styles/liberty"
);

// Map of active markers: key -> { marker, popupApp, elementApp }
const activeMarkers = new Map();

const getActivityIconDetails = (location: OTLocation): ActivityIcon | null => {
  const acts = location.motionactivities;
  if (!Array.isArray(acts) || acts.length === 0) return null;
  const a = acts.join(" ").toLowerCase();

  if (
    a.includes("automative") ||
    a.includes("automotive") ||
    a.includes("driving")
  ) {
    return { icon: CarIcon, colorClass: "bg-blue-500" };
  } else if (a.includes("cycling") || a.includes("bike")) {
    return { icon: BikeIcon, colorClass: "bg-orange-500" };
  } else if (
    a.includes("walking") ||
    a.includes("running") ||
    a.includes("foot")
  ) {
    return { icon: PersonStandingIcon, colorClass: "bg-green-500" };
  }
  return null;
};

/**
 * Map a location onto the popup's props.
 *
 * The popup declares defaults for every optional field, so they are filled in
 * here rather than passed as `undefined`: a prop with a default resolves to a
 * required one, and `undefined` would not satisfy it.
 *
 * @param user Username
 * @param device Device name
 * @param location Location to describe
 * @returns Props for `LDeviceLocationPopup`
 */
const getPopupProps = (user: User, device: Device, location: OTLocation) => ({
  user,
  device,
  name: location.name ?? "",
  face: location.face ?? "",
  timestamp: location.tst,
  createdAt: location.created_at ?? "",
  isorcv: location.isorcv ?? "",
  isoLocal: location.isolocal ?? "",
  timeZone: location.tzname ?? "",
  lat: location.lat,
  lon: location.lon,
  // Left absent when unreported, so the popup omits it rather than showing 0.
  alt: location.alt,
  battery: location.batt ?? 0,
  batteryStatus: location.bs ?? 0,
  speed: location.vel ?? 0,
  regions: location.inregions ?? [],
  wifi: { ssid: location.SSID ?? "", bssid: location.BSSID ?? "" },
  address: location.addr ?? "",
  activity: Array.isArray(location.motionactivities)
    ? location.motionactivities.join(", ")
    : "",
});

const MarkerComponent = {
  props: ["color", "initials", "activity"],
  setup(props: { color: string; initials: string; activity: ActivityIcon | null }) {
    return () =>
      h(
        "div",
        {
          class:
            "relative flex items-center justify-center w-11 h-11 rounded-full text-white font-bold shadow-md border-2 border-white",
          style: { backgroundColor: props.color },
        },
        [
          props.initials,
          props.activity
            ? h(
                "div",
                {
                  class: `absolute -bottom-1 -right-1 w-5 h-5 rounded-full border-2 border-white flex items-center justify-center text-white ${props.activity.colorClass}`,
                },
                [h(props.activity.icon, { class: "w-3 h-3" })]
              )
            : null,
        ]
      );
  },
};

const renderMarkers = () => {
  const currentMap = map;
  if (!currentMap) return;
  bench.mark("map:renderMarkers");

  const currentKeys = new Set<string>();

  locationStore.filteredLastLocations.forEach((location) => {
    const user = location.username;
    const device = location.device;
    if (!user || !device) {
      return;
    }
    const key = `marker-${user}-${device}`;
    currentKeys.add(key);

    const color = locationStore.userColor(user);
    const initials = location.tid || user.substring(0, 2).toUpperCase();
    const activity = getActivityIconDetails(location);
    const popupProps = getPopupProps(user, device, location);

    if (activeMarkers.has(key)) {
      // Update existing marker position and contents
      const data = activeMarkers.get(key);
      data.marker.setLngLat([location.lon, location.lat]);

      // Update marker DOM
      const markerVnode = h(MarkerComponent, { color, initials, activity });
      render(markerVnode, data.marker.getElement());

      // Update popup DOM
      const popupVnode = h(LDeviceLocationPopup, popupProps);
      popupVnode.appContext = instance.appContext;
      render(popupVnode, data.popupContainer);
    } else {
      // Create new DOM elements for pin and popup
      const el = document.createElement("div");
      const markerVnode = h(MarkerComponent, { color, initials, activity });
      render(markerVnode, el);

      const popupContainer = document.createElement("div");
      const popupVnode = h(LDeviceLocationPopup, popupProps);
      popupVnode.appContext = instance.appContext;
      render(popupVnode, popupContainer);

      const popup = new maplibregl.Popup({
        offset: 25,
        className: "maplibre-popup-custom",
        maxWidth: "min(20rem, calc(100vw - 2rem))",
      }).setDOMContent(popupContainer);
      // The nav panel overlays the top of the map, so a popup opened beneath
      // it would be clipped.
      popup.on("open", () => {
        locationStore.isMobileNavOpen = false;
      });

      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([location.lon, location.lat])
        .setPopup(popup)
        .addTo(currentMap);

      activeMarkers.set(key, { marker, popupContainer });
    }
  });

  // Remove stale markers
  for (const [key, data] of activeMarkers.entries()) {
    if (!currentKeys.has(key)) {
      data.marker.remove();
      render(null, data.popupContainer); // unmount vue component
      activeMarkers.delete(key);
    }
  }

  bench.measure("map:renderMarkers", activeMarkers.size);
};

let playbackMarker: MapLibreMarker | null = null;

/**
 * Contents of the playback marker's popup.
 *
 * Altitude is left out when none was recorded, rather than shown as 0.
 *
 * @param point Location being played back
 * @returns HTML for the popup
 */
const playbackPopupHtml = (point: OTLocation): string => {
  const time = new Date(point.tst * 1000).toLocaleString();
  const details = [humanReadableSpeed(point.vel || 0, locationStore.units)];
  if (typeof point.alt === "number") {
    details.push(humanReadableAltitude(point.alt, locationStore.units));
  }
  return `<div class="text-gray-900 dark:text-gray-100 text-center">
      <div class="font-bold border-b border-gray-200 dark:border-gray-600 pb-1 mb-1 text-sm">${time}</div>
      <div class="text-xs text-gray-600 dark:text-gray-300 font-medium">${details.join(" &bull; ")}</div>
    </div>`;
};

const renderPlaybackMarker = () => {
  if (!map) return;
  const point = locationStore.playbackPoint;

  if (!point) {
    if (playbackMarker) {
      playbackMarker.remove();
      playbackMarker = null;
    }
    return;
  }

  const activity = getActivityIconDetails(point);

  const vnode = h(
    "div",
    {
      class:
        "w-6 h-6 rounded-full bg-amber-500 border-[3px] border-black shadow-md relative flex items-center justify-center text-black",
    },
    [activity ? h(activity.icon, { class: "w-4 h-4 text-black" }) : null]
  );

  if (!playbackMarker) {
    const el = document.createElement("div");
    render(vnode, el);

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 10,
      className: "playback-popup",
    }).setHTML(playbackPopupHtml(point));

    playbackMarker = new maplibregl.Marker({ element: el })
      .setLngLat([point.lon, point.lat])
      .setPopup(popup)
      .addTo(map);

    playbackMarker.togglePopup();
  } else {
    render(vnode, playbackMarker.getElement());
    playbackMarker.setLngLat([point.lon, point.lat]);

    playbackMarker.getPopup().setHTML(playbackPopupHtml(point));
  }
};

const sampler = createSampler();

/**
 * Current sampling tolerance in degrees, or 0 when sampling is off.
 *
 * Sampling is skipped for small data sets, where it costs more than it saves,
 * and when zoomed in far enough that points are individually visible.
 *
 * @returns {Number} Tolerance in degrees
 */
const currentTolerance = () => {
  const sampling = config.map.sampling || {};
  if (!map || sampling.enabled === false) return 0;

  const zoom = map.getZoom();
  if (zoom >= (sampling.maxZoom ?? 15)) return 0;
  if (locationStore.mapGeoData.count < (sampling.minPoints ?? 5000)) return 0;

  return toleranceForZoom(zoom, sampling.tolerancePixels ?? 1.5);
};

/**
 * The current data, sampled for the current zoom level.
 *
 * The sampler extends its previous result rather than re-simplifying
 * everything, so a live update stays proportional to what arrived rather than
 * to the size of the history.
 *
 * @returns {Object} `segments` and `pointsByUser`, sampled where worthwhile
 */
const sampledData = () => {
  const data = locationStore.mapGeoData;
  const tolerance = currentTolerance();
  bench.mark("map:sample");
  const result = sampler.sample(data, tolerance);
  bench.measure("map:sample", data.count);
  return result;
};

/**
 * The bounds the drawn geometry is currently culled to, or null when
 * everything is being drawn.
 *
 * Held rather than recomputed per builder so that every source in one update
 * is culled to the same extent, and so `moveend` can tell whether the map has
 * left what was last drawn.
 */
let activeCull: Bounds | null = null;

/**
 * The current viewport, in the order the rest of the app uses.
 *
 * @returns Viewport bounds, or null before the map exists
 */
const viewportBounds = (): Bounds | null => {
  if (!map) return null;
  const b = map.getBounds();
  return {
    minLng: b.getWest(),
    minLat: b.getSouth(),
    maxLng: b.getEast(),
    maxLat: b.getNorth(),
  };
};

/**
 * The bounds to cull the drawn geometry to for the current view.
 *
 * Null means draw everything, which is both the configured-off case and the
 * case where culling would achieve nothing: a small history, or one that
 * already fits on screen. Returning null there matters because the builders
 * then hand their coordinate arrays to MapLibre by reference, with no copy.
 *
 * @returns Bounds to cull to, or null to draw everything
 */
const cullBounds = (): Bounds | null => {
  const culling = config.map.culling || {};
  if (!map || culling.enabled === false) return null;

  const data = locationStore.mapGeoData;
  if (data.count < (culling.minPoints ?? 5000)) return null;

  // A history that crosses the antimeridian carries longitudes outside the
  // normal range, which the viewport never does, so culling to the viewport
  // would drop the far side of the crossing. Rare enough to simply not cull.
  if (
    data.bounds !== null &&
    (data.bounds.minLng < -180 || data.bounds.maxLng > 180)
  ) {
    return null;
  }

  const view = viewportBounds();
  // A viewport straddling the antimeridian comes back wrapped, with a west
  // edge east of its east edge. Culling to it would reject everything, so
  // draw the lot instead.
  if (view === null || view.minLng > view.maxLng) return null;

  const padded = padBounds(view, culling.padding ?? 0.5);
  return data.bounds !== null && containsBounds(padded, data.bounds)
    ? null
    : padded;
};

/**
 * Whether a user's geometry should be left off the map.
 *
 * The stale filter drops a user's marker; their tracks, points and POIs go
 * with it. Applied here, after sampling, rather than to the sampler's input:
 * the sampler invalidates its cache on the identity of the arrays it is
 * given, so filtering upstream would force a full re-sample on every update.
 *
 * @param user Username
 * @returns True if the user's geometry should be hidden
 */
const isHiddenUser = (user: User): boolean =>
  locationStore.staleFilteredUsers.has(user);

const getLinesGeoJSON = (): FeatureCollection => {
  bench.mark("geojson:lines");
  const features: GeoJSON.Feature[] = [];
  sampledData().segments.forEach((segment) => {
    if (segment.coordinates.length < 2 || isHiddenUser(segment.user)) return;
    const color = locationStore.userColor(segment.user);
    // A culled track can leave and re-enter the viewport, so one segment can
    // become several features.
    const runs = activeCull
      ? cullPath(segment.coordinates, activeCull)
      : [segment.coordinates];
    runs.forEach((coordinates) =>
      features.push({
        type: "Feature",
        properties: { color },
        geometry: { type: "LineString", coordinates },
      })
    );
  });
  bench.measure("geojson:lines", features.length);
  return { type: "FeatureCollection", features };
};

/**
 * One MultiPoint feature per user rather than one Point feature per location.
 *
 * MapLibre renders every coordinate of a MultiPoint for both circle and
 * heatmap layers, and colour is a per-user property, so this collapses what
 * used to be one object per location into one object per user.
 */
const getUserPointsGeoJSON = (): FeatureCollection => {
  bench.mark("geojson:userPoints");
  const features: GeoJSON.Feature[] = [];
  let count = 0;
  sampledData().pointsByUser.forEach((points, user) => {
    if (points.length === 0 || isHiddenUser(user)) return;
    const coordinates = activeCull ? cullPoints(points, activeCull) : points;
    if (coordinates.length === 0) return;
    count += coordinates.length;
    features.push({
      type: "Feature",
      properties: { color: locationStore.userColor(user) },
      geometry: { type: "MultiPoint", coordinates },
    });
  });
  bench.measure("geojson:userPoints", count);
  return { type: "FeatureCollection", features };
};

/** Name a point of interest's thumbnail is registered with the map under. */
const poiImageId = ({ track, index }: PoiMarker): string =>
  `poi-image:${track.user}/${track.device}/${track.tst[index]}`;

const getPoiGeoJSON = (): FeatureCollection => {
  bench.mark("geojson:poi");
  const cull = activeCull;
  // The position in the list identifies the point when it is clicked.
  const features = locationStore.mapGeoData.pois
    .map((poi, id) => ({ poi, id }))
    .filter(
      ({ poi }) =>
        !isHiddenUser(poi.user) &&
        (cull === null ||
          (poi.coordinate[0] >= cull.minLng &&
            poi.coordinate[0] <= cull.maxLng &&
            poi.coordinate[1] >= cull.minLat &&
            poi.coordinate[1] <= cull.maxLat))
    )
    .map(
      ({ poi, id }): GeoJSON.Feature => ({
        type: "Feature",
        properties: {
          id,
          poi: poi.poi,
          color: locationStore.userColor(poi.user),
          // Left out until it is drawn, as the map complains otherwise.
          ...(map?.hasImage(poiImageId(poi)) && { image: poiImageId(poi) }),
        },
        geometry: { type: "Point", coordinates: poi.coordinate },
      })
    );
  bench.measure("geojson:poi", features.length);
  return { type: "FeatureCollection", features };
};

// Images that could not be read, so that they are not tried again.
const brokenPoiImages = new Set<string>();

/**
 * Draw the thumbnails of the points of interest that do not have one on the
 * map yet, and remove those no longer needed.
 */
const updatePoiImages = async () => {
  const currentMap = map;
  if (!currentMap) return;
  const missing: Promise<boolean>[] = [];
  const needed = new Set<string>();
  locationStore.mapGeoData.pois.forEach((poi) => {
    const image = poi.track.images.get(poi.index)?.image;
    const id = poiImageId(poi);
    if (!image || needed.has(id)) return;
    needed.add(id);
    if (currentMap.hasImage(id) || brokenPoiImages.has(id)) return;
    missing.push(
      drawThumbnail(image, locationStore.userColor(poi.user)).then((drawn) => {
        if (!drawn) {
          brokenPoiImages.add(id);
          return false;
        }
        // The map may have been removed, be changing its style, or have got
        // the same image from another update in the meantime.
        if (!map?.getSource("history-poi") || map.hasImage(id)) return false;
        map.addImage(id, drawn, { pixelRatio: THUMBNAIL_PIXEL_RATIO });
        return true;
      })
    );
  });
  currentMap.listImages().forEach((id) => {
    if (id.startsWith("poi-image:") && !needed.has(id)) {
      currentMap.removeImage(id);
    }
  });

  const added = await Promise.all(missing);
  if (!added.includes(true)) return;
  const source = map?.getSource("history-poi") as GeoJSONSource | undefined;
  source?.setData(getPoiGeoJSON());
};

/** Show the fog where nobody has been, or hide it if it is turned off. */
const updateFog = () => {
  if (!locationStore.layers.fog) {
    fog?.hide();
    return;
  }
  const cull = activeCull;
  const paths: Coordinate[][] = [];
  const { segments, pointsByUser } = sampledData();
  segments.forEach(({ user, coordinates }) => {
    if (isHiddenUser(user)) return;
    paths.push(...(cull ? cullPath(coordinates, cull) : [coordinates]));
  });
  // Points clear the fog on their own as well, since not all are on a line.
  pointsByUser.forEach((points, user) => {
    if (isHiddenUser(user)) return;
    const drawn = cull ? cullPoints(points, cull) : points;
    drawn.forEach((point) => paths.push([point]));
  });
  fog?.show(paths, {
    // Dark fog would not show on the dark map.
    color: isDark.value ? "rgb(100 116 139 / 0.5)" : "rgb(31 41 55 / 0.65)",
    radius: config.map.fog.radius,
  });
};

const createGeoJSONCircle = (
  center: Coordinate,
  radiusInMeters: number,
  points = 64
): GeoJSON.Polygon => {
  const coords = { latitude: center[1], longitude: center[0] };
  const km = radiusInMeters / 1000;
  const ret = [];
  const distanceX = km / (111.32 * Math.cos((coords.latitude * Math.PI) / 180));
  const distanceY = km / 110.574;

  for (let i = 0; i < points; i++) {
    const theta = (i / points) * (2 * Math.PI);
    const x = distanceX * Math.cos(theta);
    const y = distanceY * Math.sin(theta);
    ret.push([coords.longitude + x, coords.latitude + y]);
  }
  ret.push(ret[0]); // close the polygon
  return { type: "Polygon", coordinates: [ret] };
};

const getAccuracyCirclesGeoJSON = (): FeatureCollection => {
  bench.mark("geojson:accuracyCircles");
  const features = locationStore.filteredLastLocations
    .filter((l) => l.acc && l.username)
    .map((l): GeoJSON.Feature => ({
      type: "Feature",
      properties: { color: locationStore.userColor(l.username as User) },
      geometry: createGeoJSONCircle([l.lon, l.lat], l.acc as number),
    }));
  bench.measure("geojson:accuracyCircles", features.length);
  return { type: "FeatureCollection", features };
};

/**
 * Build a small triangular arrow as an SDF image.
 *
 * Drawing the arrow as an image rather than a text glyph avoids depending on
 * which characters the map style's fonts happen to provide. As an SDF, its
 * colour can be driven from the feature's own `color` property.
 *
 * @param {Number} [size] Image size in pixels
 * @returns {Object} Image in the shape `map.addImage` expects
 */
const createArrowImage = (size = 24) => {
  const data = new Uint8Array(size * size * 4);
  const half = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // A triangle pointing along +x, which is the direction of travel once
      // MapLibre aligns the symbol to the line.
      const along = x / size;
      const across = Math.abs(y - half) / half;
      const inside = along < 0.85 && across <= 1 - along * 1.05;
      const offset = (y * size + x) * 4;
      data[offset] = 255;
      data[offset + 1] = 255;
      data[offset + 2] = 255;
      data[offset + 3] = inside ? 255 : 0;
    }
  }

  return { width: size, height: size, data };
};

/**
 * Zoom levels and the radius history points are drawn at there, in pixels.
 * Shared by the layer's paint and the click tolerance.
 */
const HISTORY_POINT_RADIUS_STOPS: [number, number][] = [
  [6, 1.5],
  [12, 2.5],
  [16, config.map.circleMarker?.radius || 4],
];

/**
 * Radius history points are drawn at for a zoom level.
 *
 * @param zoom Map zoom level
 * @returns Radius in pixels
 */
const historyPointRadius = (zoom: number): number => {
  const stops = HISTORY_POINT_RADIUS_STOPS;
  if (zoom <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [z0, r0] = stops[i - 1];
    const [z1, r1] = stops[i];
    if (zoom <= z1) return r0 + ((zoom - z0) / (z1 - z0)) * (r1 - r0);
  }
  return stops[stops.length - 1][1];
};

const initSourcesAndLayers = () => {
  if (!map) return;
  if (map.getSource("history-lines")) return;

  activeCull = cullBounds();

  const { layers } = locationStore;
  const visible = (shown: boolean) => ({
    visibility: (shown ? "visible" : "none") as "visible" | "none",
  });

  // Images do not survive a style change, so this runs alongside the sources.
  if (!map.hasImage("direction-arrow")) {
    map.addImage("direction-arrow", createArrowImage(), { sdf: true });
  }

  // Track lines.
  map.addSource("history-lines", { type: "geojson", data: getLinesGeoJSON() });
  map.addLayer({
    id: "history-lines-layer",
    type: "line",
    source: "history-lines",
    layout: {
      "line-join": "round",
      "line-cap": "round",
      ...visible(layers.line),
    },
    paint: {
      "line-color": ["get", "color"],
      "line-width": config.map.polyline?.weight || 3,
      "line-opacity": config.map.polyline?.opacity || 0.8,
    },
  });

  // Arrows showing the direction of travel, riding on the line source.
  map.addLayer({
    id: "history-arrows-layer",
    type: "symbol",
    source: "history-lines",
    layout: {
      ...visible(layers.line && config.map.directionArrows),
      "symbol-placement": "line",
      "symbol-spacing": 100,
      "icon-image": "direction-arrow",
      "icon-size": 0.45,
      "icon-rotation-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
    paint: {
      "icon-color": ["get", "color"],
      "icon-halo-color": "#ffffff",
      "icon-halo-width": 0.6,
    },
  });

  // The history points and the heatmap are the same coordinates rendered two
  // ways, so they share a single source and are uploaded to the GPU once.
  map.addSource("history-points", {
    type: "geojson",
    data: getUserPointsGeoJSON(),
  });
  map.addLayer({
    id: "history-heatmap-layer",
    type: "heatmap",
    source: "history-points",
    layout: visible(layers.heatmap),
    paint: {
      "heatmap-weight": 1,
      "heatmap-intensity": 1,
      "heatmap-color": [
        "interpolate",
        ["linear"],
        ["heatmap-density"],
        0,
        "rgba(33,102,172,0)",
        0.2,
        "rgb(103,169,207)",
        0.4,
        "rgb(209,229,240)",
        0.6,
        "rgb(253,219,199)",
        0.8,
        "rgb(239,138,98)",
        1,
        config.primaryColor || "rgb(178,24,43)",
      ],
      "heatmap-radius": config.map.heatmap?.radius || 15,
      "heatmap-opacity": 0.8,
    },
  });

  // Accuracy circles around the last known locations.
  map.addSource("accuracy-circles", {
    type: "geojson",
    data: getAccuracyCirclesGeoJSON(),
  });
  map.addLayer({
    id: "accuracy-circles-layer",
    type: "fill",
    source: "accuracy-circles",
    layout: visible(layers.last),
    paint: {
      "fill-color": ["get", "color"],
      "fill-opacity": config.map.circle?.fillOpacity || 0.2,
    },
  });
  map.addLayer({
    id: "accuracy-circles-outline",
    type: "line",
    source: "accuracy-circles",
    layout: visible(layers.last),
    paint: {
      "line-color": ["get", "color"],
      "line-width": 1,
      "line-opacity": 0.5,
    },
  });

  map.addLayer({
    id: "history-points-layer",
    type: "circle",
    source: "history-points",
    layout: visible(layers.points),
    paint: {
      // Dense tracks turn into a solid mass at low zoom when every point is
      // drawn at full size with a white outline, so both shrink as you zoom
      // out and the outline disappears entirely.
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        ...HISTORY_POINT_RADIUS_STOPS.flat(),
      ],
      "circle-color": ["get", "color"],
      "circle-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0.55, 14, 1],
      "circle-stroke-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        11,
        0,
        14,
        1,
      ],
      "circle-stroke-color": "#ffffff",
    },
  });

  // Points of interest carry a per-point label, so they stay individual
  // features in their own source.
  map.addSource("history-poi", { type: "geojson", data: getPoiGeoJSON() });
  map.addLayer({
    id: "history-poi-layer",
    type: "circle",
    source: "history-poi",
    layout: visible(layers.poi),
    paint: {
      "circle-radius": config.map.poiMarker?.radius || 12,
      "circle-color": ["get", "color"],
      "circle-opacity": config.map.poiMarker?.fillOpacity || 0.4,
      "circle-stroke-width": 2,
      "circle-stroke-color": ["get", "color"],
    },
  });
  map.addLayer({
    id: "history-poi-image-layer",
    type: "symbol",
    source: "history-poi",
    filter: ["has", "image"],
    // Where thumbnails would overlap, only the circles below them are shown.
    layout: { ...visible(layers.poi), "icon-image": ["get", "image"] },
  });
  map.addLayer({
    id: "history-poi-label-layer",
    type: "symbol",
    source: "history-poi",
    layout: {
      ...visible(layers.poi),
      "text-field": ["get", "poi"],
      "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
      "text-size": 12,
      "text-offset": [
        "case",
        ["has", "image"],
        ["literal", [0, -2.4]],
        ["literal", [0, -1.5]],
      ],
      "text-anchor": "bottom",
    },
    paint: {
      "text-color": "#000000",
      "text-halo-color": "#ffffff",
      "text-halo-width": 2,
    },
  });
};

/**
 * Push the current data to the map.
 *
 * `map.isStyleLoaded()` is false whenever MapLibre has pending source or tile
 * work, not merely before the initial style load, so guarding on it silently
 * dropped updates on large data sets. What actually matters is whether our own
 * sources exist yet; those are created by `initSourcesAndLayers` on style load.
 */
const updateGeoJSON = () => {
  const currentMap = map;
  if (!currentMap || !currentMap.getSource("history-lines")) return;
  bench.mark("map:updateGeoJSON");

  // Decided once per update so that every source is culled to the same
  // extent, and so `moveend` can tell what the drawn data covers.
  activeCull = cullBounds();

  const { layers } = locationStore;
  const setData = (
    sourceId: string,
    name: string,
    build: () => FeatureCollection
  ) => {
    const source = currentMap.getSource(sourceId) as
      | GeoJSONSource
      | undefined;
    if (!source) return;
    const data = build();
    bench.time(`map:setData:${name}`, () => source.setData(data));
  };

  setData("history-lines", "lines", getLinesGeoJSON);
  setData("history-points", "points", getUserPointsGeoJSON);
  setData("history-poi", "poi", getPoiGeoJSON);
  setData("accuracy-circles", "accuracyCircles", getAccuracyCirclesGeoJSON);
  bench.time("map:fog", updateFog);
  updatePoiImages();

  const visibility = {
    "history-lines-layer": layers.line,
    "history-arrows-layer": layers.line && config.map.directionArrows,
    "history-heatmap-layer": layers.heatmap,
    "history-points-layer": layers.points,
    "history-poi-layer": layers.poi,
    "history-poi-image-layer": layers.poi,
    "history-poi-label-layer": layers.poi,
    "accuracy-circles-layer": layers.last,
    "accuracy-circles-outline": layers.last,
  };
  (Object.keys(visibility) as (keyof typeof visibility)[]).forEach((layerId) => {
    if (currentMap.getLayer(layerId)) {
      currentMap.setLayoutProperty(
        layerId,
        "visibility",
        visibility[layerId] ? "visible" : "none"
      );
    }
  });

  bench.measure("map:updateGeoJSON");
};

/**
 * The extent of the geometry currently drawn, ignoring hidden users.
 *
 * @returns Bounds, or null when nothing is drawn
 */
const drawnBounds = (): Bounds | null => {
  const data = sampledData();
  let minLat = Infinity;
  let minLng = Infinity;
  let maxLat = -Infinity;
  let maxLng = -Infinity;

  const extend = (coordinates: Coordinate[]) => {
    for (const [lng, lat] of coordinates) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  };

  data.segments.forEach((segment) => {
    if (!isHiddenUser(segment.user)) extend(segment.coordinates);
  });
  data.pointsByUser.forEach((coordinates, user) => {
    if (!isHiddenUser(user)) extend(coordinates);
  });

  return minLat === Infinity ? null : { minLat, minLng, maxLat, maxLng };
};

let isFirstFitView = true;

const fitView = () => {
  if (!map) return;
  bench.mark("map:fitView");
  const { layers } = locationStore;
  // Bounds come from the single derivation pass, so fitting no longer walks
  // every point. They cover every user though, so when the stale filter is
  // excluding someone they have to be recomputed from what is actually drawn
  // - otherwise fitting would zoom out to include a track that is not there.
  // That walk is confined to the case where the filter is doing something,
  // and runs over the sampled geometry rather than the raw history.
  const bounds =
    locationStore.staleFilteredUsers.size > 0
      ? drawnBounds()
      : locationStore.mapGeoData.bounds;

  if (
    (layers.line ||
      layers.points ||
      layers.poi ||
      layers.heatmap ||
      layers.fog) &&
    bounds !== null
  ) {
    map.fitBounds(
      [
        [bounds.minLng, bounds.minLat],
        [bounds.maxLng, bounds.maxLat],
      ],
      { padding: 50, animate: !isFirstFitView }
    );
    isFirstFitView = false;
  } else if (layers.last && locationStore.lastLocations.length > 0) {
    const lastBounds = new maplibregl.LngLatBounds();
    locationStore.lastLocations.forEach((l) =>
      lastBounds.extend([l.lon, l.lat])
    );
    map.fitBounds(lastBounds, {
      padding: 50,
      maxZoom: config.map.maxNativeZoom || 16,
      animate: !isFirstFitView,
    });
    isFirstFitView = false;
  }
  bench.measure("map:fitView");
};

// MapLibre draws one unit system per scale bar, so showing both means two
// controls. They are held here so a change to the units setting can replace
// them rather than accumulate.
let scaleControls: InstanceType<typeof MapLibreGL.ScaleControl>[] = [];

/**
 * Add, remove or replace the scale bars to match the configuration.
 *
 * `metric` and `imperial` are null by default, meaning "follow the `units`
 * setting"; either can be set explicitly to show or hide that bar regardless
 * of it.
 */
const syncScaleControls = () => {
  if (!map) return;
  const currentMap = map;

  scaleControls.forEach((control) => currentMap.removeControl(control));
  scaleControls = [];

  const scale = config.map.controls?.scale ?? {};
  const units = getUnitSystem(locationStore.units);
  const wanted: ("metric" | "imperial")[] = [];
  if (scale.metric ?? units === "metric") wanted.push("metric");
  if (scale.imperial ?? units === "imperial") wanted.push("imperial");

  wanted.forEach((unit) => {
    const control = new maplibregl.ScaleControl({
      unit,
      maxWidth: scale.maxWidth ?? 100,
    });
    // Bottom right, stacked above the attribution: bottom left is where the
    // user legend sits.
    currentMap.addControl(control, "bottom-right");
    scaleControls.push(control);
  });
};

/** How far outside a history point's circle a click still counts, in pixels. */
const HISTORY_POINT_CLICK_PADDING = 3;

let historyPopup: MapLibrePopup | null = null;
let historyPopupUser: User | null = null;
let historyPopupAccuracy: number | undefined;

/** Close the open history-point popup, if any. */
const closeHistoryPopup = (): void => {
  historyPopup?.remove();
};

/**
 * Open the popup for a history point or a point of interest.
 *
 * Battery is not kept in the history, so its row is hidden, and the popup
 * looks up the address itself.
 *
 * @param location Location to describe
 * @param coordinate Where it is drawn
 */
const openHistoryPopup = (
  location: OTLocation,
  coordinate: Coordinate
): void => {
  const { username: user, device } = location;
  if (!map || !user || !device) return;
  closeHistoryPopup();

  const popupContainer = document.createElement("div");
  const popupVnode = h(LDeviceLocationPopup, {
    ...getPopupProps(user, device, location),
    // Absent rather than zero, so the popup hides the rows.
    battery: location.batt,
    batteryStatus: location.bs,
    speed: location.vel,
    poi: location.poi,
    image: location.image,
    imageName: location.imagename,
  });
  popupVnode.appContext = instance.appContext;
  render(popupVnode, popupContainer);

  const popup = new maplibregl.Popup({
    offset: 12,
    className: "maplibre-popup-custom",
    maxWidth: "min(20rem, calc(100vw - 2rem))",
  })
    .setLngLat(coordinate)
    .setDOMContent(popupContainer);
  // Also fires when the user closes it, so the component is always unmounted.
  popup.on("close", () => {
    render(null, popupContainer);
    if (historyPopup === popup) {
      historyPopup = null;
      historyPopupUser = null;
    }
  });
  popup.addTo(map);

  historyPopup = popup;
  historyPopupUser = user;
  historyPopupAccuracy = location.acc;
};

/**
 * Open the popup for the history point under a click, if there is one.
 *
 * @param e Click on the points layer
 */
const onHistoryPointClick = (e: MapLayerMouseEvent): void => {
  if (!map) return;
  // Clicks on a marker reach the map as well, and the newest history point
  // usually sits right beneath one. The marker opens its own popup.
  const target = e.originalEvent.target;
  if (target instanceof Element && target.closest(".maplibregl-marker")) return;

  const currentMap = map;
  const match = findNearestLocation(locationStore.locationHistory, {
    click: [e.lngLat.lng, e.lngLat.lat],
    tolerance:
      historyPointRadius(currentMap.getZoom()) + HISTORY_POINT_CLICK_PADDING,
    project: (coordinate) => currentMap.project(coordinate),
    isFiltered: locationStore.isFiltered,
    isHidden: isHiddenUser,
  });
  const location = match?.track.at(match.index);
  if (match && location) openHistoryPopup(location, match.coordinate);
};

/**
 * Open the popup for the point of interest that was clicked.
 *
 * @param e Click on one of the layers showing them
 */
const onPoiClick = (e: MapLayerMouseEvent): void => {
  const target = e.originalEvent.target;
  if (target instanceof Element && target.closest(".maplibregl-marker")) return;
  const poi = locationStore.mapGeoData.pois[e.features?.[0]?.properties.id];
  const location = poi?.track.at(poi.index);
  if (location) openHistoryPopup(location, poi.coordinate);
};

let placeMenu: MapLibrePopup | null = null;
let placeMarker: MapLibreMarker | null = null;

/** Close the menu of a place, if it is open. */
const closePlaceMenu = (): void => {
  placeMenu?.remove();
  placeMenu = null;
};

/**
 * Open the menu of a place on the map.
 *
 * All there is to choose depends on the recorder, so with most recorders there
 * is no menu.
 *
 * @param lngLat Place that was right-clicked or held
 */
const openPlaceMenu = (lngLat: LngLat): void => {
  closePlaceMenu();
  if (!map || !locationStore.canSearchVisits) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className =
    "px-3 py-2 text-sm font-medium text-gray-800 rounded-lg hover:bg-gray-100 cursor-pointer";
  button.textContent = t("visits.title");
  button.addEventListener("click", () => {
    closePlaceMenu();
    const { lat, lng } = lngLat.wrap();
    locationStore.visitPlace = { lat, lng };
  });

  placeMenu = new maplibregl.Popup({
    className: "maplibre-popup-custom",
    closeButton: false,
    // Lifting the finger that opened it can count as a click.
    closeOnClick: false,
  })
    .setLngLat(lngLat)
    .setDOMContent(button)
    .addTo(map);
};

/** How long to hold a finger on the map for the menu, in milliseconds. */
const LONG_PRESS = 500;

/**
 * Open the menu of a place on right-click, or when holding a finger there.
 *
 * @param target Map to listen on
 */
const listenForPlaceMenu = (target: MapLibreMap): void => {
  let timer: number | undefined;
  let held = false;
  const cancel = () => window.clearTimeout(timer);

  // Some browsers send this for a long press as well, but not on iOS.
  target.on("contextmenu", (e) => {
    cancel();
    openPlaceMenu(e.lngLat);
  });
  target.on("touchstart", (e) => {
    cancel();
    held = false;
    if (e.points.length !== 1) return;
    timer = window.setTimeout(() => {
      held = true;
      openPlaceMenu(e.lngLat);
    }, LONG_PRESS);
  });
  target.on("touchmove", cancel);
  target.on("touchend", cancel);
  target.on("touchcancel", cancel);
  target.on("movestart", cancel);
  target.on("click", () => {
    if (!held) closePlaceMenu();
    held = false;
  });
};

/** Mark the place that is being asked about. */
const renderPlaceMarker = (): void => {
  placeMarker?.remove();
  placeMarker = null;
  const place = locationStore.visitPlace;
  if (map && place) {
    placeMarker = new maplibregl.Marker({ color: "#dc2626" })
      .setLngLat(place)
      .addTo(map);

    // The results cover the lower part of the map, so keep the marker above.
    const { clientHeight } = map.getContainer();
    if (map.project(place).y > clientHeight * 0.3) {
      map.easeTo({ center: place, offset: [0, -0.25 * clientHeight] });
    }
  }
};

onMounted(async () => {
  if (!webglSupported) return;

  // Resolves immediately once `main.js`'s warm-up fetch has landed.
  maplibregl = (await import("maplibre-gl")).default;

  // The component can be torn down while the chunk is in flight.
  if (!mapContainer.value) return;

  map = new maplibregl.Map({
    container: mapContainer.value,
    style: currentStyle.value,
    // The store guarantees numbers here.
    center: [locationStore.map.center.lng, locationStore.map.center.lat],
    zoom: locationStore.map.zoom,
  });

  // On touch devices pinch-zoom is the natural gesture, and these buttons only
  // take up a corner of an already small map.
  if (!window.matchMedia("(pointer: coarse)").matches) {
    map.addControl(new maplibregl.NavigationControl(), "top-left");
  }

  syncScaleControls();
  listenForPlaceMenu(map);
  fog = createFog(map);

  if (bench.isEnabled()) {
    // The benchmark runner needs to wait for the style before measuring.
    window.__otMap = map;
  }

  map.on("style.load", () => {
    initSourcesAndLayers();
    updateGeoJSON();
    fitView();
  });

  map.on("click", () => {
    locationStore.isMobileNavOpen = false;
  });

  // Layer events only fire while the layer is visible and a circle is hit.
  map.on("click", "history-points-layer", onHistoryPointClick);
  // Registered later, so that a point of interest wins over the history point
  // it also is.
  const poiLayers = ["history-poi-layer", "history-poi-image-layer"];
  map.on("click", poiLayers, onPoiClick);
  const clickable = ["history-points-layer", ...poiLayers];
  map.on("mousemove", clickable, (e) => {
    e.target.getCanvas().style.cursor = "pointer";
  });
  map.on("mouseleave", clickable, (e) => {
    e.target.getCanvas().style.cursor = "";
  });

  map.on("load", () => {
    renderMarkers();
    initSourcesAndLayers();
    updateGeoJSON();
    fitView();
  });

  // Sampling is tied to the zoom level, so redraw when it changes enough to
  // change the tolerance.
  let lastSampledZoom: number | null = null;
  const created = map;
  created.on("zoomend", () => {
    const zoom = Math.floor(created.getZoom());
    if (zoom === lastSampledZoom) return;
    lastSampledZoom = zoom;
    // Filtering again publishes new data, which redraws the map by itself.
    if (!locationStore.setFilterZoom(zoom)) updateGeoJSON();
  });

  // Culling is tied to the viewport, so redraw when the map leaves what was
  // drawn for it. The cull bounds are padded, so an ordinary small pan stays
  // inside them and costs nothing.
  created.on("moveend", () => {
    const drawn = activeCull;
    if (drawn === null) {
      // Everything is on screen, or culling is off. Only redraw if that has
      // stopped being true.
      if (cullBounds() !== null) updateGeoJSON();
      return;
    }
    const view = viewportBounds();
    if (view !== null && !containsBounds(drawn, view)) updateGeoJSON();
  });
});

// The scale bar follows the units setting unless the configuration overrides
// it, so it has to be rebuilt when that changes.
watch(() => locationStore.units, syncScaleControls);

watch(currentStyle, (newStyle) => {
  if (map) {
    map.setStyle(newStyle);
  }
});

// `lastLocations` is a shallowRef holding one entry per device, so a plain
// watcher on the derived getter is enough - no deep traversal required.
watch(() => locationStore.filteredLastLocations, renderMarkers);

// `mapGeoData` is rebuilt whenever the underlying shallowRef is triggered, so
// identity comparison is sufficient here. Deep watching it would walk the
// entire data set on every single update.
watch(() => locationStore.mapGeoData, updateGeoJSON);

// Watched on membership rather than identity: the getter returns a fresh Set
// on every recompute, and it recomputes whenever a last location arrives, so
// watching the Set itself would redraw twice for every live point. Toggling
// the filter also fires the `layers` watcher below, but a user can cross the
// staleness threshold with no other change.
watch(
  () => [...locationStore.staleFilteredUsers].sort().join("\u0000"),
  updateGeoJSON
);

// Layer visibility is a small object of booleans, so deep watching is cheap.
watch(() => locationStore.layers, updateGeoJSON, { deep: true });

watch(() => locationStore.fitViewToggle, fitView);

// Only re-fit when the history is replaced wholesale. Re-fitting on every live
// append would drag the map out from under the user, and is what
// `onLocationChange.fitView` exists to opt into.
watch(() => locationStore.historyReloadVersion, fitView);
watch(
  () => locationStore.lastLocations,
  () => {
    if (config.onLocationChange?.fitView) fitView();
  }
);

watch(() => locationStore.playbackPoint, renderPlaybackMarker);

// A history popup must not outlive the point it describes.
watch(
  () => [
    locationStore.layers.points,
    locationStore.layers.poi,
    locationStore.historyReloadVersion,
    locationStore.minAccuracy,
    locationStore.maxSpeed,
  ],
  closeHistoryPopup
);
watch(
  () => locationStore.drawnMinAccuracy,
  (threshold) => {
    if (threshold !== null && (historyPopupAccuracy ?? 0) > threshold) {
      closeHistoryPopup();
    }
  }
);
watch(
  () => locationStore.staleFilteredUsers,
  () => {
    if (historyPopupUser && isHiddenUser(historyPopupUser)) closeHistoryPopup();
  }
);

watch(() => locationStore.visitPlace, renderPlaceMarker);

onUnmounted(() => {
  closeHistoryPopup();
  if (map) map.remove();
  activeMarkers.forEach((data) => render(null, data.popupContainer));
});
</script>

<style>
.maplibre-popup-custom .maplibregl-popup-content {
  padding: 0;
  border-radius: 0.5rem;
  box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);
}

/* MapLibre's close button is an unstyled 12px glyph pinned to the corner with
   no padding of its own. That is just about workable against the library's
   default content padding; against ours, which is zero, it lands on the
   border radius and all but disappears. Give it a real target and something
   to see. */
.maplibre-popup-custom .maplibregl-popup-close-button {
  display: flex;
  align-items: center;
  justify-content: center;
  top: 0.25rem;
  right: 0.25rem;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 9999px;
  font-size: 1.25rem;
  line-height: 1;
  background-color: #f3f4f6;
  color: #4b5563;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
}

.maplibre-popup-custom .maplibregl-popup-close-button:hover {
  background-color: #e5e7eb;
  color: #111827;
}

/* MapLibre focuses this when the popup opens (`focusAfterOpen`), and Chrome
   treats that as focus-visible even when the popup was opened by a mouse
   click - so this ring shows on every popup, not only for keyboard users.
   That is why the button carries its own background above rather than
   relying on the ring to be seen: the ring is then a small addition to
   something already legible, instead of the only thing marking the corner. */
.maplibre-popup-custom .maplibregl-popup-close-button:focus-visible {
  outline: 2px solid var(--color-primary, #3f51b5);
  outline-offset: 1px;
  color: #111827;
}

.playback-popup .maplibregl-popup-content {
  padding: 6px 10px;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  text-align: center;
  color: #111827; /* Force dark text in light mode */
}

/* Dark Mode Playback Popup */
html.dark .playback-popup .maplibregl-popup-content {
  background-color: #1f2937;
  color: #f9fafb;
}
html.dark .playback-popup.maplibregl-popup-anchor-top .maplibregl-popup-tip,
html.dark
  .playback-popup.maplibregl-popup-anchor-top-left
  .maplibregl-popup-tip,
html.dark
  .playback-popup.maplibregl-popup-anchor-top-right
  .maplibregl-popup-tip {
  border-bottom-color: #1f2937;
}
html.dark .playback-popup.maplibregl-popup-anchor-bottom .maplibregl-popup-tip,
html.dark
  .playback-popup.maplibregl-popup-anchor-bottom-left
  .maplibregl-popup-tip,
html.dark
  .playback-popup.maplibregl-popup-anchor-bottom-right
  .maplibregl-popup-tip {
  border-top-color: #1f2937;
}
html.dark .playback-popup.maplibregl-popup-anchor-left .maplibregl-popup-tip {
  border-right-color: #1f2937;
}
html.dark .playback-popup.maplibregl-popup-anchor-right .maplibregl-popup-tip {
  border-left-color: #1f2937;
}
</style>
