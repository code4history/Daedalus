/**
 * The interactive scene of the overlay tab, run without canvases: crop frame, GCPs,
 * the two drag modes and the fit input. Drawing needs a browser and is judged by
 * looking at the page; this guards the state the drawing and the fit are built from.
 */
import { describe, expect, it } from 'vitest';

import { applyAffine } from '../demo/scene-kit.js';
import { createScene } from '../demo/scene.js';

const IMAGE = { width: 640, height: 480 };

/** A plain metre grid around 135°E 35°N — the scene takes any projection function. */
const project = ([lon, lat]: number[]) => [(lon - 135) * 90000, (lat - 35) * 111000];
const unproject = ([x, y]: number[]) => [135 + x / 90000, 35 + y / 111000];

const COAST = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [[134.5, 34.2], [135.2, 34.6], [136, 34.9]] },
    },
  ],
};

const POINTS = [
  [110, 90],
  [530, 70],
  [560, 380],
  [140, 410],
  [330, 220],
];

function makeScene(extra: Record<string, unknown> = {}) {
  let changes = 0;
  const scene = createScene({
    image: IMAGE,
    project,
    unproject,
    coastline: COAST,
    onChange: () => {
      changes += 1;
    },
    ...extra,
  } as never);
  return { scene, changes: () => changes };
}

describe('createScene: frame and fit input', () => {
  it('starts on the default frame and hands the fit pixels with y up and geo = A(p0)', () => {
    const { scene } = makeScene();
    scene.setGcps(POINTS);
    const truth = scene.trueAffine();
    const pairs = scene.getFitPairs();
    expect(pairs).toHaveLength(5);
    pairs.forEach((pair: { pixel: number[]; geo: number[] }, index: number) => {
      expect(pair.pixel).toEqual([POINTS[index][0], -POINTS[index][1]]);
      const geo = applyAffine(truth, POINTS[index]);
      expect(pair.geo[0]).toBeCloseTo(geo[0], 6);
      expect(pair.geo[1]).toBeCloseTo(geo[1], 6);
    });
    // y-down pixels: the true world file has a negative yScale
    expect(scene.trueWorldFile().yScale).toBeLessThan(0);
    expect(scene.isDistorted()).toBe(false);
  });

  it('takes the frame from the options', () => {
    const { scene } = makeScene({
      frame: { centerLonLat: [135.5, 35.2], width: 64000, height: 48000, rotation: 0, shear: 0 },
    });
    const state = scene.getState();
    expect(state.frame.width).toBe(64000);
    expect(state.frame.cx).toBeCloseTo(45000, 6);
    expect(state.frame.cy).toBeCloseTo(22200, 6);
    // 100 m per pixel, image centre on the frame centre
    const centre = applyAffine(scene.trueAffine(), [320, 240]);
    expect(centre[0]).toBeCloseTo(45000, 6);
    expect(centre[1]).toBeCloseTo(22200, 6);
    expect(scene.trueWorldFile().xScale).toBeCloseTo(100, 9);
  });

  it('keeps the frame on the same place when the projection changes', () => {
    const { scene } = makeScene();
    const shifted = ([lon, lat]: number[]) => [(lon - 136) * 90000, (lat - 36) * 111000];
    const before = scene.getState().centerLonLat;
    scene.setProject(shifted, ([x, y]: number[]) => [136 + x / 90000, 36 + y / 111000]);
    const state = scene.getState();
    expect(state.centerLonLat).toEqual(before);
    const [x, y] = shifted(before);
    expect(state.frame.cx).toBeCloseTo(x, 6);
    expect(state.frame.cy).toBeCloseTo(y, 6);
  });

  it('notifies once for a batch of changes', () => {
    const { scene, changes } = makeScene();
    const before = changes();
    scene.batch(() => {
      scene.setMode('points');
      scene.setShear(0.1);
      scene.setGcps(POINTS);
    });
    expect(changes()).toBe(before + 1);
  });
});

