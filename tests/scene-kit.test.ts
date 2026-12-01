/**
 * Scene-kit geometry: crop frame → true affine, Delaunay warp, clipping and views.
 *
 * These are the calculation parts of the overlay tab, kept free of the fitting code
 * and of any projection library.
 */
import { describe, expect, it } from 'vitest';

import {
  applyAffine,
  boundsOfPoints,
  clipPolylinesToBounds,
  composeAffine,
  createView,
  delaunayTriangles,
  dragFrame,
  frameCorners,
  frameToAffine,
  geojsonToPolylines,
  hitFrameHandle,
  hitPointIndex,
  invertAffine,
  limitWarpTarget,
  makeWarp,
  pointInFrame,
  worldFileFlipY,
  affineToWorldFile,
  worldFileToAffine,
} from '../demo/scene-kit.js';

const IMAGE = { width: 640, height: 480 };

function frame(overrides: Record<string, number> = {}) {
  return {
    cx: 1000,
    cy: 2000,
    width: 48000,
    height: 36000,
    rotation: 0,
    shear: 0,
    ...overrides,
  };
}

function close(a: number, b: number, digits = 6) {
  expect(a).toBeCloseTo(b, digits);
}

describe('frame → true affine', () => {
  it('maps the image centre to the frame centre and puts y down (yScale negative)', () => {
    const m = frameToAffine(frame(), IMAGE);
    const centre = applyAffine(m, [IMAGE.width / 2, IMAGE.height / 2]);
    close(centre[0], 1000);
    close(centre[1], 2000);
    // world file values: 75 m/px both ways, upright crop ⇒ yScale = −75
    const wf = affineToWorldFile(m);
    close(wf.xScale, 75);
    close(wf.yScale, -75);
    close(wf.xSkew, 0);
    close(wf.ySkew, 0);
  });

  it('places the corners of the pixel image on the frame corners', () => {
    const f = frame({ rotation: 0.3 });
    const m = frameToAffine(f, IMAGE);
    const corners = frameCorners(f);
    const pixelCorners = [[0, 0], [640, 0], [640, 480], [0, 480]];
    pixelCorners.forEach((pixel, index) => {
      const world = applyAffine(m, pixel);
      close(world[0], corners[index][0], 6);
      close(world[1], corners[index][1], 6);
    });
  });

  it('turns a rotation into the similarity shape xScale = −yScale, xSkew = ySkew', () => {
    const f = frame({ rotation: (8 * Math.PI) / 180 });
    const wf = affineToWorldFile(frameToAffine(f, IMAGE));
    close(wf.xScale, -wf.yScale, 9);
    close(wf.xSkew, wf.ySkew, 9);
  });

  it('turns a horizontal shear into xSkew = tan(φ)·scale', () => {
    const phi = (10 * Math.PI) / 180;
    const f = frame({ shear: phi });
    const wf = affineToWorldFile(frameToAffine(f, IMAGE));
    close(wf.xSkew, Math.tan(phi) * 75);
    close(wf.ySkew, 0);
  });

  it('inverts: pixel → world → pixel', () => {
    const m = frameToAffine(frame({ rotation: 0.2, shear: 0.1 }), IMAGE);
    const inverse = invertAffine(m);
    expect(inverse).not.toBeNull();
    for (const pixel of [[0, 0], [640, 480], [320, 240], [77, 33]]) {
      const roundTrip = applyAffine(inverse!, applyAffine(m, pixel));
      close(roundTrip[0], pixel[0], 6);
      close(roundTrip[1], pixel[1], 6);
    }
  });

  it('composes affines in application order', () => {
    const outer = [2, 0, 5, 0, 2, 7];
    const inner = [1, 0, 3, 0, 1, 4];
    const point = [1, 1];
    const composed = applyAffine(composeAffine(outer, inner), point);
    const stepwise = applyAffine(outer, applyAffine(inner, point));
    close(composed[0], stepwise[0]);
    close(composed[1], stepwise[1]);
  });
});

