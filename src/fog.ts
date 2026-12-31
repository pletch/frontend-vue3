/**
 * Fog of war: covers the map except for where a track has been.
 *
 * Drawn on a canvas on top of the map. Erasing wide lines from a filled canvas
 * handles overlapping tracks for free, where a layer of the map itself would
 * need one polygon with all of them cut out.
 */

import type { Map as MapLibreMap } from "maplibre-gl";
import type { Coordinate } from "@/geo";

/** Meters around the globe at the equator. */
const CIRCUMFERENCE = 40075016.686;
/** Size of the world at zoom 0, in pixels. */
const WORLD_SIZE = 512;
/** Least radius to clear, in pixels, so that tracks show when zoomed out. */
const MIN_RADIUS = 8;
/** Erased from wide to narrow, for a soft edge. */
const PASSES = [
  { width: 1, alpha: 0.4 },
  { width: 0.85, alpha: 0.5 },
  { width: 0.7, alpha: 1 },
];

/** A position in the Mercator projection, 0 to 1 across the world. */
type WorldPoint = [number, number];

/** Where the map is looking. */
export interface FogView {
  width: number;
  height: number;
  center: Coordinate;
  zoom: number;
  /** Degrees clockwise from north. */
  bearing: number;
  /** Degrees from looking straight down. */
  pitch: number;
  /** Vertical field of view in degrees. */
  fov: number;
}

/** A position on screen, with its depth relative to the center's. */
interface Projected {
  /** Position on the ground, in pixels right and ahead of the center. */
  right: number;
  ahead: number;
  depth: number;
}

/** A line on screen, as x and y of both ends. */
export type ScreenLine = [number, number, number, number];

/** Nothing closer to the camera than this is drawn, relative to the center. */
const NEAR = 0.1;

/**
 * Convert a coordinate to the Mercator projection.
 *
 * @param coordinate Longitude and latitude
 * @returns Position in the world
 */
export function toWorld([lng, lat]: Coordinate): WorldPoint {
  const sin = Math.sin((lat * Math.PI) / 180);
  return [
    lng / 360 + 0.5,
    0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
  ];
}

/**
 * Work out the radius to clear on screen.
 *
 * @param meters Radius on the ground
 * @param view Where the map is looking
 * @returns Radius in pixels
 */
export function radiusInPixels(meters: number, view: FogView): number {
  const metersPerPixel =
    (CIRCUMFERENCE * Math.cos((view.center[1] * Math.PI) / 180)) /
    (WORLD_SIZE * 2 ** view.zoom);
  return Math.max(MIN_RADIUS, meters / metersPerPixel);
}

/**
 * Project paths onto the screen, leaving out what cannot be seen.
 *
 * @param paths Paths in the world; one with a single point becomes a dot. Dots
 *   are best put last, as those on a line drawn before them are left out.
 * @param view Where the map is looking
 * @param margin How far outside the screen a line still counts, in pixels
 * @returns Lines on screen, without duplicates
 */
