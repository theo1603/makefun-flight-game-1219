# Saffron Skiff: Lantern Run

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/theo1603/makefun-flight-game-1219/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/theo1603/makefun-flight-game-1219/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

A complete flight game in plain static files — no build step, no libraries, no
network. You are the evening courier for a dusk festival: take the little
seaplane off the island strip, thread the glowing lantern rings strung over a
volcanic archipelago in order, then land back home on the runway.

![Chase view over the archipelago at dusk, first lantern ring ahead](screenshots/1-chase.jpg)

## Play

Open `game/index.html` in a desktop browser, or serve it locally:

```sh
node serve.ts   # then open http://localhost:8080
```

Pick a run with `1`/`2`/`3` (6, 8 or 10 rings; the harder runs add gusts and
a thirstier engine), press Enter, throttle up with `W`, and rotate gently
past 50 knots.

## Controls

| Input | Action |
| --- | --- |
| `W` / `S` (or Shift / Ctrl, mouse wheel) | throttle |
| `↑` / `↓` or `I` / `K` | climb / descend |
| `←` / `→` or `A` / `D` | bank to turn |
| Mouse move | steer toward the pointer |
| `Space` | brake / air-brake |
| `C` | chase / cockpit camera |
| `P` or `Esc` | pause |
| `H` | help overlay |
| `M` | mute |
| `R` | restart |

## The game

- **World** — a deterministic heightfield archipelago rendered as a sorted
  quad mesh in canvas 2D pseudo-3D: home island with a marked, edge-lit
  runway, port town, hangar and tower, a lighthouse with a sweeping beam,
  an ash volcano with a smoke plume, pine forests, drifting dusk clouds and
  a glittering sea. Everything is drawn in code; there are no image assets.
- **Aircraft** — the Saffron Skiff, a hand-drawn seaplane with a high wing,
  twin floats, spinning prop, nav lights and crates of lit lanterns under
  each wing. Chase and cockpit cameras, ground shadow, banked horizon.
- **Flight model** — throttle, drag, climb trade, stall sink and warnings,
  banked turns, rudder steering on the ground, gusts, fuel burn and
  engine-out gliding. Land on the strip, settle gently on the water with the
  floats, or arrive hard and end the run.
- **Scoring** — 500 per ring, 1000 dead centre, plus landing smoothness,
  fuel remaining and time bonuses in the debrief. Best score is kept locally.
- **Instruments** — lit gauges (airspeed, attitude, altimeter, vertical
  speed), throttle and fuel bars, a compass tape, and altitude / speed /
  heading always readable on the HUD, with a guide arrow to the next ring.
- **Sound** — generated with WebAudio: engine, wind, a pentatonic lantern
  chime that climbs with each ring, touchdown thuds and a landing fanfare.

## Layout

- `main.ts` — Node 22 entry point; copies `game/` and `screenshots/` to the
  output directory and writes the dossier with the vendored make.fun library.
- `game/` — the playable game (`index.html` + ES modules under `src/`:
  `world.js` the archipelago, `render.js` the pseudo-3D renderer and HUD,
  `main.js` state/flight model/input, `audio.js` generated sound).
- `screenshots/` — real renders of the game (`?shot=chase|ring|landing|win`
  stages each moment deterministically in the game's own renderer).
- `vendor/makefun-game.ts` — the kit library, copied unchanged.
- `serve.ts` — a tiny static server for local play-testing.

## License

MIT — see `LICENSE`.
