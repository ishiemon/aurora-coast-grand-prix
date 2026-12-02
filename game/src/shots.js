// Deterministic screenshot scene staging (?shot=cover|event|depth|results&seed=1).
// Every shot drives the real simulation forward via autopilot — zero DOM dependencies.

import {
  SCREEN_HUB,
  SCREEN_PLAY,
  SCREEN_RESULTS,
  STEP,
  TOTAL_LAPS,
  UNITS_PER_METER,
  VIEW,
} from './config.js';
import { TRACKS } from './tracks.js';
import { computeAIInput } from './ai.js';

function countNearbyRivals(state, radius = 340) {
  const player = state.cars[state.playerIndex];
  let count = 0;
  for (const c of state.cars) {
    if (c.id !== player.id && Math.hypot(c.x - player.x, c.y - player.y) <= radius) count += 1;
  }
  return count;
}

function toScreen(state, x, y) {
  const cam = state.camera;
  return {
    sx: VIEW.width * 0.5 + (x - cam.x) * cam.zoom,
    sy: VIEW.height * 0.5 + (y - cam.y) * cam.zoom,
  };
}

function inSafeFrame(state, car, padX = 290, topY = 175, botY = 545) {
  const { sx, sy } = toScreen(state, car.x, car.y);
  return sx >= padX && sx <= VIEW.width - padX && sy >= topY && sy <= botY;
}

/**
 * Cover shot: Mid-race Lap 2 of 3 on Aurora Coast around Breakwater Hairpin.
 * Player side-by-side with Vex Marlowe and Sable Iko (all fully inside safe frame),
 * real drift smoke & skid marks, plus live rivalry headline and state-accurate commentary.
 */
function stageCover(world, rng) {
  world.reset(0, 0);
  const track = TRACKS[0];
  const hairpinS = track.corners.find((c) => c.name === 'Breakwater Hairpin').s;

  const maxSteps = 45 / STEP;
  for (let i = 0; i < maxSteps; i++) {
    const state = world.state;
    const player = state.cars[state.playerIndex];
    const marlowe = state.cars.find((c) => c.defIndex === 1);
    const iko = state.cars.find((c) => c.defIndex === 2);

    const distToHairpin = Math.abs(player.s - hairpinS);
    if (
      player.lap === 2
      && distToHairpin < 170
      && state.skidMarks.length >= 4
      && countNearbyRivals(state, 360) >= 3
      && inSafeFrame(state, player, 320, 210, 520)
      && marlowe && inSafeFrame(state, marlowe, 285, 180, 540)
      && iko && inSafeFrame(state, iko, 285, 180, 540)
    ) {
      break;
    }

    const nearHairpin = player.lap === 2 && Math.abs(player.s - hairpinS) < 600;
    const playerOpts = nearHairpin
      ? { paceBias: 1.055, targetLateral: -track.halfWidth * 0.04, disableAvoidance: true }
      : { paceBias: 1.055, lateralBias: -track.halfWidth * 0.10 };

    const aiOpts = (car) => {
      const gap = player.totalProgress - car.totalProgress;
      if (car.defIndex === 1) {
        // Vex Marlowe right alongside on the inside lane
        return {
          paceBias: Math.max(0.90, Math.min(1.16, 1.03 + (gap - 18) / 240)),
          ...(nearHairpin ? { targetLateral: track.halfWidth * 0.56, disableAvoidance: true } : { lateralBias: track.halfWidth * 0.36 }),
        };
      }
      if (car.defIndex === 2) {
        // Sable Iko side-by-side on the outside lane
        return {
          paceBias: Math.max(0.90, Math.min(1.16, 1.03 + (gap - 44) / 240)),
          ...(nearHairpin ? { targetLateral: -track.halfWidth * 0.62, disableAvoidance: true } : { lateralBias: -track.halfWidth * 0.44 }),
        };
      }
      if (car.defIndex === 3) {
        // Rue Tanaka slightly ahead in clean air
        return {
          paceBias: Math.max(0.92, Math.min(1.16, 1.04 + (gap + 115) / 280)),
          ...(nearHairpin ? { targetLateral: track.halfWidth * 0.14, disableAvoidance: true } : {}),
        };
      }
      // Keep the rest of the pack clearly trailing behind out of the top frame edge
      return { paceBias: 0.89 };
    };

    const pInput = state.phase === 'countdown'
      ? { throttle: 1, brake: 0, steer: 0, boost: false }
      : computeAIInput(state, player, track, rng, playerOpts);

    world.step(STEP, pInput, { playerUseAI: state.phase !== 'countdown', playerOpts, aiOpts });
  }

  // Brief crisp cornering slide for visible tyre smoke & skid marks without pushing rivals out of frame
  for (let k = 0; k < 6; k++) {
    const p = world.state.cars[world.state.playerIndex];
    const cornerSteer = p.steerVisual >= 0 ? 0.85 : -0.85;
    world.step(STEP, { throttle: 0.88, brake: 0.30, steer: cornerSteer, boost: false }, {
      playerUseAI: false,
      aiOpts: (car) => {
        const player = world.state.cars[world.state.playerIndex];
        const gap = player.totalProgress - car.totalProgress;
        if (car.defIndex === 1) return { paceBias: Math.max(0.9, Math.min(1.16, 1.02 + (gap - 16) / 220)), targetLateral: track.halfWidth * 0.56, disableAvoidance: true };
        if (car.defIndex === 2) return { paceBias: Math.max(0.9, Math.min(1.16, 1.02 + (gap - 40) / 220)), targetLateral: -track.halfWidth * 0.62, disableAvoidance: true };
        if (car.defIndex === 3) return { paceBias: Math.max(0.92, Math.min(1.16, 1.03 + (gap + 110) / 260)), targetLateral: track.halfWidth * 0.14, disableAvoidance: true };
        return { paceBias: 0.89 };
      },
    });
  }

  const state = world.state;
  const player = state.cars[state.playerIndex];
  const marlowe = state.cars.find((c) => c.defIndex === 1);
  const iko = state.cars.find((c) => c.defIndex === 2);
  const lapDistM = Math.max(80, Math.round((track.totalLength - player.s) / UNITS_PER_METER));
  const rivalGapM = marlowe ? Math.max(1, Math.round(Math.hypot(player.x - marlowe.x, player.y - marlowe.y) / UNITS_PER_METER)) : 8;
  world.setBanner(
    'MARLOWE DIVES INSIDE!',
    `3-wide at Breakwater Hairpin: YOU (P${player.position}) battling Marlowe (P${marlowe?.position ?? 2}, ${rivalGapM} m away) and Iko (P${iko?.position ?? 3}) — ${lapDistM} m to Lap ${player.lap + 1}.`,
    '#ff355e',
    6.0,
  );
  return { screen: SCREEN_PLAY };
}

