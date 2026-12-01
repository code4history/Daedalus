/**
 * Tab 1 presets (data only — this module never touches the DOM).
 *
 * Each preset names the state it builds and, in parentheses, the model the fit is
 * expected to adopt. Pixel coordinates are panel ② image pixels (y down).
 */

export const IMAGE_SIZE = Object.freeze({ width: 640, height: 480 });

/** Five well spread GCPs, placed slightly off-grid so they are never degenerate. */
export const BASE_GCPS = Object.freeze([
  Object.freeze([110, 90]),
  Object.freeze([530, 70]),
  Object.freeze([560, 380]),
  Object.freeze([140, 410]),
  Object.freeze([330, 220]),
]);

/** Crop frame defaults: a 48 × 36 km crop (the 4:3 of the image), tilted 8°. */
export const FRAME_DEFAULT = Object.freeze({
  centerLonLat: Object.freeze([135.25, 34.55]),
  width: 48000,
  height: 36000,
  rotationDeg: 8,
});

export const SHEAR_RANGE_DEG = 20;

export const OVERLAY_PRESETS = Object.freeze([
  Object.freeze({
    key: 'similar',
    label: '相似のみ（相似）',
    shearDeg: 0,
    mode: 'warp',
    points: BASE_GCPS,
    offsets: Object.freeze({}),
  }),
  Object.freeze({
    key: 'shear10',
    label: '横シアー 10°（affine）',
    shearDeg: 10,
    mode: 'warp',
    points: BASE_GCPS,
    offsets: Object.freeze({}),
  }),
  Object.freeze({
    key: 'oneWrong',
    label: 'GCP 1 点誤り（残差大）',
    shearDeg: 0,
    mode: 'points',
    points: BASE_GCPS,
    offsets: Object.freeze({ 2: Object.freeze([40, -30]) }),
  }),
  Object.freeze({
    key: 'three',
    label: '3 点（affine 未評価）',
    shearDeg: 0,
    mode: 'warp',
    points: Object.freeze(BASE_GCPS.slice(0, 3)),
    offsets: Object.freeze({}),
  }),
]);

export function findOverlayPreset(key) {
  return OVERLAY_PRESETS.find((preset) => preset.key === key);
}
