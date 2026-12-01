/**
 * Number formatting for the demo panels.
 *
 * - scale / skew (A, B, D, E): 7 significant digits, or 6 decimals below 1
 * - origin (C, F): 2 decimals with thousands separators and a unit, never exponential
 * - RMS and residuals: 2 decimals at 1 m or more, 3 decimals below 1 m;
 *   exponential only below 1e-6
 */

const UNIT_LABEL = 'm';

function trimFixed(text) {
  if (!text.includes('.')) return text === '-0' ? '0' : text;
  const trimmed = text.replace(/0+$/, '').replace(/\.$/, '');
  return trimmed === '-0' ? '0' : trimmed;
}

function groupThousands(text) {
  const negative = text.startsWith('-');
  const body = negative ? text.slice(1) : text;
  const [intPart, fracPart] = body.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${grouped}${fracPart === undefined ? '' : `.${fracPart}`}`;
}

/** A / B / D / E（縮尺・skew）: 7 有効数字、1 未満は小数 6 桁。 */
export function formatScale(value) {
  if (value === undefined || value === null) return '—';
  if (!Number.isFinite(value)) return String(value);
  const abs = Math.abs(value);
  if (abs !== 0 && abs < 1e-6) return value.toExponential(3);
  if (abs < 1) return trimFixed(value.toFixed(6));
  return trimFixed(Number(value.toPrecision(7)).toFixed(6));
}

/** C / F（原点）: 小数 2 桁・桁区切り・単位付き。指数表記は使わない。 */
export function formatOrigin(value) {
  if (value === undefined || value === null) return '—';
  if (!Number.isFinite(value)) return String(value);
  return `${groupThousands(value.toFixed(2))} ${UNIT_LABEL}`;
}

/** RMS・残差: 1 m 以上は小数 2 桁、1 m 未満は小数 3 桁、1e-6 未満のみ指数表記。 */
export function formatMeasure(value) {
  if (value === undefined || value === null) return '—';
  if (!Number.isFinite(value)) return String(value);
  const abs = Math.abs(value);
  if (abs !== 0 && abs < 1e-6) return value.toExponential(2);
  return trimFixed(abs >= 1 ? value.toFixed(2) : value.toFixed(3));
}

/** F 統計量の文（∞ と「未評価」を含む）。 */
export function formatFStatistic(value) {
  if (value === undefined || value === null) return 'F は評価していない';
  if (value === Infinity) return 'F = ∞（affine で完全に当たる）';
  return `F = ${trimFixed(value.toFixed(3))}`;
}

/** 本当の警告（黄色バッジ）。 */
export const WARNING_BADGES = Object.freeze({
  nearCollinearSource: '点が一直線に近い',
  insufficientPointCount: '点が少ない（仮の答え）',
  unsupportedAxisOrder: 'この軸の順序は扱えない',
});

/** 正常な経過（判定メモ）。 */
export const WARNING_MEMOS = Object.freeze({
  affineRejectedNonImproving: 'F 検定で相似を採用',
  validationSkipped: '検証点なし',
  affineSkippedInsufficientDof: '点不足で affine 未評価',
  affineSkippedCollinear: '共線で affine 未評価',
});

/** warnings を「判定メモ」と「警告バッジ」に分ける。 */
export function splitWarnings(warnings) {
  const memo = [];
  const badges = [];
  for (const warning of warnings) {
    const memoText = WARNING_MEMOS[warning.code];
    const badgeText = WARNING_BADGES[warning.code];
    if (memoText !== undefined) memo.push(memoText);
    else badges.push(badgeText ?? warning.code);
  }
  return { memo, badges };
}
