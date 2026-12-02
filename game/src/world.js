// Pure race simulation: car physics, cornering grip falloff, off-track penalties, checkpoints,
// laps, positions, Race Director events, rivalry commentary, and deterministic camera/particles.
// Zero DOM or canvas dependencies — fully importable by Node for verification tests.

import {
  CAR_SIZE,
  COUNTDOWN_SECONDS,
  NUM_CHECKPOINTS,
  RACE_EVENTS,
  SPEED_KMH_SCALE,
  TOTAL_LAPS,
  UNITS_PER_METER,
} from './config.js';
import { CARS, getCarPhysicsParams } from './cars.js';
import { getCornerNear, projectOntoTrack, sampleTrackAtS, TRACKS } from './tracks.js';
import { computeAIInput } from './ai.js';

const MAX_SKIDS = 420;
const MAX_PARTICLES = 240;

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

function finiteOr(v, fallback) {
  return Number.isFinite(v) ? v : fallback;
}

function computeGrade(position, bestLap, parLap) {
  if (position === 1 && bestLap <= parLap * 1.06) return 'S';
  if (position <= 2) return 'A';
  if (position <= 4) return 'B';
  return 'C';
}

export function createWorld(rng) {
  const state = {
    trackIndex: 0,
    playerCarDefIndex: 0,
    playerIndex: 0,
    phase: 'countdown', // 'countdown' | 'racing' | 'finished'
    countdownTimer: COUNTDOWN_SECONDS,
    countdownRev: 0,
    raceTime: 0,
    lapStartTime: 0,
    cars: [],
    activeEvent: null,
    eventTimer: 0,
    nextEventTimer: 6.5,
    eventCycleIndex: 0,
    eventHistory: [],
    bannerHeadline: '',
    bannerCommentary: '',
    bannerColor: '#22e5ff',
    bannerTimer: 0,
    positionTimeline: [], // 4 snapshots: Start, Leader L1, Leader L2, Finish
    decidingMoves: [],
    raceHighlights: [],
    skidMarks: [],
    particles: [],
    camera: { x: 0, y: 0, zoom: 1.84, lookX: 0, lookY: 0 },
    audioHints: { scrape: false, boostPad: false, lap: false, finish: false, countdownTick: 0, go: false },
    grade: 'B',
  };

  function buildGridOrder(playerCarDefIndex) {
    // Place selected player machine in P4 on the starting grid for exciting overtakes
    const others = [];
    for (let i = 0; i < CARS.length; i++) {
      if (i !== playerCarDefIndex) others.push(i);
    }
    const order = [others[0], others[1], others[2], playerCarDefIndex, others[3], others[4], others[5], others[6]];
    return order;
  }

  function reset(trackIndex = 0, playerCarDefIndex = 0) {
    state.trackIndex = ((trackIndex % TRACKS.length) + TRACKS.length) % TRACKS.length;
    state.playerCarDefIndex = ((playerCarDefIndex % CARS.length) + CARS.length) % CARS.length;
    const track = TRACKS[state.trackIndex];
    const order = buildGridOrder(state.playerCarDefIndex);

    state.phase = 'countdown';
    state.countdownTimer = COUNTDOWN_SECONDS;
    state.countdownRev = 0;
    state.raceTime = 0;
    state.lapStartTime = 0;
    state.activeEvent = null;
    state.eventTimer = 0;
    state.nextEventTimer = 6.0;
    state.eventCycleIndex = 0;
    state.eventHistory = [];
    state.bannerHeadline = '';
    state.bannerCommentary = '';
    state.bannerColor = '#22e5ff';
    state.bannerTimer = 0;
    state.positionTimeline = [];
    state.decidingMoves = [];
    state.raceHighlights = [];
    state.skidMarks = [];
    state.particles = [];
    state.grade = 'B';
    state.audioHints = { scrape: false, boostPad: false, lap: false, finish: false, countdownTick: 3, go: false };

    state.cars = order.map((defIdx, gridIdx) => {
      const def = CARS[defIdx];
      const isPlayer = defIdx === state.playerCarDefIndex;
      if (isPlayer) state.playerIndex = gridIdx;
      const row = Math.floor(gridIdx / 2);
      const col = gridIdx % 2;
      const startS = track.totalLength - 95 - row * 95 - col * 36;
      const lateral = (col === 0 ? -0.34 : 0.34) * track.halfWidth;
      const pt = sampleTrackAtS(track, startS);
      return {
        id: gridIdx,
        defIndex: defIdx,
        name: def.name,
        driver: isPlayer ? 'YOU' : def.driver,
        shortName: isPlayer ? 'YOU' : def.shortName,
        fullDriver: def.driver,
        number: def.number,
        primary: def.primary,
        secondary: def.secondary,
        accent: def.accent,
        silhouette: def.silhouette,
        isPlayer,
        isRival: def.isRival,
        params: getCarPhysicsParams(def),
        x: pt.x + pt.nx * lateral,
        y: pt.y + pt.ny * lateral,
        vx: 0,
        vy: 0,
        angle: Math.atan2(pt.ty, pt.tx),
        steerVisual: 0,
        speed: 0,
        kmh: 0,
        topKmh: 0,
        s: startS,
        trackIndexHint: pt.index,
        lateral,
        lap: 1,
        passedCheckpoints: 0,
        nextCheckpoint: 1,
        hasStartedLap: false,
        lastEffS: startS - track.totalLength,
        totalProgress: startS - track.totalLength,
        position: gridIdx + 1,
        prevPosition: gridIdx + 1,
        lapStartTime: 0,
        lapTimes: [],
        bestLap: Infinity,
        finished: false,
        finishTime: 0,
        boostMeter: 35,
        boostTimer: 0,
        padCooldown: 0,
        driftAmount: 0,
        braking: false,
        offTrack: false,
        aiLaneOffset: (col === 0 ? -0.55 : 0.55) + (row - 1.5) * 0.12,
      };
    });

    // Record Start timeline snapshot
    state.positionTimeline.push(snapshotPositions());

    const player = state.cars[state.playerIndex];
    state.camera = {
      x: player.x,
      y: player.y,
      zoom: 1.84,
      lookX: player.x,
      lookY: player.y,
    };
  }

  function snapshotPositions() {
    const map = {};
    for (const c of state.cars) map[c.id] = c.position;
    return map;
  }

  function pushSkid(x1, y1, x2, y2, alpha) {
    state.skidMarks.push({ x1, y1, x2, y2, alpha });
    if (state.skidMarks.length > MAX_SKIDS) state.skidMarks.shift();
  }

  function pushParticle(x, y, vx, vy, size, color, life, streak = false) {
    state.particles.push({ x, y, vx, vy, size, color, life, maxLife: life, streak });
    if (state.particles.length > MAX_PARTICLES) state.particles.shift();
  }

  function setBanner(headline, commentary, color, duration = 4.5) {
    state.bannerHeadline = headline;
    state.bannerCommentary = commentary;
    state.bannerColor = color;
    state.bannerTimer = duration;
  }

  function addDecidingMove(lap, title, detail) {
    const entry = { lap, title, detail, text: `Lap ${lap} · ${title} — ${detail}` };
    // Keep at most 1 move per lap (preferring rivalry/event highlights) so results span all laps
    const existingIdx = state.decidingMoves.findIndex((m) => m.lap === lap);
    if (existingIdx !== -1) {
      state.decidingMoves[existingIdx] = entry;
    } else {
      state.decidingMoves.push(entry);
    }
    if (state.decidingMoves.length > 4) state.decidingMoves.shift();
  }

  function triggerEvent(eventDef) {
    state.activeEvent = eventDef;
    state.eventTimer = eventDef.duration;
    state.eventHistory.push({ id: eventDef.id, time: state.raceTime });
    const player = state.cars[state.playerIndex];
    const lapsLeft = Math.max(1, TOTAL_LAPS - player.lap + 1);
    let commentary = eventDef.summary;
    if (eventDef.id === 'tide_gate') {
      commentary = `Boost pads lit on the straight — ${lapsLeft} ${lapsLeft === 1 ? 'lap' : 'laps'} to run.`;
    } else if (eventDef.id === 'squall') {
      commentary = `Crosswind rain cuts corner grip — brake early into the hairpins.`;
    } else if (eventDef.id === 'safety_drone') {
      commentary = `Drone paces the leader — the top 8 bunch back together.`;
    } else if (eventDef.id === 'tailwind') {
      commentary = `Heavy tailwind opens slipstream overtakes down the straights.`;
    }
    setBanner(eventDef.headline, commentary, eventDef.color, 4.8);
  }

  function stepCarPhysics(car, input, dt, track, leaderProgress) {
    const throttle = clamp(finiteOr(input.throttle ?? 0, 0), 0, 1);
    const brake = clamp(finiteOr(input.brake ?? 0, 0), 0, 1);
    const steer = clamp(finiteOr(input.steer ?? 0, 0), -1, 1);
    const wantBoost = Boolean(input.boost);

    car.steerVisual = steer;
    car.braking = brake > 0.15;
    if (car.padCooldown > 0) car.padCooldown = Math.max(0, car.padCooldown - dt);

    // Boost activation
    if (wantBoost && car.boostMeter >= 100 && car.boostTimer <= 0) {
      car.boostMeter = 0;
      car.boostTimer = 1.85;
    }
    if (car.boostTimer > 0) car.boostTimer = Math.max(0, car.boostTimer - dt);

    const cos = Math.cos(car.angle);
    const sin = Math.sin(car.angle);
    let fwd = car.vx * cos + car.vy * sin;
    let lat = -car.vx * sin + car.vy * cos;

    const prevX = car.x;
    const prevY = car.y;

    // Surface & event modifiers
    const projBefore = projectOntoTrack(track, car.x, car.y, car.trackIndexHint);
    const absLat = Math.abs(projBefore.lateral);
    car.offTrack = absLat > track.halfWidth - 3;

    let maxSpd = car.params.maxSpeed;
    let accel = car.params.accel;
    let latGrip = car.params.grip;

    if (car.boostTimer > 0) {
      maxSpd *= 1.24;
      accel *= 1.38;
    }
    if (state.activeEvent) {
      if (state.activeEvent.id === 'squall') {
        latGrip *= 0.78;
      } else if (state.activeEvent.id === 'safety_drone' && car.position === 1) {
        maxSpd *= 0.85;
      } else if (state.activeEvent.id === 'tailwind') {
        // Slipstream tow when trailing another car closely
        for (const other of state.cars) {
          if (other.id !== car.id && other.totalProgress > car.totalProgress && other.totalProgress - car.totalProgress < 220) {
            maxSpd *= 1.09;
            break;
          }
        }
      }
    }

    // Safety drone mild catch-up for pack
    if (state.activeEvent && state.activeEvent.id === 'safety_drone' && leaderProgress - car.totalProgress > 220) {
      maxSpd *= 1.08;
    }

    // Off-track gravel/grass slowdown
    if (car.offTrack) {
      maxSpd *= 0.58;
      accel *= 0.68;
      latGrip *= 0.72;
    }

    // Cornering grip falloff: entering a corner too fast while steering hard induces slide/understeer!
    const speedRatio = Math.abs(fwd) / Math.max(1, car.params.maxSpeed);
    const hardTurn = Math.abs(steer) > 0.25;
    if (speedRatio > 0.68 && hardTurn) {
      const excess = (speedRatio - 0.68) / 0.32;
      latGrip *= clamp(1.0 - excess * 0.44, 0.50, 1.0);
    }

    // Longitudinal forces
    if (throttle > 0) {
      fwd += throttle * accel * dt;
    }
    if (brake > 0) {
      if (fwd > 22) {
        fwd -= brake * car.params.brakeForce * dt;
      } else {
        // Reverse gear (capped)
        fwd -= brake * accel * 0.52 * dt;
      }
    }
    // Natural rolling resistance + aerodynamic drag
    const drag = car.offTrack ? 2.1 : 0.48;
    fwd -= fwd * drag * dt;
    fwd = clamp(fwd, -155, maxSpd);

    // Steering response: rewards slower controlled entry (peeks around 45-78% speed)
    const steerEffectiveness = clamp(Math.abs(fwd) / 140, 0, 1) * (speedRatio > 0.88 ? 0.86 : 1.0);
    const revSign = fwd >= -5 ? 1 : -1;
    car.angle = finiteOr(car.angle + steer * car.params.turnRate * steerEffectiveness * revSign * dt, 0);

    // Lateral tyre grip damping
    lat = finiteOr(lat - lat * clamp(latGrip * dt, 0, 0.95), 0);

    const newCos = Math.cos(car.angle);
    const newSin = Math.sin(car.angle);
    car.vx = finiteOr(fwd * newCos - lat * newSin, 0);
    car.vy = finiteOr(fwd * newSin + lat * newCos, 0);
    car.x = finiteOr(car.x + car.vx * dt, track.samples[0].x);
    car.y = finiteOr(car.y + car.vy * dt, track.samples[0].y);

    car.speed = Math.hypot(car.vx, car.vy);
    car.kmh = Math.round(car.speed * SPEED_KMH_SCALE);
    if (car.kmh > car.topKmh) car.topKmh = car.kmh;

    // Passive boost charge from drifting cleanly or slipstream
    const slipSpeed = Math.abs(lat);
    car.driftAmount = clamp((slipSpeed - 35) / 140, 0, 1);
    if (car.boostTimer <= 0) {
      car.boostMeter = clamp(car.boostMeter + (4.2 + car.driftAmount * 14) * dt, 0, 100);
    }

    // Skid marks & drift smoke
    if (car.driftAmount > 0.25 || (car.braking && car.speed > 260)) {
      const rearX = car.x - newCos * (CAR_SIZE.length * 0.36);
      const rearY = car.y - newSin * (CAR_SIZE.length * 0.36);
      const prevRearX = prevX - newCos * (CAR_SIZE.length * 0.36);
      const prevRearY = prevY - newSin * (CAR_SIZE.length * 0.36);
      const halfAxle = CAR_SIZE.width * 0.36;
      pushSkid(prevRearX - newSin * halfAxle, prevRearY + newCos * halfAxle, rearX - newSin * halfAxle, rearY + newCos * halfAxle, 0.36);
      pushSkid(prevRearX + newSin * halfAxle, prevRearY - newCos * halfAxle, rearX + newSin * halfAxle, rearY - newCos * halfAxle, 0.36);
      if (rng() < 0.65) {
        pushParticle(
          rearX + (rng() - 0.5) * 14,
          rearY + (rng() - 0.5) * 14,
          (rng() - 0.5) * 35,
          (rng() - 0.5) * 35,
          7 + rng() * 8,
          car.offTrack ? 'rgba(130, 115, 92, 0.55)' : 'rgba(220, 232, 245, 0.45)',
          0.45 + rng() * 0.25,
        );
      }
    }

    // Boost exhaust streaks (sleek sparks behind tail, never obscuring cars or labels)
    if (car.boostTimer > 0 && rng() < 0.72) {
      const exhaustX = car.x - newCos * (CAR_SIZE.length * 0.52) + (rng() - 0.5) * 8;
      const exhaustY = car.y - newSin * (CAR_SIZE.length * 0.52) + (rng() - 0.5) * 8;
      pushParticle(
        exhaustX,
        exhaustY,
        -newCos * 145 + (rng() - 0.5) * 18,
        -newSin * 145 + (rng() - 0.5) * 18,
        2.6 + rng() * 1.8,
        rng() < 0.35 ? '#d8fbff' : '#22e5ff',
        0.16,
        true,
      );
    }

    // Track projection, guardrail barrier clamp, boost pads, checkpoints & laps
    const proj = projectOntoTrack(track, car.x, car.y, car.trackIndexHint);
    const prevS = car.s;
    car.s = proj.s;
    car.trackIndexHint = proj.index;
    car.lateral = proj.lateral;

    const wallLimit = track.halfWidth + 72;
    if (Math.abs(proj.lateral) > wallLimit) {
      const sign = Math.sign(proj.lateral);
      const overshoot = Math.abs(proj.lateral) - wallLimit;
      car.x -= proj.sample.nx * sign * overshoot;
      car.y -= proj.sample.ny * sign * overshoot;
      // Reflect outward normal velocity component gently
      const vn = car.vx * proj.sample.nx + car.vy * proj.sample.ny;
      if (vn * sign > 0) {
        car.vx -= proj.sample.nx * vn * 1.25;
        car.vy -= proj.sample.ny * vn * 1.25;
        car.vx *= 0.82;
        car.vy *= 0.82;
      }
      car.lateral = sign * wallLimit;
      if (car.isPlayer) state.audioHints.scrape = true;
      for (let k = 0; k < 3; k++) {
        pushParticle(car.x, car.y, (rng() - 0.5) * 140, (rng() - 0.5) * 140, 3.5, '#ffb81c', 0.26);
      }
    }

    // Boost pads (strongest during Tide Gate, subtly helpful anytime)
    const padsActive = state.activeEvent && state.activeEvent.id === 'tide_gate';
    if (car.padCooldown <= 0) {
      for (const pad of track.boostPads) {
        if (Math.hypot(car.x - pad.x, car.y - pad.y) < pad.radius + 14) {
          const bonus = padsActive ? 165 : 70;
          car.vx += pad.tx * bonus;
          car.vy += pad.ty * bonus;
          car.boostMeter = clamp(car.boostMeter + (padsActive ? 36 : 16), 0, 100);
          car.padCooldown = 0.55;
          if (car.isPlayer) {
            state.audioHints.boostPad = true;
            if (padsActive) {
              state.raceHighlights.push({
                kind: 'tide_pad',
                lap: car.lap,
                loc: 'Tide Gate',
                kmh: car.kmh,
              });
              addDecidingMove(car.lap, 'Tide Gate', 'hit the lit boost pads for a clean surge');
            }
          }
          break;
        }
      }
    }

    // Sequential checkpoints (1..NUM_CHECKPOINTS-1)
    if (car.nextCheckpoint > 0 && car.nextCheckpoint < NUM_CHECKPOINTS) {
      const cpS = track.checkpoints[car.nextCheckpoint];
      if (car.s >= cpS && car.s < cpS + track.totalLength * 0.28) {
        car.passedCheckpoints = car.nextCheckpoint;
        car.nextCheckpoint += 1;
        if (car.nextCheckpoint >= NUM_CHECKPOINTS) car.nextCheckpoint = 0;
      }
    }

    // Forward start/finish crossing ONLY increments lap when all checkpoints are cleared
    const crossedForward = prevS > track.totalLength * 0.78 && car.s < track.totalLength * 0.22;
    if (!car.hasStartedLap && crossedForward) {
      car.hasStartedLap = true;
    }
    if (crossedForward && car.passedCheckpoints >= NUM_CHECKPOINTS - 1 && !car.finished) {
      const lapDuration = state.raceTime - car.lapStartTime;
      car.lapTimes.push(lapDuration);
      if (lapDuration < car.bestLap) car.bestLap = lapDuration;
      car.lapStartTime = state.raceTime;
      car.lap += 1;
      car.passedCheckpoints = 0;
      car.nextCheckpoint = 1;
      car.hasStartedLap = true;

      if (car.isPlayer) {
        state.audioHints.lap = true;
      }
      if (car.lap > TOTAL_LAPS) {
        car.finished = true;
        car.finishTime = state.raceTime;
        car.lap = TOTAL_LAPS;
        if (car.isPlayer) state.audioHints.finish = true;
      }
    }

    // Checkpoint-gated effective arc progress: prevents reverse-wrap or skip-checkpoint teleports from inflating progress
    const cpStart = car.passedCheckpoints === 0 ? 0 : track.checkpoints[car.passedCheckpoints];
    const cpEnd = (car.passedCheckpoints + 1) < NUM_CHECKPOINTS
      ? track.checkpoints[car.passedCheckpoints + 1]
      : track.totalLength;
    let effS;
    if (!car.hasStartedLap) {
      effS = car.s > track.totalLength * 0.5
        ? car.s - track.totalLength
        : Math.min(0, car.lastEffS);
    } else if (car.passedCheckpoints === 0 && car.s > track.totalLength * 0.75) {
      effS = car.s - track.totalLength;
    } else {
      const minAllowed = Math.max(0, cpStart - track.totalLength * 0.12);
      effS = clamp(car.s, minAllowed, cpEnd);
    }
    car.lastEffS = effS;
    car.totalProgress = (car.finished
      ? TOTAL_LAPS * track.totalLength + (1000 - car.finishTime)
      : (car.lap - 1) * track.totalLength + effS);
  }

  function resolveCarCollisions() {
    // Two-circle capsule collision (front + rear bumpers) prevents nose-to-tail overlap
    const offset = CAR_SIZE.length * 0.27;
    const minDist = CAR_SIZE.width * 1.12;
    for (let i = 0; i < state.cars.length; i++) {
      for (let j = i + 1; j < state.cars.length; j++) {
        const a = state.cars[i];
        const b = state.cars[j];
        const adx = b.x - a.x;
        const ady = b.y - a.y;
        if (adx * adx + ady * ady > (CAR_SIZE.length * 1.35) ** 2) continue;

        const acos = Math.cos(a.angle);
        const asin = Math.sin(a.angle);
        const bcos = Math.cos(b.angle);
        const bsin = Math.sin(b.angle);

        let deepestOverlap = 0;
        let hitNx = 0;
        let hitNy = 0;
        let hitMx = 0;
        let hitMy = 0;

        for (const sa of [-offset, offset]) {
          const ax = a.x + acos * sa;
          const ay = a.y + asin * sa;
          for (const sb of [-offset, offset]) {
            const bx = b.x + bcos * sb;
            const by = b.y + bsin * sb;
            const dx = bx - ax;
            const dy = by - ay;
            const dist = Math.hypot(dx, dy);
            if (dist > 0.001 && dist < minDist) {
              const ov = minDist - dist;
              if (ov > deepestOverlap) {
                deepestOverlap = ov;
                hitNx = dx / dist;
                hitNy = dy / dist;
                hitMx = (ax + bx) * 0.5;
                hitMy = (ay + by) * 0.5;
              }
            }
          }
        }

        if (deepestOverlap > 0) {
          const push = deepestOverlap * 0.52;
          a.x -= hitNx * push;
          a.y -= hitNy * push;
          b.x += hitNx * push;
          b.y += hitNy * push;

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const sepVel = rvx * hitNx + rvy * hitNy;
          if (sepVel < 0) {
            const imp = -sepVel * 0.62;
            a.vx -= hitNx * imp;
            a.vy -= hitNy * imp;
            b.vx += hitNx * imp;
            b.vy += hitNy * imp;
            if (a.isPlayer || b.isPlayer) state.audioHints.scrape = true;
            pushParticle(hitMx, hitMy, (rng() - 0.5) * 110, (rng() - 0.5) * 110, 3.2, '#ffb81c', 0.20, true);
          }
        }
      }
    }
  }

  function updateRankings(track) {
    const sorted = [...state.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (Math.abs(b.totalProgress - a.totalProgress) > 1e-4) return b.totalProgress - a.totalProgress;
      return a.id - b.id;
    });
    for (let i = 0; i < sorted.length; i++) {
      sorted[i].prevPosition = sorted[i].position;
      sorted[i].position = i + 1;
    }

    // Record leader Lap 1 & Lap 2 snapshots for the Results position-transition graph
    const leader = sorted[0];
    if (state.positionTimeline.length === 1 && leader.lap >= 2) {
      state.positionTimeline.push(snapshotPositions());
    }
    if (state.positionTimeline.length === 2 && leader.lap >= 3) {
      state.positionTimeline.push(snapshotPositions());
    }

    // Detect player overtakes & rivalry sparks for live commentary & deciding moves
    const player = state.cars[state.playerIndex];
    if (player.position < player.prevPosition) {
      const passed = sorted[player.position]; // car now immediately behind player
      const corner = getCornerNear(track, player.s);
      const loc = corner ? corner.name : 'the straight';
      if (passed) {
        state.raceHighlights.push({
          kind: 'overtake',
          lap: player.lap,
          loc,
          passedShortName: passed.shortName,
          passedId: passed.id,
          newPos: player.position,
          isRival: passed.isRival,
        });
        addDecidingMove(player.lap, loc, `overtook ${passed.shortName} for P${player.position}`);
        if (passed.isRival && state.bannerTimer <= 0.4) {
          const distM = Math.round((track.totalLength - player.s) / UNITS_PER_METER);
          setBanner(
            `PAST ${passed.shortName}!`,
            `You slipped past ${passed.fullDriver} at ${loc} for P${player.position} — ${distM} m to the line.`,
            player.primary,
            3.6,
          );
        }
      }
    }
  }

  function finalizeRace(track) {
    // Estimate clean finish times for any AI cars still on track
    const player = state.cars[state.playerIndex];
    const totalDist = TOTAL_LAPS * track.totalLength;
    for (const c of state.cars) {
      if (!c.finished) {
        const rem = Math.max(40, totalDist - c.totalProgress);
        c.finishTime = state.raceTime + rem / Math.max(320, c.params.maxSpeed * 0.85);
        c.finished = true;
      }
    }
    const sorted = [...state.cars].sort((a, b) => a.finishTime - b.finishTime);
    for (let i = 0; i < sorted.length; i++) sorted[i].position = i + 1;

    while (state.positionTimeline.length < 3) {
      state.positionTimeline.push(snapshotPositions());
    }
    state.positionTimeline.push(snapshotPositions());

    // Build per-lap deciding moves strictly consistent with the recorded positionTimeline
    const rebuiltMoves = [];
    const tl = state.positionTimeline;
    for (let lap = 1; lap <= TOTAL_LAPS; lap++) {
      const snapBefore = tl[Math.min(lap - 1, tl.length - 1)];
      const snapAfter = tl[Math.min(lap, tl.length - 1)];
      const posBefore = snapBefore[player.id] ?? player.position;
      const posAfter = snapAfter[player.id] ?? player.position;
      const lapOvertakes = state.raceHighlights.filter((h) => h.kind === 'overtake' && h.lap === lap);
      const lapTide = state.raceHighlights.find((h) => h.kind === 'tide_pad' && h.lap === lap);

      if (posAfter < posBefore) {
        // Player gained positions on the graph during this lap — find a matching overtake consistent with posAfter
        const exactMatch = [...lapOvertakes].reverse().find(
          (h) => h.newPos === posAfter && (snapAfter[h.passedId] ?? 9) > posAfter,
        );
        const validMatch = exactMatch ?? [...lapOvertakes].reverse().find(
          (h) => h.newPos >= posAfter && (snapAfter[h.passedId] ?? 9) > posAfter,
        );
        if (validMatch) {
          rebuiltMoves.push({
            lap,
            title: validMatch.loc,
            detail: `climbed P${posBefore}→P${posAfter}, passing ${validMatch.passedShortName}`,
            text: `Lap ${lap} · ${validMatch.loc} — climbed P${posBefore}→P${posAfter}, passing ${validMatch.passedShortName}`,
          });
        } else {
          // Identify a rival we actually moved ahead of on this lap in the timeline
          const passedCar = state.cars.find(
            (c) => c.id !== player.id && (snapBefore[c.id] ?? 9) < posBefore && (snapAfter[c.id] ?? 0) > posAfter,
          ) ?? state.cars.find((c) => c.id !== player.id && (snapAfter[c.id] ?? 9) === posAfter + 1);
          const cornerName = track.corners[Math.min(lap - 1, track.corners.length - 1)].name;
          const suffix = passedCar ? ` past ${passedCar.shortName}` : '';
          rebuiltMoves.push({
            lap,
            title: cornerName,
            detail: `climbed P${posBefore}→P${posAfter}${suffix}`,
            text: `Lap ${lap} · ${cornerName} — climbed P${posBefore}→P${posAfter}${suffix}`,
          });
        }
      } else if (lapTide && lap < TOTAL_LAPS) {
        rebuiltMoves.push({
          lap,
          title: 'Tide Gate',
          detail: `hit the lit boost pads, holding P${posAfter}`,
          text: `Lap ${lap} · Tide Gate — hit the lit boost pads, holding P${posAfter}`,
        });
      } else if (lap === TOTAL_LAPS && Number.isFinite(player.bestLap)) {
        const lastCorner = track.corners[track.corners.length - 1].name;
        rebuiltMoves.push({
          lap,
          title: lastCorner,
          detail: `clocked best lap ${player.bestLap.toFixed(2)} s to finish P${posAfter}`,
          text: `Lap ${lap} · ${lastCorner} — clocked best lap ${player.bestLap.toFixed(2)} s to finish P${posAfter}`,
        });
      } else if (posAfter === posBefore) {
        const cornerName = track.corners[Math.min(lap * 2 - 1, track.corners.length - 1)].name;
        const behindCar = state.cars.find((c) => c.id !== player.id && (snapAfter[c.id] ?? 9) === posAfter + 1);
        const defText = behindCar ? `defended P${posAfter} from ${behindCar.shortName}` : `held P${posAfter} cleanly`;
        rebuiltMoves.push({
          lap,
          title: cornerName,
          detail: defText,
          text: `Lap ${lap} · ${cornerName} — ${defText}`,
        });
      } else {
        const cornerName = track.corners[Math.min(lap * 2 - 1, track.corners.length - 1)].name;
        rebuiltMoves.push({
          lap,
          title: cornerName,
          detail: `battled traffic, slipping P${posBefore}→P${posAfter}`,
          text: `Lap ${lap} · ${cornerName} — battled traffic, slipping P${posBefore}→P${posAfter}`,
        });
      }
    }
    state.decidingMoves = rebuiltMoves;

    const parLap = track.totalLength / 465;
    state.grade = computeGrade(player.position, player.bestLap, parLap);
    state.phase = 'finished';
  }

  function step(rawDt, playerInput = {}, aiOverrides = {}) {
    const dt = clamp(finiteOr(rawDt, 0), 0, 0.05);
    const track = TRACKS[state.trackIndex];
    state.audioHints = { scrape: false, boostPad: false, lap: false, finish: false, countdownTick: 0, go: false };

    // Decay particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) state.particles.splice(i, 1);
    }

    if (state.phase === 'countdown') {
      const prevSec = Math.ceil(state.countdownTimer);
      state.countdownTimer = Math.max(0, state.countdownTimer - dt);
      const nextSec = Math.ceil(state.countdownTimer);
      if (nextSec < prevSec && nextSec > 0) state.audioHints.countdownTick = nextSec;
      const revTarget = (playerInput.throttle ?? 0) > 0.2 ? 0.85 : 0.22;
      state.countdownRev += (revTarget - state.countdownRev) * Math.min(1, dt * 6);
      if (state.countdownTimer <= 0) {
        state.phase = 'racing';
        state.audioHints.go = true;
        const player = state.cars[state.playerIndex];
        // Optimal launch burst when revving cleanly at lights out
        if (state.countdownRev > 0.55) {
          const cos = Math.cos(player.angle);
          const sin = Math.sin(player.angle);
          player.vx += cos * 145;
          player.vy += sin * 145;
        }
      }
      updateCamera(dt, track);
      return;
    }

    if (state.phase === 'finished') {
      updateCamera(dt, track);
      return;
    }

    state.raceTime += dt;
    if (state.bannerTimer > 0) state.bannerTimer = Math.max(0, state.bannerTimer - dt);

    // Race Director event scheduling
    if (state.activeEvent) {
      state.eventTimer -= dt;
      if (state.activeEvent.id === 'squall' && rng() < 0.7) {
        const player = state.cars[state.playerIndex];
        pushParticle(
          player.x + (rng() - 0.5) * 700,
          player.y + (rng() - 0.5) * 440,
          -140,
          240,
          2.2,
          'rgba(140, 195, 255, 0.55)',
          0.35,
        );
      }
      if (state.eventTimer <= 0) {
        state.activeEvent = null;
        state.nextEventTimer = 5.5;
      }
    } else {
      state.nextEventTimer -= dt;
      if (state.nextEventTimer <= 0) {
        // Order: squall -> tide_gate -> safety_drone -> tailwind
        const order = [1, 0, 2, 3];
        const ev = RACE_EVENTS[order[state.eventCycleIndex % order.length]];
        state.eventCycleIndex += 1;
        triggerEvent(ev);
      }
    }

    const leaderProgress = state.cars.reduce((m, c) => Math.max(m, c.totalProgress), -Infinity);

    for (const car of state.cars) {
      let input;
      if (car.isPlayer && !aiOverrides.playerUseAI) {
        input = playerInput;
      } else {
        const opts = car.isPlayer
          ? (aiOverrides.playerOpts ?? {})
          : (aiOverrides.aiOpts ? aiOverrides.aiOpts(car, state) : {});
        input = computeAIInput(state, car, track, rng, opts);
      }
      stepCarPhysics(car, input, dt, track, leaderProgress);
    }

    resolveCarCollisions();
    updateRankings(track);

    const player = state.cars[state.playerIndex];
    if (player.finished) {
      finalizeRace(track);
    }

    updateCamera(dt, track);
  }

  function updateCamera(dt, track) {
    const player = state.cars[state.playerIndex];
    // Lead camera into corners along velocity vector
    const leadX = player.x + player.vx * 0.24;
    const leadY = player.y + player.vy * 0.24;
    const lerp = Math.min(1, dt * 8.5);
    state.camera.x += (leadX - state.camera.x) * lerp;
    state.camera.y += (leadY - state.camera.y) * lerp;
    state.camera.lookX = leadX;
    state.camera.lookY = leadY;

    // Keep zoom in [1.74, 1.88] so hero car length (68 * zoom) is always 118..128 px
    const speedFactor = clamp(player.speed / 650, 0, 1);
    const targetZoom = 1.88 - speedFactor * 0.14;
    state.camera.zoom += (targetZoom - state.camera.zoom) * Math.min(1, dt * 4.5);
    // Keep track reference used cleanly
    void track;
  }

  reset(0, 0);

  return {
    state,
    reset,
    step,
    setBanner,
    triggerEvent,
    addDecidingMove,
  };
}
