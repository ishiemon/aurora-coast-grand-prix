# REVIEW — Aurora Coast Grand Prix

**Verdict: `ship-after-fixes`**

The initial build had a solid modular architecture (`12` single-job ES modules under `game/src/`, zero external assets, clean fixed-timestep simulation) and passed its own 7-test suite, but independent adversarial testing and direct visual inspection uncovered **3 simulation/integrity defects**, **1 UI-control mismatch**, and **6 visual/staging defects** across Shots 1, 2, and 4. Every confirmed defect was fixed directly in `game/src/`, all 4 screenshots were re-captured at `1280x720` (JPEG quality 82) and verified by eye, and both test suites plus dossier packaging pass cleanly.

---

## 1. Numeric Verification Results (Before vs. After Fixes)

### Existing Test Suite (`node tests/run-tests.mjs`)
- **Before fixes:** `7 passed, 0 failed` (`10,000` fuzz steps; `0` NaN, `0` Inf, `0` OOB)
- **After fixes:** `7 passed, 0 failed` (`10,000` fuzz steps; `0` NaN, `0` Inf, `0` OOB)

### Independent Adversarial & Chaos Suite (`node tests/adversarial.mjs`)
- **Before fixes:** `4 passed, 3 failed` (`20,000` chaos steps)
  - **FAIL 1 — Skip-checkpoint / progress inflation:** Teleporting to `s = 0.60 * totalLength` with `passedCheckpoints = 0` inflated `totalProgress` to `4366.9` (exceeding CP1 bound `2001.5`) because `effS` only wrapped when `s > 0.65 * totalLength`. The same bug allowed steered reverse driving past `0.65 * totalLength` to jump from negative progress to `+4700` and take P1.
  - **FAIL 2 — Non-finite input resilience:** Passing `{ throttle: NaN, brake: Infinity, steer: NaN }` produced `car[3].angle = NaN` because `clamp(NaN, lo, hi)` returned `NaN` and `car.angle` lacked a finiteness guard.
  - **FAIL 3 — Results timeline contradiction:** `stageShot('results')` generated `"Lap 1 · Fjord Sweep — overtook MARLOWE for P1"`, contradicting the recorded `positionTimeline` (`[4 -> 2 -> 2 -> 2]`, where `MARLOWE` held P1 at every snapshot).
- **After fixes:** `7 passed, 0 failed` (`20,000` chaos steps)
  1. **Reverse driving (30 s, steered backwards along track spline):** `1,800` steps; `maxLap = 1`, `bestPos = P4` (grid slot), `endPos = P8`, `endS = 3084`, `endProgress = -3638.8` (never wrapped positive, never incremented lap, never reached P1).
  2. **Teleport / skip-checkpoint attempts:** `5` direct state-manipulation attempts (pre-finish crossing, skipping CP1..CP5, teleporting to `0.60 * totalLength`); `lap = 1`, `passedCheckpoints = 0`, `totalProgress = 909.8` (strictly bounded within CP1 sector).
  3. **Pause/freeze (`dt = 0`, malformed inputs) & 60 s zero-input:** `180` freeze steps (`raceTime` & car coords unchanged), `3,600` zero-input steps (`playerLap = 1`, `playerKmh = 7`, `aiFinished = 5/7`), plus `NaN`/`Infinity`/`dt = 999` stress inputs -> `0` NaN, `0` Inf, `0` state corruption.
  4. **All-AI 8-car full races across all 3 circuits + Event firing:**
     - `aurora`: finished cleanly; standings permutation `1..8`; ordered finite times `52.35 s .. 57.29 s`; `4/4` unique Race Director events fired (`4` total).
     - `harbor`: finished cleanly; standings permutation `1..8`; ordered finite times `59.37 s .. 61.03 s`; `4/4` unique Race Director events fired (`4` total).
     - `summit`: finished cleanly; standings permutation `1..8`; ordered finite times `53.67 s .. 55.51 s`; `4/4` unique Race Director events fired (`4` total).
  5. **Determinism:** Seed `777` run A vs. run B produced identical JSON (`67,984` bytes) and SHA-256 prefix `1353881d60d6`; seed `778` diverged (`2e4035b95913`).
  6. **Results `decidingMoves` vs. `positionTimeline`:** Timeline `[4 -> 3 -> 3 -> 3]`, `3` deciding moves, `0` contradictions.
  7. **Chaos/fuzz round 2:** `20,000` steps across all 3 circuits (`7` resets, random throttle/brake/steer/boost and `dt = 0` hiccups): `0` NaN, `0` Infinity, `0` crashes/OOBs.

