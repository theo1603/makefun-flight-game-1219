// Rendering: canvas 2D pseudo-3D. A perspective projector turns world points
// (metres, x east / y up / z south) into screen points; the sea and terrain
// are a sorted quad mesh, and everything else — runway, rings, trees, town,
// lighthouse, clouds, the seaplane itself — is drawn as projected geometry or
// as a hand-drawn sprite. No images, no fonts fetched, no network.

import {
  RUNWAY, TREES, CLOUDS, BUILDINGS, LIGHTHOUSE, VOLCANO,
  terrainHeight, hash2,
} from './world.js';

const SUN = { azimuth: -0.72, elevation: 0.16 }; // low in the west, dusk
const HORIZON = [247, 168, 106];
const FOG = [238, 150, 108];

function mix(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}
function css(c, a = 1) {
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}
function fogged(color, depth) {
  const t = Math.min(1, Math.max(0, (depth - 900) / 6800));
  return css(mix(color, FOG, t * t * 0.92));
}

// ---- camera ---------------------------------------------------------------
class Camera {
  constructor(W, H, plane, mode) {
    this.W = W;
    this.H = H;
    this.cx = W / 2;
    this.cy = H * 0.46;
    this.f = H * 1.05;
    const h = plane.heading;
    const fx = Math.sin(h);
    const fz = -Math.cos(h);
    if (mode === 'cockpit') {
      this.x = plane.x + fx * 6;
      this.y = plane.y + 3.2;
      this.z = plane.z + fz * 6;
      this.pitch = plane.pitch;
    } else {
      this.x = plane.x - fx * 62;
      this.y = plane.y + 19 - plane.pitch * 26;
      this.z = plane.z - fz * 62;
      this.pitch = plane.pitch * 0.55 - 0.055;
    }
    const cp = Math.cos(this.pitch);
    this.fwd = [Math.sin(h) * cp, Math.sin(this.pitch), -Math.cos(h) * cp];
    this.right = [Math.cos(h), 0, Math.sin(h)];
    this.up = [
      this.right[1] * this.fwd[2] - this.right[2] * this.fwd[1],
      this.right[2] * this.fwd[0] - this.right[0] * this.fwd[2],
      this.right[0] * this.fwd[1] - this.right[1] * this.fwd[0],
    ];
    this.heading = h;
  }

  /** Project a world point; null when behind the camera. */
  p(x, y, z) {
    const dx = x - this.x;
    const dy = y - this.y;
    const dz = z - this.z;
    const depth = dx * this.fwd[0] + dy * this.fwd[1] + dz * this.fwd[2];
    if (depth < 2) return null;
    const rx = dx * this.right[0] + dy * this.right[1] + dz * this.right[2];
    const uy = dx * this.up[0] + dy * this.up[1] + dz * this.up[2];
    return {
      x: this.cx + (this.f * rx) / depth,
      y: this.cy - (this.f * uy) / depth,
      depth,
      scale: this.f / depth,
    };
  }

  /** Screen position of a far-away direction (sun, horizon features). */
  dir(azimuth, elevation) {
    const d = 9000;
    return this.p(
      this.x + Math.sin(azimuth) * Math.cos(elevation) * d,
      this.y + Math.sin(elevation) * d,
      this.z - Math.cos(azimuth) * Math.cos(elevation) * d,
    );
  }
}

// ---- sky, sea, terrain ------------------------------------------------------
function drawSky(ctx, W, H, cam, t) {
  const grad = ctx.createLinearGradient(0, -H * 0.25, 0, H * 0.72);
  grad.addColorStop(0, '#232c52');
  grad.addColorStop(0.34, '#5d4a7d');
  grad.addColorStop(0.58, '#b45f74');
  grad.addColorStop(0.8, '#ec8a5c');
  grad.addColorStop(1, css(HORIZON));
  ctx.fillStyle = grad;
  ctx.fillRect(-W * 0.3, -H * 0.3, W * 1.6, H * 1.05);

  // Early stars up high, fading toward the horizon glow.
  ctx.fillStyle = 'rgba(255,244,214,0.8)';
  for (let i = 0; i < 90; i += 1) {
    const az = hash2(i, 501) * Math.PI * 2;
    const el = 0.35 + hash2(i, 503) * 0.85;
    const s = cam.dir(az, el);
    if (!s || s.x < -20 || s.x > W + 20 || s.y < 0 || s.y > H * 0.5) continue;
    ctx.globalAlpha = 0.25 + hash2(i, 507) * 0.65;
    ctx.fillRect(s.x, s.y, 1.8, 1.8);
  }
  ctx.globalAlpha = 1;

  // Sun: layered glow, then the disc.
  const sun = cam.dir(SUN.azimuth, SUN.elevation);
  if (sun) {
    const glow = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, H * 0.55);
    glow.addColorStop(0, 'rgba(255,214,140,0.85)');
    glow.addColorStop(0.25, 'rgba(255,160,90,0.38)');
    glow.addColorStop(1, 'rgba(255,140,80,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sun.x - H * 0.55, sun.y - H * 0.55, H * 1.1, H * 1.1);
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, H * 0.045, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe9b8';
    ctx.fill();
  }

  // Sea base below the horizon line (the mesh paints detail over it).
  const sea = ctx.createLinearGradient(0, H * 0.42, 0, H * 1.15);
  sea.addColorStop(0, '#c97a63');
  sea.addColorStop(0.18, '#7d5f72');
  sea.addColorStop(0.45, '#2e4a63');
  sea.addColorStop(1, '#16283e');
  ctx.fillStyle = sea;
  ctx.fillRect(-W * 0.3, H * 0.42, W * 1.6, H * 0.85);
  void t;
}

// Terrain vertex cache: the islands never move, so heights and base colours
// are computed once per grid cell and reused every frame.
const cellCache = new Map();
function cellInfo(gx, gz, step) {
  const key = `${gx},${gz}`;
  let info = cellCache.get(key);
  if (info) return info;
  const x = gx * step;
  const z = gz * step;
  const h = terrainHeight(x, z);
  info = { x, z, h };
  if (cellCache.size > 40000) cellCache.clear();
  cellCache.set(key, info);
  return info;
}

function landColor(h, slope, jitter) {
  let base;
  if (h < 3) base = [226, 192, 138]; // wet sand
  else if (h < 16) base = [198, 170, 112]; // dry sand / scrub
  else if (h < 60) base = [82, 122, 66]; // grass
  else if (h < 150) base = [48, 92, 56]; // forest green
  else if (h < 240) base = [74, 84, 64]; // high scrub
  else if (h < 330) base = [104, 88, 80]; // rock
  else base = [146, 132, 126]; // ash summit
  const shade = Math.max(0.46, Math.min(1.26, 1 + slope * 1.7)) * (0.86 + jitter * 0.28);
  // Dusk warmth: everything leans amber.
  return [
    Math.min(255, base[0] * shade * 1.06),
    Math.min(255, base[1] * shade * 0.94),
    Math.min(255, base[2] * shade * 0.86),
  ];
}

