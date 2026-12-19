// Saffron Skiff: Lantern Run — game state, flight model and input.
//
// You are the evening courier for a dusk festival: take the little seaplane
// off the island strip, thread the lantern rings strung over the archipelago
// in order, then land back home. Score rewards centred rings, a gentle
// touchdown, fuel in hand and a brisk run. The flight model is arcade-honest:
// throttle, drag, climb trade, stall sink, banked turns, gusts, water
// landings on the floats, and a hard arrival if you get it wrong.

import { RUNWAY, terrainHeight, onRunway, makeCourse } from './world.js';
import { draw } from './render.js';
import { Sound } from './audio.js';

const DIFFICULTIES = [
  { name: 'EVENING POST', rings: 6, fuel: 100, gust: 0, burn: 0.34 },
  { name: 'LANTERN RUN', rings: 8, fuel: 100, gust: 0.55, burn: 0.42 },
  { name: 'STORM LANTERN', rings: 10, fuel: 86, gust: 1.5, burn: 0.52 },
];

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const sound = new Sound();

let W = 1280;
let H = 720;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const S = {
  screen: 'menu', // menu | fly | pause | crash | win
  help: false,
  camera: 'chase',
  difficultyIndex: 1,
  difficulty: DIFFICULTIES[1],
  plane: null,
  rings: [],
  ringIndex: 0,
  score: 0,
  time: 0,
  toast: null,
  result: null,
  stats: { centred: 0, touchdownVy: 0, landed: false },
  started: false,
};

function freshPlane() {
  return {
    x: RUNWAY.x,
    y: RUNWAY.elev + 3,
    z: RUNWAY.zSouth - 90,
    heading: 0,
    pitch: 0,
    roll: 0,
    speed: 0,
    throttle: 0,
    fuel: S.difficulty.fuel,
    vy: 0,
    onGround: true,
    onWater: false,
    airborneOnce: false,
  };
}

function resetRun(toMenu = false) {
  S.difficulty = DIFFICULTIES[S.difficultyIndex];
  S.plane = freshPlane();
  S.rings = makeCourse(S.difficulty.rings);
  S.ringIndex = 0;
  S.score = 0;
  S.time = 0;
  S.toast = null;
  S.result = null;
  S.stats = { centred: 0, touchdownVy: 0, landed: false };
  S.started = false;
  S.screen = toMenu ? 'menu' : 'fly';
  S.help = false;
  sound.resetRings();
  announce(toMenu ? 'Menu. Choose a run and press Enter to take off.'
    : 'On the strip. Throttle up with W, rotate gently past 50 knots.');
}

function announce(message) {
  if (statusEl) statusEl.textContent = message;
}

function toast(text, sub, seconds = 2.6) {
  S.toast = { text, sub, until: performance.now() / 1000 + seconds };
}

// ---- input ------------------------------------------------------------------
const keys = new Set();
const mouse = { x: 0.5, y: 0.5, activeUntil: 0 };

