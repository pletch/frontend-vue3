import { describe, expect, test } from "vitest";

import { projectPaths, radiusInPixels, toWorld } from "@/fog";

/** @type {import("@/fog").FogView} */
const view = {
  width: 800,
  height: 600,
  center: [5, 52],
  zoom: 12,
  bearing: 0,
  pitch: 0,
  fov: 36.87,
};

/**
 * Project paths given as coordinates.
 *
 * @param {import("@/geo").Coordinate[][]} paths Paths
 * @param {Partial<import("@/fog").FogView>} [changes] Changes to the view
 */
const project = (paths, changes = {}) =>
  projectPaths(
    paths.map((path) => path.map(toWorld)),
    { ...view, ...changes },
    20
  );

describe("projectPaths", () => {
  test("puts the center in the middle and north at the top", () => {
    const [[x1, y1, x2, y2]] = project([
      [
        [5, 52],
        [5.01, 52.01],
      ],
    ]);
    expect([x1, y1]).toEqual([400, 300]);
    expect(x2).toBeGreaterThan(400);
    expect(y2).toBeLessThan(300);
  });

  test("follows the bearing", () => {
    // Facing east, a place to the east is straight ahead.
    const [[x, y]] = project([[[5.01, 52]]], { bearing: 90 });
    expect(x).toBeCloseTo(400);
    expect(y).toBeLessThan(300);
  });

  test("leaves out what is off screen, but not lines across it", () => {
    expect(project([[[6, 52]]])).toEqual([]);
    expect(
      project([
        [
          [4, 52],
          [6, 52],
        ],
      ])
    ).toHaveLength(1);
  });

  test("leaves out repeated lines and points on them", () => {
    /** @type {import("@/geo").Coordinate[]} */
    const way = [
      [5, 52],
      [5.01, 52.01],
    ];
    expect(project([way, way, [way[0]], [way[1]]])).toHaveLength(1);
    expect(project([way, [[5.01, 51.99]]])).toHaveLength(2);
  });

  test("draws every copy of the world in view", () => {
    // 512 pixels per world on a screen of 800 shows some places twice.
    expect(project([[[180, 0]]], { center: [0, 0], zoom: 0 })).toHaveLength(2);
    // A track past the antimeridian, seen from its other side.
    expect(project([[[181, 52]]], { center: [-179, 52] })).toHaveLength(1);
  });

  test("does not mirror what is behind a tilted camera", () => {
    const tilted = { pitch: 60, zoom: 14 };
    // Far south of the view, so behind the camera.
    expect(project([[[5, 51]]], tilted)).toEqual([]);
    // A line from there still reaches the center, from below.
    const [[, y1, , y2]] = project(
      [
        [
          [5, 51],
          [5, 52],
        ],
      ],
      tilted
    );
    expect(y1).toBeGreaterThan(600);
    expect(y2).toBeCloseTo(300);
  });
});

describe("radiusInPixels", () => {
  test("follows the scale of the map, down to a minimum", () => {
    const near = radiusInPixels(200, { ...view, zoom: 16 });
    expect(radiusInPixels(200, { ...view, zoom: 17 })).toBeCloseTo(near * 2);
    expect(radiusInPixels(200, { ...view, zoom: 3 })).toBe(8);
  });
});
