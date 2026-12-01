/**
 * Builds `demo/data/japan-land.geojson` from the Natural Earth 1:10m land polygons.
 *
 * Steps: download → clip to the Japan bbox → Douglas-Peucker thinning → write GeoJSON and
 * its provenance record. Run with `node scripts/build-demo-coastline.mjs` (needs network).
 * The demo itself never downloads anything: it ships the generated file.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const SOURCE_URL =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_land.geojson";
const SOURCE_NAME = "Natural Earth 1:10m Physical Vectors - Land";
const BBOX = { west: 122, south: 20, east: 154, north: 46 };
const MAX_BYTES = 300 * 1024;
/** Thinning ladder (degrees). The first tolerance that fits MAX_BYTES wins. */
const TOLERANCE_LADDER = [0.001, 0.002, 0.004, 0.008, 0.016, 0.032];
const DECIMALS = 5;

const outDir = fileURLToPath(new URL("../demo/data/", import.meta.url));

// --- geometry -------------------------------------------------------------

/** Sutherland-Hodgman clip of one closed ring against the bbox rectangle. */
function clipRing(ring) {
  const edges = [
    { inside: ([x]) => x >= BBOX.west, cut: (a, b) => intersectX(a, b, BBOX.west) },
    { inside: ([x]) => x <= BBOX.east, cut: (a, b) => intersectX(a, b, BBOX.east) },
    { inside: ([, y]) => y >= BBOX.south, cut: (a, b) => intersectY(a, b, BBOX.south) },
    { inside: ([, y]) => y <= BBOX.north, cut: (a, b) => intersectY(a, b, BBOX.north) },
  ];
  let output = ring;
  for (const edge of edges) {
    const input = output;
    output = [];
    if (input.length === 0) break;
    for (let i = 0; i < input.length; i++) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      const curIn = edge.inside(cur);
      const prevIn = edge.inside(prev);
      if (curIn) {
        if (!prevIn) output.push(edge.cut(prev, cur));
        output.push(cur);
      } else if (prevIn) {
        output.push(edge.cut(prev, cur));
      }
    }
  }
  return output;
}

function intersectX(a, b, x) {
  const t = (x - a[0]) / (b[0] - a[0]);
  return [x, a[1] + t * (b[1] - a[1])];
}

function intersectY(a, b, y) {
  const t = (y - a[1]) / (b[1] - a[1]);
  return [a[0] + t * (b[0] - a[0]), y];
}

/** Iterative Douglas-Peucker polyline thinning (works on open point lists). */
function thin(points, tolerance) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  const tolSq = tolerance * tolerance;
  while (stack.length > 0) {
    const [first, last] = stack.pop();
    let farthest = -1;
    let farthestDistSq = tolSq;
    for (let i = first + 1; i < last; i++) {
      const distSq = perpendicularDistSq(points[i], points[first], points[last]);
      if (distSq > farthestDistSq) {
        farthestDistSq = distSq;
        farthest = i;
      }
    }
    if (farthest > 0) {
      keep[farthest] = 1;
      stack.push([first, farthest], [farthest, last]);
    }
  }
  const out = [];
  for (let i = 0; i < points.length; i++) if (keep[i]) out.push(points[i]);
  return out;
}

// --- artificial clip edges -------------------------------------------------

/** Clip boundaries a point sits on (a corner sits on two). */
function boundaryTags([x, y]) {
  const tags = [];
  if (x === BBOX.west) tags.push("w");
  if (x === BBOX.east) tags.push("e");
  if (y === BBOX.south) tags.push("s");
  if (y === BBOX.north) tags.push("n");
  return tags;
}

/**
 * An edge whose both ends are on the same clip boundary is not coastline: it is a
 * seam the polygon clip left behind. The ring is cut at those edges and the edges
 * are dropped, so no artificial straight line survives on the boundary.
 */