window.addEventListener('keydown', (event) => {
  const code = event.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
    event.preventDefault();
  }
  if (event.repeat) return;
  keys.add(code);
  sound.ensure();

  if (code === 'KeyM') {
    const muted = sound.toggleMute();
    toast(muted ? 'Sound off' : 'Sound on', '', 1.4);
    return;
  }
  if (code === 'KeyH') {
    S.help = !S.help;
    return;
  }
  if (S.help && (code === 'Escape' || code === 'Enter')) {
    S.help = false;
    return;
  }

  if (S.screen === 'menu') {
    if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3') {
      S.difficultyIndex = Number(code.slice(-1)) - 1;
      S.difficulty = DIFFICULTIES[S.difficultyIndex];
      S.rings = makeCourse(S.difficulty.rings);
      S.plane.fuel = S.difficulty.fuel;
    } else if (code === 'Enter' || code === 'Space') {
      resetRun(false);
      toast('Throttle up — rotate past 50 kt', 'First ring is north over the water', 3.2);
    }
    return;
  }

  if (S.screen === 'crash' || S.screen === 'win') {
    if (code === 'Enter' || code === 'KeyR') resetRun(false);
    else if (code === 'Escape') resetRun(true);
    return;
  }

  if (code === 'KeyP' || code === 'Escape') {
    S.screen = S.screen === 'pause' ? 'fly' : 'pause';
    return;
  }
  if (S.screen === 'pause') {
    if (code === 'KeyR') resetRun(false);
    return;
  }
  if (code === 'KeyR') resetRun(false);
  if (code === 'KeyC') {
    S.camera = S.camera === 'chase' ? 'cockpit' : 'chase';
    toast(S.camera === 'cockpit' ? 'Cockpit view' : 'Chase view', '', 1.4);
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointermove', (event) => {
  mouse.x = event.clientX / Math.max(1, W);
  mouse.y = event.clientY / Math.max(1, H);
  mouse.activeUntil = performance.now() / 1000 + 4;
});
canvas.addEventListener('pointerdown', (event) => {
  sound.ensure();
  if (S.screen === 'menu') {
    // Difficulty cards sit in a row; anywhere else starts the run.
    const cardY = H * 0.56;
    if (event.clientY > cardY && event.clientY < cardY + 104) {
      const rel = event.clientX - (W / 2 - 372);
      const idx = Math.floor(rel / 256);
      if (idx >= 0 && idx <= 2 && rel - idx * 256 < 236) {
        S.difficultyIndex = idx;
        S.difficulty = DIFFICULTIES[idx];
        S.rings = makeCourse(S.difficulty.rings);
        S.plane.fuel = S.difficulty.fuel;
        return;
      }
    }
    resetRun(false);
    toast('Throttle up — rotate past 50 kt', 'First ring is north over the water', 3.2);
  } else if (S.screen === 'crash' || S.screen === 'win') {
    resetRun(false);
  }
});
canvas.addEventListener('wheel', (event) => {
  if (S.screen !== 'fly') return;
  event.preventDefault();
  S.plane.throttle = clamp(S.plane.throttle - Math.sign(event.deltaY) * 0.07, 0, 1);
}, { passive: false });

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
function approach(v, target, rate, dt) {
  const step = rate * dt;
  return v < target ? Math.min(target, v + step) : Math.max(target, v - step);
}

// ---- flight model -----------------------------------------------------------
let prevRingAlong = null;
let missCooldown = 0;

