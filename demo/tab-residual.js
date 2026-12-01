/**
 * Tab 2 「残差と F 検定」: the pixel/geo boards, residual arrows and the F test.
 *
 * This file does no fitting of its own. It calls `fit` (by default `fitWorldFile` from
 * `src`, injectable for tests) and only draws what comes back. GCPs are image pixels
 * with y down and the origin at the top left — the same convention as tab 1 and the
 * world file — and the fit is handed pixels with y up (v negated). The returned world
 * file is converted back to y down before it is shown or applied.
 *
 * Rules kept here:
 * - `canvas.getContext('2d')` may be `null` (jsdom). Every draw function returns early
 *   on a null context; everything else (fit, tables, events) still runs.
 * - DOM text is set with `textContent` and DOM APIs only.
 */
import { fitWorldFile } from '../src/index.ts';
import { CONTRASTS, FIT_OPTIONS } from './presets.js';
import {
  RESIDUAL_NOISE_METRES,
  arrowMagnification,
  prepareCanvas,
  worldFileFlipY,
} from './scene-kit.js';
import {
  formatCoordinate,
  formatFStatistic,
  formatMeasure,
  formatOrigin,
  formatScale,
  splitWarnings,
} from './format.js';

const BOARD_PADDING = { left: 64, right: 44, top: 44, bottom: 40 };
/** Distance (board px) within which a press grabs a marker. */
const GRAB_RADIUS = 14;
/** Extra range (fraction) around the data, so marks stay off the axes. */
const AXIS_MARGIN = 0.1;

const COLOR = {
  marker: '#c0392b',
  markerActive: '#3a7bd5',
  outline: '#ffffff',
  axis: '#8aadcc',
  grid: '#dfe6ee',
  label: '#1f2d3d',
  arrow: '#d35400',
};

const WORLD_FILE_ROWS = [
  ['xScale', 'A: x 方向の縮尺', 'scale'],
  ['ySkew', 'D: u が y に効く量', 'scale'],
  ['xSkew', 'B: v が x に効く量', 'scale'],
  ['yScale', 'E: y 方向の縮尺', 'scale'],
  ['xOrigin', 'C: 原点の x', 'origin'],
  ['yOrigin', 'F: 原点の y', 'origin'],
];

const QUALITY_TEXT = {
  adoptable: '点の数による判定',
  preview: '仮の答え',
  unusable: '使えない',
};

// ---------------------------------------------------------------------------
// coordinates (numbers only)
// ---------------------------------------------------------------------------

/**
 * Data ↔ board with one uniform scale for both axes. The data range grows by
 * AXIS_MARGIN on every side so no mark sits on an axis line. `flipY` (default true)
 * is for data with y up (map coordinates); pass false for image pixels (y down), and
 * the range then starts at the image origin (0, 0), drawn at the top left.
 */
function makeMapper(points, boardWidth, boardHeight, flipY = true) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  let minX = Math.min(...xs);
  let maxX = Math.max(...xs);
  let minY = Math.min(...ys);
  let maxY = Math.max(...ys);
  const padX = Math.max((maxX - minX) * AXIS_MARGIN, 1e-9);
  const padY = Math.max((maxY - minY) * AXIS_MARGIN, 1e-9);
  maxX += padX;
  maxY += padY;
  minX = flipY ? minX - padX : Math.min(0, minX - padX);
  minY = flipY ? minY - padY : Math.min(0, minY - padY);
  const innerWidth = boardWidth - BOARD_PADDING.left - BOARD_PADDING.right;
  const innerHeight = boardHeight - BOARD_PADDING.top - BOARD_PADDING.bottom;
  const scale = Math.min(innerWidth / (maxX - minX), innerHeight / (maxY - minY));
  const offsetX = BOARD_PADDING.left + (innerWidth - scale * (maxX - minX)) / 2;
  const offsetY = BOARD_PADDING.bottom + (innerHeight - scale * (maxY - minY)) / 2;
  return {
    scale,
    flipY,
    bounds: { minX, maxX, minY, maxY },
    toBoard: ([x, y]) => [
      offsetX + (x - minX) * scale,
      flipY ? boardHeight - offsetY - (y - minY) * scale : offsetY + (y - minY) * scale,
    ],
    fromBoard: ([bx, by]) => [
      minX + (bx - offsetX) / scale,
      flipY ? minY + (boardHeight - offsetY - by) / scale : minY + (by - offsetY) / scale,
    ],
  };
}