### Dossier Packaging (`MAKEFUN_OUTPUT_DIR=out node main.ts`)
- **Before fixes:** exit code `0`, `out/dossier.json` = `674,141` bytes (`out/` deleted).
- **After fixes:** exit code `0`, `out/dossier.json` = `707,045` bytes (`out/` deleted; verified `Test-Path out === False`).

### Gate Caps & Metrics (Before vs. After)

| Check | Cap / Requirement | Before | After | Status |
| --- | --- | ---: | ---: | --- |
| `game/` files + dirs | `<= 993` | `13` (`12` files, `1` dir) | `13` (`12` files, `1` dir) | PASS |
| `game/` total bytes | `<= 50,331,648` | `106,536` | `123,207` | PASS |
| `game/index.html` bytes | `<= 65,536` | `805` | `805` | PASS |
| `screenshots/1-cover.jpg` | `<= 262,144` B, `1280x720` | `91,626` B (`1280x720`) | `89,208` B (`1280x720`) | PASS |
| `screenshots/2-event.jpg` | `<= 262,144` B, `1280x720` | `93,411` B (`1280x720`) | `102,965` B (`1280x720`) | PASS |
| `screenshots/3-depth.jpg` | `<= 262,144` B, `1280x720` | `128,770` B (`1280x720`) | `131,734` B (`1280x720`) | PASS |
| `screenshots/4-results.jpg` | `<= 262,144` B, `1280x720` | `108,348` B (`1280x720`) | `110,137` B (`1280x720`) | PASS |
| Cover hero car length | `>= ~110 px` | `122.4 px` | `123.0 px` (`zoom 1.808`) | PASS |
| Scale sign recomputation | Must equal live data | `3, 8, 18, 4` | `3, 8, 18, 4` | PASS |

Recomputed scale sign directly from `game/src/`:
- `TRACKS.length` (`tracks.js`): **3** (`Aurora Coast`, `Harbor Hairpins`, `Summit Switchbacks`)
- `CARS.length` (`cars.js`): **8** (`Kestrel GT`, `Nightjar`, `Solstice F4`, `Haze RS`, `Boreal V8`, `Fjord S1`, `Cinder X`, `Valkyrie Zero`)
- `TRACKS.reduce((s, t) => s + t.corners.length, 0)` (`tracks.js`): **18** (`6 + 6 + 6`)
- `RACE_EVENTS.length` (`config.js`): **4** (`tide_gate`, `squall`, `safety_drone`, `tailwind`)
- Rendered in `3-depth.jpg`: `3 CIRCUITS · 8 MACHINES · 18 NAMED CORNERS · 4 LIVE EVENTS` — **exact match**.

---

## 2. Screenshot-by-Screenshot Findings (Inspected by Eye)

### Shot 1 — `screenshots/1-cover.jpg`
- **Defects found (before):**
  - Violated *"no overlapping/clipped text"* and *"side-by-side with named rivals Marlowe and Iko"*: `IKO`'s car and `IKO` badge sat right against the top-left HUD box and top banner edge; `MARLOWE` was jammed nose-to-tail into `YOU`'s rear bumper rather than side-by-side; tyre smoke rendered on top of the `MARLOWE · RIVAL` badge text; commentary claimed `"644 m to the finish line"` on Lap 2 of 3 (which is Lap 2 distance, not full race finish distance).