describe('createScene: the two drag modes', () => {
  it('keeps the map displacement and the placed position apart', () => {
    const { scene } = makeScene();
    scene.setGcps(POINTS, { 4: [30, -20] }, { 2: [40, -30] });
    // warp mode: point 5 moved with the map, point 3 where it was placed
    let gcps = scene.getState().gcps;
    expect(gcps[4].p).toEqual([360, 200]);
    expect(gcps[2].p).toEqual([560, 380]);
    expect(scene.isDistorted()).toBe(true);
    // points mode: the other offset, and the picture is not warped
    scene.setMode('points');
    gcps = scene.getState().gcps;
    expect(gcps[4].p).toEqual([330, 220]);
    expect(gcps[2].p).toEqual([600, 350]);
    expect(scene.isDistorted()).toBe(false);
    // and back: nothing was lost
    scene.setMode('warp');
    expect(scene.getState().gcps[4].p).toEqual([360, 200]);
  });

  it('a GCP keeps its map coordinates A(p0) wherever it is dragged', () => {
    const { scene } = makeScene();
    scene.setGcps(POINTS);
    const geoBefore = scene.getState().gcps[4].geo;
    scene.moveGcp(4, [380, 190]);
    const gcp = scene.getState().gcps[4];
    expect(gcp.p).toEqual([380, 190]);
    expect(gcp.p0).toEqual([330, 220]);
    expect(gcp.geo).toEqual(geoBefore);
  });

  it('keeps a dragged GCP inside the image', () => {
    const { scene } = makeScene();
    scene.setGcps(POINTS);
    scene.setMode('points');
    scene.moveGcp(0, [-50, 9999]);
    expect(scene.getState().gcps[0].p).toEqual([0, 480]);
  });

  it('a warp drag stops before the picture folds over', () => {
    const { scene } = makeScene();
    scene.setGcps(POINTS);
    // point 5 (centre) pulled far beyond point 2 toward the top right corner
    scene.moveGcp(4, [639, 1]);
    const p = scene.getState().gcps[4].p;
    expect(p).not.toEqual([639, 1]);
    const warp = scene.getWarp();
    // every triangle of the warp keeps its winding and is not squashed flat
    const from = [[0, 0], [640, 0], [640, 480], [0, 480], ...POINTS];
    const to = from.map((point) => warp.map(point));
    for (const [a, b, c] of warp.triangles as number[][]) {
      const area = (q: number[][]) =>
        (q[b][0] - q[a][0]) * (q[c][1] - q[a][1]) - (q[b][1] - q[a][1]) * (q[c][0] - q[a][0]);
      expect(area(to) / area(from)).toBeGreaterThan(0.1);
    }
  });
});

describe('createScene: adding and removing GCPs', () => {
  it('ignores a point outside the image', () => {
    const { scene } = makeScene();
    scene.setGcps(POINTS);
    scene.addGcp([700, 100]);
    scene.addGcp([100, -1]);
    expect(scene.getState().gcps).toHaveLength(5);
  });

  it('a point added on the warped picture takes the map point under the cursor', () => {
    const { scene } = makeScene();
    scene.setGcps(POINTS, { 4: [40, -30] });
    const warp = scene.getWarp();
    const clicked = [300, 180];
    const under = warp.unmap(clicked);
    scene.addGcp(clicked);
    const added = scene.getState().gcps[5];
    expect(added.p).toEqual(clicked);
    expect(added.p0[0]).toBeCloseTo(under[0], 9);
    expect(added.p0[1]).toBeCloseTo(under[1], 9);
    const geo = applyAffine(scene.trueAffine(), under);
    expect(added.geo[0]).toBeCloseTo(geo[0], 6);
    expect(added.geo[1]).toBeCloseTo(geo[1], 6);
    // it is not where the unwarped pixel would have put it
    expect(Math.hypot(added.p0[0] - clicked[0], added.p0[1] - clicked[1])).toBeGreaterThan(1);
  });

  it('removes a GCP by index and clears the selection', () => {
    const { scene } = makeScene();
    scene.setGcps(POINTS);
    scene.removeGcp(1);
    const state = scene.getState();
    expect(state.gcps).toHaveLength(4);
    expect(state.gcps[1].p0).toEqual([560, 380]);
    expect(state.selection).toBe(-1);
  });
});
