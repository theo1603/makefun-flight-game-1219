// Saffron Skiff: Lantern Run — the archipelago.
//
// The world is a heightfield over a dusk sea: a home island with a flattened
// airstrip, a ring of smaller islands, one ash volcano, and a lighthouse point.
// Coordinates are metres: x east, y up, z south (so heading 0 flies toward -z,
// "north"). Everything is deterministic — the same islands, trees and clouds
// on every load, which also makes the screenshots reproducible.

export const RUNWAY = {
  x: 0, // centreline
  zNorth: -520, // far threshold (heading 0 end)
  zSouth: 520, // near threshold, where you start
  halfWidth: 34,
  elev: 14, // flattened plateau height
};

export const SEA_LEVEL = 0;

// Islands as gaussian bumps: [x, z, radius, peakHeight]. The first is home.
const ISLANDS = [
  [0, 0, 1500, 190], // home island (runway plateau carved into it)
  [-2600, -2100, 1050, 300], // volcano island, north-west
  [2400, -2600, 900, 210],
  [3300, 300, 1150, 240],
  [1900, 2500, 850, 170],
  [-900, 3300, 1000, 200],
  [-3200, 1400, 900, 230],
  [-1500, -4200, 800, 160],
  [900, -4600, 950, 260],
  [4600, -1500, 750, 150],
  [-4800, -600, 850, 180],
  [4200, 2600, 700, 140],
  [-4200, 3400, 750, 155],
  [300, 5200, 900, 175],
  [-6000, -3200, 1100, 220],
  [6200, 600, 1000, 200],
];

export const VOLCANO = { x: -2600, z: -2100, rim: 300 };

function smoothstep(a, b, v) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Deterministic 2D hash noise in [0, 1). */
export function hash2(x, z) {
  let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

function ridgeNoise(x, z) {
  // Layered sine ridges: cheap, smooth, and gives slopes something to shade.
  return (
    Math.sin(x * 0.0016 + Math.sin(z * 0.0011) * 2.1) * 0.5 +
    Math.sin(z * 0.0023 + Math.sin(x * 0.0009) * 1.7) * 0.35 +
    Math.sin((x + z) * 0.005) * 0.15
  );
}

/** Terrain height in metres at (x, z); <= 0 is under the sea. */
export function terrainHeight(x, z) {
  let h = -26; // sea floor
  for (const [ix, iz, r, peak] of ISLANDS) {
    const dx = x - ix;
    const dz = z - iz;
    const d2 = dx * dx + dz * dz;
    const reach = r * 2.6;
    if (d2 > reach * reach) continue;
    const fall = Math.exp(-d2 / (r * r));
    h += peak * fall + ridgeNoise(x, z) * 46 * fall;
  }
  // Volcano crater: dip the summit so the cone reads as a volcano.
  const vdx = x - VOLCANO.x;
  const vdz = z - VOLCANO.z;
  const vd = Math.sqrt(vdx * vdx + vdz * vdz);
  if (vd < 520) h -= 95 * Math.exp(-(vd * vd) / (260 * 260));

  // Carve the runway plateau into the home island: flat strip, soft apron.
  const across = Math.abs(x - RUNWAY.x);
  const along = Math.max(RUNWAY.zNorth - 260 - z, z - (RUNWAY.zSouth + 260), 0);
  const stripDist = Math.max(across - (RUNWAY.halfWidth + 90), along);
  const blend = smoothstep(0, 520, stripDist);
  if (blend < 1) h = RUNWAY.elev * (1 - blend) + h * blend;
  return h;
}

/** True when (x, z) is on the paved strip itself. */
export function onRunway(x, z) {
  return (
    Math.abs(x - RUNWAY.x) <= RUNWAY.halfWidth &&
    z >= RUNWAY.zNorth &&
    z <= RUNWAY.zSouth
  );
}

// The lantern-ring course: a loop out over the water and home again. Rings
// face along the course direction so you thread them, not clip them sideways.
const COURSE_POINTS = [
  [0, 150, -1500],
  [1300, 210, -2400],
  [2600, 260, -1500],
  [3100, 190, 200],
  [2200, 240, 1700],
  [700, 170, 2600],
  [-1100, 230, 2400],
  [-2500, 280, 1100],
  [-2900, 320, -700],
  [-1700, 240, -2100],
];

export function makeCourse(count) {
  const pts = COURSE_POINTS.slice(0, count);
  return pts.map(([x, y, z], i) => {
    // Face the incoming leg, so each gate presents its full circle to the
    // pilot flying the course. Ring 1 is approached from the home strip.
    const prev = i === 0 ? [RUNWAY.x, y, RUNWAY.zSouth] : pts[i - 1];
    const heading = Math.atan2(x - prev[0], -(z - prev[2]));
    return { x, y, z, r: 52, heading, passed: false, flash: 0 };
  });
}

// Trees: scattered deterministically where the land is green and not too steep.
export const TREES = (() => {
  const trees = [];
  for (let i = 0; i < 2600 && trees.length < 900; i += 1) {
    const x = (hash2(i, 11) - 0.5) * 13000;
    const z = (hash2(i, 47) - 0.5) * 13000;
    const h = terrainHeight(x, z);
    if (h < 22 || h > 210) continue;
    if (Math.abs(x) < 260 && z > RUNWAY.zNorth - 320 && z < RUNWAY.zSouth + 320) continue;
    trees.push({ x, z, h, s: 0.75 + hash2(i, 91) * 0.9, lean: (hash2(i, 7) - 0.5) * 0.16 });
  }
  return trees;
})();

// Clouds: flat-bottomed dusk puffs drifting slowly east.
export const CLOUDS = (() => {
  const clouds = [];
  for (let i = 0; i < 46; i += 1) {
    clouds.push({
      x: (hash2(i, 131) - 0.5) * 15000,
      y: 380 + hash2(i, 137) * 320,
      z: (hash2(i, 139) - 0.5) * 15000,
      s: 180 + hash2(i, 149) * 360,
      puffs: 8 + Math.floor(hash2(i, 151) * 5),
      seed: i * 17.3,
    });
  }
  return clouds;
})();

// The little port town beside the strip: houses, a hangar, a tower.
export const BUILDINGS = [
  { x: 210, z: 300, w: 90, d: 130, h: 34, kind: 'hangar' },
  { x: 190, z: 60, w: 44, d: 44, h: 74, kind: 'tower' },
  { x: -230, z: 420, w: 52, d: 64, h: 30, kind: 'house' },
  { x: -300, z: 300, w: 46, d: 56, h: 26, kind: 'house' },
  { x: -250, z: 150, w: 58, d: 70, h: 32, kind: 'house' },
  { x: -330, z: 20, w: 44, d: 52, h: 24, kind: 'house' },
  { x: 260, z: -180, w: 50, d: 62, h: 28, kind: 'house' },
  { x: -270, z: -260, w: 54, d: 66, h: 30, kind: 'house' },
  { x: 300, z: -380, w: 46, d: 54, h: 25, kind: 'house' },
];

export const LIGHTHOUSE = { x: 1180, z: -980 };
LIGHTHOUSE.h = Math.max(terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.z), 4);