describe('world file helpers', () => {
  it('converts between affine and world file', () => {
    const wf = { xScale: 1, xSkew: 2, xOrigin: 3, ySkew: 4, yScale: 5, yOrigin: 6 };
    expect(worldFileToAffine(wf)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(affineToWorldFile([1, 2, 3, 4, 5, 6])).toEqual(wf);
  });

  it('flipping y twice returns the same world file', () => {
    const wf = { xScale: 75, xSkew: 13.1, xOrigin: -1000, ySkew: 10.5, yScale: -75, yOrigin: -2000 };
    const flipped = worldFileFlipY(wf);
    expect(flipped.xSkew).toBe(-wf.xSkew);
    expect(flipped.yScale).toBe(-wf.yScale);
    expect(worldFileFlipY(flipped)).toEqual(wf);
  });
});

describe('crop frame dragging', () => {
  it('moving keeps the size and the shape', () => {
    const f = frame({ rotation: 0.2, shear: 0.1 });
    const moved = dragFrame(f, 'move', [f.cx, f.cy], [f.cx + 100, f.cy - 40]);
    close(moved.cx, f.cx + 100);
    close(moved.cy, f.cy - 40);
    expect(moved.width).toBe(f.width);
    expect(moved.height).toBe(f.height);
    expect(moved.rotation).toBe(f.rotation);
  });

  it('a corner drag scales uniformly about the opposite corner and keeps the aspect ratio', () => {
    const f = frame();
    const cornersBefore = frameCorners(f);
    const anchor = cornersBefore[0]; // the opposite corner stays put
    const br = cornersBefore[2];
    // drag along the corner's diagonal: 1.1× the distance from the anchor
    const to = [
      anchor[0] + (br[0] - anchor[0]) * 1.1,
      anchor[1] + (br[1] - anchor[1]) * 1.1,
    ];
    const resized = dragFrame(f, 'br', br, to);
    const cornersAfter = frameCorners(resized);
    close(cornersAfter[0][0], anchor[0], 6);
    close(cornersAfter[0][1], anchor[1], 6);
    close(cornersAfter[2][0], to[0], 6);
    close(cornersAfter[2][1], to[1], 6);
    close(resized.width, f.width * 1.1);
    expect(resized.width / resized.height).toBeCloseTo(f.width / f.height, 9);
  });

  it('a corner drag past the opposite corner stops before the frame flips over', () => {
    const f = frame();
    const cornersBefore = frameCorners(f);
    const anchor = cornersBefore[0];
    const br = cornersBefore[2];
    // drag through the anchor to the far side: the frame must not invert
    const to = [
      anchor[0] - (br[0] - anchor[0]),
      anchor[1] - (br[1] - anchor[1]),
    ];
    const resized = dragFrame(f, 'br', br, to);
    expect(resized.width).toBeGreaterThan(0);
    expect(resized.height).toBeGreaterThan(0);
    expect(resized.width / resized.height).toBeCloseTo(f.width / f.height, 9);
  });

  it('the top-centre handle rotates around the centre', () => {
    const f = frame();
    const handles = frameCorners(f);
    void handles;
    const before = Math.atan2(-f.height / 2, 0);
    const from = [f.cx, f.cy - f.height / 2 - f.height * 0.12];
    const to = [f.cx + 1000, f.cy - f.height / 2 - f.height * 0.12];
    const rotated = dragFrame(f, 'rotate', from, to);
    expect(rotated.rotation).not.toBe(f.rotation);
    expect(rotated.width).toBe(f.width);
    void before;
  });

  it('hit-testing prefers handles, then the body, then nothing', () => {
    const f = frame();
    const corners = frameCorners(f);
    expect(hitFrameHandle(f, corners[0], 10)).toBe('tl');
    expect(hitFrameHandle(f, corners[3], 10)).toBe('bl');
    expect(hitFrameHandle(f, [f.cx, f.cy], 10)).toBe('move');
    expect(hitFrameHandle(f, [f.cx + f.width, f.cy + f.height * 2], 10)).toBeNull();
    expect(pointInFrame(f, [f.cx, f.cy])).toBe(true);
    expect(pointInFrame(f, [f.cx + f.width, f.cy])).toBe(false);
  });
});

describe('Delaunay triangulation and the piecewise-affine warp', () => {
  const square = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
    [5, 5],
  ];

  it('triangulates a square with its centre into four triangles', () => {
    const triangles = delaunayTriangles(square);
    expect(triangles).toHaveLength(4);
    for (const triangle of triangles) {
      expect(triangle).toHaveLength(3);
      expect(triangle).toContain(4); // every triangle uses the centre
    }
  });

  it('copes with 1–2 interior points and with collinear points (corners keep the hull)', () => {
    expect(delaunayTriangles([[0, 0], [10, 0], [10, 10], [0, 10]]).length).toBeGreaterThanOrEqual(2);
    expect(delaunayTriangles([[0, 0], [10, 0], [10, 10], [0, 10], [5, 5], [2, 8]]).length).toBeGreaterThanOrEqual(4);
    // one interior point only
    expect(delaunayTriangles([[0, 0], [10, 0], [10, 10], [0, 10], [4, 4]]).length).toBeGreaterThanOrEqual(3);
  });

  it('returns indices into the input even when a point repeats an earlier one', () => {
    // index 2 repeats index 0; every returned index must point at a real input point,
    // and no triangle may use the same input point twice
    const points = [[0, 0], [10, 0], [0, 0], [10, 10], [0, 10], [5, 5]];
    const triangles = delaunayTriangles(points);
    expect(triangles).toHaveLength(4);
    for (const triangle of triangles) {
      expect(new Set(triangle).size).toBe(3);
      expect(triangle).not.toContain(2);
      for (const index of triangle) expect(index).toBeLessThan(points.length);
      expect(triangle).toContain(5);
    }
  });

  it('maps every vertex exactly from[i] → to[i]', () => {
    const from = [...square];
    const to = [
      [0, 0],
      [12, -1],
      [11, 9],
      [-2, 11],
      [6, 4],
    ];
    const warp = makeWarp(from, to);
    from.forEach((point, index) => {
      const mapped = warp.map(point);
      close(mapped[0], to[index][0], 9);
      close(mapped[1], to[index][1], 9);
    });
  });

  it('the identity warp leaves interior points alone', () => {
    const points = [...square];
    const warp = makeWarp(points, points.map((p) => [p[0], p[1]]));
    expect(warp.isIdentity).toBe(true);
    for (const point of [[3, 2], [7.5, 4.2], [1, 9]]) {
      const mapped = warp.map(point);
      close(mapped[0], point[0], 9);
      close(mapped[1], point[1], 9);
    }
  });

  it('a translation warp shifts interior points by the same vector', () => {
    const from = [...square];
    const to = square.map(([x, y]) => [x + 4, y - 3]);
    const warp = makeWarp(from, to);
    const mapped = warp.map([2.5, 7.5]);
    close(mapped[0], 6.5, 6);
    close(mapped[1], 4.5, 6);
  });

  it('a shear of one interior vertex bends the surface without breaking it', () => {
    const from = [...square];
    const to = square.map((p, i) => (i === 4 ? [p[0] + 2, p[1]] : [p[0], p[1]]));
    const warp = makeWarp(from, to);
    const nearCentre = warp.map([5.2, 5.1]);
    expect(nearCentre[0]).toBeGreaterThan(5.2);
    // corners stay fixed
    close(warp.map([0, 0])[0], 0, 9);
    close(warp.map([10, 10])[1], 10, 9);
  });

  it('unmap reads the warp backwards', () => {
    const from = [...square];
    const to = square.map((p, i) => (i === 4 ? [p[0] + 2, p[1] - 1] : [p[0], p[1]]));
    const warp = makeWarp(from, to);
    for (const point of [[1, 1], [5.2, 5.1], [8, 3], [2.5, 9]]) {
      const back = warp.unmap(warp.map(point));
      close(back[0], point[0], 9);
      close(back[1], point[1], 9);
    }
  });

  it('a vertex pulled past the far edge stops before any triangle folds over', () => {
    const from = [...square];
    const to = square.map((p) => [p[0], p[1]]);
    const triangles = delaunayTriangles(from);
    // the centre dragged far out through the right edge
    const stopped = limitWarpTarget(from, to, triangles, 4, [30, 5]);
    expect(stopped[0]).toBeGreaterThan(5);
    expect(stopped[0]).toBeLessThan(10);
    close(stopped[1], 5, 9);
    const moved = to.map((p, i) => (i === 4 ? stopped : p));
    const area = ([a, b, c]: number[]) =>
      (moved[b][0] - moved[a][0]) * (moved[c][1] - moved[a][1]) -
      (moved[b][1] - moved[a][1]) * (moved[c][0] - moved[a][0]);
    const original = ([a, b, c]: number[]) =>
      (from[b][0] - from[a][0]) * (from[c][1] - from[a][1]) -
      (from[b][1] - from[a][1]) * (from[c][0] - from[a][0]);
    for (const triangle of triangles) {
      // same winding as before the drag, and not squashed flat
      expect(area(triangle) / original(triangle)).toBeGreaterThan(0.1);
    }
  });

  it('a short move is not limited', () => {
    const from = [...square];
    const to = square.map((p) => [p[0], p[1]]);
    const stopped = limitWarpTarget(from, to, delaunayTriangles(from), 4, [6, 4]);
    expect(stopped).toEqual([6, 4]);
  });
});