function drawTerrain(ctx, W, H, cam, t) {
  const step = 170;
  const extent = 6800;
  const gx0 = Math.round((cam.x - extent) / step);
  const gx1 = Math.round((cam.x + extent) / step);
  const gz0 = Math.round((cam.z - extent) / step);
  const gz1 = Math.round((cam.z + extent) / step);
  const quads = [];
  for (let gz = gz0; gz < gz1; gz += 1) {
    for (let gx = gx0; gx < gx1; gx += 1) {
      const a = cellInfo(gx, gz, step);
      const b = cellInfo(gx + 1, gz, step);
      const c = cellInfo(gx + 1, gz + 1, step);
      const d = cellInfo(gx, gz + 1, step);
      const maxH = Math.max(a.h, b.h, c.h, d.h);
      const cx = a.x + step / 2;
      const cz = a.z + step / 2;
      const dx = cx - cam.x;
      const dz = cz - cam.z;
      const dist2 = dx * dx + dz * dz;
      if (dist2 > extent * extent) continue;
      // Skip cells entirely behind the camera.
      const fwdDot = dx * cam.fwd[0] + dz * cam.fwd[2];
      if (fwdDot < -step) continue;
      quads.push({ a, b, c, d, maxH, cx, cz, dist: Math.sqrt(dist2) });
    }
  }
  quads.sort((p, q) => q.dist - p.dist);

  for (const q of quads) {
    if (q.maxH <= 1.5) {
      // Open water: checker of dusk teal with a glitter path toward the sun.
      const pa = cam.p(q.a.x, 0, q.a.z);
      const pb = cam.p(q.b.x, 0, q.b.z);
      const pc = cam.p(q.c.x, 0, q.c.z);
      const pd = cam.p(q.d.x, 0, q.d.z);
      if (!pa || !pb || !pc || !pd) continue;
      const checker = (Math.floor(q.cx / step) + Math.floor(q.cz / step)) % 2 === 0;
      const sparkle = hash2(Math.floor(q.cx / step), Math.floor(q.cz / step) + Math.floor(t * 1.4));
      let base = q.maxH > -14 ? (checker ? [61, 113, 121] : [57, 107, 115]) : (checker ? [45, 87, 107] : [42, 82, 102]);
      if (sparkle > 0.93) base = mix(base, [255, 178, 110], 0.55);
      ctx.fillStyle = fogged(base, q.dist);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.lineTo(pc.x, pc.y);
      ctx.lineTo(pd.x, pd.y);
      ctx.closePath();
      ctx.fill();
      continue;
    }
    const pa = cam.p(q.a.x, Math.max(q.a.h, 0), q.a.z);
    const pb = cam.p(q.b.x, Math.max(q.b.h, 0), q.b.z);
    const pc = cam.p(q.c.x, Math.max(q.c.h, 0), q.c.z);
    const pd = cam.p(q.d.x, Math.max(q.d.h, 0), q.d.z);
    if (!pa || !pb || !pc || !pd) continue;
    const minX = Math.min(pa.x, pb.x, pc.x, pd.x);
    const maxX = Math.max(pa.x, pb.x, pc.x, pd.x);
    if (maxX < -60 || minX > W + 60) continue;
    const hMid = (q.a.h + q.b.h + q.c.h + q.d.h) / 4;
    const slope = ((q.b.h + q.c.h) - (q.a.h + q.d.h)) / (2 * step); // east-facing light
    const jitter = hash2(Math.floor(q.cx / step), Math.floor(q.cz / step));
    ctx.fillStyle = fogged(landColor(hMid, slope, jitter), q.dist);
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.lineTo(pc.x, pc.y);
    ctx.lineTo(pd.x, pd.y);
    ctx.closePath();
    ctx.fill();
  }
  void H;
}