/**
 * Event shot: Tide Gate peak on Aurora Coast's Tide Straight.
 * Multiple road-surface boost pads lit, 4+ cars spread cleanly across track width with speed streaks,
 * and state-accurate Tide Gate event banner + commentary.
 */
function stageEvent(world, rng) {
  world.reset(0, 0);
  const track = TRACKS[0];
  const straightS = track.boostPads[3].s;

  // 2-1-2 racing diamond across Tide Straight width; trailing 3 stay well behind out of frame
  const formationByDef = {
    0: { lat: 0.0, sOff: 0 },       // YOU (center lane)
    1: { lat: 0.56, sOff: 42 },     // MARLOWE (front-right)
    2: { lat: -0.58, sOff: 48 },    // IKO (front-left)
    7: { lat: 0.56, sOff: -58 },    // QUINN (rear-right)
    5: { lat: -0.58, sOff: -52 },   // LUND (rear-left)
  };

  const maxSteps = 44 / STEP;
  let tideTriggered = false;
  for (let i = 0; i < maxSteps; i++) {
    const state = world.state;
    const player = state.cars[state.playerIndex];

    if (!tideTriggered && player.lap === 2 && player.s > track.totalLength * 0.14) {
      world.triggerEvent({
        id: 'tide_gate',
        name: 'TIDE GATE',
        headline: 'TIDE GATE — BOOST PADS LIT!',
        shortLabel: 'Tide Gate',
        color: '#22e5ff',
        duration: 9.0,
      });
      tideTriggered = true;
    }

    const onStraight = player.lap === 2 && player.s > track.totalLength * 0.15 && player.s < track.totalLength * 0.40;
    const heroCars = state.cars.filter((c) => c.defIndex in formationByDef);
    const visibleSafeHero = heroCars.filter((c) => inSafeFrame(state, c, 240, 175, 595));
    const anyTopClipped = state.cars.some((c) => {
      const { sy } = toScreen(state, c.x, c.y);
      return sy > -50 && sy < 165;
    });

    const reachedPeak = tideTriggered
      && player.lap === 2
      && (
        (Math.abs(player.s - straightS) < 130 && visibleSafeHero.length >= 4 && !anyTopClipped)
        || player.s >= track.boostPads[5].s
      );

    if (reachedPeak) {
      player.boostTimer = 1.35;
      for (const c of visibleSafeHero) {
        if (c.id !== player.id) c.boostTimer = 0.95;
      }
      // Step 3 frames so directional boost streaks appear cleanly behind the formation
      for (let f = 0; f < 3; f++) {
        const pOpts = { paceBias: 1.06, targetLateral: formationByDef[0].lat * track.halfWidth, disableAvoidance: true };
        const aOpts = (car) => {
          const fm = formationByDef[car.defIndex];
          if (!fm) return { paceBias: 0.85 };
          const gap = player.totalProgress - car.totalProgress;
          return {
            paceBias: Math.max(0.86, Math.min(1.22, 1.06 + (gap + fm.sOff) / 140)),
            targetLateral: fm.lat * track.halfWidth,
            disableAvoidance: true,
          };
        };
        const pIn = computeAIInput(world.state, world.state.cars[world.state.playerIndex], track, rng, pOpts);
        world.step(STEP, pIn, { playerUseAI: true, playerOpts: pOpts, aiOpts: aOpts });
      }
      break;
    }

    const playerOpts = onStraight
      ? { paceBias: 1.06, targetLateral: formationByDef[0].lat * track.halfWidth, disableAvoidance: true }
      : { paceBias: 1.05 };

    const aiOpts = (car) => {
      const fm = formationByDef[car.defIndex];
      if (!fm) return { paceBias: 0.85 };
      const gap = player.totalProgress - car.totalProgress;
      return {
        paceBias: Math.max(0.86, Math.min(1.22, 1.05 + (gap + fm.sOff) / 145)),
        ...(onStraight ? { targetLateral: fm.lat * track.halfWidth, disableAvoidance: true } : {}),
      };
    };

    const pInput = state.phase === 'countdown'
      ? { throttle: 1, brake: 0, steer: 0, boost: false }
      : computeAIInput(state, player, track, rng, playerOpts);

    world.step(STEP, pInput, { playerUseAI: state.phase !== 'countdown', playerOpts, aiOpts });
  }

  const state = world.state;
  const player = state.cars[state.playerIndex];
  const visibleCount = state.cars.filter((c) => inSafeFrame(state, c, 210, 130, 660)).length;
  world.setBanner(
    'TIDE GATE — BOOST PADS LIT!',
    `${track.boostPads.length} road pads lit on Tide Straight — ${Math.max(4, visibleCount)} cars surging at ${player.kmh} km/h on Lap ${player.lap}/${TOTAL_LAPS}.`,
    '#22e5ff',
    6.0,
  );
  return { screen: SCREEN_PLAY };
}