function update(dt, t) {
  const plane = S.plane;
  if (S.screen !== 'fly') {
    sound.update(0, 0, false);
    return;
  }

  // Controls.
  const throttleUp = keys.has('KeyW') || keys.has('ShiftLeft') || keys.has('ShiftRight');
  const throttleDown = keys.has('KeyS') || keys.has('ControlLeft') || keys.has('ControlRight');
  if (throttleUp) plane.throttle = clamp(plane.throttle + dt * 0.55, 0, 1);
  if (throttleDown) plane.throttle = clamp(plane.throttle - dt * 0.7, 0, 1);
  const braking = keys.has('Space');

  let pitchInput = 0;
  if (keys.has('ArrowUp') || keys.has('KeyI')) pitchInput += 1; // climb
  if (keys.has('ArrowDown') || keys.has('KeyK')) pitchInput -= 1; // descend
  let rollInput = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) rollInput -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) rollInput += 1;

  const mouseSteering = t < mouse.activeUntil && pitchInput === 0 && rollInput === 0;
  let pitchTarget;
  let rollTarget;
  if (mouseSteering) {
    rollTarget = clamp((mouse.x - 0.5) * 2.4, -1.05, 1.05);
    pitchTarget = clamp((0.5 - mouse.y) * 1.1, -0.5, 0.5);
  } else {
    rollTarget = rollInput * 1.02;
    pitchTarget = pitchInput * 0.46;
  }
  if (plane.onGround) {
    pitchTarget = clamp(pitchTarget, 0, 0.22);
    rollTarget = 0;
  }
  const authority = plane.onGround ? 1 : clamp(plane.speed / 34, 0.35, 1);
  plane.roll = approach(plane.roll, rollTarget, 2.6 * authority, dt);
  plane.pitch = approach(plane.pitch, pitchTarget, 1.5 * authority, dt);

  // Gusts shove the little plane around on the harder runs.
  const gust = S.difficulty.gust;
  if (gust > 0 && !plane.onGround) {
    plane.roll += Math.sin(t * 1.7) * 0.05 * gust * dt * 3;
    plane.x += Math.sin(t * 0.63) * gust * 2.4 * dt;
    plane.z += Math.cos(t * 0.51) * gust * 2.4 * dt;
  }

  // Engine, drag, climb trade.
  const engine = plane.fuel > 0 ? plane.throttle : 0;
  if (plane.fuel > 0) {
    plane.fuel = Math.max(0, plane.fuel - (0.02 + engine * S.difficulty.burn) * dt);
  }
  let accel = engine * 16.5 - 0.0034 * plane.speed * plane.speed
    - Math.sin(plane.pitch) * 6.2;
  if (plane.onGround) accel -= plane.onWater ? 2.6 : 1.1; // rolling / float drag
  if (braking) accel -= plane.onGround ? 9 : 3.2;
  plane.speed = clamp(plane.speed + accel * dt, 0, 74);

  // Turning: banked lift, plus rudder steering while rolling.
  if (plane.onGround) {
    plane.heading += rollInput * 0.32 * dt * clamp(plane.speed / 26, 0, 1);
    plane.heading += (mouseSteering ? clamp((mouse.x - 0.5) * 2, -1, 1) * 0.2 * dt
      * clamp(plane.speed / 26, 0, 1) : 0);
  } else {
    plane.heading += Math.sin(plane.roll) * 0.62 * dt * clamp(34 / Math.max(plane.speed, 20), 0.55, 1.5);
  }

  // Vertical: flight-path climb minus stall sink.
  if (plane.onGround) {
    plane.vy = 0;
    if (plane.speed > 27 && plane.pitch > 0.05) {
      plane.vy = Math.sin(plane.pitch) * plane.speed * 0.6;
      plane.onGround = false;
      plane.onWater = false;
      plane.airborneOnce = true;
      toast('Airborne', S.ringIndex < S.rings.length ? 'Thread the glowing ring' : 'Bring her home', 2);
      announce('Airborne.');
    }
  } else {
    const stallSink = Math.max(0, 23 - plane.speed) * 0.6;
    plane.vy = Math.sin(plane.pitch) * plane.speed - stallSink - 0.7;
  }

  const fx = Math.sin(plane.heading);
  const fz = -Math.cos(plane.heading);
  plane.x += fx * Math.cos(plane.pitch) * plane.speed * dt;
  plane.z += fz * Math.cos(plane.pitch) * plane.speed * dt;
  plane.y += plane.vy * dt;
  // Soft world edge: a gentle headwind turns you back toward the islands.
  const range = Math.hypot(plane.x, plane.z);
  if (range > 7600) {
    plane.x *= 7600 / range;
    plane.z *= 7600 / range;
    if (missCooldown <= 0) toast('Open ocean — turn back', 'The lanterns are over the archipelago', 2.4);
  }

  if (S.started || plane.speed > 2) {
    S.started = true;
    S.time += dt;
  }
  missCooldown = Math.max(0, missCooldown - dt);

  checkRing(dt);
  checkGround();
  sound.update(engine, plane.speed, true);
}

function checkRing(dt) {
  void dt;
  const plane = S.plane;
  if (plane.onGround || S.ringIndex >= S.rings.length) {
    prevRingAlong = null;
    return;
  }
  const ring = S.rings[S.ringIndex];
  const rx = Math.sin(ring.heading);
  const rz = -Math.cos(ring.heading);
  const relX = plane.x - ring.x;
  const relY = plane.y - ring.y;
  const relZ = plane.z - ring.z;
  const along = relX * rx + relZ * rz;
  if (prevRingAlong !== null && prevRingAlong < 0 && along >= 0) {
    const lateral = Math.sqrt(Math.max(0, relX ** 2 + relY ** 2 + relZ ** 2 - along ** 2));
    if (lateral <= ring.r) {
      const centred = lateral <= ring.r * 0.38;
      ring.passed = true;
      S.ringIndex += 1;
      const points = centred ? 1000 : 500;
      S.score += points;
      if (centred) S.stats.centred += 1;
      sound.chime(centred);
      if (S.ringIndex >= S.rings.length) {
        toast('All lanterns lit!', 'Land gently on the home strip', 3.4);
        announce('All rings complete. Land on the home strip.');
      } else {
        toast(centred ? `Dead centre! +${points}` : `Ring ${S.ringIndex} lit +${points}`,
          `${S.rings.length - S.ringIndex} to go`, 2.2);
      }
      prevRingAlong = null;
      return;
    }
    if (lateral <= ring.r * 1.9 && missCooldown <= 0) {
      toast('Missed the ring', 'Loop back and thread it', 2.2);
      missCooldown = 5;
    }
  }
  prevRingAlong = along;
}

