// Rival AI controller: racing line lookahead, corner-braking speed profiling, seeded mistakes,
// obstacle avoidance, and bounded rubber-banding within honest limits [0.93, 1.07].

import { sampleTrackAtS } from './tracks.js';

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Compute { throttle, brake, steer, boost } for an AI-controlled (or autopilot) car.
 * Pure function with optional paceBias override for deterministic shot staging.
 */
export function computeAIInput(state, car, track, rng, opts = {}) {
  const speed = Math.hypot(car.vx, car.vy);
  const lookAhead = 135 + speed * 0.30;
  const targetSample = sampleTrackAtS(track, car.s + lookAhead);
  const farSample = sampleTrackAtS(track, car.s + lookAhead * 1.65);

  // Measure upcoming curvature to brake early before tight hairpins
  const nearCurv = Math.abs(targetSample.curvature);
  const farCurv = Math.abs(farSample.curvature);
  const peakCurv = Math.max(nearCurv, farCurv * 0.92);

  // Choose racing-line lateral target: hug inside apex on turns, prefer assigned lane on straights
  const curvSign = Math.abs(targetSample.curvature) > 0.0008 ? Math.sign(targetSample.curvature) : 0;
  let desiredLateral = typeof opts.targetLateral === 'number'
    ? opts.targetLateral
    : curvSign !== 0
      ? curvSign * track.halfWidth * 0.42
      : car.aiLaneOffset * track.halfWidth * 0.58;

  // During Tide Gate, aim toward a boost pad near this car's own lane so the pack fans out across the road
  if (state.activeEvent && state.activeEvent.id === 'tide_gate' && !opts.ignorePads && typeof opts.targetLateral !== 'number') {
    let bestPad = null;
    let bestScore = Infinity;
    for (const pad of track.boostPads) {
      let ds = pad.s - car.s;
      if (ds < 0) ds += track.totalLength;
      if (ds > 20 && ds < 300) {
        const score = ds * 0.45 + Math.abs(pad.lateral - desiredLateral) * 1.4;
        if (score < bestScore) {
          bestScore = score;
          bestPad = pad;
        }
      }
    }
    if (bestPad) {
      desiredLateral = bestPad.lateral;
    }
  }

  if (typeof opts.lateralBias === 'number') {
    desiredLateral = Math.max(
      -track.halfWidth * 0.72,
      Math.min(track.halfWidth * 0.72, desiredLateral + opts.lateralBias),
    );
  }

  // Overtaking / traffic avoidance AFTER pad selection so cars fan out instead of stacking single-file
  if (!opts.disableAvoidance) {
    for (const other of state.cars) {
      if (other.id === car.id) continue;
      let ds = other.s - car.s;
      if (ds < -track.totalLength * 0.5) ds += track.totalLength;
      if (ds > track.totalLength * 0.5) ds -= track.totalLength;
      if (ds > -25 && ds < 165 && Math.abs(other.lateral - desiredLateral) < 48) {
        const dodgeDir = other.lateral > 0 ? -1 : 1;
        desiredLateral = Math.max(
          -track.halfWidth * 0.70,
          Math.min(track.halfWidth * 0.70, other.lateral + dodgeDir * 58),
        );
        break;
      }
    }
  }

  const targetX = targetSample.x + targetSample.nx * desiredLateral;
  const targetY = targetSample.y + targetSample.ny * desiredLateral;
  const desiredAngle = Math.atan2(targetY - car.y, targetX - car.x);
  const angleErr = normalizeAngle(desiredAngle - car.angle);

  // Seeded micro-jitter so rivals feel human without going wild
  const skill = car.isRival ? 0.99 : car.id === 2 ? 0.98 : 0.94 + (car.id % 3) * 0.015;
  const wobble = (rng() - 0.5) * (1 - skill) * 0.35;
  const steer = Math.max(-1, Math.min(1, angleErr * 2.4 + wobble));

  // Corner target speed based on upcoming curvature
  const maxCornerFactor = Math.max(0.40, 1.0 - peakCurv * 185);
  let targetSpeed = car.params.maxSpeed * maxCornerFactor;

  // Mild honest rubber-banding relative to player progress, clamped to [0.93, 1.07]
  let paceMult = 1.0;
  if (typeof opts.paceBias === 'number') {
    paceMult = opts.paceBias;
  } else if (!car.isPlayer) {
    const player = state.cars[state.playerIndex];
    const gap = player.totalProgress - car.totalProgress;
    // If AI is behind player, slight catchup; if way ahead, slight lift
    const rawBias = 1.0 + Math.max(-0.07, Math.min(0.07, gap / 2200));
    paceMult = Math.max(0.93, Math.min(1.07, rawBias * (car.isRival ? 1.02 : 0.99)));
  }
  targetSpeed *= paceMult;

  if (state.activeEvent && state.activeEvent.id === 'squall') {
    targetSpeed *= 0.92;
  }

  let throttle = 0;
  let brake = 0;
  if (speed > targetSpeed + 32) {
    brake = Math.min(1, (speed - targetSpeed) / 140);
  } else if (speed < targetSpeed) {
    throttle = Math.min(1, 0.45 + (targetSpeed - speed) / 110);
  } else {
    throttle = 0.55;
  }

  // Trigger boost on straightaways when meter is full
  const boost = car.boostMeter >= 100 && peakCurv < 0.0014 && Math.abs(angleErr) < 0.22;

  return { throttle, brake, steer, boost };
}