function cutBoundarySeams(ring) {
  const n = ring.length;
  const cuts = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const ta = boundaryTags(a);
    const tb = boundaryTags(b);
    if (ta.some((tag) => tb.includes(tag))) cuts.push(i);
  }
  if (cuts.length === 0) return [ring];
  const lines = [];
  let start = cuts[cuts.length - 1] + 1;
  for (const cut of cuts) {
    const line = [];
    for (let i = start; i <= cut; i++) line.push(ring[i % n]);
    if (line.length >= 2) lines.push(line);
    start = cut + 1;
  }
  return lines;
}

function perpendicularDistSq(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq;
  const clamped = Math.max(0, Math.min(1, t));
  const projX = a[0] + clamped * dx;
  const projY = a[1] + clamped * dy;
  return (p[0] - projX) ** 2 + (p[1] - projY) ** 2;
}

const round = (value) => Math.round(value * 10 ** DECIMALS) / 10 ** DECIMALS;

function cleanRing(ring) {
  const out = [];
  for (const point of ring) {
    const rounded = [round(point[0]), round(point[1])];
    const last = out[out.length - 1];
    if (!last || last[0] !== rounded[0] || last[1] !== rounded[1]) out.push(rounded);
  }
  return out;
}

function ringsOf(geometry) {
  if (geometry.type === "Polygon") return geometry.coordinates;
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat();
  return [];
}

// --- build ----------------------------------------------------------------

console.log(`fetching ${SOURCE_URL}`);
const response = await fetch(SOURCE_URL);
if (!response.ok) throw new Error(`fetch failed: ${response.status}`);
const land = await response.json();
console.log(`features: ${land.features.length}`);

const clipped = [];
for (const feature of land.features) {
  for (const ring of ringsOf(feature.geometry)) {
    const cut = clipRing(ring);
    if (cut.length >= 4) clipped.push(cut);
  }
}
console.log(`clipped rings: ${clipped.length}`);

let chosen = null;
for (const tolerance of TOLERANCE_LADDER) {
  const lines = clipped
    .flatMap(cutBoundarySeams)
    .map((line) => thin(line, tolerance))
    .filter((line) => line.length >= 2)
    .map(cleanRing)
    .filter((line) => line.length >= 2);
  const collection = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: { type: "MultiLineString", coordinates: lines },
      },
    ],
  };
  const text = JSON.stringify(collection);
  console.log(`tolerance ${tolerance}: ${text.length} bytes, ${lines.length} lines`);
  if (text.length <= MAX_BYTES) {
    chosen = { tolerance, text, lines };
    break;
  }
}
if (chosen === null) throw new Error(`no tolerance in the ladder fits ${MAX_BYTES} bytes`);

await mkdir(outDir, { recursive: true });
const retrieved = new Date().toISOString().slice(0, 10);
const provenance = {
  source: SOURCE_NAME,
  repository: "https://github.com/nvkelso/natural-earth-vector",
  url: SOURCE_URL,
  release: "v5.1.2",
  license: "public domain",
  retrieved,
  clipBboxLonLat: [BBOX.west, BBOX.south, BBOX.east, BBOX.north],
  clipMethod:
    "Sutherland-Hodgman per ring against the bbox, then every edge whose ends both lie on the same bbox side is cut out, so no seam line stays on the boundary",
  thinning: `Douglas-Peucker tolerance ${chosen.tolerance} deg, coordinates rounded to ${DECIMALS} decimals`,
  generatedBy: "scripts/build-demo-coastline.mjs",
  output: "demo/data/japan-land.geojson",
  bytes: chosen.text.length,
  lines: chosen.lines.length,
};
await writeFile(new URL("japan-land.geojson", `file://${outDir}`), chosen.text);
await writeFile(
  new URL("japan-land.provenance.json", `file://${outDir}`),
  `${JSON.stringify(provenance, null, 2)}\n`,
);
console.log(`wrote demo/data/japan-land.geojson (${chosen.text.length} bytes)`);
