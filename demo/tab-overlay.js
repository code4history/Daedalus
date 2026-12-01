/**
 * Tab 1 「重ね合わせ」: the fitting, the red overlay and panel ③.
 *
 * Everything the user operates — crop frame, GCPs, warp, pan and zoom — lives in
 * `scene.js`. This file only calls `fit` (by default `fitWorldFile` from `src`),
 * draws the estimated coastline over panel ① and renders the six values. GCPs hold a
 * y-down image pixel, and the fit is handed pixels with y up (v negated) with
 * `geo = A(p0)`; the returned world file is converted back to y down before it is
 * shown or applied.
 */
import { fitWorldFile } from '../src/index.ts';
import {
  RESIDUAL_NOISE_METRES,
  applyAffine,
  drawArrow,
  drawPolylines,
  worldFileFlipY,
  worldFileToAffine,
} from './scene-kit.js';
import { createScene } from './scene.js';
import { formatMeasure, formatOrigin, formatScale, splitWarnings } from './format.js';
import { CRS_CHOICES, createProjector } from './crs.js';
import { FRAME_DEFAULT, IMAGE_SIZE, OVERLAY_PRESETS, PLACE_LABELS } from './overlay-presets.js';
import japanLandText from './data/japan-land.geojson?raw';

const japanLand = JSON.parse(japanLandText);