export function projectPaths(
  paths: WorldPoint[][],
  view: FogView,
  margin: number
): ScreenLine[] {
  const { width, height } = view;
  const scale = WORLD_SIZE * 2 ** view.zoom;
  const center = toWorld(view.center);
  const bearing = (view.bearing * Math.PI) / 180;
  const pitch = (view.pitch * Math.PI) / 180;
  const [sinBearing, cosBearing] = [Math.sin(bearing), Math.cos(bearing)];
  const [sinPitch, cosPitch] = [Math.sin(pitch), Math.cos(pitch)];
  // Distance from the camera to the center of the map.
  const distance = height / 2 / Math.tan((view.fov * Math.PI) / 360);

  const project = ([x, y]: WorldPoint, shift: number): Projected => {
    const east = (x + shift - center[0]) * scale;
    const north = (center[1] - y) * scale;
    const ahead = east * sinBearing + north * cosBearing;
    return {
      right: east * cosBearing - north * sinBearing,
      ahead,
      depth: 1 + (ahead * sinPitch) / distance,
    };
  };

  const lines: ScreenLine[] = [];
  const seen = new Set<string>();
  const add = (a: Projected, b: Projected) => {
    if (a.depth < NEAR && b.depth < NEAR) return;
    // Cut off the part behind the camera, which would come out mirrored.
    const cut = (from: Projected, to: Projected): Projected => {
      if (from.depth >= NEAR) return from;
      const t = (NEAR - from.depth) / (to.depth - from.depth);
      return {
        right: from.right + (to.right - from.right) * t,
        ahead: from.ahead + (to.ahead - from.ahead) * t,
        depth: NEAR,
      };
    };
    const [from, to] = [cut(a, b), cut(b, a)];
    const x1 = width / 2 + from.right / from.depth;
    const y1 = height / 2 - (from.ahead * cosPitch) / from.depth;
    const x2 = width / 2 + to.right / to.depth;
    const y2 = height / 2 - (to.ahead * cosPitch) / to.depth;
    if (
      Math.max(x1, x2) < -margin ||
      Math.min(x1, x2) > width + margin ||
      Math.max(y1, y2) < -margin ||
      Math.min(y1, y2) > height + margin
    ) {
      return;
    }
    // The same way is often traveled many times. Lines that differ by less
    // than a pixel or two clear the same area.
    const start = `${Math.round(x1 / 2)},${Math.round(y1 / 2)}`;
    const end = `${Math.round(x2 / 2)},${Math.round(y2 / 2)}`;
    const key = a === b ? start : `${start},${end}`;
    if (seen.has(key)) return;
    seen.add(key).add(start).add(end);
    lines.push([x1, y1, x2, y2]);
  };

  // The world repeats sideways, so draw every copy that can be in view. The
  // furthest visible point is at most this far from the center.
  const reach = view.pitch > 0 ? 0.5 : Math.hypot(width, height) / 2 / scale;
  for (const path of paths) {
    let min = Infinity;
    let max = -Infinity;
    for (const [x] of path) {
      if (x < min) min = x;
      if (x > max) max = x;
    }
    const first = Math.ceil(center[0] - reach - max);
    const last = Math.floor(center[0] + reach - min);
    for (let shift = first; shift <= last; shift++) {
      let previous = project(path[0], shift);
      if (path.length === 1) add(previous, previous);
      for (let i = 1; i < path.length; i++) {
        const next = project(path[i], shift);
        add(previous, next);
        previous = next;
      }
    }
  }
  return lines;
}

/** What the fog looks like. */
export interface FogStyle {
  /** Any CSS color, including its opacity. */
  color: string;
  /** Radius to clear around the track, in meters. */
  radius: number;
}

/** Fog covering a map. */
export interface Fog {
  /**
   * Show the fog, clearing it along the given paths.
   *
   * @param paths Paths; one with a single point clears a circle
   * @param style What the fog looks like
   */
  show(paths: Coordinate[][], style: FogStyle): void;
  hide(): void;
}

/**
 * Create fog for a map. It is hidden at first and goes away with the map.
 *
 * @param map Map to cover
 * @returns The fog
 */
export function createFog(map: MapLibreMap): Fog {
  const canvas = document.createElement("canvas");
  Object.assign(canvas.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    display: "none",
  });
  // Right above the map, which leaves markers and popups on top.
  map.getCanvas().after(canvas);
  const context = canvas.getContext("2d");

  let shown: { paths: WorldPoint[][]; style: FogStyle } | null = null;

  const draw = () => {
    if (!shown || !context) return;
    // One pixel per CSS pixel is enough for something this soft.
    const { clientWidth: width, clientHeight: height } = map.getCanvas();
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    const { lng, lat } = map.getCenter();
    const view: FogView = {
      width,
      height,
      center: [lng, lat],
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      fov: map.getVerticalFieldOfView(),
    };
    const radius = radiusInPixels(shown.style.radius, view);

    context.globalCompositeOperation = "copy";
    context.globalAlpha = 1;
    context.fillStyle = shown.style.color;
    context.fillRect(0, 0, width, height);

    const outline = new Path2D();
    for (const [x1, y1, x2, y2] of projectPaths(shown.paths, view, radius)) {
      outline.moveTo(x1, y1);
      outline.lineTo(x2, y2);
    }
    context.globalCompositeOperation = "destination-out";
    context.lineCap = "round";
    context.strokeStyle = "#000";
    for (const { width: factor, alpha } of PASSES) {
      context.globalAlpha = alpha;
      context.lineWidth = radius * 2 * factor;
      context.stroke(outline);
    }
  };

  map.on("move", draw);
  map.on("resize", draw);

  return {
    show(paths, style) {
      shown = {
        paths: paths.filter((p) => p.length > 0).map((p) => p.map(toWorld)),
        style,
      };
      canvas.style.display = "";
      draw();
    },
    hide() {
      shown = null;
      canvas.style.display = "none";
    },
  };
}
