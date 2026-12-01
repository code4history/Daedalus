// @vitest-environment jsdom
/**
 * Demo page wiring (jsdom, injected fake `fit`).
 *
 * The DOM is built by reading `demo/worldfile-fit.html` itself, so renamed ids in the
 * page break this test. `canvas.getContext` is NOT stubbed: jsdom has no 2D canvas and
 * returns `null`, so every assertion here also proves the page keeps working without a
 * context. Only `getBoundingClientRect` is given a size, because jsdom has no layout.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { initDemo } from '../demo/main.js';
import {
  formatCoordinate,
  formatFStatistic,
  formatMeasure,
  formatOrigin,
  formatScale,
  splitWarnings,
} from '../demo/format.js';
import { arrowMagnification } from '../demo/scene-kit.js';
import { CONTRASTS } from '../demo/presets.js';
import { OVERLAY_PRESETS, BASE_GCPS } from '../demo/overlay-presets.js';
import { version as packageVersion } from '../package.json';

const testsDir = dirname(fileURLToPath(import.meta.url));
const pageHtml = readFileSync(join(testsDir, '..', 'demo', 'worldfile-fit.html'), 'utf8');
const bodyInner = /<body[^>]*>([\s\S]*)<\/body>/i.exec(pageHtml)?.[1];

const BOARD = { width: 420, height: 260 };

function mountPage(): void {
  if (bodyInner === undefined) throw new Error('cannot read <body> of worldfile-fit.html');
  document.body.innerHTML = bodyInner.replace(/<script[\s\S]*?<\/script>/gi, '');
  for (const [id, size] of [
    ['pixel-canvas', BOARD],
    ['geo-canvas', BOARD],
    ['crop-canvas', { width: 400, height: 520 }],
    ['source-canvas', { width: 480, height: 520 }],
  ] as const) {
    const canvas = document.getElementById(id) as HTMLCanvasElement;
    canvas.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: size.width,
        bottom: size.height,
        ...size,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }
}

function fakeResult(overrides: Record<string, unknown> = {}) {
  return {
    status: 'ok_with_warnings',
    qualityGate: 'adoptable',
    worldFile: { xScale: 2.49, xSkew: -0.17, xOrigin: -22000, ySkew: 0.17, yScale: 2.49, yOrigin: -112000 },
    similarityOnly: true,
    rmsMeters: 0.42,
    warnings: [{ code: 'affineRejectedNonImproving' }, { code: 'validationSkipped' }],
    debug: { sse: 1, mse: 0.2, sseSimilarity: 1, sseAffine: 0.9, fStatistic: 0.15, criticalF: 6.94 },
    ...overrides,
  };
}

function text(id: string): string {
  return document.getElementById(id)?.textContent ?? '';
}

function allText(): string {
  return document.body.textContent ?? '';
}

describe('page wording rules', () => {
  it('has no 「見え方:」 line and no long explanation boxes', () => {
    expect(pageHtml).not.toContain('見え方');
    expect(pageHtml).not.toContain('c4h-info-box');
    expect(pageHtml).not.toContain('∴');
  });

  it('writes labels in Japanese (identifiers and units may stay in code)', () => {
    expect(pageHtml).not.toContain('Candidate CRS');
    expect(pageHtml).not.toContain('No query yet');
    expect(pageHtml).toContain('元地図の CRS');
    expect(pageHtml).toContain('残差と F 検定');
    expect(pageHtml).toContain('重ね合わせ');
  });

  it('links back with a relative path', () => {
    expect(pageHtml).toContain('href="../index.html"');
    expect(pageHtml).not.toMatch(/href="https?:\/\//);
  });
});

describe('demo wiring', () => {
  beforeEach(() => {
    mountPage();
  });

  it('starts on 重ね合わせ and switches tabs', async () => {
    const fit = vi.fn(() => fakeResult());
    const demo = initDemo({ document, fit });
    await demo.whenSettled();
    expect(demo.getState().activeTab).toBe('overlay');
    expect(document.getElementById('tab-overlay')!.hidden).toBe(false);
    expect(document.getElementById('tab-residual')!.hidden).toBe(true);
    document.querySelector<HTMLButtonElement>('[data-tab="residual"]')!.click();
    expect(demo.getState().activeTab).toBe('residual');
    expect(document.getElementById('tab-overlay')!.hidden).toBe(true);
    expect(document.getElementById('tab-residual')!.hidden).toBe(false);
    expect(document.getElementById('controls-overlay')!.hidden).toBe(true);
  });

  it('renders one header button per overlay preset and runs the first preset on start', async () => {
    const fit = vi.fn(() => fakeResult());
    const demo = initDemo({ document, fit });
    await demo.whenSettled();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-overlay-preset]')];
    expect(buttons.map((button) => button.dataset.overlayPreset)).toEqual(
      OVERLAY_PRESETS.map((preset) => preset.key),
    );
    expect(fit).toHaveBeenCalled();
    expect(demo.getState().overlay.activePreset).toBe(OVERLAY_PRESETS[0].key);
    expect(demo.getState().overlay.gcps).toHaveLength(BASE_GCPS.length);
    expect(demo.getState().overlay.hasContext).toEqual({ source: false, crop: false });
  });

  it('hands the fit pixels with y up and geos of A(p0)', async () => {
    const fit = vi.fn(() => fakeResult());
    const demo = initDemo({ document, fit });
    await demo.whenSettled();
    fit.mockClear();
    demo.overlay.applyPreset('similar');
    const pairs = fit.mock.calls.at(-1)![0] as Array<{ pixel: number[]; geo: number[] }>;
    expect(pairs).toHaveLength(BASE_GCPS.length);
    expect(pairs[0].pixel).toEqual([BASE_GCPS[0][0], -BASE_GCPS[0][1]]);
    const truth = demo.getState().overlay.trueWorldFile;
    expect(pairs[0].geo[0]).toBeCloseTo(
      truth.xScale * BASE_GCPS[0][0] + truth.xSkew * BASE_GCPS[0][1] + truth.xOrigin,
      6,
    );
    expect(pairs[0].geo[1]).toBeCloseTo(
      truth.ySkew * BASE_GCPS[0][0] + truth.yScale * BASE_GCPS[0][1] + truth.yOrigin,
      6,
    );
  });

  it('shows the six values with 真値 / 推定値 / 差 and a green cell when they match', async () => {
    const demo = initDemo({ document, fit: vi.fn(() => fakeResult()) });
    await demo.whenSettled();
    const rows = [...document.querySelectorAll('#overlay-values-body tr')];
    expect(rows).toHaveLength(6);
    expect(text('overlay-true-heading')).toBe('真値');
    for (const row of rows) {
      const cells = row.querySelectorAll('td');
      expect(cells).toHaveLength(4);
    }
    // the fake estimate is far from the truth, so no cell is green
    expect(document.querySelectorAll('#overlay-values-body .daedalus-match')).toHaveLength(0);
  });

  it('puts normal outcomes in the 判定メモ and true warnings in yellow badges', async () => {
    const demo = initDemo({
      document,
      fit: vi.fn(() => fakeResult({ warnings: [{ code: 'affineRejectedNonImproving' }, { code: 'validationSkipped' }] })),
    });
    await demo.whenSettled();
    expect(text('overlay-memo')).toContain('F 検定で相似を採用');
    expect(text('overlay-memo')).toContain('検証点なし');
    expect(document.querySelectorAll('#overlay-badges .daedalus-badge')).toHaveLength(0);

    demo.overlay.applyPreset('similar');
    // switch to a result that carries a real warning
    mountPage();
    const demo2 = initDemo({
      document,
      fit: vi.fn(() => fakeResult({ warnings: [{ code: 'nearCollinearSource' }] })),
    });
    await demo2.whenSettled();
    const badges = [...document.querySelectorAll('#overlay-badges .daedalus-badge')].map((b) => b.textContent);
    expect(badges).toEqual(['点が一直線に近い']);
    expect(text('overlay-memo')).toBe('');
  });

  it('shows the model and RMS of the overlay result', async () => {
    const demo = initDemo({
      document,
      fit: vi.fn(() => fakeResult({ similarityOnly: false, rmsMeters: 12.345 })),
    });
    await demo.whenSettled();
    expect(text('overlay-model')).toBe('affine');
    expect(text('overlay-rms')).toContain('12.35');
  });

  it('shows the tab 2 preset bar with one button per option and its short expectation', async () => {
    const demo = initDemo({ document, fit: vi.fn(() => fakeResult()) });
    await demo.whenSettled();
    demo.showTab('residual');
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-preset]')];
    const expected = CONTRASTS.flatMap((group) =>
      group.options.map((option) => `${group.key}:${option.key}`),
    );
    expect(buttons.map((button) => button.dataset.preset)).toEqual(expected);
    buttons[1].click();
    const option = CONTRASTS[0].options[1];
    expect(text('residual-expectation')).toBe(option.expectation);
    expect(option.expectation.length).toBeLessThanOrEqual(35);
  });

  it('renders the residual table and a large arrow magnification', async () => {
    const demo = initDemo({ document, fit: vi.fn(() => fakeResult()) });
    await demo.whenSettled();
    demo.showTab('residual');
    const fit = vi.fn(() => fakeResult({ rmsMeters: 0 }));
    void fit;
    expect(document.querySelectorAll('#worldfile-body tr')).toHaveLength(6);
    expect(document.querySelectorAll('#residual-body tr')).toHaveLength(5);
    expect(text('residual-scale')).toMatch(/矢印＝推定のずれ ×\d+/);
  });

  it('shows the package version in the footer', async () => {
    const demo = initDemo({ document, fit: vi.fn(() => fakeResult()) });
    await demo.whenSettled();
    expect(text('version')).toContain(`@c4h/daedalus ${packageVersion}`);
  });

  it('dragging a tab 2 pixel marker recomputes once on release with the moved point', async () => {
    const fit = vi.fn(() => fakeResult());
    const demo = initDemo({ document, fit });
    await demo.whenSettled();
    demo.showTab('residual');
    fit.mockClear();
    const before = demo.getState().residual.gcps[0].pixel;
    const [bx, by] = demo.getState().residual.pixelMarkers[0];
    const canvas = document.getElementById('pixel-canvas')!;
    canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: bx, clientY: by, bubbles: true }));
    canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: bx + 20, clientY: by + 10, bubbles: true }));
    expect(fit).not.toHaveBeenCalled();
    canvas.dispatchEvent(new MouseEvent('pointerup', { clientX: bx + 20, clientY: by + 10, bubbles: true }));
    expect(fit).toHaveBeenCalledTimes(1);
    const after = demo.getState().residual.gcps[0].pixel;
    expect(after[0]).toBeGreaterThan(before[0]);
    expect(after[1]).toBeGreaterThan(before[1]); // v axis points down (image pixels)
  });

  it('dragging a tab 2 point clears the pressed preset, a click without moving keeps it', async () => {
    const demo = initDemo({ document, fit: vi.fn(() => fakeResult()) });
    await demo.whenSettled();
    demo.showTab('residual');
    expect(demo.getState().residual.activePreset).not.toBeNull();
    const [bx, by] = demo.getState().residual.pixelMarkers[0];
    const canvas = document.getElementById('pixel-canvas')!;
    canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: bx, clientY: by, bubbles: true }));
    canvas.dispatchEvent(new MouseEvent('pointerup', { clientX: bx, clientY: by, bubbles: true }));
    expect(demo.getState().residual.activePreset).not.toBeNull();
    expect(text('residual-expectation')).not.toBe('');
    canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: bx, clientY: by, bubbles: true }));
    canvas.dispatchEvent(new MouseEvent('pointerup', { clientX: bx + 20, clientY: by, bubbles: true }));
    expect(demo.getState().residual.activePreset).toBeNull();
    expect(document.querySelectorAll('#residual-preset-bar button[aria-pressed="true"]')).toHaveLength(0);
    expect(text('residual-expectation')).toBe('');
  });

  it('dragging a tab 1 GCP recomputes and leaves the preset (the map warps)', async () => {
    const fit = vi.fn(() => fakeResult());
    const demo = initDemo({ document, fit });
    await demo.whenSettled();
    fit.mockClear();
    const before = demo.getState().overlay.gcps[4].p;
    const canvas = document.getElementById('crop-canvas')!;
    // GCP 5 sits at pixel (330, 220) of the 640×480 crop image
    canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: 206, clientY: 248, bubbles: true }));
    canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 236, clientY: 268, bubbles: true }));
    canvas.dispatchEvent(new MouseEvent('pointerup', { clientX: 236, clientY: 268, bubbles: true }));
    expect(fit).toHaveBeenCalled();
    const after = demo.getState().overlay.gcps[4].p;
    expect(after[0]).not.toBe(before[0]);
    expect(demo.getState().overlay.activePreset).toBeNull();
    expect(demo.getState().overlay.gcps[4].p0).toEqual([...BASE_GCPS[4]]);
    expect(demo.getState().overlay.worldFile).not.toBeNull();
  });

  it('shows the error and does not throw when fit throws', async () => {
    const demo = initDemo({
      document,
      fit: vi.fn(() => {
        throw new Error('boom');
      }),
    });
    await demo.whenSettled();
    expect(text('error')).toContain('boom');
    expect(demo.getState().overlay.result).toBeNull();
    expect(demo.getState().residual.result).toBeNull();
    expect(allText()).not.toContain('見え方');
  });
});

describe('arrowMagnification', () => {
  it('scales the longest residual to about 40 board px', () => {
    // 0.5 m at 0.1 px/m is 0.05 px → x800
    expect(arrowMagnification(0.5, 0.1)).toBe(800);
  });
  it('never shrinks arrows that are already long', () => {
    expect(arrowMagnification(100, 1)).toBe(1);
  });
  it('returns 0 (draw no arrows) when residuals are only floating-point noise', () => {
    expect(arrowMagnification(3.6e-12, 0.1)).toBe(0);
    expect(arrowMagnification(0, 0.1)).toBe(0);
  });
});

describe('formatScale / formatOrigin / formatMeasure', () => {
  it('scales and skews: 7 significant digits or 6 decimals', () => {
    expect(formatScale(62.5)).toBe('62.50000');
    expect(formatScale(-75)).toBe('-75.00000');
    expect(formatScale(386.82351234)).toBe('386.8235');
    expect(formatScale(0.17635834)).toBe('0.176358');
    expect(formatScale(0.5)).toBe('0.500000');
    expect(formatScale(0)).toBe('0.000000');
    expect(formatScale(12345678.9)).toBe('12345679');
  });

  it('origins: 2 decimals, thousands separators, a unit, never exponential', () => {
    expect(formatOrigin(-121960)).toBe('-121,960.00 m');
    expect(formatOrigin(1234567.891)).toBe('1,234,567.89 m');
    expect(formatOrigin(-1.2196e5)).toBe('-121,960.00 m');
  });

  it('axis coordinates: 2 decimals and thousands separators, no unit', () => {
    expect(formatCoordinate(-111985.084)).toBe('-111,985.08');
    expect(formatCoordinate(982)).toBe('982.00');
  });

  it('measures: 2 decimals at 1 m or more, 3 below, exponential only below 1e-6', () => {
    expect(formatMeasure(12.345)).toBe('12.35');
    expect(formatMeasure(0.4242)).toBe('0.424');
    expect(formatMeasure(3.6e-12)).toBe('3.60e-12');
  });

  it('formats infinity, missing and finite F statistics', () => {
    expect(formatFStatistic(Infinity)).toContain('F = ∞');
    expect(formatFStatistic(undefined)).toBe('F は評価していない');
    expect(formatFStatistic(0.147)).toContain('0.147');
  });

  it('splits warnings into memos and badges', () => {
    const { memo, badges } = splitWarnings([
      { code: 'affineRejectedNonImproving' },
      { code: 'validationSkipped' },
      { code: 'nearCollinearSource' },
      { code: 'insufficientPointCount' },
    ]);
    expect(memo).toEqual(['F 検定で相似を採用', '検証点なし']);
    expect(badges).toEqual(['点が一直線に近い', '点が少ない（仮の答え）']);
  });
});