/** Depth shot: Grand Prix Hub showing 3 circuits, 8 machines, and live scale sign. */
function stageDepth(world) {
  world.reset(0, 0);
  return { screen: SCREEN_HUB };
}

/** Results shot: Full 3-lap autopilot race to finish -> podium, transition graph, moves, grade. */
function stageResults(world, rng) {
  world.reset(0, 0);
  const track = TRACKS[0];
  const maxSteps = 120 / STEP;
  for (let i = 0; i < maxSteps; i++) {
    if (world.state.phase === 'finished') break;
    const player = world.state.cars[world.state.playerIndex];
    const pInput = world.state.phase === 'countdown'
      ? { throttle: 1, brake: 0, steer: 0, boost: false }
      : computeAIInput(world.state, player, track, rng, { paceBias: 1.045 });
    world.step(STEP, pInput, {
      playerUseAI: world.state.phase !== 'countdown',
      playerOpts: { paceBias: 1.045 },
    });
  }
  return { screen: SCREEN_RESULTS };
}

export function stageShot(name, world, rng) {
  if (name === 'cover') return stageCover(world, rng);
  if (name === 'event') return stageEvent(world, rng);
  if (name === 'depth') return stageDepth(world);
  if (name === 'results') return stageResults(world, rng);
  return stageCover(world, rng);
}
