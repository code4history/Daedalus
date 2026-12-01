/**
 * Tab 1 「重ね合わせ」: crop frame, GCPs, piecewise-affine distortion and the overlay.
 *
 * Scene geometry comes from `scene-kit.js`; fitting goes through the injected `fit`
 * (by default `fitWorldFile` from `src`). GCPs hold a y-down image pixel `p`, its
 * placement pixel `p0`, and the projected position `A(p0)` of the crop frame's true
 * affine. The fit is handed pixels with y up (so a rotated, unsheared crop lands on the
 * similarity model) and the returned world file is converted back to y down before it
 * is shown or applied.
 */
import { fitWorldFile } from '../src/index.ts';
import {
  applyAffine,
  boundsOfPoints,
  clipPolylinesToBounds,
  createView,
  drawArrow,
  drawFrameShape,
  drawMarkers,
  drawPolylines,
  dragFrame,
  frameCorners,
  frameToAffine,
  geojsonToPolylines,
  hitFrameHandle,
  hitPointIndex,
  invertAffine,
  makeWarp,
  projectPolylines,
  worldFileFlipY,
  worldFileToAffine,
} from './scene-kit.js';
import { formatMeasure, formatOrigin, formatScale, splitWarnings } from './format.js';
import { CRS_CHOICES, createProjector } from './crs.js';
import {
  BASE_GCPS,
  FRAME_DEFAULT,
  IMAGE_SIZE,
  OVERLAY_PRESETS,
  SHEAR_RANGE_DEG,
} from './overlay-presets.js';
import japanLandText from './data/japan-land.geojson?raw';

const japanLand = JSON.parse(japanLandText);

const BOARD_SOURCE = { width: 480, height: 520 };
const BOARD_CROP = { width: 400, height: 520 };
const GRAB_RADIUS_PX = 12;
/** Residual arrows are drawn this many times the residual measured in image pixels. */
export const ARROW_MAGNIFICATION = 3;
const RESIDUAL_NOISE_METRES = 1e-6;

const FIT_OPTIONS = Object.freeze({
  geoBasis: Object.freeze({ kind: 'planar_xy', axisOrder: 'xy', unit: 'm' }),
  debug: true,
});

const VALUE_ROWS = Object.freeze([
  ['xScale', 'A', 'scale'],
  ['ySkew', 'D', 'scale'],
  ['xSkew', 'B', 'scale'],
  ['yScale', 'E', 'scale'],
  ['xOrigin', 'C', 'origin'],
  ['yOrigin', 'F', 'origin'],
]);

const COLOR = {
  coast: '#8a97a5',
  overlay: '#d23b2e',
  frame: '#2f6fd0',
  arrow: '#d35400',
};

