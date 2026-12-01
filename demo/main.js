/**
 * Page entry: two tabs on one page.
 *
 * - 「重ね合わせ」 (default): `tab-overlay.js` — crop frame, GCPs, distortion, overlay
 * - 「残差と F 検定」: `tab-residual.js` — residual arrows and the F test
 *
 * Start only when the page asks for it, so tests can build the DOM and inject `fit`
 * first.
 */
import { version as packageVersion } from '../package.json';
import { initOverlay } from './tab-overlay.js';
import { initResidual } from './tab-residual.js';

export { initOverlay, initResidual };
export { arrowMagnification } from './tab-residual.js';
export { formatFStatistic, formatMeasure, formatOrigin, formatScale } from './format.js';

export function initDemo(config = {}) {
  const doc = config.document ?? globalThis.document;
  const $ = (id) => doc.getElementById(id);

  const overlay = initOverlay({ ...config, document: doc });
  const residual = initResidual({ ...config, document: doc });

  const panels = {
    overlay: $('tab-overlay'),
    residual: $('tab-residual'),
    controls: $('controls-overlay'),
    presets: $('overlay-preset-bar'),
  };
  let activeTab = 'overlay';

  function showTab(name) {
    activeTab = name;
    const isOverlay = name === 'overlay';
    if (panels.overlay) panels.overlay.hidden = !isOverlay;
    if (panels.controls) panels.controls.hidden = !isOverlay;
    if (panels.presets) panels.presets.hidden = !isOverlay;
    if (panels.residual) panels.residual.hidden = isOverlay;
    for (const button of doc.querySelectorAll('[data-tab]')) {
      const active = button.dataset.tab === name;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    }
    const status = $('status');
    if (status) status.textContent = isOverlay ? '重ね合わせ' : '残差と F 検定';
  }

  for (const button of doc.querySelectorAll('[data-tab]')) {
    button.addEventListener('click', () => showTab(button.dataset.tab));
  }

  const versionNode = $('version');
  if (versionNode) {
    versionNode.textContent = `@c4h/daedalus ${packageVersion}・海岸線: Natural Earth 1:10m land`;
  }

  showTab('overlay');

  return {
    whenSettled: () => Promise.resolve(),
    showTab,
    getRecalcCount: () => overlay.getRecalcCount() + residual.getRecalcCount(),
    getState: () => ({
      activeTab,
      overlay: overlay.getState(),
      residual: residual.getState(),
    }),
    overlay,
    residual,
  };
}

// Start only when the page asks for it.
if (typeof document !== 'undefined' && document.body?.dataset?.demoAutoInit === 'true') {
  initDemo();
}
