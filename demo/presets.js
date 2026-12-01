/**
 * Tab 2 presets (data only — this module never touches the DOM).
 *
 * Both the demo page (`demo/tab-residual.js`) and the tests import these values, so a
 * typo here shows up as a test that no longer splits the way the preset name promises.
 *
 * Coordinates: the CRS side is a planar metric system near Kyoto Station (JGD2011 /
 * Japan Plane Rectangular CS VI, metres). The pixel side is image pixels with y down
 * and the origin at the top left, the same convention as tab 1 and the world file. A
 * small fixed error (0.1–0.5 m) is added to every CRS point, as real GCPs always have
 * some; with zero error the affine F test would never be reached for a similarity map.
 */

export const GEO_BASIS = Object.freeze({ kind: 'planar_xy', axisOrder: 'xy', unit: 'm' });

export const FIT_OPTIONS = Object.freeze({ geoBasis: GEO_BASIS, debug: true });

/** Five well spread pixel positions (y down, origin at the top left). */
const PIXELS = [
  [120, 80],
  [900, 140],
  [480, 520],
  [160, 860],
  [940, 900],
];

/** Fixed per-point error in metres, added to the CRS side. */
const ERRORS = [
  [0.4, -0.3],
  [-0.2, 0.5],
  [0.3, 0.2],
  [-0.5, -0.1],
  [0.1, -0.4],
];

const METRES_PER_PIXEL = 2.5;
const ROTATION_DEG = 4;
const ORIGIN = [-22000, -112000];

/**
 * The true map: similarity (rotation + uniform scale + translation). The pixel v axis
 * points down (image pixels), so the map is north up when v is negated on the way in.
 */
function truth([u, v]) {
  const theta = (ROTATION_DEG * Math.PI) / 180;
  const s = METRES_PER_PIXEL;
  return [
    ORIGIN[0] + s * (Math.cos(theta) * u + Math.sin(theta) * v),
    ORIGIN[1] + s * (Math.sin(theta) * u - Math.cos(theta) * v),
  ];
}

const round = (value) => Math.round(value * 1000) / 1000;

function gcp(pixel, geo, error) {
  return Object.freeze({
    pixel: Object.freeze([pixel[0], pixel[1]]),
    geo: Object.freeze([round(geo[0] + error[0]), round(geo[1] + error[1])]),
  });
}

function gcpsFrom(pixels, mapPixel = truth) {
  return Object.freeze(pixels.map((pixel, i) => gcp(pixel, mapPixel(pixel), ERRORS[i % ERRORS.length])));
}

const SHEAR = 0.15;
const sheared = ([u, v]) => truth([u + SHEAR * v, v]);

const BASE = gcpsFrom(PIXELS);
const SHEARED = gcpsFrom(PIXELS, sheared);
const COLLINEAR = gcpsFrom([
  [100, 100],
  [300, 301],
  [500, 499],
  [700, 702],
  [900, 900],
]);
/** Point 3 (index 2) placed 75 m off: (+60, -45) m. */
const ONE_WRONG = Object.freeze(
  BASE.map((pair, i) =>
    i === 2 ? Object.freeze({ pixel: pair.pixel, geo: Object.freeze([round(pair.geo[0] + 60), round(pair.geo[1] - 45)]) }) : pair,
  ),
);

/**
 * Four preset groups. Each option is one button: pressing it loads its GCPs and runs
 * the fit once. `expectation` is the one short line shown under the bar.
 */
export const CONTRASTS = Object.freeze([
  {
    key: 'model',
    title: 'モデル',
    options: [
      {
        key: 'similar',
        label: '回転と縮尺だけ（相似）',
        expectation: '相似を採る。残差の矢印はどれも短い',
        gcps: BASE,
      },
      {
        key: 'sheared',
        label: '横に歪んだ地図（affine）',
        expectation: 'affine を採る。F が臨界値を大きく超える',
        gcps: SHEARED,
      },
    ],
  },
  {
    key: 'count',
    title: '点の数',
    options: [
      {
        key: 'two',
        label: 'GCP 2 点（preview）',
        expectation: '品質は preview。affine は評価しない',
        gcps: Object.freeze(BASE.slice(0, 2)),
      },
      {
        key: 'three',
        label: 'GCP 3 点（affine 未評価）',
        expectation: '品質は adoptable。affine は評価しない',
        gcps: Object.freeze(BASE.slice(0, 3)),
      },
      {
        key: 'five',
        label: 'GCP 5 点（相似のまま）',
        expectation: 'F を評価するが、この入力では相似のまま',
        gcps: BASE,
      },
    ],
  },
  {
    key: 'layout',
    title: '点の並び',
    options: [
      {
        key: 'spread',
        label: 'ばらけた 5 点（警告なし）',
        expectation: '一直線の警告は出ない',
        gcps: BASE,
      },
      {
        key: 'collinear',
        label: '一直線の 5 点（共線警告）',
        expectation: '点が一直線に近い警告が出る',
        gcps: COLLINEAR,
      },
    ],
  },
  {
    key: 'outlier',
    title: '誤った点',
    options: [
      {
        key: 'correct',
        label: '正しい 5 点（RMS 小）',
        expectation: 'RMS は 1 m 未満',
        gcps: BASE,
      },
      {
        key: 'oneWrong',
        label: '1 点誤り（残差が大きい）',
        expectation: '3 番の残差だけが長く、RMS が大きく増える',
        gcps: ONE_WRONG,
      },
    ],
  },
]);

/** Look up one option by preset group key and option key. */
export function findPreset(contrastKey, optionKey) {
  return CONTRASTS.find((contrast) => contrast.key === contrastKey)?.options.find((option) => option.key === optionKey);
}