export function initOverlay(config = {}) {
  const doc = config.document ?? globalThis.document;
  const fit = config.fit ?? fitWorldFile;
  const image = config.image ?? IMAGE_SIZE;
  const geojson = config.coastline ?? japanLand;
  const $ = (id) => doc.getElementById(id);

  const el = {
    presetBar: $('overlay-preset-bar'),
    crs: $('overlay-crs'),
    shear: $('overlay-shear'),
    shearValue: $('overlay-shear-value'),
    modeWarp: $('overlay-mode-warp'),
    modePoints: $('overlay-mode-points'),
    reset: $('overlay-reset'),
    sourceCanvas: $('source-canvas'),
    cropCanvas: $('crop-canvas'),
    legend: $('overlay-legend'),
    model: $('overlay-model'),
    rms: $('overlay-rms'),
    memo: $('overlay-memo'),
    badges: $('overlay-badges'),
    valuesBody: $('overlay-values-body'),
    trueHeading: $('overlay-true-heading'),
    status: $('status'),
  };

  const sourceCtx = el.sourceCanvas?.getContext?.('2d') ?? null;
  const cropCtx = el.cropCanvas?.getContext?.('2d') ?? null;

  const coastLonLat = geojsonToPolylines(geojson);

  const state = {
    crsId: 'EPSG:6674',
    centerLonLat: [...FRAME_DEFAULT.centerLonLat],
    frame: {
      cx: 0,
      cy: 0,
      width: FRAME_DEFAULT.width,
      height: FRAME_DEFAULT.height,
      rotation: (FRAME_DEFAULT.rotationDeg * Math.PI) / 180,
      shear: 0,
    },
    mode: 'warp',
    gcps: [],
    activePreset: null,
    selection: -1,
    drag: null,
    pendingAdd: null,
    result: null,
    worldFile: null,
    recalcCount: 0,
  };

  let projector = createProjector(state.crsId);
  let worldPolylines = [];
  let pixelPolylines = [];
  let viewSource = null;
  let viewCrop = null;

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

  // ---- geometry ------------------------------------------------------------

  function syncCenterFromLonLat() {
    const [x, y] = projector.project(state.centerLonLat);
    state.frame.cx = x;
    state.frame.cy = y;
  }

  function syncLonLatFromCenter() {
    state.centerLonLat = projector.unproject([state.frame.cx, state.frame.cy]);
  }

  function trueAffine() {
    return frameToAffine(state.frame, image);
  }

  function metresPerPixel() {
    return state.frame.width / image.width;
  }

  function rebuildWorldPolylines() {
    worldPolylines = projectPolylines(coastLonLat, (point) => projector.project(point));
    rebuildPixelPolylines();
  }

  function rebuildPixelPolylines() {
    const inverse = invertAffine(trueAffine());
    if (inverse === null) {
      pixelPolylines = [];
      return;
    }
    const mapped = worldPolylines.map((line) => line.map((point) => applyAffine(inverse, point)));
    pixelPolylines = clipPolylinesToBounds(mapped, {
      minX: 0,
      minY: 0,
      maxX: image.width,
      maxY: image.height,
    });
  }

  function fitViewToFrame() {
    const corners = frameCorners(state.frame);
    const bounds = boundsOfPoints(corners);
    const marginX = Math.max(1, (bounds.maxX - bounds.minX) * 0.15);
    const marginY = Math.max(1, (bounds.maxY - bounds.minY) * 0.15);
    viewSource = createView(
      {
        minX: bounds.minX - marginX,
        maxX: bounds.maxX + marginX,
        minY: bounds.minY - marginY,
        maxY: bounds.maxY + marginY,
      },
      BOARD_SOURCE.width,
      BOARD_SOURCE.height,
      10,
    );
    viewCrop = createView(
      { minX: 0, maxX: image.width, minY: 0, maxY: image.height },
      BOARD_CROP.width,
      BOARD_CROP.height,
      8,
      { flipY: false },
    );
  }

  // ---- GCPs ----------------------------------------------------------------

  function setGcps(points, offsets) {
    const affine = trueAffine();
    state.gcps = points.map((point, index) => {
      const offset = offsets?.[index] ?? [0, 0];
      const p0 = [point[0], point[1]];
      const p = [point[0] + offset[0], point[1] + offset[1]];
      return { p0, p, geo: applyAffine(affine, p0) };
    });
    state.selection = -1;
  }

  function addGcp(pixel) {
    const affine = trueAffine();
    state.gcps.push({
      p0: [pixel[0], pixel[1]],
      p: [pixel[0], pixel[1]],
      geo: applyAffine(affine, pixel),
    });
    state.selection = state.gcps.length - 1;
  }

  function removeGcp(index) {
    if (index < 0 || index >= state.gcps.length) return;
    state.gcps.splice(index, 1);
    state.selection = -1;
    leavePreset();
    recalculate();
  }

  /** Fit pairs: pixel y up (x unchanged), geo = A(p0). */
  function fitPairs() {
    return state.gcps.map((gcp) => ({
      pixel: [gcp.p[0], -gcp.p[1]],
      geo: [gcp.geo[0], gcp.geo[1]],
    }));
  }

  function buildWarp() {
    const corners = [
      [0, 0],
      [image.width, 0],
      [image.width, image.height],
      [0, image.height],
    ];
    const from = corners.concat(state.gcps.map((gcp) => gcp.p0));
    const to = corners.concat(state.gcps.map((gcp) => gcp.p));
    return makeWarp(from, to);
  }

  function isDistorted() {
    return state.mode === 'warp' && state.gcps.some((gcp) => gcp.p[0] !== gcp.p0[0] || gcp.p[1] !== gcp.p0[1]);
  }

  // ---- rendering -----------------------------------------------------------

  function drawSource() {
    if (!sourceCtx || !viewSource) return;
    sourceCtx.clearRect(0, 0, BOARD_SOURCE.width, BOARD_SOURCE.height);
    drawPolylines(sourceCtx, worldPolylines, viewSource, {
      strokeStyle: COLOR.coast,
      lineWidth: 2,
    });
    drawFrameShape(sourceCtx, state.frame, viewSource, { strokeStyle: COLOR.frame });
    drawMarkers(
      sourceCtx,
      state.gcps.map((gcp) => gcp.geo),
      viewSource,
      { radius: 4, labels: true, font: 'bold 10px sans-serif' },
    );

    const warp = buildWarp();
    const drawn = state.mode === 'warp' ? warp.mapPolylines(pixelPolylines) : pixelPolylines;
    const wf = state.worldFile;
    if (wf !== null) {
      const toWorld = worldFileToAffine(wf);
      const overlay = drawn.map((line) => line.map((point) => applyAffine(toWorld, point)));
      drawPolylines(sourceCtx, overlay, viewSource, {
        strokeStyle: COLOR.overlay,
        lineWidth: 1,
      });
      const mPerPx = metresPerPixel();
      state.gcps.forEach((gcp) => {
        const predicted = applyAffine(toWorld, gcp.p);
        const dx = gcp.geo[0] - predicted[0];
        const dy = gcp.geo[1] - predicted[1];
        const length = Math.hypot(dx, dy);
        if (!(length >= RESIDUAL_NOISE_METRES)) return;
        const [px, py] = viewSource.toScreen(predicted);
        const [tx, ty] = viewSource.toScreen(gcp.geo);
        const screenLength = Math.hypot(tx - px, ty - py) || 1;
        const target = (length / mPerPx) * ARROW_MAGNIFICATION;
        drawArrow(
          sourceCtx,
          [px, py],
          [px + ((tx - px) / screenLength) * target, py + ((ty - py) / screenLength) * target],
          { strokeStyle: COLOR.arrow, lineWidth: 2 },
        );
      });
    }
  }

  function drawCrop() {
    if (!cropCtx || !viewCrop) return;
    cropCtx.clearRect(0, 0, BOARD_CROP.width, BOARD_CROP.height);
    const warp = buildWarp();
    const drawn = state.mode === 'warp' ? warp.mapPolylines(pixelPolylines) : pixelPolylines;
    drawPolylines(cropCtx, drawn, viewCrop, { strokeStyle: COLOR.coast, lineWidth: 1 });
    drawMarkers(cropCtx, state.gcps.map((gcp) => gcp.p), viewCrop, {
      activeIndex: state.selection,
    });
  }

  function renderValues() {
    clear(el.valuesBody);
    setText(el.trueHeading, isDistorted() ? '歪ませる前の値' : '真値');
    const wf = state.worldFile;
    for (const [key, letter, kind] of VALUE_ROWS) {
      const row = make('tr');
      const name = make('td', 'daedalus-num');
      name.appendChild(make('code', '', key));
      name.appendChild(doc.createTextNode(` (${letter})`));
      row.appendChild(name);
      const truth = trueAffine();
      const truthWf = {
        xScale: truth[0],
        xSkew: truth[1],
        xOrigin: truth[2],
        ySkew: truth[3],
        yScale: truth[4],
        yOrigin: truth[5],
      };
      const truthValue = truthWf[key];
      const estimate = wf ? wf[key] : null;
      const format = kind === 'origin' ? formatOrigin : formatScale;
      row.appendChild(make('td', 'daedalus-num', format(truthValue)));
      const estimateCell = make('td', 'daedalus-num', estimate === null ? '—' : format(estimate));
      row.appendChild(estimateCell);
      if (estimate === null) {
        row.appendChild(make('td', 'daedalus-num', '—'));
      } else {
        const diff = estimate - truthValue;
        const scale = Math.abs(truthValue) > 0 ? Math.abs(truthValue) : (Math.abs(estimate) > 0 ? Math.abs(estimate) : 1);
        const close = Math.abs(diff) / scale <= 1e-9;
        const diffCell = make('td', 'daedalus-num', kind === 'origin' ? formatOrigin(diff) : formatScale(diff));
        if (close) diffCell.classList.add('daedalus-match');
        row.appendChild(diffCell);
      }
      el.valuesBody?.appendChild(row);
    }
  }

  function render() {
    const result = state.result;
    setText(
      el.model,
      result === null || result.worldFile === null
        ? '当てはめられなかった'
        : result.similarityOnly
          ? '相似'
          : 'affine',
    );
    setText(el.rms, result?.rmsMeters == null ? 'RMS —' : `RMS ${formatMeasure(result.rmsMeters)} m`);
    const { memo, badges } = result ? splitWarnings(result.warnings) : { memo: [], badges: [] };
    clear(el.memo);
    if (memo.length > 0) {
      el.memo?.appendChild(make('span', 'daedalus-memo-text', memo.join('・')));
    }
    clear(el.badges);
    for (const badge of badges) {
      el.badges?.appendChild(make('span', 'daedalus-badge', badge));
    }
    renderValues();
    drawSource();
    drawCrop();
    setText(el.legend, `灰=元地図 赤=推定 矢印=残差 ×${ARROW_MAGNIFICATION}`);
  }

  function recalculate() {
    state.recalcCount += 1;
    const affine = trueAffine();
    state.gcps.forEach((gcp) => {
      gcp.geo = applyAffine(affine, gcp.p0);
    });
    rebuildPixelPolylines();
    try {
      const result = fit(fitPairs(), FIT_OPTIONS);
      state.result = result;
      state.worldFile = result.worldFile === null ? null : worldFileFlipY(result.worldFile);
    } catch {
      state.result = null;
      state.worldFile = null;
    }
    render();
  }

  // ---- presets -------------------------------------------------------------

  const presetButtons = [];

  function renderPresetBar() {
    if (!el.presetBar) return;
    clear(el.presetBar);
    for (const preset of OVERLAY_PRESETS) {
      const button = make('button', 'c4h-header-btn', preset.label);
      button.type = 'button';
      button.dataset.overlayPreset = preset.key;
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => applyPreset(preset.key));
      presetButtons.push(button);
      el.presetBar.appendChild(button);
    }
  }

  function markPressed(key) {
    for (const button of presetButtons) {
      const pressed = button.dataset.overlayPreset === key;
      button.setAttribute('aria-pressed', String(pressed));
      button.classList.toggle('active', pressed);
    }
  }

  function leavePreset() {
    state.activePreset = null;
    markPressed(null);
    setText(el.status, `手で動かした入力（${state.gcps.length} 点）`);
  }

  function applyPreset(key) {
    const preset = OVERLAY_PRESETS.find((candidate) => candidate.key === key);
    if (preset === undefined) return;
    state.activePreset = preset.key;
    state.frame.width = FRAME_DEFAULT.width;
    state.frame.height = FRAME_DEFAULT.height;
    state.frame.rotation = (FRAME_DEFAULT.rotationDeg * Math.PI) / 180;
    state.frame.shear = (preset.shearDeg * Math.PI) / 180;
    state.mode = preset.mode;
    state.centerLonLat = [...FRAME_DEFAULT.centerLonLat];
    syncCenterFromLonLat();
    if (el.shear) el.shear.value = String(preset.shearDeg);
    setText(el.shearValue, `${preset.shearDeg}°`);
    if (el.modeWarp) el.modeWarp.checked = preset.mode === 'warp';
    if (el.modePoints) el.modePoints.checked = preset.mode === 'points';
    setGcps([...preset.points], preset.offsets);
    rebuildWorldPolylines();
    fitViewToFrame();
    markPressed(preset.key);
    recalculate();
    setText(el.status, `${preset.label}（${state.gcps.length} 点）`);
  }

  // ---- events --------------------------------------------------------------

  function canvasPoint(canvas, event, board) {
    const rect = canvas.getBoundingClientRect();
    const sx = rect.width > 0 ? board.width / rect.width : 1;
    const sy = rect.height > 0 ? board.height / rect.height : 1;
    return [(event.clientX - rect.left) * sx, (event.clientY - rect.top) * sy];
  }

  function onSourcePointerDown(event) {
    if (!viewSource) return;
    const screen = canvasPoint(el.sourceCanvas, event, BOARD_SOURCE);
    const world = viewSource.fromScreen(screen);
    const tolerance = GRAB_RADIUS_PX / viewSource.scale;
    const handle = hitFrameHandle(state.frame, world, tolerance);
    if (handle === null) return;
    state.drag = { kind: 'frame', handle, last: world };
    el.sourceCanvas?.setPointerCapture?.(event.pointerId);
  }

  function onSourcePointerMove(event) {
    if (state.drag?.kind !== 'frame' || !viewSource) return;
    const world = viewSource.fromScreen(canvasPoint(el.sourceCanvas, event, BOARD_SOURCE));
    state.frame = dragFrame(state.frame, state.drag.handle, state.drag.last, world);
    state.drag.last = world;
    syncLonLatFromCenter();
    recalculate();
  }

  function onSourcePointerUp() {
    if (state.drag?.kind !== 'frame') return;
    state.drag = null;
    fitViewToFrame();
    recalculate();
    leavePreset();
  }

  function cropScreenMarkers() {
    if (!viewCrop) return [];
    return state.gcps.map((gcp) => viewCrop.toScreen(gcp.p));
  }

  function onCropPointerDown(event) {
    if (!viewCrop) return;
    const screen = canvasPoint(el.cropCanvas, event, BOARD_CROP);
    const index = hitPointIndex(cropScreenMarkers(), screen, GRAB_RADIUS_PX);
    if (index >= 0) {
      state.selection = index;
      state.drag = { kind: 'gcp', index };
      el.cropCanvas?.setPointerCapture?.(event.pointerId);
      drawCrop();
      return;
    }
    state.selection = -1;
    state.pendingAdd = screen;
    drawCrop();
  }

  function onCropPointerMove(event) {
    if (state.drag?.kind !== 'gcp' || !viewCrop) return;
    const pixel = viewCrop.fromScreen(canvasPoint(el.cropCanvas, event, BOARD_CROP));
    state.gcps[state.drag.index].p = [
      Math.min(image.width, Math.max(0, pixel[0])),
      Math.min(image.height, Math.max(0, pixel[1])),
    ];
    recalculate();
  }

  function onCropPointerUp(event) {
    if (state.drag?.kind === 'gcp') {
      state.drag = null;
      leavePreset();
      recalculate();
      return;
    }
    if (state.pendingAdd !== null && viewCrop) {
      const screen = canvasPoint(el.cropCanvas, event, BOARD_CROP);
      const moved = Math.hypot(screen[0] - state.pendingAdd[0], screen[1] - state.pendingAdd[1]);
      state.pendingAdd = null;
      if (moved <= GRAB_RADIUS_PX) {
        addGcp(viewCrop.fromScreen(screen));
        leavePreset();
        recalculate();
      }
    }
  }

  function onCropContextMenu(event) {
    if (!viewCrop) return;
    event.preventDefault();
    const screen = canvasPoint(el.cropCanvas, event, BOARD_CROP);
    const index = hitPointIndex(cropScreenMarkers(), screen, GRAB_RADIUS_PX);
    if (index >= 0) removeGcp(index);
  }

  function onKeyDown(event) {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    if (state.selection >= 0) {
      removeGcp(state.selection);
    }
  }

  function onCrsChange() {
    state.crsId = el.crs?.value ?? state.crsId;
    projector = createProjector(state.crsId);
    syncCenterFromLonLat();
    rebuildWorldPolylines();
    fitViewToFrame();
    leavePreset();
    recalculate();
  }

  function onShearInput() {
    const degrees = Number(el.shear?.value ?? 0);
    state.frame.shear = (degrees * Math.PI) / 180;
    setText(el.shearValue, `${degrees}°`);
    leavePreset();
    recalculate();
  }

  function onModeChange() {
    state.mode = el.modePoints?.checked === true ? 'points' : 'warp';
    leavePreset();
    recalculate();
  }

  // ---- start ---------------------------------------------------------------

  if (el.crs) {
    clear(el.crs);
    for (const choice of CRS_CHOICES) {
      const option = make('option', '', `${choice.label}（${choice.id}）`);
      option.value = choice.id;
      el.crs.appendChild(option);
    }
  }

  renderPresetBar();
  el.crs?.addEventListener('change', onCrsChange);
  el.shear?.addEventListener('input', onShearInput);
  el.modeWarp?.addEventListener('change', onModeChange);
  el.modePoints?.addEventListener('change', onModeChange);
  el.reset?.addEventListener('click', () => applyPreset(OVERLAY_PRESETS[0].key));
  el.sourceCanvas?.addEventListener('pointerdown', onSourcePointerDown);
  el.sourceCanvas?.addEventListener('pointermove', onSourcePointerMove);
  el.sourceCanvas?.addEventListener('pointerup', onSourcePointerUp);
  el.sourceCanvas?.addEventListener('pointercancel', onSourcePointerUp);
  el.cropCanvas?.addEventListener('pointerdown', onCropPointerDown);
  el.cropCanvas?.addEventListener('pointermove', onCropPointerMove);
  el.cropCanvas?.addEventListener('pointerup', onCropPointerUp);
  el.cropCanvas?.addEventListener('pointercancel', onCropPointerUp);
  el.cropCanvas?.addEventListener('contextmenu', onCropContextMenu);
  doc.addEventListener('keydown', onKeyDown);

  applyPreset(OVERLAY_PRESETS[0].key);

  return {
    whenSettled: () => Promise.resolve(),
    getRecalcCount: () => state.recalcCount,
    applyPreset,
    getState: () => ({
      activePreset: state.activePreset,
      mode: state.mode,
      crsId: state.crsId,
      gcps: state.gcps.map((gcp) => ({
        p0: [gcp.p0[0], gcp.p0[1]],
        p: [gcp.p[0], gcp.p[1]],
        geo: [gcp.geo[0], gcp.geo[1]],
      })),
      result: state.result,
      worldFile: state.worldFile === null ? null : { ...state.worldFile },
      trueWorldFile: (() => {
        const affine = trueAffine();
        return {
          xScale: affine[0],
          xSkew: affine[1],
          xOrigin: affine[2],
          ySkew: affine[3],
          yScale: affine[4],
          yOrigin: affine[5],
        };
      })(),
      hasContext: { source: sourceCtx !== null, crop: cropCtx !== null },
    }),
  };
}