describe('coastline helpers', () => {
  it('reads MultiLineString and Polygon rings out of GeoJSON', () => {
    const lines = geojsonToPolylines({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[1, 2], [3, 4]] } },
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
        },
      ],
    });
    expect(lines).toHaveLength(2);
    expect(lines[0][0]).toEqual([1, 2]);
    expect(lines[1]).toHaveLength(4);
  });

  it('clips polylines to the bounds without losing the parts inside', () => {
    const clipped = clipPolylinesToBounds(
      [[[-5, 5], [5, 5], [15, 5]]],
      { minX: 0, minY: 0, maxX: 10, maxY: 10 },
    );
    expect(clipped).toHaveLength(1);
    close(clipped[0][0][0], 0);
    close(clipped[0].at(-1)![0], 10);
    expect(clipPolylinesToBounds([[[-5, -5], [-2, -2]]], { minX: 0, minY: 0, maxX: 10, maxY: 10 })).toHaveLength(0);
  });
});

describe('views and hit-testing', () => {
  it('fits bounds into the canvas and flips y for world data', () => {
    const view = createView({ minX: 0, maxX: 100, minY: 0, maxY: 50 }, 200, 100, 0);
    const [sx, sy] = view.toScreen([0, 0]);
    close(sx, 0);
    close(sy, 100); // y up in data ⇒ y = 0 at the bottom
    const roundTrip = view.fromScreen([sx, sy]);
    close(roundTrip[0], 0);
    close(roundTrip[1], 0);
  });

  it('keeps y down for image-pixel data when flipY is false', () => {
    const view = createView({ minX: 0, maxX: 100, minY: 0, maxY: 50 }, 200, 100, 0, { flipY: false });
    const [, sy] = view.toScreen([0, 0]);
    close(sy, 0);
  });

  it('zooming keeps the data point under the cursor fixed', () => {
    const view = createView({ minX: 0, maxX: 100, minY: 0, maxY: 50 }, 200, 100, 0);
    const cursor = [50, 40];
    const before = view.fromScreen(cursor);
    view.zoomAt(cursor, 2);
    const after = view.fromScreen(cursor);
    close(after[0], before[0]);
    close(after[1], before[1]);
    close(view.scale, 4, 9); // was 2 px per unit, now double
  });

  it('panning moves the drawing by exactly the screen delta', () => {
    const view = createView({ minX: 0, maxX: 100, minY: 0, maxY: 50 }, 200, 100, 0);
    const before = view.toScreen([10, 10]);
    view.pan(20, -8);
    const after = view.toScreen([10, 10]);
    close(after[0], before[0] + 20);
    close(after[1], before[1] - 8);
  });

  it('hits the nearest marker inside the radius', () => {
    const points = [[10, 10], [50, 50], [90, 10]];
    expect(hitPointIndex(points, [52, 51], 5)).toBe(1);
    expect(hitPointIndex(points, [30, 30], 5)).toBe(-1);
  });

  it('computes bounds of points', () => {
    const bounds = boundsOfPoints([[1, 2], [-3, 5], [4, -1]]);
    expect(bounds).toEqual({ minX: -3, minY: -1, maxX: 4, maxY: 5 });
  });
});