function endRun(won, headline, extraRows) {
  const plane = S.plane;
  S.screen = won ? 'win' : 'crash';
  const rows = [
    ['Rings lit', `${S.rings.filter((r) => r.passed).length} / ${S.rings.length}`],
    ['Dead-centre rings', String(S.stats.centred)],
    ['Time', `${Math.floor(S.time / 60)}:${String(Math.floor(S.time % 60)).padStart(2, '0')}`],
    ...extraRows,
  ];
  if (won) {
    let best = 0;
    try {
      best = Number(localStorage.getItem('saffron-skiff-best') || 0);
      if (S.score > best) {
        best = S.score;
        localStorage.setItem('saffron-skiff-best', String(best));
      }
    } catch { /* storage may be unavailable from file:// — fine */ }
    if (best > 0) rows.push(['Best score', String(best)]);
    sound.fanfare();
  } else {
    sound.thud(true);
  }
  S.result = { headline, rows };
  announce(headline);
  void plane;
}

function checkGround() {
  const plane = S.plane;
  const terrain = terrainHeight(plane.x, plane.z);
  const ground = Math.max(terrain, 0);
  if (plane.onGround) {
    plane.y = ground + 3;
    // Rolling to a stop after the final landing completes the run.
    if (S.stats.landed && S.ringIndex >= S.rings.length && plane.speed < 11) {
      const smoothness = Math.max(0, Math.round(600 - Math.abs(S.stats.touchdownVy) * 130));
      const fuelBonus = Math.round(plane.fuel) * 8;
      const timeBonus = Math.max(0, Math.round(900 - S.time * 2));
      S.score += 1000 + smoothness + fuelBonus + timeBonus;
      endRun(true, 'Every lantern delivered, and the Skiff home in one piece.', [
        ['Landing', `+${1000 + smoothness} (${smoothness >= 450 ? 'feather' : smoothness >= 250 ? 'firm' : 'heavy'})`],
        ['Fuel bonus', `+${fuelBonus}`],
        ['Time bonus', `+${timeBonus}`],
      ]);
    }
    return;
  }
  if (plane.y - 3 > ground || plane.vy > 0.5) return; // climbing away is not a touchdown

  const aligned = Math.abs(Math.sin(plane.heading)) < 0.42;
  const gentle = plane.vy > -6.5 && Math.abs(plane.roll) < 0.38;
  if (onRunway(plane.x, plane.z) && aligned && gentle && plane.speed < 64) {
    // Touchdown on the strip.
    S.stats.touchdownVy = plane.vy;
    plane.y = RUNWAY.elev + 3;
    plane.vy = 0;
    plane.pitch = Math.min(plane.pitch, 0.04);
    plane.onGround = true;
    plane.onWater = false;
    sound.thud(false);
    if (S.ringIndex >= S.rings.length) {
      S.stats.landed = true;
      toast('Touchdown!', 'Roll out and brake with Space', 2.6);
    } else {
      toast('Back on the strip', 'The rings are still waiting — take off again', 2.8);
    }
    return;
  }
  if (terrain <= 0 && plane.vy > -4.2 && Math.abs(plane.roll) < 0.34 && plane.speed < 48) {
    // A seaplane's privilege: settle on the water and taxi or take off again.
    plane.y = 3;
    plane.vy = 0;
    plane.pitch = Math.min(plane.pitch, 0.05);
    plane.onGround = true;
    plane.onWater = true;
    sound.thud(false);
    toast('On the water', 'Throttle up to lift off the floats again', 2.8);
    return;
  }
  // Anything else is a hard arrival.
  plane.y = ground + 3;
  plane.speed = 0;
  plane.throttle = 0;
  const cause = terrain <= 0
    ? 'You hit the water too hard. The floats can take a gentle settling, not that.'
    : Math.abs(plane.roll) >= 0.38
      ? 'A wingtip caught the ground. Level the wings before touchdown.'
      : 'You flew into the island. The lanterns will wait for a steadier hand.';
  endRun(false, cause, [['Rings banked', String(S.score)]]);
}

