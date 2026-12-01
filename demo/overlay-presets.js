/**
 * Tab 1 presets (data only — this module never touches the DOM).
 *
 * Each preset names the state it builds and, in parentheses, the model the fit is
 * expected to adopt. Pixel coordinates are panel ② image pixels (y down).
 *
 * Every GCP carries two independent offsets: `warpOffsets` moves the point with the
 * map (「地図ごと歪ませる」) and `placeOffsets` moves the point alone
 * (「点だけ動かす」). A preset sets only the offsets it is about.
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

/** Crop frame defaults: a 250 × 187.5 km crop (the 4:3 of the image), tilted 8°. */
export const FRAME_DEFAULT = Object.freeze({
  centerLonLat: Object.freeze([135.25, 34.55]),
  width: 250000,
  height: 187500,
  rotationDeg: 8,
});

/** Place names on panel ①, so the first view says which part of Japan it is. */
export const PLACE_LABELS = Object.freeze([
  Object.freeze({ lonLat: Object.freeze([135.75, 35.78]), text: '若狭湾' }),
  Object.freeze({ lonLat: Object.freeze([136.72, 34.72]), text: '伊勢湾' }),
  Object.freeze({ lonLat: Object.freeze([135.18, 34.47]), text: '大阪湾' }),
  Object.freeze({ lonLat: Object.freeze([134.82, 34.3]), text: '淡路島' }),
  Object.freeze({ lonLat: Object.freeze([135.75, 34.0]), text: '紀伊半島' }),
  Object.freeze({ lonLat: Object.freeze([133.9, 33.75]), text: '四国' }),
]);

export const OVERLAY_PRESETS = Object.freeze([
  Object.freeze({
    key: 'similar',
    label: '回転のみ（相似）',
    shearDeg: 0,
    mode: 'warp',
    points: BASE_GCPS,
    warpOffsets: Object.freeze({}),
    placeOffsets: Object.freeze({}),
  }),
  Object.freeze({
    key: 'shear10',
    label: '横シアー 10°（affine）',
    shearDeg: 10,
    mode: 'warp',
    points: BASE_GCPS,
    warpOffsets: Object.freeze({}),
    placeOffsets: Object.freeze({}),
  }),
  Object.freeze({
    key: 'oneWrong',
    label: 'GCP 1 点誤り（残差大）',
    shearDeg: 0,
    mode: 'points',
    points: BASE_GCPS,
    warpOffsets: Object.freeze({}),
    placeOffsets: Object.freeze({ 2: Object.freeze([40, -30]) }),
  }),
  Object.freeze({
    key: 'three',
    label: '3 点（affine 未評価）',
    shearDeg: 0,
    mode: 'warp',
    points: Object.freeze(BASE_GCPS.slice(0, 3)),
    warpOffsets: Object.freeze({}),
    placeOffsets: Object.freeze({}),
  }),
]);

export function findOverlayPreset(key) {
  return OVERLAY_PRESETS.find((preset) => preset.key === key);
}