/** Residual arrows are drawn this many times the residual, in map coordinates. */
export const ARROW_MAGNIFICATION = 3;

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
  overlay: '#d23b2e',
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
    zoomFrame: $('overlay-zoom-frame'),
    zoomAll: $('overlay-zoom-all'),
    legend: $('overlay-legend'),
    count: $('overlay-count'),
    model: $('overlay-model'),
    rms: $('overlay-rms'),
    memo: $('overlay-memo'),
    badges: $('overlay-badges'),
    valuesBody: $('overlay-values-body'),
    trueHeading: $('overlay-true-heading'),
    boardArea: $('tab-overlay'),
  };

  const state = {
    crsId: 'EPSG:6674',
    activePreset: null,
    result: null,
    worldFile: null,
    recalcCount: 0,
    applyingPreset: false,
  };

  let projector = createProjector(state.crsId);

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

  // ---- scene ---------------------------------------------------------------

  function drawOverlay(ctx, view, scene) {
    const wf = state.worldFile;
    if (wf === null) return;
    const toWorld = worldFileToAffine(wf);
    const warp = scene.getWarp();
    const pixels = scene.getPixelPolylines();
    const drawn = scene.getState().mode === 'warp' ? warp.mapPolylines(pixels) : pixels;
    const overlay = drawn.map((line) => line.map((point) => applyAffine(toWorld, point)));
    drawPolylines(ctx, overlay, view, {
      strokeStyle: COLOR.overlay,
      lineWidth: 1,
    });
    // residual arrows in map coordinates: 実測位置 → 実測位置 + k·(推定 − 実測)
    for (const gcp of scene.getState().gcps) {
      const predicted = applyAffine(toWorld, gcp.p);
      const dx = predicted[0] - gcp.geo[0];
      const dy = predicted[1] - gcp.geo[1];
      if (!(Math.hypot(dx, dy) >= RESIDUAL_NOISE_METRES)) continue;
      drawArrow(
        ctx,
        view.toScreen(gcp.geo),
        view.toScreen([
          gcp.geo[0] + ARROW_MAGNIFICATION * dx,
          gcp.geo[1] + ARROW_MAGNIFICATION * dy,
        ]),
        { strokeStyle: COLOR.arrow, lineWidth: 2 },
      );
    }
  }

  const scene = createScene({
    sourceCanvas: $('source-canvas'),
    cropCanvas: $('crop-canvas'),
    image,
    project: projector.project,
    unproject: projector.unproject,
    coastline: geojson,
    onChange: onSceneChange,
    drawOverlay,
    labels: PLACE_LABELS,
  });

  // ---- outputs -------------------------------------------------------------

  function renderValues() {
    clear(el.valuesBody);
    setText(el.trueHeading, scene.isDistorted() ? '歪ませる前' : '真値');
    const wf = state.worldFile;
    const truthWf = scene.trueWorldFile();
    const linear = Math.hypot(truthWf.xScale, truthWf.xSkew, truthWf.ySkew, truthWf.yScale);
    const tolerance = 1e-9 * Math.max(linear, Number.MIN_VALUE);
    for (const [key, letter, kind] of VALUE_ROWS) {
      const row = make('tr');
      const name = make('td', 'daedalus-num');
      name.appendChild(make('code', '', key));
      name.appendChild(doc.createTextNode(` (${letter})`));
      row.appendChild(name);
      const truthValue = truthWf[key];
      const estimate = wf ? wf[key] : null;
      const format = kind === 'origin' ? formatOrigin : formatScale;
      row.appendChild(make('td', 'daedalus-num', format(truthValue)));
      row.appendChild(make('td', 'daedalus-num', estimate === null ? '—' : format(estimate)));
      if (estimate === null) {
        row.appendChild(make('td', 'daedalus-num', '—'));
      } else {
        const diff = estimate - truthValue;
        const close = Math.abs(diff) <= tolerance;
        const diffCell = make('td', 'daedalus-num', close ? '0' : format(diff));
        if (close) diffCell.classList.add('daedalus-match');
        row.appendChild(diffCell);
      }
      el.valuesBody?.appendChild(row);
    }
  }

  function render() {
    const result = state.result;
    const model = result === null || result.worldFile === null
      ? '当てはめられなかった'
      : result.similarityOnly
        ? '相似'
        : 'affine';
    setText(el.model, model);
    el.model?.classList.toggle('daedalus-affine', model === 'affine');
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
    setText(el.legend, `灰＝元地図 赤＝推定 矢印＝推定のずれ ×${ARROW_MAGNIFICATION}`);
    const count = scene.getState().gcps.length;
    setText(el.count, count > 0 ? `GCP ${count} 点` : '');
  }

  function onSceneChange() {
    state.recalcCount += 1;
    if (!state.applyingPreset) leavePreset();
    try {
      const result = fit(scene.getFitPairs(), FIT_OPTIONS);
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
  }

  function applyPreset(key) {
    const preset = OVERLAY_PRESETS.find((candidate) => candidate.key === key);
    if (preset === undefined) return;
    state.activePreset = preset.key;
    state.applyingPreset = true;
    try {
      scene.batch(() => {
        scene.setMode(preset.mode);
        scene.setFrame({
          width: FRAME_DEFAULT.width,
          height: FRAME_DEFAULT.height,
          rotation: (FRAME_DEFAULT.rotationDeg * Math.PI) / 180,
          shear: (preset.shearDeg * Math.PI) / 180,
        });
        scene.setCenterLonLat([...FRAME_DEFAULT.centerLonLat]);
        scene.setGcps([...preset.points], preset.warpOffsets, preset.placeOffsets);
      });
      scene.resetView();
    } finally {
      state.applyingPreset = false;
    }
    if (el.shear) el.shear.value = String(preset.shearDeg);
    setText(el.shearValue, `${preset.shearDeg}°`);
    if (el.modeWarp) el.modeWarp.checked = preset.mode === 'warp';
    if (el.modePoints) el.modePoints.checked = preset.mode === 'points';
    markPressed(preset.key);
  }

  // ---- controls ------------------------------------------------------------

  function onCrsChange() {
    state.crsId = el.crs?.value ?? state.crsId;
    projector = createProjector(state.crsId);
    scene.setProject(projector.project, projector.unproject);
    leavePreset();
  }

  function onShearInput() {
    const degrees = Number(el.shear?.value ?? 0);
    scene.setShear((degrees * Math.PI) / 180);
    setText(el.shearValue, `${degrees}°`);
    leavePreset();
  }

  function onModeChange() {
    scene.setMode(el.modePoints?.checked === true ? 'points' : 'warp');
    leavePreset();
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
  el.zoomFrame?.addEventListener('click', () => scene.zoomToFrame());
  el.zoomAll?.addEventListener('click', () => scene.zoomToAll());
  const redraw = () => scene.redraw();
  globalThis.addEventListener?.('resize', redraw);
  if (typeof ResizeObserver !== 'undefined' && el.boardArea) {
    new ResizeObserver(redraw).observe(el.boardArea);
  }

  applyPreset(OVERLAY_PRESETS[0].key);

  return {
    whenSettled: () => Promise.resolve(),
    getRecalcCount: () => state.recalcCount,
    applyPreset,
    scene,
    getState: () => {
      const sceneState = scene.getState();
      return {
        activePreset: state.activePreset,
        mode: sceneState.mode,
        crsId: state.crsId,
        gcps: sceneState.gcps,
        result: state.result,
        worldFile: state.worldFile === null ? null : { ...state.worldFile },
        trueWorldFile: scene.trueWorldFile(),
        hasContext: {
          source: ($('source-canvas')?.getContext?.('2d') ?? null) !== null,
          crop: ($('crop-canvas')?.getContext?.('2d') ?? null) !== null,
        },
      };
    },
  };
}
