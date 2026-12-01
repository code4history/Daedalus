/**
 * Demo presets: each preset must produce the output its name promises.
 *
 * This test calls the real `fitWorldFile` (imported from `src`, not `dist`) with the
 * exact GCP sets the demo page builds. It guards the demo's parts only: a green run
 * does NOT prove the behaviour is what a human asked for — that is judged by looking
 * at the page.
 *
 * Assertions are properties (which model, which warnings, which point stands out),
 * not baked numbers, so small numeric drift in the fitter does not make the demo fail.
 */
import { describe, expect, it } from 'vitest';

import { fitWorldFile } from '../src/index.js';
import type { FitResult, GcpPair, WorldFile } from '../src/index.js';
import { CONTRASTS, FIT_OPTIONS, findPreset } from '../demo/presets.js';
import { BASE_GCPS, FRAME_DEFAULT, IMAGE_SIZE, OVERLAY_PRESETS } from '../demo/overlay-presets.js';
import { frameToAffine, applyAffine, affineToWorldFile, worldFileFlipY } from '../demo/scene-kit.js';

function run(contrastKey: string, optionKey: string): FitResult {
  const preset = findPreset(contrastKey, optionKey);
  if (preset === undefined) throw new Error(`preset ${contrastKey}:${optionKey} is missing`);
  // pixels are image pixels (y down); the fit takes them with y up, like the page does
  const gcps = preset.gcps.map((pair) => ({
    pixel: [pair.pixel[0], -pair.pixel[1]] as const,
    geo: pair.geo,
  }));
  return fitWorldFile(gcps as readonly GcpPair[], FIT_OPTIONS as never);
}

function codes(result: FitResult): string[] {
  return result.warnings.map((warning) => warning.code);
}

function residuals(worldFile: WorldFile, gcps: readonly GcpPair[]): number[] {
  return gcps.map(({ pixel: [u, v], geo: [x, y] }) => {
    const px = worldFile.xScale * u + worldFile.xSkew * v + worldFile.xOrigin;
    const py = worldFile.ySkew * u + worldFile.yScale * v + worldFile.yOrigin;
    return Math.hypot(x - px, y - py);
  });
}

// --- tab 1: overlay presets ------------------------------------------------

/** The frame truth of one overlay preset (rotation from the frame defaults). */
function overlayTruth(shearDeg: number) {
  return frameToAffine(
    {
      cx: 0,
      cy: 0,
      width: FRAME_DEFAULT.width,
      height: FRAME_DEFAULT.height,
      rotation: (FRAME_DEFAULT.rotationDeg * Math.PI) / 180,
      shear: (shearDeg * Math.PI) / 180,
    },
    IMAGE_SIZE,
  );
}

/** Builds the fit pairs exactly like the overlay tab: pixel y up, geo = A(p0). */
function overlayRun(key: string): { result: FitResult; truth: ReturnType<typeof affineToWorldFile>; gcps: GcpPair[] } {
  const preset = OVERLAY_PRESETS.find((candidate) => candidate.key === key);
  if (preset === undefined) throw new Error(`overlay preset ${key} is missing`);
  const affine = overlayTruth(preset.shearDeg);
  const offsets = preset.mode === 'points' ? preset.placeOffsets : preset.warpOffsets;
  const gcps: GcpPair[] = preset.points.map((point, index) => {
    const offset = (offsets as Record<number, readonly [number, number]>)[index] ?? [0, 0];
    const p0 = [point[0], point[1]];
    const p = [point[0] + offset[0], point[1] + offset[1]];
    const geo = applyAffine(affine, p0 as unknown as [number, number]);
    return { pixel: [p[0], -p[1]], geo };
  });
  const result = fitWorldFile(gcps, FIT_OPTIONS as never);
  return { result, truth: affineToWorldFile(affine), gcps };
}

describe('overlay presets: shape', () => {
  it('has the four presets the header shows, named by condition and result', () => {
    expect(OVERLAY_PRESETS.map((preset) => preset.key)).toEqual(['similar', 'shear10', 'oneWrong', 'three']);
    for (const preset of OVERLAY_PRESETS) {
      expect(preset.label.length).toBeGreaterThan(0);
      expect(preset.points.length).toBeGreaterThanOrEqual(3);
    }
    expect(BASE_GCPS).toHaveLength(5);
  });

  it('keeps the crop aspect equal to the image aspect so the unsheared map is isotropic', () => {
    expect(FRAME_DEFAULT.width / IMAGE_SIZE.width).toBeCloseTo(FRAME_DEFAULT.height / IMAGE_SIZE.height, 9);
  });
});