- **Verified result (after):**
  - Clean 3-wide cornering battle at Breakwater Hairpin: `IKO` (amber open-wheeler) on the apex, `YOU` (cyan GT, `123.0 px` long) center, `MARLOWE · RIVAL` (crimson wedge) alongside, and `TANAKA` (emerald interceptor) just ahead trailing tyre smoke and dark skid marks. All 4 silhouettes are distinct, every car and badge is 100% inside the frame and clear of HUD boxes, and headline (`MARLOWE DIVES INSIDE!`) + commentary (`3-wide at Breakwater Hairpin: YOU (P4) battling Marlowe (P2, 19 m away) and Iko (P3) — 664 m to Lap 3.`) match the standings tower and simulated state exactly.

### Shot 2 — `screenshots/2-event.jpg`
- **Defects found (before):**
  - Violated *"Tide Gate showcase at peak — glowing boost pads, 4+ cars, event banner + commentary"* and *"no overlapping/clipped text"*: 6 cars were stacked in a single overlapping vertical column; `MERCER`'s label was obscured by giant cyan boost-particle circles and adjacent cars; a leading car was cut off behind the top banner; the single boost pad rendered as an oversized floating chevron sign (`68x44` world units with a `54`-radius circular halo); and the commentary (`"Grip is back — the squall cleared with 2 laps to run."`) contradicted the Tide Gate headline.
- **Verified result (after):**
  - 5 distinct cars (`MARLOWE · RIVAL`, `IKO`, `YOU`, `LUND`, `QUINN`) sweep down Tide Straight in a readable 2-1-2 racing diamond spanning the full asphalt width over multiple recessed, flush-mounted glowing cyan road boost pads (`54x22` world units with glowing side rails and 3 surface chevrons) with clean exhaust plumes and radial speed streaks. Zero overlapping cars, zero clipped/overlapping labels, zero slivers under the top banner, and state-accurate commentary (`7 road pads lit on Tide Straight — 5 cars surging at 244 km/h on Lap 2/3.`).

### Shot 3 — `screenshots/3-depth.jpg`
- **Findings:**
  - Clean Grand Prix Hub with all 3 distinct circuit silhouettes, all 8 distinct machines with `SPD`/`ACC`/`GRP` bars, and exact live-computed scale sign (`3 CIRCUITS · 8 MACHINES · 18 NAMED CORNERS · 4 LIVE EVENTS`).
  - Minor polish applied: bumped small `11px` stat labels and `12px` driver names slightly (`12px`/`13px` bold) for stronger legibility at `768px` width, and wired `Digit1`/`Digit2`/`Digit3` in `input.js` + `main.js` so the rendered `SELECT CIRCUIT (1-3)` hint actually works from the keyboard.

### Shot 4 — `screenshots/4-results.jpg`
- **Defects found (before):**
  - Violated *"per-race deciding-move labels"* consistency and *"no placeholder or wrong numbers"*: `"Lap 1 · Fjord Sweep — overtook MARLOWE for P1"` directly contradicted the Position-Transition Graph (`MARLOWE` flat P1 across `START -> LAP 1 -> LAP 2 -> FINISH`, `YOU` moving `P4 -> P2 -> P2 -> P2`).
- **Verified result (after):**
  - Podium (`P1 MARLOWE 0:52.33`, `P2 TANAKA 0:54.27`, `P3 YOU 0:54.47`), P4–P8 classification (`0:54.84`..`0:55.88`), top-5 Position-Transition Graph (`YOU: P4 -> P3 -> P3 -> P3`), Best Lap (`0:17.52`), Total Time (`0:54.47`), Top Speed (`280 km/h`), Grade (`B`), and 3 timeline-reconciled Deciding Moves (`Lap 1 · Breakwater Hairpin — climbed P4→P3, passing MERCER`, `Lap 2 · Tide Gate — hit the lit boost pads, holding P3`, `Lap 3 · Aurora Final — clocked best lap 17.52 s to finish P3`) with zero contradictions.