// ---- runway, town, lighthouse ----------------------------------------------
function poly(ctx, cam, points, fill) {
  const projected = points.map(([x, y, z]) => cam.p(x, y, z));
  if (projected.some((p) => !p)) return false;
  ctx.beginPath();
  ctx.moveTo(projected[0].x, projected[0].y);
  for (let i = 1; i < projected.length; i += 1) ctx.lineTo(projected[i].x, projected[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  return projected;
}

function drawRunway(ctx, cam, t) {
  const y = RUNWAY.elev + 0.4;
  const hw = RUNWAY.halfWidth;
  const zN = RUNWAY.zNorth;
  const zS = RUNWAY.zSouth;
  // Apron, then asphalt.
  poly(ctx, cam, [[-hw - 24, y - 0.2, zN - 44], [hw + 24, y - 0.2, zN - 44], [hw + 24, y - 0.2, zS + 44], [-hw - 24, y - 0.2, zS + 44]], '#7d7466');
  poly(ctx, cam, [[-hw, y, zN], [hw, y, zN], [hw, y, zS], [-hw, y, zS]], '#4b505c');
  // Edge lines.
  for (const sx of [-1, 1]) {
    poly(ctx, cam, [
      [sx * (hw - 3), y + 0.1, zN], [sx * (hw - 1), y + 0.1, zN],
      [sx * (hw - 1), y + 0.1, zS], [sx * (hw - 3), y + 0.1, zS],
    ], '#e8e2d2');
  }
  // Centreline dashes.
  for (let z = zS - 40; z > zN + 60; z -= 90) {
    poly(ctx, cam, [[-2.2, y + 0.1, z], [2.2, y + 0.1, z], [2.2, y + 0.1, z - 46], [-2.2, y + 0.1, z - 46]], '#f4ecd8');
  }
  // Threshold piano keys at both ends.
  for (const zEnd of [zS - 8, zN + 8]) {
    const dir = zEnd > 0 ? -1 : 1;
    for (let i = -3; i <= 3; i += 1) {
      if (i === 0) continue;
      const x = i * 8.4;
      poly(ctx, cam, [
        [x - 2.6, y + 0.1, zEnd], [x + 2.6, y + 0.1, zEnd],
        [x + 2.6, y + 0.1, zEnd + dir * 52], [x - 2.6, y + 0.1, zEnd + dir * 52],
      ], '#f4ecd8');
    }
  }
  // Touchdown zone marks.
  for (const zMark of [zS - 190, zN + 190]) {
    for (const sx of [-1, 1]) {
      poly(ctx, cam, [
        [sx * 10 - 3, y + 0.1, zMark], [sx * 10 + 3, y + 0.1, zMark],
        [sx * 10 + 3, y + 0.1, zMark - 34], [sx * 10 - 3, y + 0.1, zMark - 34],
      ], '#f4ecd8');
    }
  }
  // Edge lights: amber dots, brighter as dusk deepens.
  const pulse = 0.75 + Math.sin(t * 2.2) * 0.25;
  for (let z = zS; z >= zN; z -= 86) {
    for (const sx of [-1, 1]) {
      const p = cam.p(sx * (hw + 7), y + 1.6, z);
      if (!p) continue;
      const r = Math.max(1.2, Math.min(5, p.scale * 2.4));
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 2.6, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,176,84,${0.16 * pulse})`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#ffcf8a';
      ctx.fill();
    }
  }
  // Approach lights leading in from the south (your landing direction home).
  for (let i = 1; i <= 5; i += 1) {
    const p = cam.p(0, y + 2, zS + i * 70);
    if (!p) continue;
    const r = Math.max(1.4, Math.min(6, p.scale * 3));
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = Math.floor(t * 2 + i) % 5 === 0 ? '#fff3d0' : '#ffb054';
    ctx.fill();
  }
}

function drawBox(ctx, cam, b, palette) {
  const base = Math.max(terrainHeight(b.x, b.z), RUNWAY.elev - 2);
  const x0 = b.x - b.w / 2;
  const x1 = b.x + b.w / 2;
  const z0 = b.z - b.d / 2;
  const z1 = b.z + b.d / 2;
  const y0 = base;
  const y1 = base + b.h;
  const faces = [
    { pts: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], c: palette.roof, depth: 0 },
    { pts: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c: palette.south, depth: 0 },
    { pts: [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], c: palette.east, depth: 0 },
    { pts: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], c: palette.west, depth: 0 },
    { pts: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], c: palette.north, depth: 0 },
  ];
  for (const face of faces) {
    const mid = face.pts.reduce((acc, p) => [acc[0] + p[0] / 4, acc[1] + p[1] / 4, acc[2] + p[2] / 4], [0, 0, 0]);
    const proj = cam.p(mid[0], mid[1], mid[2]);
    face.depth = proj ? proj.depth : -1;
  }
  faces.filter((f) => f.depth > 0).sort((a, b2) => b2.depth - a.depth)
    .forEach((f) => poly(ctx, cam, f.pts, f.c));
  return base;
}

function drawTown(ctx, cam, t) {
  const sorted = [...BUILDINGS].sort((a, b) => {
    const da = (a.x - cam.x) ** 2 + (a.z - cam.z) ** 2;
    const db = (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2;
    return db - da;
  });
  for (const b of sorted) {
    if (b.kind === 'hangar') {
      const base = drawBox(ctx, cam, b, {
        roof: '#7a4a3a', south: '#9c6a4e', east: '#8a5a42', west: '#6e4634', north: '#7d513c',
      });
      // Hangar door, lit from inside.
      poly(ctx, cam, [
        [b.x - b.w / 2 + 8, base + 2, b.z + b.d / 2 + 0.5],
        [b.x + b.w / 2 - 8, base + 2, b.z + b.d / 2 + 0.5],
        [b.x + b.w / 2 - 8, base + b.h - 6, b.z + b.d / 2 + 0.5],
        [b.x - b.w / 2 + 8, base + b.h - 6, b.z + b.d / 2 + 0.5],
      ], 'rgba(255,196,110,0.85)');
    } else if (b.kind === 'tower') {
      const base = drawBox(ctx, cam, b, {
        roof: '#4c4a55', south: '#cfc4ae', east: '#b3a78e', west: '#8f8471', north: '#a2967e',
      });
      // Glass cab, glowing.
      poly(ctx, cam, [
        [b.x - b.w / 2 - 4, base + b.h, b.z + b.d / 2 + 4],
        [b.x + b.w / 2 + 4, base + b.h, b.z + b.d / 2 + 4],
        [b.x + b.w / 2 + 4, base + b.h + 17, b.z + b.d / 2 + 4],
        [b.x - b.w / 2 - 4, base + b.h + 17, b.z + b.d / 2 + 4],
      ], 'rgba(255,214,140,0.92)');
      const beacon = cam.p(b.x, base + b.h + 24, b.z);
      if (beacon && Math.sin(t * 3.4) > 0.2) {
        ctx.beginPath();
        ctx.arc(beacon.x, beacon.y, Math.max(2, beacon.scale * 3), 0, Math.PI * 2);
        ctx.fillStyle = '#ff5a4e';
        ctx.fill();
      }
    } else {
      const base = drawBox(ctx, cam, b, {
        roof: '#8a4438', south: '#e3d3b4', east: '#c9b48f', west: '#a08a68', north: '#b8a37e',
      });
      // Lit windows on the south face.
      for (let r = 0; r < 2; r += 1) {
        for (let cIdx = 0; cIdx < 3; cIdx += 1) {
          if (hash2(b.x + cIdx * 13, b.z + r * 29) < 0.35) continue;
          const wx = b.x - b.w / 2 + 10 + cIdx * (b.w - 20) / 2;
          const wy = base + 8 + r * (b.h - 16) / 1.6;
          poly(ctx, cam, [
            [wx - 3.4, wy, b.z + b.d / 2 + 0.5], [wx + 3.4, wy, b.z + b.d / 2 + 0.5],
            [wx + 3.4, wy + 6, b.z + b.d / 2 + 0.5], [wx - 3.4, wy + 6, b.z + b.d / 2 + 0.5],
          ], 'rgba(255,205,120,0.95)');
        }
      }
    }
  }

  // Lighthouse on the point, beam sweeping the water.
  const lh = LIGHTHOUSE;
  const top = lh.h + 86;
  for (let i = 0; i < 5; i += 1) {
    const y0 = lh.h + i * 16;
    const w0 = 13 - i * 1.1;
    const w1 = 13 - (i + 1) * 1.1;
    poly(ctx, cam, [
      [lh.x - w0, y0, lh.z + w0 * 0.4], [lh.x + w0, y0, lh.z + w0 * 0.4],
      [lh.x + w1, y0 + 16, lh.z + w1 * 0.4], [lh.x - w1, y0 + 16, lh.z + w1 * 0.4],
    ], i % 2 ? '#e8ddc8' : '#b84a3c');
  }
  const lamp = cam.p(lh.x, top, lh.z);
  if (lamp) {
    const beamAngle = t * 0.55;
    const beamEnd = cam.p(
      lh.x + Math.sin(beamAngle) * 1500, top - 60, lh.z - Math.cos(beamAngle) * 1500,
    );
    if (beamEnd) {
      ctx.beginPath();
      ctx.moveTo(lamp.x, lamp.y);
      ctx.lineTo(beamEnd.x, beamEnd.y - 26 * beamEnd.scale * 10);
      ctx.lineTo(beamEnd.x, beamEnd.y + 26 * beamEnd.scale * 10);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,226,160,0.13)';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(lamp.x, lamp.y, Math.max(2.5, lamp.scale * 7), 0, Math.PI * 2);
    ctx.fillStyle = '#ffe9b0';
    ctx.fill();
  }
}

function drawTrees(ctx, cam) {
  const near = [];
  for (const tree of TREES) {
    const dx = tree.x - cam.x;
    const dz = tree.z - cam.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 2600 * 2600) continue;
    const fwdDot = dx * cam.fwd[0] + dz * cam.fwd[2];
    if (fwdDot < 0) continue;
    near.push({ tree, d2 });
  }
  near.sort((a, b) => b.d2 - a.d2);
  for (const { tree } of near) {
    const base = cam.p(tree.x, tree.h, tree.z);
    if (!base) continue;
    const hgt = 30 * tree.s * base.scale;
    if (hgt < 2) continue;
    const wid = hgt * 0.34;
    // Trunk + two stacked canopy cones, dusk-green with a warm rim.
    ctx.strokeStyle = '#4a3626';
    ctx.lineWidth = Math.max(1, hgt * 0.05);
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(base.x + tree.lean * hgt, base.y - hgt * 0.3);
    ctx.stroke();
    for (let tier = 0; tier < 2; tier += 1) {
      const ty = base.y - hgt * (0.22 + tier * 0.34);
      const tw = wid * (1 - tier * 0.36);
      ctx.beginPath();
      ctx.moveTo(base.x - tw, ty);
      ctx.lineTo(base.x + tree.lean * hgt, ty - hgt * 0.52);
      ctx.lineTo(base.x + tw, ty);
      ctx.closePath();
      ctx.fillStyle = tier ? '#2f5c3a' : '#274e33';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(base.x + tree.lean * hgt, ty - hgt * 0.52);
      ctx.lineTo(base.x + tw, ty);
      ctx.lineTo(base.x + tw * 0.4, ty);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,170,100,0.20)';
      ctx.fill();
    }
  }
}

function drawClouds(ctx, W, cam, t) {
  const drift = (t * 6) % 16000;
  const sorted = [...CLOUDS].sort((a, b) => {
    const da = (a.x - cam.x) ** 2 + (a.z - cam.z) ** 2;
    const db = (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2;
    return db - da;
  });
  for (const cloud of sorted) {
    let x = cloud.x + drift;
    if (x > 8000) x -= 16000;
    const centre = cam.p(x, cloud.y, cloud.z);
    if (!centre || centre.x < -W * 0.4 || centre.x > W * 1.4) continue;
    const w = cloud.s * centre.scale;
    if (w < 8) continue;
    for (let i = 0; i < cloud.puffs; i += 1) {
      const off = (hash2(cloud.seed, i) - 0.5) * w * 1.7;
      const lift = hash2(cloud.seed, i + 40) * w * 0.16;
      const r = w * (0.15 + hash2(cloud.seed, i + 80) * 0.17);
      // Lit top, shadowed belly: two offset ellipses per puff.
      ctx.beginPath();
      ctx.ellipse(centre.x + off, centre.y - lift, r, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(110,76,104,0.42)';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(centre.x + off, centre.y - lift - r * 0.22, r * 0.92, r * 0.36, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,183,140,0.46)';
      ctx.fill();
    }
  }
}

// Volcano smoke: a slow plume of ash puffs over the crater.
function drawSmoke(ctx, cam, t) {
  for (let i = 0; i < 14; i += 1) {
    const rise = ((t * 0.03 + i / 14) % 1);
    const x = VOLCANO.x + rise * 420 + Math.sin(i * 2.7 + t * 0.2) * 30;
    const y = 330 + rise * 380;
    const z = VOLCANO.z + Math.cos(i * 1.9) * 40;
    const p = cam.p(x, y, z);
    if (!p) continue;
    const r = (36 + rise * 150) * p.scale;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(96,78,92,${0.34 * (1 - rise)})`;
    ctx.fill();
  }
}

// ---- lantern rings ----------------------------------------------------------
function drawRing(ctx, cam, ring, state, t) {
  // state: 'next' | 'later' | 'passed'
  const centre = cam.p(ring.x, ring.y, ring.z);
  if (!centre) return;
  const right = [Math.cos(ring.heading), 0, Math.sin(ring.heading)];
  const segments = 44;
  const points = [];
  for (let i = 0; i <= segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const px = ring.x + right[0] * Math.cos(a) * ring.r;
    const py = ring.y + Math.sin(a) * ring.r;
    const pz = ring.z + right[2] * Math.cos(a) * ring.r;
    points.push(cam.p(px, py, pz));
  }
  if (points.some((p) => !p)) return;

  const palette = {
    next: { core: '#ffd98a', glow: 'rgba(255,170,70,0.55)', fill: 'rgba(255,190,90,0.10)' },
    later: { core: 'rgba(255,214,150,0.55)', glow: 'rgba(255,170,70,0.18)', fill: 'rgba(255,190,90,0.03)' },
    passed: { core: 'rgba(140,255,190,0.8)', glow: 'rgba(90,255,170,0.35)', fill: 'rgba(120,255,190,0.08)' },
  }[state];

  // Translucent disc so the gate reads as a target, not just an outline.
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const p of points) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  ctx.fillStyle = palette.fill;
  ctx.fill();

  const width = Math.max(2, Math.min(15, centre.scale * 5.2));
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const p of points) ctx.lineTo(p.x, p.y);
  ctx.strokeStyle = palette.glow;
  ctx.lineWidth = width * 3.1;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const p of points) ctx.lineTo(p.x, p.y);
  ctx.strokeStyle = palette.core;
  ctx.lineWidth = width;
  ctx.stroke();

  // Paper lanterns strung around the rim, swaying a little.
  const lanterns = 12;
  for (let i = 0; i < lanterns; i += 1) {
    const a = (i / lanterns) * Math.PI * 2 + Math.sin(t * 1.3 + i) * 0.02;
    const px = ring.x + right[0] * Math.cos(a) * ring.r;
    const py = ring.y + Math.sin(a) * ring.r - 3;
    const pz = ring.z + right[2] * Math.cos(a) * ring.r;
    const p = cam.p(px, py, pz);
    if (!p) continue;
    const r = Math.max(1.6, Math.min(11, p.scale * 4.6));
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 2.1, 0, Math.PI * 2);
    ctx.fillStyle = state === 'later' ? 'rgba(255,180,90,0.16)' : 'rgba(255,180,90,0.34)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * 0.82, r, 0, 0, Math.PI * 2);
    ctx.fillStyle = i % 3 === 0 ? '#ff9d5c' : '#ffcf87';
    ctx.fill();
    ctx.fillStyle = 'rgba(120,50,30,0.8)';
    ctx.fillRect(p.x - r * 0.4, p.y - r * 1.12, r * 0.8, r * 0.22);
  }

  // Pulsing chevron over the next gate so the eye finds it at distance.
  if (state === 'next' && centre.depth > 500) {
    const bob = Math.sin(t * 3.2) * 6;
    const s = Math.max(9, Math.min(26, centre.scale * 30));
    ctx.beginPath();
    ctx.moveTo(centre.x - s, centre.y - ring.r * centre.scale - 26 + bob);
    ctx.lineTo(centre.x + s, centre.y - ring.r * centre.scale - 26 + bob);
    ctx.lineTo(centre.x, centre.y - ring.r * centre.scale - 26 + s * 0.9 + bob);
    ctx.closePath();
    ctx.fillStyle = '#ffd98a';
    ctx.fill();
  }
}