describe('overlay presets: outputs split as the names promise', () => {
  it('相似のみ: exact rotated crop adopts similarity and matches the true 6 values', () => {
    const { result, truth } = overlayRun('similar');
    expect(result.similarityOnly).toBe(true);
    expect(codes(result)).toContain('affineRejectedNonImproving');
    expect(codes(result)).toContain('validationSkipped');
    expect(result.worldFile).not.toBeNull();
    const estimate = worldFileFlipY(result.worldFile!);
    for (const key of ['xScale', 'xSkew', 'xOrigin', 'ySkew', 'yScale', 'yOrigin'] as const) {
      expect(estimate[key]).toBeCloseTo(truth[key], 6);
    }
  });

  it('横シアー 10°: the sheared crop is adopted as affine', () => {
    const { result, truth } = overlayRun('shear10');
    expect(result.similarityOnly).toBe(false);
    expect(result.debug?.fStatistic).toBeGreaterThan(result.debug!.criticalF!);
    expect(Math.abs(truth.xSkew)).toBeGreaterThan(1);
  });

  it('3 点: affine is not evaluated and the similarity still matches the truth', () => {
    const { result, truth } = overlayRun('three');
    expect(result.similarityOnly).toBe(true);
    expect(codes(result)).toContain('affineSkippedInsufficientDof');
    expect(result.debug?.fStatistic).toBeUndefined();
    expect(result.qualityGate).toBe('adoptable');
    const estimate = worldFileFlipY(result.worldFile!);
    expect(estimate.xScale).toBeCloseTo(truth.xScale, 6);
    expect(estimate.yScale).toBeCloseTo(truth.yScale, 6);
  });

  it('GCP 1 点誤り: point 3 stands out with the largest residual', () => {
    const { result, gcps } = overlayRun('oneWrong');
    expect(result.worldFile).not.toBeNull();
    // residuals are computed in the fit's own (y-up) pixel space here
    const r = residuals(result.worldFile!, gcps);
    expect(r.indexOf(Math.max(...r))).toBe(2);
    expect(result.qualityGate).toBe('adoptable');
  });
});

// --- tab 2: residual / F-test presets ---------------------------------------

describe('tab 2 presets: shape', () => {
  it('has four groups with labelled options and a short expectation line', () => {
    expect(CONTRASTS.map((group) => group.key)).toEqual(['model', 'count', 'layout', 'outlier']);
    for (const group of CONTRASTS) {
      expect(group.title.length).toBeGreaterThan(0);
      expect(group.options.length).toBeGreaterThanOrEqual(2);
      for (const option of group.options) {
        expect(option.label.length).toBeGreaterThan(0);
        expect(option.expectation.length).toBeGreaterThan(0);
        expect(option.expectation.length).toBeLessThanOrEqual(35);
        expect(option.gcps.length).toBeGreaterThanOrEqual(2);
        for (const gcp of option.gcps) {
          expect(gcp.pixel).toHaveLength(2);
          expect(gcp.geo).toHaveLength(2);
          expect(gcp.pixel.every(Number.isFinite) && gcp.geo.every(Number.isFinite)).toBe(true);
        }
      }
    }
  });

  it('uses planar metre coordinates with debug output', () => {
    expect(FIT_OPTIONS).toEqual({ geoBasis: { kind: 'planar_xy', axisOrder: 'xy', unit: 'm' }, debug: true });
  });
});

describe('tab 2 presets: outputs split as each name promises', () => {
  it('model: rotation/scale only → similarity; sheared → affine with F above the critical value', () => {
    const a = run('model', 'similar');
    const b = run('model', 'sheared');
    expect(a.similarityOnly).toBe(true);
    expect(codes(a)).toContain('affineRejectedNonImproving');
    expect(b.similarityOnly).toBe(false);
    expect(b.debug?.fStatistic).toBeDefined();
    expect(b.debug!.fStatistic!).toBeGreaterThan(b.debug!.criticalF!);
    expect(a.worldFile!.xSkew).toBeCloseTo(-a.worldFile!.ySkew, 9);
    expect(Math.abs(b.worldFile!.xSkew + b.worldFile!.ySkew)).toBeGreaterThan(0.01);
  });

  it('count: 2 points → preview; 3 points → adoptable without affine; 5 points → affine evaluated', () => {
    const two = run('count', 'two');
    const three = run('count', 'three');
    const five = run('count', 'five');
    expect(two.qualityGate).toBe('preview');
    expect(three.qualityGate).toBe('adoptable');
    expect(codes(three)).toContain('affineSkippedInsufficientDof');
    expect(three.debug?.fStatistic).toBeUndefined();
    expect(five.debug?.fStatistic).toBeDefined();
    expect(five.debug?.criticalF).toBeDefined();
  });

  it('layout: only the near-collinear set warns nearCollinearSource and skips affine', () => {
    const spread = run('layout', 'spread');
    const collinear = run('layout', 'collinear');
    expect(codes(spread)).not.toContain('nearCollinearSource');
    expect(codes(collinear)).toContain('nearCollinearSource');
    expect(codes(collinear)).toContain('affineSkippedCollinear');
    expect(collinear.debug?.fStatistic).toBeUndefined();
  });

  it('outlier: one wrong point raises RMS by 10x or more and has the largest residual (point 3)', () => {
    const correct = run('outlier', 'correct');
    const wrong = run('outlier', 'oneWrong');
    expect(correct.rmsMeters).not.toBeNull();
    expect(wrong.rmsMeters).not.toBeNull();
    expect(wrong.rmsMeters!).toBeGreaterThanOrEqual(correct.rmsMeters! * 10);
    if (!wrong.similarityOnly) {
      expect(wrong.debug!.fStatistic!).toBeGreaterThan(wrong.debug!.criticalF!);
    }
    const preset = findPreset('outlier', 'oneWrong')!;
    // the fit takes pixels with y up; preset pixels are image pixels (y down)
    const gcps = preset.gcps.map((pair) => ({
      pixel: [pair.pixel[0], -pair.pixel[1]],
      geo: pair.geo,
    }));
    const r = residuals(wrong.worldFile!, gcps as readonly GcpPair[]);
    expect(r.indexOf(Math.max(...r))).toBe(2);
    // the gate is decided by the number of points, not by the size of errors
    expect(wrong.qualityGate).toBe('adoptable');
    expect(wrong.qualityGate).toBe(correct.qualityGate);
  });
});