function applyWorldFile(worldFile, [u, v]) {
  return [
    worldFile.xScale * u + worldFile.xSkew * v + worldFile.xOrigin,
    worldFile.ySkew * u + worldFile.yScale * v + worldFile.yOrigin,
  ];
}

/** Residuals (実測 − 推定) of every GCP in map coordinates, with the y-down world file. */
function residualsOf(worldFile, gcps) {
  if (!worldFile) return [];
  return gcps.map((pair) => {
    const predicted = applyWorldFile(worldFile, pair.pixel);
    const dx = pair.geo[0] - predicted[0];
    const dy = pair.geo[1] - predicted[1];
    return { predicted, dx, dy, length: Math.hypot(dx, dy) };
  });
}

function copyGcps(gcps) {
  return gcps.map((pair) => ({ pixel: [pair.pixel[0], pair.pixel[1]], geo: [pair.geo[0], pair.geo[1]] }));
}

/** Fit input: pixels with y up (v negated), like tab 1. */
function fitPairs(gcps) {
  return gcps.map((pair) => ({ pixel: [pair.pixel[0], -pair.pixel[1]], geo: [pair.geo[0], pair.geo[1]] }));
}

// ---------------------------------------------------------------------------
// drawing (each returns early when there is no 2D context)
// ---------------------------------------------------------------------------

function drawFrame(ctx, mapper, unitLabel, boardWidth, boardHeight) {
  ctx.clearRect(0, 0, boardWidth, boardHeight);
  ctx.save();
  ctx.strokeStyle = COLOR.grid;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, boardWidth - 1, boardHeight - 1);
  const [x0, y0] = mapper.toBoard([mapper.bounds.minX, mapper.bounds.minY]);
  const [x1] = mapper.toBoard([mapper.bounds.maxX, mapper.bounds.minY]);
  const [, y1] = mapper.toBoard([mapper.bounds.minX, mapper.bounds.maxY]);
  ctx.strokeStyle = COLOR.axis;
  ctx.beginPath();
  ctx.moveTo(x0, y1);
  ctx.lineTo(x0, y0);
  ctx.lineTo(x1, y0);
  ctx.stroke();
  // Range labels sit outside the axes: under the x axis for map coordinates (y up),
  // above it for image pixels (y down, the x axis is the top edge).
  const text = unitLabel === 'px' ? (value) => String(Math.round(value)) : formatCoordinate;
  const xLabelY = mapper.flipY ? y0 + 14 : y0 - 7;
  ctx.fillStyle = COLOR.label;
  ctx.font = '10px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(text(mapper.bounds.minX), x0, xLabelY);
  ctx.textAlign = 'right';
  ctx.fillText(`${text(mapper.bounds.maxX)} ${unitLabel}`, x1, xLabelY);
  ctx.textBaseline = 'middle';
  ctx.fillText(text(mapper.bounds.maxY), x0 - 6, y1);
  if (mapper.flipY) ctx.fillText(text(mapper.bounds.minY), x0 - 6, y0);
  ctx.restore();
}