// ---- the seaplane -----------------------------------------------------------
function drawPlaneShadow(ctx, cam, plane) {
  const ground = Math.max(terrainHeight(plane.x, plane.z), 0);
  const p = cam.p(plane.x, ground + 0.6, plane.z);
  if (!p) return;
  const heightAbove = Math.max(0, plane.y - ground);
  const r = Math.max(4, 30 * p.scale) * (1 + heightAbove / 900);
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, r, r * 0.3, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(20,16,28,${Math.max(0.06, 0.42 - heightAbove / 1400)})`;
  ctx.fill();
}

/**
 * The Saffron Skiff from behind-above: high wing, twin floats, a crate of
 * lit lanterns under each wing. Drawn in a local frame, rotated by bank.
 */
function drawPlane(ctx, W, H, plane, t) {
  const s = Math.min(W, H) / 615; // sprite scale
  const cx = W / 2;
  const cy = H * 0.605 - plane.pitch * H * 0.1;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(plane.roll);
  ctx.scale(s, s);

  const saffron = '#e8862e';
  const saffronDark = '#b85f1c';
  const cream = '#f6e7c8';
  const teal = '#1f5f5b';

  // Propeller blur disc, ahead of the cowling (visible over the nose).
  ctx.save();
  ctx.translate(0, -34);
  ctx.beginPath();
  ctx.ellipse(0, 0, 13, 46, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(240,230,210,0.20)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,230,210,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();
  const bladeAngle = t * 42;
  ctx.strokeStyle = 'rgba(60,44,30,0.55)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(Math.cos(bladeAngle) * 4, Math.sin(bladeAngle) * 44);
  ctx.lineTo(-Math.cos(bladeAngle) * 4, -Math.sin(bladeAngle) * 44);
  ctx.stroke();
  ctx.restore();

  // Main wing (behind the fuselage top, spans the frame).
  const wingY = -16;
  const wingSpan = 196;
  ctx.beginPath();
  ctx.moveTo(-wingSpan, wingY + 9);
  ctx.lineTo(-wingSpan + 16, wingY - 7);
  ctx.lineTo(wingSpan - 16, wingY - 7);
  ctx.lineTo(wingSpan, wingY + 9);
  ctx.lineTo(wingSpan - 20, wingY + 15);
  ctx.lineTo(-wingSpan + 20, wingY + 15);
  ctx.closePath();
  const wingGrad = ctx.createLinearGradient(0, wingY - 8, 0, wingY + 16);
  wingGrad.addColorStop(0, '#f2a24a');
  wingGrad.addColorStop(1, saffronDark);
  ctx.fillStyle = wingGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,44,16,0.65)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Wing stripes + aileron lines + nav lights.
  for (const sx of [-1, 1]) {
    ctx.fillStyle = teal;
    ctx.fillRect(sx * 148 - (sx > 0 ? 0 : 26), wingY - 5, 26, 17);
    ctx.strokeStyle = 'rgba(90,44,16,0.5)';
    ctx.beginPath();
    ctx.moveTo(sx * 96, wingY + 12);
    ctx.lineTo(sx * (wingSpan - 24), wingY + 12);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx * (wingSpan - 4), wingY + 6, 5, 0, Math.PI * 2);
    ctx.fillStyle = sx < 0 ? '#ff5148' : '#3dff8e';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx * (wingSpan - 4), wingY + 6, 12, 0, Math.PI * 2);
    ctx.fillStyle = sx < 0 ? 'rgba(255,81,72,0.22)' : 'rgba(61,255,142,0.22)';
    ctx.fill();
  }
  // Wing struts down to the floats.
  ctx.strokeStyle = '#7a4a24';
  ctx.lineWidth = 4;
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sx * 118, wingY + 12);
    ctx.lineTo(sx * 52, 52);
    ctx.moveTo(sx * 60, wingY + 12);
    ctx.lineTo(sx * 52, 52);
    ctx.stroke();
  }

  // Lantern crates slung under each wing, glowing through the slats.
  for (const sx of [-1, 1]) {
    const crateX = sx * 104;
    const crateY = wingY + 30;
    ctx.beginPath();
    ctx.arc(crateX, crateY, 30, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,176,84,0.30)';
    ctx.fill();
    ctx.fillStyle = '#6e4526';
    ctx.fillRect(crateX - 19, crateY - 15, 38, 30);
    ctx.fillStyle = '#ffcf87';
    for (let i = 0; i < 3; i += 1) ctx.fillRect(crateX - 15, crateY - 11 + i * 9, 30, 5);
    ctx.strokeStyle = '#4c2f18';
    ctx.lineWidth = 2.4;
    ctx.strokeRect(crateX - 19, crateY - 15, 38, 30);
    ctx.beginPath();
    ctx.moveTo(crateX - 12, crateY - 15);
    ctx.lineTo(crateX - 8, wingY + 12);
    ctx.moveTo(crateX + 12, crateY - 15);
    ctx.lineTo(crateX + 8, wingY + 12);
    ctx.stroke();
  }

  // Fuselage: tapered body from cowling to tail, seen from behind-above.
  ctx.beginPath();
  ctx.moveTo(-17, -38);
  ctx.quadraticCurveTo(-21, 6, -13, 44);
  ctx.quadraticCurveTo(-8, 66, 0, 68);
  ctx.quadraticCurveTo(8, 66, 13, 44);
  ctx.quadraticCurveTo(21, 6, 17, -38);
  ctx.quadraticCurveTo(0, -48, -17, -38);
  ctx.closePath();
  const bodyGrad = ctx.createLinearGradient(-20, 0, 20, 0);
  bodyGrad.addColorStop(0, saffronDark);
  bodyGrad.addColorStop(0.5, '#f2a24a');
  bodyGrad.addColorStop(1, saffronDark);
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,44,16,0.7)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Cream cheatline.
  ctx.beginPath();
  ctx.moveTo(-18, 18);
  ctx.quadraticCurveTo(0, 26, 18, 18);
  ctx.lineTo(16, 30);
  ctx.quadraticCurveTo(0, 38, -16, 30);
  ctx.closePath();
  ctx.fillStyle = cream;
  ctx.fill();

  // Canopy glass with the pilot's silhouette and a warm instrument glow.
  ctx.beginPath();
  ctx.ellipse(0, -14, 13.5, 21, 0, 0, Math.PI * 2);
  const glass = ctx.createLinearGradient(0, -36, 0, 8);
  glass.addColorStop(0, '#bfe3ea');
  glass.addColorStop(0.55, '#4d7d8c');
  glass.addColorStop(1, '#2c4a58');
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.strokeStyle = '#5c3a1e';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -8, 6.4, 0, Math.PI * 2); // helmet
  ctx.fillStyle = '#8a4a2e';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-4.5, -24, 4.5, 9, -0.5, 0, Math.PI * 2); // sky reflection
  ctx.fillStyle = 'rgba(255,240,210,0.55)';
  ctx.fill();

  // Tail: fin with a lantern emblem, plus stabiliser.
  ctx.beginPath();
  ctx.moveTo(-58, 58);
  ctx.lineTo(58, 58);
  ctx.lineTo(48, 70);
  ctx.lineTo(-48, 70);
  ctx.closePath();
  ctx.fillStyle = saffron;
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,44,16,0.6)';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-4, 66);
  ctx.quadraticCurveTo(-6, 22, 0, 8);
  ctx.quadraticCurveTo(7, 24, 5, 66);
  ctx.closePath();
  ctx.fillStyle = teal;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 38, 4.6, 6.4, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#ffcf87';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 38, 10, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,190,100,0.35)';
  ctx.fill();

  // Twin floats with step and spray rails.
  for (const sx of [-1, 1]) {
    const fx = sx * 52;
    ctx.beginPath();
    ctx.moveTo(fx - 11, 38);
    ctx.quadraticCurveTo(fx - 13, 72, fx - 6, 88);
    ctx.quadraticCurveTo(fx, 94, fx + 6, 88);
    ctx.quadraticCurveTo(fx + 13, 72, fx + 11, 38);
    ctx.quadraticCurveTo(fx, 30, fx - 11, 38);
    ctx.closePath();
    const floatGrad = ctx.createLinearGradient(fx - 12, 0, fx + 12, 0);
    floatGrad.addColorStop(0, '#17504c');
    floatGrad.addColorStop(0.5, '#2b7a72');
    floatGrad.addColorStop(1, '#17504c');
    ctx.fillStyle = floatGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,40,38,0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = cream;
    ctx.fillRect(fx - 11, 52, 22, 5);
    // Struts from fuselage.
    ctx.strokeStyle = '#7a4a24';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(sx * 12, 26);
    ctx.lineTo(fx, 46);
    ctx.moveTo(sx * 10, 52);
    ctx.lineTo(fx, 58);
    ctx.stroke();
  }

  ctx.restore();
}

// Cockpit view: cowling, prop arc and a bigger panel (gauges drawn by HUD).
function drawCockpit(ctx, W, H, plane, t) {
  const cy = H * 0.78 - plane.pitch * H * 0.06;
  ctx.save();
  ctx.translate(W / 2, cy);
  ctx.rotate(plane.roll * 0.85);
  const s = Math.min(W, H) / 300;
  ctx.scale(s, s);
  // Prop disc.
  ctx.beginPath();
  ctx.ellipse(0, -120, 150, 150, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(240,230,210,0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,230,210,0.28)';
  ctx.lineWidth = 3;
  ctx.stroke();
  const a = t * 42;
  ctx.strokeStyle = 'rgba(60,44,30,0.5)';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(Math.cos(a) * 148, -120 + Math.sin(a) * 148);
  ctx.lineTo(-Math.cos(a) * 148, -120 - Math.sin(a) * 148);
  ctx.stroke();
  // Cowling nose.
  ctx.beginPath();
  ctx.moveTo(-86, 60);
  ctx.quadraticCurveTo(-70, -96, 0, -104);
  ctx.quadraticCurveTo(70, -96, 86, 60);
  ctx.closePath();
  const grad = ctx.createLinearGradient(-80, 0, 80, 0);
  grad.addColorStop(0, '#b85f1c');
  grad.addColorStop(0.5, '#f2a24a');
  grad.addColorStop(1, '#b85f1c');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.fillStyle = '#f6e7c8';
  ctx.fillRect(-86, 26, 172, 12);
  ctx.restore();
}

// ---- HUD --------------------------------------------------------------------
const INK = '#fff3da';
const AMBER = '#ffcf87';

function panel(ctx, x, y, w, h, alpha = 0.52) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fillStyle = `rgba(24,20,34,${alpha})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,135,0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function text(ctx, str, x, y, size, color = INK, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function gauge(ctx, x, y, r, label, value, min, max, format, redFrom) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#1b1826';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,207,135,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r - 3, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,176,84,0.25)';
  ctx.lineWidth = 5;
  ctx.stroke();
  const start = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  for (let i = 0; i <= 10; i += 1) {
    const a = start + (i / 10) * sweep;
    const v = min + (i / 10) * (max - min);
    const inner = r - (i % 5 === 0 ? 11 : 7);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
    ctx.lineTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4));
    ctx.strokeStyle = redFrom !== undefined && v >= redFrom ? '#ff6a5e' : 'rgba(255,243,218,0.85)';
    ctx.lineWidth = i % 5 === 0 ? 2.2 : 1.2;
    ctx.stroke();
  }
  const frac = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const na = start + frac * sweep;
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(na) * r * 0.18, y - Math.sin(na) * r * 0.18);
  ctx.lineTo(x + Math.cos(na) * (r - 9), y + Math.sin(na) * (r - 9));
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 4.4, 0, Math.PI * 2);
  ctx.fillStyle = AMBER;
  ctx.fill();
  text(ctx, label, x, y + r * 0.42, Math.max(8, r * 0.22), 'rgba(255,243,218,0.75)', 'center', 700);
  text(ctx, format(value), x, y - r * 0.44, Math.max(11, r * 0.34), INK, 'center', 700);
}

