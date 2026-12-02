# CHANGES — Aurora Coast Grand Prix

Built **Aurora Coast Grand Prix**, an original top-down 2D circuit racing game on a `1280x720` HTML5 Canvas using pure ES modules (`game/src/*.js`) with zero external assets or network requests.

## File-by-File Summary

- `game/index.html` — Updated page title and canvas `aria-label` for Aurora Coast Grand Prix while keeping `./src/main.js` loaded as an ES module.
- `game/src/config.js` — Logical `1280x720` viewport, `1/60` s fixed timestep, `CAR_SIZE` (`68x34`, rendering at 118–128 px in race camera), screen IDs (`SCREEN_HUB`, `SCREEN_PLAY`, `SCREEN_PAUSED`, `SCREEN_RESULTS`), palette, and the 4 `RACE_EVENTS` (`tide_gate`, `squall`, `safety_drone`, `tailwind`).
- `game/src/tracks.js` — Closed-loop Catmull-Rom spline builder (`buildTrack`), uniform arc-length resampling (280 samples per circuit), 8 sequential checkpoints, straightaway boost pads, deterministic off-road scenery props, and 3 distinct circuits (`Aurora Coast`, `Harbor Hairpins`, `Summit Switchbacks`) with 18 named corners total.
- `game/src/cars.js` — 8 distinct machines/drivers (`Kestrel GT` / Kai Vance, `Nightjar` / Vex Marlowe [Arch Rival], `Solstice F4` / Sable Iko, `Haze RS` / Rue Tanaka, `Boreal V8` / Orin Vale, `Fjord S1` / Petra Lund, `Cinder X` / Joss Mercer, `Valkyrie Zero` / Halo Quinn), 4 silhouettes (`gt`, `wedge`, `open`, `interceptor`), liveries, and `getCarPhysicsParams`.
- `game/src/random.js` — Kept seeded mulberry32 RNG intact.
- `game/src/ai.js` — Pure rival driving controller (`computeAIInput`) with speed-scaled lookahead, curvature braking, traffic avoidance, Tide Gate boost-pad targeting, seeded micro-wobble, and bounded rubber-banding clamped to `[0.93, 1.07]`.
- `game/src/world.js` — Pure DOM-free simulation (`createWorld`): 3-second rev countdown, cornering grip falloff when entering turns too fast, off-track drag/slowdown, guardrail reflection, Tide Gate boost pads, Squall grip reduction, Safety Drone pack bunching, Tailwind slipstream, forward-only checkpoint-gated lap counting, exact `1..8` standings, top-5 `positionTimeline`, `decidingMoves`, race `grade` (`S`/`A`/`B`/`C`), and corner-leading camera.
- `game/src/input.js` — Keyboard (`Arrows`/`WASD`, `Space` boost, `Enter` confirm, `Esc`/`P` pause, `M` mute, `R` restart, `H` hub) and logical-coordinate mouse click handling.
- `game/src/audio.js` — Procedural WebAudio engine hum scaled by speed/boost plus countdown ticks, GO chord, scrape, boost pad whoosh, lap chime, and finish fanfare with mute toggle.
- `game/src/render.js` — Canvas 2D renderer: themed worlds, scenery, kerbs, start/finish gantry, glowing boost pads, skid marks, 4 car silhouettes with steering wheels and exhaust flames, edge-only HUD, Grand Prix Hub (3 circuit maps, 8-machine stat grid, live-computed scale sign), pause overlay, and Results Judgment screen (podium, top-5 position-transition graph, deciding moves, letter grade).
- `game/src/shots.js` — Deterministic `?shot=cover|event|depth|results&seed=1` scene stager driving real simulation states via autopilot.
- `game/src/main.js` — Bootstraps RNG, world, renderer, input, audio, fixed-timestep loop, `localStorage` best laps, and `?shot=` capture hook.
- `main.ts` — Updated header comment in two passes to describe Aurora Coast Grand Prix while leaving all packaging logic and dossier caps untouched.
- `shots.json` — Updated to the 4 deterministic shot queries (`1-cover.jpg`, `2-event.jpg`, `3-depth.jpg`, `4-results.jpg`).
- `tests/run-tests.mjs` — Node verification suite for data integrity, closed non-self-intersecting circuits, 3-lap simulation, reverse/skip-checkpoint lap guards, seed determinism, 10,000-step chaos fuzzing, and shot staging.

## Verification Results

### Tests (`node tests/run-tests.mjs`)
- **7 passed, 0 failed**
- **10,000 fuzz steps** across all 3 circuits and 8 cars: 0 `NaN`, 0 `Infinity`, 0 crashes, all positions within sane world bounds (`hypot < 3500`).

### Screenshots (`1280x720` JPEG, quality 82, all <= 262,144 bytes)
- `screenshots/1-cover.jpg`: `1280x720`, `91,626` bytes
- `screenshots/2-event.jpg`: `1280x720`, `93,411` bytes
- `screenshots/3-depth.jpg`: `1280x720`, `128,770` bytes
- `screenshots/4-results.jpg`: `1280x720`, `108,348` bytes

### Dossier Build (`MAKEFUN_OUTPUT_DIR=out node main.ts`)
- Built cleanly with exit code `0`
- `out/dossier.json`: `674,141` bytes (`out/` deleted after verification)