// ---- screenshot staging -------------------------------------------------------
// ?shot=chase|ring|landing|win|menu stages a deterministic moment of the real
// game (same renderer, same world) so screenshots are honest renders.
function stageShot(name) {
  resetRun(false);
  const plane = S.plane;
  S.time = 74;
  if (name === 'menu') {
    S.screen = 'menu';
    plane.throttle = 0.35;
  } else if (name === 'chase') {
    Object.assign(plane, {
      x: 520, y: 188, z: -860, heading: -0.29, pitch: 0.05, roll: 0.26,
      speed: 54, throttle: 0.82, fuel: 88, vy: 2.2, onGround: false, airborneOnce: true,
    });
    S.score = 0;
    S.time = 38;
    toast('Ring 1 of 8', 'Thread the glowing ring', 99);
  } else if (name === 'ring') {
    S.rings[0].passed = true;
    S.rings[1].passed = true;
    S.ringIndex = 2;
    S.score = 2000;
    S.stats.centred = 1;
    const ring = S.rings[2];
    const fx = Math.sin(ring.heading);
    const fz = -Math.cos(ring.heading);
    Object.assign(plane, {
      x: ring.x - fx * 430, y: ring.y + 6, z: ring.z - fz * 430,
      heading: ring.heading, pitch: 0.01, roll: -0.34,
      speed: 57, throttle: 0.86, fuel: 74, vy: 0.6, onGround: false, airborneOnce: true,
    });
    S.time = 96;
    toast('Dead centre! +1000', '6 to go', 99);
  } else if (name === 'landing') {
    S.rings.forEach((r) => { r.passed = true; });
    S.ringIndex = S.rings.length;
    S.score = 6500;
    S.stats.centred = 3;
    Object.assign(plane, {
      x: 14, y: 92, z: 1010, heading: -0.03, pitch: -0.07, roll: 0.1,
      speed: 36, throttle: 0.28, fuel: 41, vy: -2.5, onGround: false, airborneOnce: true,
    });
    S.time = 214;
    toast('All lanterns lit!', 'Land gently on the home strip', 99);
  } else if (name === 'win') {
    S.rings.forEach((r) => { r.passed = true; });
    S.ringIndex = S.rings.length;
    S.stats.centred = 3;
    S.stats.landed = true;
    S.stats.touchdownVy = -1.4;
    S.score = 9340;
    S.time = 238;
    Object.assign(plane, {
      x: 0, y: RUNWAY.elev + 3, z: 60, heading: 0, pitch: 0, roll: 0,
      speed: 0, throttle: 0, fuel: 38, vy: 0, onGround: true, airborneOnce: true,
    });
    S.screen = 'win';
    S.result = {
      headline: 'Every lantern delivered, and the Skiff home in one piece.',
      rows: [
        ['Rings lit', '8 / 8'],
        ['Dead-centre rings', '3'],
        ['Time', '3:58'],
        ['Landing', '+1418 (feather)'],
        ['Fuel bonus', '+304'],
        ['Time bonus', '+424'],
      ],
    };
  }
  S.started = true;
}

// ---- main loop ----------------------------------------------------------------
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
resetRun(true);
if (shot) stageShot(shot);
S.keys = keys;
window.__lantern = S;

let last = performance.now();
let shotFrames = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  if (shot) {
    // Frozen moment, live renderer: only the prop, lanterns and water move.
    draw(ctx, W, H, S, 40 + shotFrames / 60);
    shotFrames += 1;
    if (shotFrames >= 26) window.__shotDone = true;
  } else {
    if (S.screen === 'menu') {
      // Idle scene behind the menu: parked on the strip, prop ticking over.
      S.plane.throttle = 0.32;
    }
    update(dt, t);
    draw(ctx, W, H, S, t);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
