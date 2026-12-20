# skylark-run

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/CherlyLucy/skylark-run/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/CherlyLucy/skylark-run/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Skylark Run — Archipelago Air Mail.** You fly the mail plane *Skylark* over a
seeded archipelago of eleven islands: take off from the home strip, thread the
glowing delivery rings in order, parachute supply parcels onto the village
drop zones, mind the wind, the tank and the terrain, then bring her home and
grease the landing. Every island, name, sound and pixel is original to this
game — hand-rolled 3D projection on canvas 2D, synthesized WebAudio, zero
libraries, zero external assets, zero network requests.

- **A real sortie, not a demo** — throttle, pitch, roll and rudder with lift,
  energy bleed in the climb, banked turns, stall and recovery, crosswind and
  turbulence, fuel burn, gear and flap drag (flaps lower the stall speed for
  steep, slow approaches — overspeed them and the hinges complain), ground
  roll, rotate, flare in ground effect, and landing judged by sink rate
  ("Greaser!" to "Heavy arrival"). Crash into the sea, a peak, a balloon or
  your own wingtip and the debrief tells you exactly what happened.
- **Supply drops** — every sortie carries parcels for the villages. Press
  **Space** and the crate goes out under a striped parachute, drifting with
  the wind; the orange sight on the ground predicts where it will land and
  turns green over a target ring. Bullseye pays 900.
- **Six sorties plus free flight** — Dawn Delivery, Island Slalom, Storm Post
  (rain, 25 kt crosswind, turbulence), Night Mail (lit rings, runway edge
  lights, lighthouse beam, stars), the ten-ring Grand Archipelago at sunset
  on a tight tank, and Rescue Run (fog on the strait, four supply drops to
  cut-off villages, low and slow). Each changes light, weather, wind, ring
  and drop placement and the clock; finishing one unlocks the next, and best
  score/grade (S/A/B/C) persist in localStorage.
- **Instruments that look flown** — heading tape, airspeed and altitude tapes,
  vertical-speed readout, artificial horizon, throttle/fuel/hull gauges, G,
  gear and flap state, objective bar with ring pips and parcels delivered, a
  live archipelago minimap with the course dashed in and drop zones marked,
  flight-path marker, target arrow, stall, gear and flap-overspeed warnings.
- **A world with things in it** — heightfield islands with patchwork fields,
  forest, rock and snowcaps shaded by slope, turquoise shallows and foam-laced
  shores, pine and palm trees, villages with lit windows at dusk, orange smoke
  flares on the drop zones, a striped lighthouse with a sweeping beam,
  drifting hot-air balloons (mind them), birds, shaded clouds, rain, a hangar,
  a windsock, approach strobes and PAPI lights on the home strip.
- **Three cameras** — chase, cockpit (lit six-dial panel, moving yoke,
  glareshield, prop arc) and tower. Keyboard, mouse and touch (left thumb
  stick, right thumb throttle).

## How to fly

1. Pick a sortie on the title screen (click, or keys 1–7), press **Enter**.
2. **W** full throttle, pull **↓** (or mouse down) at ~60 kt to rotate, **G**
   gear up.
3. Bank with **A/D** or **←/→**, pitch with **↑/↓** or the mouse, rudder
   **Q/E**, brake **B**. Thread each green ring — dead-centre pays double.
   **Space** drops a parcel when the orange sight sits on a village ring.
4. After the last ring, line up on the strip, gear down, **F** for flaps,
   gentle sink, flare, brake to a stop. **C** camera, **P** pause, **H** help,
   **M** mute, **R** restart.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Plain HTML/ES modules under `game/` — `src/config.js` (missions and tuning),
`src/world.js` (seeded archipelago), `src/flight.js` (flight model),
`src/render.js` (3D projection renderer), `src/hud.js` (instruments and
screens), `src/audio.js` (synthesized sound), `src/input.js`,
`src/shots.js` (deterministic screenshot scenes), `src/main.js` (game loop).
Works offline from any static file server. `?seed=N` reproduces an
archipelago; `?shot=play|cockpit|night|storm|start|win|loss&seed=1` freezes
the scenes used for the screenshots. The flight model, parcel physics and
course generation are exercised headlessly (autopilot takeoff, all rings on
every sortie, predicted-impact drops, stabilised landing) by the test script
kept beside this entry.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