function horizonGauge(ctx, x, y, r, pitch, roll) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(-roll);
  const off = pitch * r * 1.6;
  ctx.fillStyle = '#7db3c9';
  ctx.fillRect(-r * 1.5, -r * 1.5 + off, r * 3, r * 1.5);
  ctx.fillStyle = '#8a5a34';
  ctx.fillRect(-r * 1.5, off, r * 3, r * 1.5);
  ctx.fillStyle = '#fff3da';
  ctx.fillRect(-r * 1.5, off - 1.2, r * 3, 2.4);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,207,135,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r * 0.62, y);
  ctx.lineTo(x - r * 0.2, y);
  ctx.lineTo(x - r * 0.2, y + r * 0.14);
  ctx.moveTo(x + r * 0.62, y);
  ctx.lineTo(x + r * 0.2, y);
  ctx.lineTo(x + r * 0.2, y + r * 0.14);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = AMBER;
  ctx.fill();
  text(ctx, 'ATT', x, y + r * 0.62, Math.max(9, r * 0.26), 'rgba(255,243,218,0.8)', 'center', 700);
}

function compassTape(ctx, W, headingDeg) {
  const w = Math.min(430, W * 0.42);
  const x = W / 2 - w / 2;
  panel(ctx, x, 14, w, 40, 0.45);
  const pxPerDeg = w / 90;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, 14, w, 40, 10);
  ctx.clip();
  for (let d = -60; d <= 60; d += 5) {
    const deg = ((Math.round(headingDeg / 5) * 5 + d) % 360 + 360) % 360;
    const offset = ((deg - headingDeg + 540) % 360) - 180;
    const tx = W / 2 + offset * pxPerDeg;
    if (tx < x + 4 || tx > x + w - 4) continue;
    const cardinal = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[deg];
    if (cardinal) {
      text(ctx, cardinal, tx, 30, 15, deg === 0 ? '#ff9d5c' : INK, 'center', 800);
    } else if (deg % 30 === 0) {
      text(ctx, String(deg / 10).padStart(2, '0'), tx, 30, 12, 'rgba(255,243,218,0.8)', 'center', 600);
    } else {
      ctx.fillStyle = 'rgba(255,243,218,0.55)';
      ctx.fillRect(tx - 0.8, 40, 1.6, 8);
    }
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 7, 12);
  ctx.lineTo(W / 2 + 7, 12);
  ctx.lineTo(W / 2, 22);
  ctx.closePath();
  ctx.fillStyle = AMBER;
  ctx.fill();
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function drawHUD(ctx, W, H, S, t) {
  const plane = S.plane;
  const altFt = Math.max(0, Math.round(plane.y * 3.281));
  const spdKt = Math.round(plane.speed * 1.944);
  const hdg = Math.round(((plane.heading * 180 / Math.PI) % 360 + 360) % 360);

  compassTape(ctx, W, hdg);

  // Mission card, top-left.
  panel(ctx, 16, 14, 248, 108);
  text(ctx, 'SAFFRON SKIFF', 32, 36, 15, AMBER, 'left', 800);
  text(ctx, S.difficulty.name, 248, 36, 13, 'rgba(255,243,218,0.75)', 'right', 700);
  const ringLabel = S.ringIndex < S.rings.length
    ? `Ring ${S.ringIndex + 1} of ${S.rings.length}`
    : 'Land on the home strip';
  text(ctx, ringLabel, 32, 60, 16, INK, 'left', 700);
  // Ring pips.
  for (let i = 0; i < S.rings.length; i += 1) {
    const px = 38 + i * 21;
    ctx.beginPath();
    ctx.arc(px, 84, 7, 0, Math.PI * 2);
    if (S.rings[i].passed) {
      ctx.fillStyle = '#57e6a3';
      ctx.fill();
    } else if (i === S.ringIndex) {
      ctx.strokeStyle = AMBER;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, 84, 3, 0, Math.PI * 2);
      ctx.fillStyle = AMBER;
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(255,243,218,0.4)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
  text(ctx, `Score ${S.score}`, 32, 106, 15, INK, 'left', 700);
  text(ctx, fmtTime(S.time), 248, 106, 15, INK, 'right', 700);

  // Flight data, top-right: the three numbers that must always be readable.
  panel(ctx, W - 264, 14, 248, 108);
  const rows = [
    ['ALT', `${altFt.toLocaleString('en-US')} ft`],
    ['SPD', `${spdKt} kt`],
    ['HDG', `${String(hdg).padStart(3, '0')}°`],
  ];
  rows.forEach(([label, value], i) => {
    const y = 38 + i * 30;
    text(ctx, label, W - 248, y, 14, AMBER, 'left', 800);
    text(ctx, value, W - 32, y, 21, INK, 'right', 800);
  });

  // Guide arrow to the next objective.
  const target = S.ringIndex < S.rings.length
    ? S.rings[S.ringIndex]
    : { x: RUNWAY.x, y: RUNWAY.elev, z: 0 };
  const dx = target.x - plane.x;
  const dz = target.z - plane.z;
  const dist = Math.hypot(dx, dz);
  const bearing = Math.atan2(dx, -dz);
  let rel = bearing - plane.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  const ax = W / 2;
  const ay = 92;
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(rel);
  ctx.beginPath();
  ctx.moveTo(0, -17);
  ctx.lineTo(10, 10);
  ctx.lineTo(0, 4);
  ctx.lineTo(-10, 10);
  ctx.closePath();
  ctx.fillStyle = AMBER;
  ctx.fill();
  ctx.restore();
  text(ctx, dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`,
    ax, ay + 30, 14, INK, 'center', 700);

  // Centre reticle + flight-path marker.
  ctx.strokeStyle = 'rgba(255,243,218,0.75)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(W / 2, H * 0.46, 15, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 30, H * 0.46);
  ctx.lineTo(W / 2 - 18, H * 0.46);
  ctx.moveTo(W / 2 + 18, H * 0.46);
  ctx.lineTo(W / 2 + 30, H * 0.46);
  ctx.stroke();

  // Instrument panel along the bottom: lit gauges, throttle, fuel.
  const panelH = S.camera === 'cockpit' ? 148 : 122;
  const py = H - panelH - 12;
  panel(ctx, W / 2 - 330, py, 660, panelH, 0.62);
  const gy = py + panelH / 2 - 4;
  const gr = panelH / 2 - 18;
  gauge(ctx, W / 2 - 258, gy, gr, 'AIRSPEED kt', spdKt, 0, 160, (v) => String(Math.round(v)), 135);
  horizonGauge(ctx, W / 2 - 128, gy, gr, plane.pitch, plane.roll);
  gauge(ctx, W / 2 + 2, gy, gr, 'ALTITUDE ft', altFt % 1000, 0, 1000, () => altFt.toLocaleString('en-US'));
  gauge(ctx, W / 2 + 132, gy, gr, 'VERT ft/min', Math.round(plane.vy * 197), -2000, 2000,
    (v) => `${v > 0 ? '+' : ''}${Math.round(v / 100) * 100}`);
  // Throttle + fuel bars.
  const barX = W / 2 + 196;
  text(ctx, 'THR', barX, gy - gr + 8, 12, AMBER, 'left', 800);
  ctx.fillStyle = 'rgba(255,243,218,0.18)';
  ctx.beginPath();
  ctx.roundRect(barX, gy - gr + 20, 104, 13, 6);
  ctx.fill();
  ctx.fillStyle = '#ff9d5c';
  ctx.beginPath();
  ctx.roundRect(barX, gy - gr + 20, 104 * plane.throttle, 13, 6);
  ctx.fill();
  text(ctx, 'FUEL', barX, gy + 6, 12, AMBER, 'left', 800);
  ctx.fillStyle = 'rgba(255,243,218,0.18)';
  ctx.beginPath();
  ctx.roundRect(barX, gy + 18, 104, 13, 6);
  ctx.fill();
  ctx.fillStyle = plane.fuel < 22 ? '#ff6a5e' : '#57e6a3';
  ctx.beginPath();
  ctx.roundRect(barX, gy + 18, 104 * Math.max(0, plane.fuel) / 100, 13, 6);
  ctx.fill();
  text(ctx, S.camera === 'cockpit' ? 'COCKPIT' : 'CHASE', barX + 52, gy + gr - 2, 11,
    'rgba(255,243,218,0.65)', 'center', 700);

  // Warnings.
  const ground = Math.max(terrainHeight(plane.x, plane.z), 0);
  const warnings = [];
  if (S.screen === 'fly' && !plane.onGround && plane.speed < 21) warnings.push(['STALL', '#ff6a5e']);
  if (S.screen === 'fly' && !plane.onGround && plane.y - ground < 42 && plane.vy < -3) {
    warnings.push(['PULL UP', '#ff6a5e']);
  }
  if (plane.fuel < 22 && plane.fuel > 0) warnings.push(['LOW FUEL', '#ffb054']);
  if (plane.fuel <= 0) warnings.push(['ENGINE OUT — GLIDE HOME', '#ff6a5e']);
  warnings.forEach(([label, color], i) => {
    if (Math.sin(t * 6) < -0.55 && i === 0) return; // blink the worst one
    const y = H * 0.3 + i * 38;
    panel(ctx, W / 2 - 150, y - 17, 300, 34, 0.55);
    text(ctx, label, W / 2, y, 19, color, 'center', 800);
  });

  // Toast (ring cleared, centred bonus, phase changes).
  if (S.toast && t < S.toast.until) {
    const fade = Math.min(1, (S.toast.until - t) / 0.5);
    ctx.globalAlpha = fade;
    text(ctx, S.toast.text, W / 2, H * 0.2, 30, AMBER, 'center', 800);
    if (S.toast.sub) text(ctx, S.toast.sub, W / 2, H * 0.2 + 34, 17, INK, 'center', 600);
    ctx.globalAlpha = 1;
  }
}

// ---- overlays ---------------------------------------------------------------
function dim(ctx, W, H, alpha = 0.42) {
  ctx.fillStyle = `rgba(18,14,30,${alpha})`;
  ctx.fillRect(0, 0, W, H);
}

function drawMenu(ctx, W, H, S, t) {
  dim(ctx, W, H, 0.34);
  const cx = W / 2;
  // Title lantern string.
  for (let i = -5; i <= 5; i += 1) {
    const lx = cx + i * 74;
    const ly = H * 0.13 + Math.abs(i) * 7 + Math.sin(t * 1.6 + i * 1.3) * 3;
    ctx.beginPath();
    ctx.arc(lx, ly, 17, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,176,84,0.30)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(lx, ly, 10, 12.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 ? '#ffcf87' : '#ff9d5c';
    ctx.fill();
  }
  text(ctx, 'SAFFRON SKIFF', cx, H * 0.245, Math.min(74, W * 0.062), INK, 'center', 900);
  text(ctx, 'L A N T E R N   R U N', cx, H * 0.245 + 52, 25, AMBER, 'center', 800);
  text(ctx, 'The festival lanterns are lit. Fly the ring course over the archipelago',
    cx, H * 0.245 + 94, 17, 'rgba(255,243,218,0.92)', 'center', 500);
  text(ctx, 'at dusk, then bring the little seaplane home to the island strip.',
    cx, H * 0.245 + 118, 17, 'rgba(255,243,218,0.92)', 'center', 500);

  // Difficulty cards.
  const cards = [
    ['1', 'EVENING POST', '6 rings · calm air'],
    ['2', 'LANTERN RUN', '8 rings · light gusts'],
    ['3', 'STORM LANTERN', '10 rings · gusty, thirsty'],
  ];
  cards.forEach(([key, name, desc], i) => {
    const x = cx - 372 + i * 256;
    const y = H * 0.56;
    const selected = S.difficultyIndex === i;
    panel(ctx, x, y, 236, 104, selected ? 0.78 : 0.5);
    if (selected) {
      ctx.beginPath();
      ctx.roundRect(x, y, 236, 104, 10);
      ctx.strokeStyle = AMBER;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
    text(ctx, key, x + 30, y + 32, 26, AMBER, 'center', 900);
    text(ctx, name, x + 128, y + 32, 17, INK, 'center', 800);
    text(ctx, desc, x + 118, y + 66, 14, 'rgba(255,243,218,0.8)', 'center', 500);
  });

  const pulse = 0.72 + Math.sin(t * 3) * 0.28;
  ctx.globalAlpha = pulse;
  text(ctx, 'Press ENTER or click to take off', cx, H * 0.56 + 152, 21, AMBER, 'center', 800);
  ctx.globalAlpha = 1;
  text(ctx, 'W/S throttle · ↑↓ pitch · ←→ bank · mouse steers · wheel throttle · C camera · H help',
    cx, H - 34, 15, 'rgba(255,243,218,0.85)', 'center', 500);
}

function drawHelp(ctx, W, H) {
  dim(ctx, W, H, 0.55);
  const w = Math.min(640, W - 80);
  const x = W / 2 - w / 2;
  const y = H / 2 - 252;
  panel(ctx, x, y, w, 504, 0.88);
  text(ctx, 'HOW TO FLY', W / 2, y + 44, 28, AMBER, 'center', 900);
  const lines = [
    ['W / S or Shift / Ctrl', 'throttle up / down (or mouse wheel)'],
    ['↑ / ↓  or  I / K', 'climb / descend — pull gently, she stalls slow'],
    ['← / →  or  A / D', 'bank left / right to turn'],
    ['Mouse', 'move to steer toward the pointer'],
    ['Space', 'brake on the ground, air-brake in flight'],
    ['C', 'chase / cockpit camera'],
    ['P or Esc', 'pause'],
    ['H', 'this help'],
    ['M', 'mute'],
    ['R', 'restart the run'],
  ];
  lines.forEach(([key, desc], i) => {
    const ly = y + 96 + i * 34;
    text(ctx, key, x + 36, ly, 16, AMBER, 'left', 800);
    text(ctx, desc, x + 262, ly, 16, INK, 'left', 500);
  });
  text(ctx, 'Take off north, thread each glowing ring in order — dead centre pays double —',
    W / 2, y + 452, 15, 'rgba(255,243,218,0.9)', 'center', 500);
  text(ctx, 'then land back on the strip: slow, flat and gentle for the best score.',
    W / 2, y + 476, 15, 'rgba(255,243,218,0.9)', 'center', 500);
}

function drawPause(ctx, W, H) {
  dim(ctx, W, H, 0.45);
  text(ctx, 'PAUSED', W / 2, H * 0.42, 46, INK, 'center', 900);
  text(ctx, 'P or Esc to resume · R to restart · H for help', W / 2, H * 0.42 + 52, 17, AMBER, 'center', 600);
}

function drawEnd(ctx, W, H, S) {
  dim(ctx, W, H, 0.46);
  const cx = W / 2;
  const won = S.screen === 'win';
  text(ctx, won ? 'LANTERNS DELIVERED' : 'THE SKIFF IS DOWN', cx, H * 0.205, 46,
    won ? AMBER : '#ff8a7a', 'center', 900);
  text(ctx, S.result?.headline ?? '', cx, H * 0.205 + 46, 18, INK, 'center', 500);

  const rows = S.result?.rows ?? [];
  const w = 460;
  const x = cx - w / 2;
  const y = H * 0.205 + 84;
  panel(ctx, x, y, w, rows.length * 33 + 78, 0.82);
  rows.forEach(([label, value], i) => {
    text(ctx, label, x + 34, y + 36 + i * 33, 17, 'rgba(255,243,218,0.85)', 'left', 500);
    text(ctx, value, x + w - 34, y + 36 + i * 33, 17, INK, 'right', 800);
  });
  const totalY = y + 36 + rows.length * 33 + 6;
  ctx.strokeStyle = 'rgba(255,207,135,0.4)';
  ctx.beginPath();
  ctx.moveTo(x + 34, totalY - 22);
  ctx.lineTo(x + w - 34, totalY - 22);
  ctx.stroke();
  text(ctx, 'FINAL SCORE', x + 34, totalY + 8, 19, AMBER, 'left', 900);
  text(ctx, String(S.score), x + w - 34, totalY + 8, 26, AMBER, 'right', 900);

  text(ctx, 'Press ENTER to fly again · Esc for the menu', cx, y + rows.length * 33 + 112, 17, INK, 'center', 600);
}

// ---- scene ------------------------------------------------------------------
export function draw(ctx, W, H, S, t) {
  const cam = new Camera(W, H, S.plane, S.camera);
  ctx.save();
  // Horizon tilt with bank (gentler than the plane's own roll).
  ctx.translate(W / 2, H * 0.46);
  ctx.rotate(-S.plane.roll * 0.32);
  ctx.translate(-W / 2, -H * 0.46);
  drawSky(ctx, W, H, cam, t);
  drawTerrain(ctx, W, H, cam, t);
  drawRunway(ctx, cam, t);
  drawTown(ctx, cam, t);
  drawTrees(ctx, cam);
  drawSmoke(ctx, cam, t);
  // Rings far-to-near so the next gate paints over the rest.
  const order = S.rings.map((ring, i) => ({ ring, i }))
    .sort((a, b) => {
      const da = (a.ring.x - cam.x) ** 2 + (a.ring.z - cam.z) ** 2;
      const db = (b.ring.x - cam.x) ** 2 + (b.ring.z - cam.z) ** 2;
      return db - da;
    });
  for (const { ring, i } of order) {
    drawRing(ctx, cam, ring, ring.passed ? 'passed' : i === S.ringIndex ? 'next' : 'later', t);
  }
  drawClouds(ctx, W, cam, t);
  if (S.camera === 'chase') drawPlaneShadow(ctx, cam, S.plane);
  ctx.restore();

  if (S.screen !== 'menu' || true) {
    if (S.camera === 'chase') drawPlane(ctx, W, H, S.plane, t);
    else drawCockpit(ctx, W, H, S.plane, t);
  }

  if (S.screen === 'menu') {
    drawMenu(ctx, W, H, S, t);
  } else {
    drawHUD(ctx, W, H, S, t);
    if (S.screen === 'pause') drawPause(ctx, W, H);
    if (S.screen === 'crash' || S.screen === 'win') drawEnd(ctx, W, H, S);
  }
  if (S.help) drawHelp(ctx, W, H);
}