---

## 3. Summary of Code Fixes Applied

1. **`game/src/world.js`**:
   - Hardened `clamp()` and `step()`/`stepCarPhysics()` against `NaN`/`Infinity` inputs and `dt` values.
   - Replaced the `0.65 * totalLength` wrap heuristic with `hasStartedLap` + checkpoint-sector-bounded `effS` so neither reverse driving nor skip-checkpoint teleports can inflate `totalProgress`.
   - Upgraded `resolveCarCollisions()` from a single width circle (`39.4` units) to a two-circle front/rear bumper capsule (`±18.4`, diameter `38.1`) preventing nose-to-tail car overlap.
   - Added `raceHighlights` tracking and rebuilt `finalizeRace()` to generate per-lap `decidingMoves` strictly consistent with `positionTimeline`.
   - Switched boost exhaust particles to smaller, faster-fading directional streaks (`streak: true`).
2. **`game/src/tracks.js` & `game/src/ai.js`**:
   - Spaced 6–7 sleek road boost pads across 3 lanes along each circuit's boost straight (`radius: 26`).
   - Updated `computeAIInput()` so AI cars target pads near their own lane and run traffic avoidance *after* pad selection, preventing single-file pileups during Tide Gate.
3. **`game/src/render.js`**:
   - Redesigned boost pads as recessed flush asphalt strips (`54x22`) with side glow rails, 3 flat chevrons, and subtle longitudinal sheen.
   - Reordered particle rendering before cars and added directional streak drawing so smoke/boost never covers car bodies or labels.
   - Replaced world-space badge drawing with screen-space de-overlapping driver callout placement (`14px` bold) that avoids HUD panels, car bodies, viewport edges, and other badges.
   - Slightly increased small Hub card labels and added `maxWidth` guards on results deciding-move rows.
4. **`game/src/shots.js`**:
   - Re-staged `cover` and `event` through the real simulation so all hero cars (`YOU`, `MARLOWE`, `IKO`, plus pack) stay cleanly inside the safe viewport in readable racing formations with truthful state-derived commentary.
5. **`game/src/input.js` & `game/src/main.js`**:
   - Added `Digit1`/`Digit2`/`Digit3` circuit selection on the Hub to match the `SELECT CIRCUIT (1-3)` UI prompt.

---

## 4. Remaining Known Weaknesses (Stated Honestly)

- **Results shot podium position:** After fixing collision capsules and AI lane-spreading, deterministic seed `1` autopilot finishes `P3` (Grade `B`) in `4-results.jpg` rather than `P2` (Grade `A`). It is still a genuine podium finish with a clear climb (`P4 -> P3`) and consistent graph/moves, though slightly less triumphant than a `P1`/`P2` finish.
- **Tide Gate pad density on camera:** Because `1280x720` race zoom (`1.74–1.88`) keeps cars large (`~123 px` long), `2` road boost pads are clearly visible simultaneously inside the main road view of `2-event.jpg` (with `7` total along Tide Straight). This reads cleanly and matches the road-surface requirement, though a wider zoom would show 3–4 pads at once at the cost of shrinking the cars.
- **Unfinished AI time estimation:** When the player crosses the finish line, `finalizeRace()` estimates remaining finish times for trailing AI cars using `rem / Math.max(320, c.params.maxSpeed * 0.85)`. Because `maxSpeed` varies across cars, two tightly bunched unfinished AI cars could theoretically swap estimated order if a faster-top-speed car is slightly behind a slower one on the final straight. (All 3 full-race tests produced valid, strictly ordered finish times.)
- **No mid-lap graph granularity:** The Position-Transition Graph samples `START`, `LAP 1`, `LAP 2`, and `FINISH` (4 points). Mid-lap lead changes that revert before a lap crossing are intentionally not claimed as final lap-end overtakes in `decidingMoves` so the text never contradicts the plotted lines.