function drawMarker(ctx, [bx, by], index, active) {
  ctx.save();
  ctx.fillStyle = active ? COLOR.markerActive : COLOR.marker;
  ctx.strokeStyle = COLOR.outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(bx, by, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = COLOR.label;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(String(index + 1), bx + 9, by - 8);
  ctx.restore();
}

function drawArrow(ctx, [fx, fy], [tx, ty]) {
  const length = Math.hypot(tx - fx, ty - fy);
  if (length < 0.5) return;
  const angle = Math.atan2(ty - fy, tx - fx);
  const head = Math.min(8, length / 2);
  ctx.save();
  ctx.strokeStyle = COLOR.arrow;
  ctx.fillStyle = COLOR.arrow;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(tx, ty);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - head * Math.cos(angle - 0.4), ty - head * Math.sin(angle - 0.4));
  ctx.lineTo(tx - head * Math.cos(angle + 0.4), ty - head * Math.sin(angle + 0.4));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// the tab
// ---------------------------------------------------------------------------

export function initResidual(config = {}) {
  const doc = config.document ?? globalThis.document;
  const fit = config.fit ?? fitWorldFile;
  const $ = (id) => doc.getElementById(id);

  const el = {
    presetBar: $('residual-preset-bar'),
    expectation: $('residual-expectation'),
    pixelCanvas: $('pixel-canvas'),
    geoCanvas: $('geo-canvas'),
    modelLabel: $('model-label'),
    similarShape: $('similar-shape'),
    worldfileBody: $('worldfile-body'),
    qualityGate: $('quality-gate'),
    qualityText: $('quality-text'),
    fitStatus: $('fit-status'),
    rms: $('rms'),
    memo: $('residual-memo'),
    badges: $('residual-badges'),
    warningHeading: $('residual-warning-heading'),
    residualBody: $('residual-body'),
    residualScale: $('residual-scale'),
    fText: $('f-text'),
    fBars: $('f-bars'),
    sseBars: $('sse-bars'),
    error: $('error'),
    version: $('version'),
  };

  const state = {
    activePreset: null,
    gcps: [],
    pixelMapper: null,
    result: null,
    worldFile: null,
    recalcCount: 0,
    dragIndex: -1,
    dragStartPixel: null,
  };

  const setText = (node, text) => {
    if (node) node.textContent = text;
  };
  const clear = (node) => {
    while (node?.firstChild) node.removeChild(node.firstChild);
  };
  const make = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  // ---- preset bar --------------------------------------------------------

  const presetButtons = [];
  function renderPresetBar() {
    if (!el.presetBar) return;
    clear(el.presetBar);
    for (const group of CONTRASTS) {
      const wrap = make('div', 'daedalus-preset-group');
      wrap.appendChild(make('span', 'daedalus-preset-title', group.title));
      for (const option of group.options) {
        const button = make('button', 'daedalus-preset-btn', option.label);
        button.type = 'button';
        button.dataset.preset = `${group.key}:${option.key}`;
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => applyPreset(group, option));
        presetButtons.push(button);
        wrap.appendChild(button);
      }
      el.presetBar.appendChild(wrap);
    }
  }

  function markPressed(id) {
    for (const button of presetButtons) {
      const pressed = button.dataset.preset === id;
      button.setAttribute('aria-pressed', String(pressed));
      button.classList.toggle('active', pressed);
    }
  }

  function applyPreset(group, option) {
    const id = `${group.key}:${option.key}`;
    state.activePreset = id;
    state.gcps = copyGcps(option.gcps);
    markPressed(id);
    setText(el.expectation, option.expectation);
    recalculate();
  }

  // Once a point is moved by hand the input is no longer the preset.
  function leavePreset() {
    state.activePreset = null;
    markPressed(null);
    setText(el.expectation, '');
  }

  // ---- outputs -------------------------------------------------------------

  function renderWorldFile(result) {
    clear(el.worldfileBody);
    const wf = state.worldFile;
    for (const [key, description, kind] of WORLD_FILE_ROWS) {
      const row = make('tr');
      row.appendChild(make('th', '', key));
      const value = wf ? wf[key] : null;
      const format = kind === 'origin' ? formatOrigin : formatScale;
      row.appendChild(make('td', 'daedalus-num', value === null ? '—' : format(value)));
      row.appendChild(make('td', 'daedalus-muted', description));
      el.worldfileBody?.appendChild(row);
    }
    setText(
      el.similarShape,
      wf && result.similarityOnly ? '相似の形: xScale = −yScale・xSkew = ySkew' : '',
    );
  }

  function renderWarnings(result) {
    const { memo, badges } = splitWarnings(result.warnings);
    clear(el.memo);
    if (memo.length > 0) {
      el.memo?.appendChild(make('span', 'daedalus-memo-text', memo.join('・')));
    }
    clear(el.badges);
    for (const badge of badges) {
      el.badges?.appendChild(make('span', 'daedalus-badge', badge));
    }
    if (el.warningHeading) el.warningHeading.hidden = badges.length === 0;
  }

  function renderResiduals(residuals, k) {
    clear(el.residualBody);
    residuals.forEach((r, index) => {
      const row = make('tr');
      row.appendChild(make('td', '', String(index + 1)));
      row.appendChild(make('td', 'daedalus-num', formatMeasure(r.dx)));
      row.appendChild(make('td', 'daedalus-num', formatMeasure(r.dy)));
      row.appendChild(make('td', 'daedalus-num', formatMeasure(r.length)));
      el.residualBody?.appendChild(row);
    });
    setText(
      el.residualScale,
      residuals.length === 0 ? '' : k === 0 ? '矢印なし（残差はほぼ 0）' : `矢印＝推定のずれ ×${k}`,
    );
  }

  /** Horizontal bars on a log scale (values span 0.1 … 100000). */
  function renderBars(container, bars) {
    clear(container);
    const scaled = (value) => Math.log10(1 + Math.max(0, value));
    const top = Math.max(1e-9, ...bars.map((bar) => scaled(bar.value)));
    for (const bar of bars) {
      const row = make('div', 'daedalus-bar-row');
      row.appendChild(make('span', 'daedalus-bar-label', bar.label));
      const track = make('span', 'daedalus-bar-track');
      const fill = make('span', `bar ${bar.className}`);
      fill.style.width = `${Math.max(1, (scaled(bar.value) / top) * 100)}%`;
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(make('span', 'daedalus-num', formatMeasure(bar.value)));
      container?.appendChild(row);
    }
  }

  function renderF(result) {
    const debug = result.debug ?? {};
    if (debug.fStatistic === undefined) {
      setText(el.fText, 'F は評価していない');
      renderBars(el.fBars, []);
      return;
    }
    const verdict = debug.fStatistic > debug.criticalF ? '臨界値を超える → affine が有意' : '臨界値以下 → 相似で足りる';
    setText(el.fText, `${formatFStatistic(debug.fStatistic)}・臨界値 ${formatMeasure(debug.criticalF)}（${verdict}）`);
    const bars = [];
    if (Number.isFinite(debug.fStatistic)) bars.push({ label: 'F', value: debug.fStatistic, className: 'daedalus-bar-f' });
    bars.push({ label: '臨界値', value: debug.criticalF, className: 'daedalus-bar-critical' });
    renderBars(el.fBars, bars);
  }

  function renderSse(result) {
    const debug = result.debug ?? {};
    if (debug.sseSimilarity === undefined || debug.sseAffine === undefined) {
      renderBars(el.sseBars, []);
      return;
    }
    renderBars(el.sseBars, [
      { label: '相似', value: debug.sseSimilarity, className: 'daedalus-bar-similar' },
      { label: 'affine', value: debug.sseAffine, className: 'daedalus-bar-affine' },
    ]);
  }

  function boardSize(canvas) {
    const rect = canvas?.getBoundingClientRect?.() ?? { width: 0, height: 0 };
    return { width: rect.width, height: rect.height };
  }

  function drawPixelBoard() {
    const { ctx, width, height } = prepareCanvas(el.pixelCanvas);
    if (!ctx || !state.pixelMapper) return;
    drawFrame(ctx, state.pixelMapper, 'px', width, height);
    state.gcps.forEach((pair, index) =>
      drawMarker(ctx, state.pixelMapper.toBoard(pair.pixel), index, index === state.dragIndex),
    );
  }

  function drawGeoBoard(residuals, k, geoMapper) {
    const { ctx, width, height } = prepareCanvas(el.geoCanvas);
    if (!ctx || !geoMapper) return;
    drawFrame(ctx, geoMapper, 'm', width, height);
    // 実測位置 → 実測位置 + k·(推定 − 実測), the same direction as tab 1
    if (k > 0) residuals.forEach((r, index) => {
      const actual = state.gcps[index].geo;
      const target = [actual[0] - k * r.dx, actual[1] - k * r.dy];
      drawArrow(ctx, geoMapper.toBoard(actual), geoMapper.toBoard(target));
    });
    state.gcps.forEach((pair, index) => drawMarker(ctx, geoMapper.toBoard(pair.geo), index, false));
  }

  function render(result) {
    rebuildPixelMapper();
    const size = boardSize(el.geoCanvas);
    const geoMapper = state.gcps.length > 0 ? makeMapper(state.gcps.map((pair) => pair.geo), size.width, size.height) : null;
    const residuals = residualsOf(state.worldFile, state.gcps);
    const k = geoMapper
      ? arrowMagnification(Math.max(0, ...residuals.map((r) => r.length)), geoMapper.scale)
      : 0;

    setText(
      el.modelLabel,
      result.worldFile === null
        ? '当てはめられなかった'
        : result.similarityOnly
          ? '相似'
          : 'affine',
    );
    el.modelLabel?.classList.toggle('daedalus-affine', result.worldFile !== null && !result.similarityOnly);
    setText(el.qualityGate, result.qualityGate);
    setText(el.qualityText, QUALITY_TEXT[result.qualityGate] ?? '');
    setText(el.fitStatus, result.status);
    setText(el.rms, result.rmsMeters === null ? '—' : `${formatMeasure(result.rmsMeters)} m`);
    renderWorldFile(result);
    renderWarnings(result);
    renderResiduals(residuals, k);
    renderF(result);
    renderSse(result);
    drawPixelBoard();
    drawGeoBoard(residuals, k, geoMapper);
  }

  function recalculate() {
    state.recalcCount += 1;
    setText(el.error, '');
    try {
      const result = fit(fitPairs(state.gcps), FIT_OPTIONS);
      state.result = result;
      state.worldFile = result.worldFile === null ? null : worldFileFlipY(result.worldFile);
      render(result);
    } catch (error) {
      state.result = null;
      state.worldFile = null;
      setText(el.error, error instanceof Error ? error.message : String(error));
      drawPixelBoard();
    }
  }

  // ---- dragging on the pixel board ----------------------------------------

  function boardPointFromEvent(event) {
    const rect = el.pixelCanvas.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  function rebuildPixelMapper() {
    const size = boardSize(el.pixelCanvas);
    // image pixels: y down, origin at the top left
    state.pixelMapper = state.gcps.length > 0
      ? makeMapper(state.gcps.map((pair) => pair.pixel), size.width, size.height, false)
      : null;
  }

  function onPointerDown(event) {
    rebuildPixelMapper();
    if (!state.pixelMapper) return;
    const [bx, by] = boardPointFromEvent(event);
    let best = -1;
    let bestDistance = GRAB_RADIUS;
    state.gcps.forEach((pair, index) => {
      const [mx, my] = state.pixelMapper.toBoard(pair.pixel);
      const distance = Math.hypot(mx - bx, my - by);
      if (distance <= bestDistance) {
        best = index;
        bestDistance = distance;
      }
    });
    if (best < 0) return;
    state.dragIndex = best;
    state.dragStartPixel = [...state.gcps[best].pixel];
    el.pixelCanvas.setPointerCapture?.(event.pointerId);
    drawPixelBoard();
  }

  function onPointerMove(event) {
    if (state.dragIndex < 0) return;
    const [u, v] = state.pixelMapper.fromBoard(boardPointFromEvent(event));
    state.gcps[state.dragIndex].pixel = [Math.round(u), Math.round(v)];
    drawPixelBoard();
  }

  function onPointerUp(event) {
    if (state.dragIndex < 0) return;
    onPointerMove(event);
    const moved = state.gcps[state.dragIndex].pixel;
    const start = state.dragStartPixel;
    state.dragIndex = -1;
    state.dragStartPixel = null;
    if (!start || moved[0] !== start[0] || moved[1] !== start[1]) leavePreset();
    recalculate();
  }

  function pixelMarkers() {
    if (!state.pixelMapper || !el.pixelCanvas) return [];
    const rect = el.pixelCanvas.getBoundingClientRect();
    return state.gcps.map((pair) => {
      const [bx, by] = state.pixelMapper.toBoard(pair.pixel);
      return [rect.left + bx, rect.top + by];
    });
  }

  // ---- start ---------------------------------------------------------------

  renderPresetBar();
  el.pixelCanvas?.addEventListener('pointerdown', onPointerDown);
  el.pixelCanvas?.addEventListener('pointermove', onPointerMove);
  el.pixelCanvas?.addEventListener('pointerup', onPointerUp);
  el.pixelCanvas?.addEventListener('pointercancel', onPointerUp);
  const redraw = () => {
    rebuildPixelMapper();
    if (state.result !== null) render(state.result);
  };
  globalThis.addEventListener?.('resize', redraw);
  if (typeof ResizeObserver !== 'undefined' && el.pixelCanvas) {
    new ResizeObserver(redraw).observe(el.pixelCanvas);
  }
  const first = CONTRASTS[0];
  applyPreset(first, first.options[0]);

  return {
    whenSettled: () => Promise.resolve(),
    getRecalcCount: () => state.recalcCount,
    getState: () => ({
      activePreset: state.activePreset,
      gcps: copyGcps(state.gcps),
      pixelMarkers: pixelMarkers(),
      result: state.result,
      hasContext: {
        pixel: (el.pixelCanvas?.getContext?.('2d') ?? null) !== null,
        geo: (el.geoCanvas?.getContext?.('2d') ?? null) !== null,
      },
    }),
  };
}
