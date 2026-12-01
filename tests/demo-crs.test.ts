/**
 * The four demo CRSs must project their defining points to the documented places.
 * These are the reference points a reader can check by hand:
 * - EPSG:6674 (JGD2011 / Japan Plane Rectangular CS VI): origin at 136°E 36°N → (0, 0)
 * - EPSG:6677 (same, IX): origin at 139°50′E 36°N → (0, 0)
 * - EPSG:6690 (JGD2011 / UTM zone 53N): central meridian 135°E → x = 500000 m
 * - EPSG:3857 (Web Mercator): (180°, 0°) → (20037508.34…, 0)
 */
import { describe, expect, it } from 'vitest';

import { CRS_CHOICES, createProjector, findCrs } from '../demo/crs.js';

describe('demo CRS definitions', () => {
  it('offers exactly the four documented CRSs', () => {
    expect(CRS_CHOICES.map((choice) => choice.id)).toEqual([
      'EPSG:6674',
      'EPSG:6677',
      'EPSG:6690',
      'EPSG:3857',
    ]);
    expect(findCrs('EPSG:6677').id).toBe('EPSG:6677');
    expect(findCrs('no-such-crs').id).toBe('EPSG:6674');
  });

  it('EPSG:6674 projects its origin (136°E 36°N) to (0, 0)', () => {
    const { project, unproject } = createProjector('EPSG:6674');
    const [x, y] = project([136, 36]);
    expect(x).toBeCloseTo(0, 6);
    expect(y).toBeCloseTo(0, 6);
    const [lon, lat] = unproject([0, 0]);
    expect(lon).toBeCloseTo(136, 9);
    expect(lat).toBeCloseTo(36, 9);
  });

  it('EPSG:6677 projects its origin (139°50′E 36°N) to (0, 0)', () => {
    const { project, unproject } = createProjector('EPSG:6677');
    const [x, y] = project([139 + 50 / 60, 36]);
    expect(x).toBeCloseTo(0, 6);
    expect(y).toBeCloseTo(0, 6);
    const [lon, lat] = unproject([0, 0]);
    expect(lon).toBeCloseTo(139 + 50 / 60, 9);
    expect(lat).toBeCloseTo(36, 9);
  });

  it('EPSG:6690 (UTM 53N) puts the central meridian 135°E at x = 500000 m', () => {
    const { project } = createProjector('EPSG:6690');
    for (const lat of [30, 36, 44]) {
      const [x] = project([135, lat]);
      expect(x).toBeCloseTo(500000, 3);
    }
  });

  it('EPSG:3857 (Web Mercator) maps (180°, 0°) to (20037508.34…, 0)', () => {
    const { project } = createProjector('EPSG:3857');
    const [x, y] = project([180, 0]);
    expect(x).toBeCloseTo(20037508.342789244, 3);
    expect(y).toBeCloseTo(0, 6);
  });
});
