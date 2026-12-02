// Independent adversarial & chaos verification suite for Aurora Coast Grand Prix.
// Tests exploits, boundary conditions, full AI-only races across all 3 circuits,
// event firing, determinism, results timeline consistency, and 20,000-step chaos fuzzing.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  NUM_CHECKPOINTS,
  RACE_EVENTS,
  STEP,
  TOTAL_LAPS,
} from '../game/src/config.js';
import { CARS } from '../game/src/cars.js';
import { TRACKS, sampleTrackAtS } from '../game/src/tracks.js';
import { createRandom } from '../game/src/random.js';
import { createWorld } from '../game/src/world.js';
import { computeAIInput } from '../game/src/ai.js';
import { stageShot } from '../game/src/shots.js';

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    const details = fn();
    passed += 1;
    console.log(`PASS  ${name}${details ? ` :: ${details}` : ''}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}\n  ${err.message}`);
  }
}

function assertAllFinite(state, context) {
  assert.ok(Number.isFinite(state.raceTime), `${context}: raceTime non-finite`);
  assert.ok(Number.isFinite(state.camera.x) && Number.isFinite(state.camera.y) && Number.isFinite(state.camera.zoom), `${context}: camera non-finite`);
  for (const c of state.cars) {
    for (const field of ['x', 'y', 'vx', 'vy', 'angle', 'speed', 'kmh', 's', 'lateral', 'totalProgress', 'boostMeter']) {
      assert.ok(Number.isFinite(c[field]), `${context}: car[${c.id}].${field} = ${c[field]}`);
    }
  }
}

// 1. Reverse driving for 30 simulated seconds (both straight reverse AND steered reverse along track)
runTest('adversarial: reverse driving for 30s never increments lap or grants P1 unfairly', () => {
  const rng = createRandom(101);
  const world = createWorld(rng);
  const track = TRACKS[0];
  // Clear countdown
  for (let i = 0; i < 3.2 / STEP; i++) {
    world.step(STEP, { throttle: 0, brake: 0, steer: 0, boost: false });
  }

  const steps30s = Math.round(30 / STEP); // 1800 steps
  let maxLap = 1;
  let minPos = 8;
  let maxProgress = -Infinity;
  const player = world.state.cars[world.state.playerIndex];

  for (let i = 0; i < steps30s; i++) {
    // Actively steer backwards along track spline so car actually travels reverse past 65% of track!
    const behind = sampleTrackAtS(track, player.s - 120);
    const desiredBackAngle = Math.atan2(player.y - behind.y, player.x - behind.x);
    let err = desiredBackAngle - player.angle;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    const revSteer = Math.max(-1, Math.min(1, -err * 2.2));
    world.step(STEP, { throttle: 0, brake: 1, steer: revSteer, boost: false });
    if (player.lap > maxLap) maxLap = player.lap;
    if (player.position < minPos) minPos = player.position;
    if (player.totalProgress > maxProgress) maxProgress = player.totalProgress;
  }

  assertAllFinite(world.state, 'reverse-30s');
  assert.equal(maxLap, 1, `Reverse driving incremented lap to ${maxLap}`);
  assert.ok(minPos > 1, `Reverse driving unfairly reached P${minPos} (maxProgress=${maxProgress.toFixed(1)}, endPos=P${player.position})`);
  return `steps=${steps30s}, maxLap=${maxLap}, bestPos=P${minPos}, endPos=P${player.position}, endS=${player.s.toFixed(0)}, endProgress=${player.totalProgress.toFixed(1)}`;
});

// 2. Teleport / skip-checkpoint attempts via direct state manipulation
runTest('adversarial: teleport/skip-checkpoint attempts remain checkpoint-gated', () => {
  const rng = createRandom(202);
  const world = createWorld(rng);
  const track = TRACKS[0];
  for (let i = 0; i < 3.2 / STEP; i++) {
    world.step(STEP, { throttle: 0, brake: 0, steer: 0, boost: false });
  }

  const player = world.state.cars[world.state.playerIndex];
  let attempts = 0;

  // Attempt A: teleport right before finish line and drive across s=0
  const preFinish = sampleTrackAtS(track, track.totalLength * 0.96);
  player.x = preFinish.x;
  player.y = preFinish.y;
  player.angle = Math.atan2(preFinish.ty, preFinish.tx);
  player.vx = preFinish.tx * 500;
  player.vy = preFinish.ty * 500;
  player.s = preFinish.s;
  player.trackIndexHint = preFinish.index;
  attempts += 1;
  for (let i = 0; i < 60; i++) world.step(STEP, { throttle: 1, brake: 0, steer: 0, boost: false });
  assert.equal(player.lap, 1, `Attempt A (teleport pre-finish) incremented lap to ${player.lap}`);

  // Attempt B: skip checkpoints 1..5, teleport directly to checkpoint 6, then 7, then cross start/finish
  for (const frac of [0.76, 0.89, 0.97]) {
    const pt = sampleTrackAtS(track, track.totalLength * frac);
    player.x = pt.x;
    player.y = pt.y;
    player.angle = Math.atan2(pt.ty, pt.tx);
    player.vx = pt.tx * 500;
    player.vy = pt.ty * 500;
    player.s = pt.s;
    player.trackIndexHint = pt.index;
    attempts += 1;
    for (let i = 0; i < 45; i++) world.step(STEP, { throttle: 1, brake: 0, steer: 0, boost: false });
  }
  assert.equal(player.lap, 1, `Attempt B (skip checkpoints 1..5) incremented lap to ${player.lap}`);
  assert.equal(player.passedCheckpoints, 0, `Skipped checkpoints should leave passedCheckpoints=0, got ${player.passedCheckpoints}`);

  // Attempt C: teleport to mid-track (s=0.60*len) with 0 checkpoints; totalProgress must not exceed CP1 bound
  const mid = sampleTrackAtS(track, track.totalLength * 0.60);
  player.x = mid.x;
  player.y = mid.y;
  player.vx = 0;
  player.vy = 0;
  player.s = mid.s;
  player.trackIndexHint = mid.index;
  attempts += 1;
  world.step(STEP, { throttle: 0, brake: 0, steer: 0, boost: false });
  const cp1Bound = track.checkpoints[1] + track.totalLength * 0.15;
  assert.ok(
    player.totalProgress <= cp1Bound,
    `Attempt C teleport to 60% inflated totalProgress to ${player.totalProgress.toFixed(1)} (bound ${cp1Bound.toFixed(1)})`,
  );

  return `attempts=${attempts}, lap=${player.lap}, passedCheckpoints=${player.passedCheckpoints}, totalProgress=${player.totalProgress.toFixed(1)}`;
});

// 3. Pause/freeze inputs (dt=0, extreme dt, NaN inputs) and zero-input for 60s
runTest('adversarial: pause/freeze (dt=0, bad inputs) and 60s zero-input cause no NaN or corruption', () => {
  const rng = createRandom(303);
  const world = createWorld(rng);

  // Freeze frames (dt=0) during countdown and racing
  for (let i = 0; i < 120; i++) world.step(0, { throttle: 1, brake: 0, steer: 0.5, boost: true });
  assert.equal(world.state.raceTime, 0, 'dt=0 should not advance raceTime');

  // Clear countdown
  for (let i = 0; i < 3.2 / STEP; i++) world.step(STEP, { throttle: 0, brake: 0, steer: 0, boost: false });

  const snapBeforeFreeze = JSON.stringify(world.state.cars.map((c) => [c.x, c.y, c.s, c.lap]));
  for (let i = 0; i < 60; i++) world.step(0, { throttle: 1, brake: 1, steer: -1, boost: true });
  const snapAfterFreeze = JSON.stringify(world.state.cars.map((c) => [c.x, c.y, c.s, c.lap]));
  assert.equal(snapBeforeFreeze, snapAfterFreeze, 'dt=0 mutated car positions');

  // 60 simulated seconds of zero input
  const steps60s = Math.round(60 / STEP); // 3600 steps
  for (let i = 0; i < steps60s; i++) {
    world.step(STEP, { throttle: 0, brake: 0, steer: 0, boost: false });
  }
  assertAllFinite(world.state, 'zero-input-60s');
  const player = world.state.cars[world.state.playerIndex];
  assert.equal(player.lap, 1, `Zero-input player should stay on lap 1, got ${player.lap}`);
  const aiFinished = world.state.cars.filter((c) => !c.isPlayer && c.finished).length;

  // Test NaN/Infinity input resilience
  world.step(STEP, { throttle: NaN, brake: Infinity, steer: NaN, boost: false });
  world.step(999, { throttle: -5, brake: 5, steer: 99, boost: true });
  assertAllFinite(world.state, 'malformed-input');

  return `freezeSteps=180, zeroSteps=${steps60s}, playerLap=${player.lap}, playerKmh=${player.kmh}, aiFinished=${aiFinished}/7, NaNs=0`;
});

// 4. All 8 cars AI-only full race on each of the 3 circuits + 5. Event firing
runTest('adversarial: all-AI full races finish cleanly on all 3 circuits with ordered times and events', () => {
  const summaries = [];
  for (let trackIdx = 0; trackIdx < TRACKS.length; trackIdx++) {
    const track = TRACKS[trackIdx];
    const rng = createRandom(400 + trackIdx);
    const world = createWorld(rng);
    world.reset(trackIdx, trackIdx % CARS.length);

    let steps = 0;
    const maxSteps = Math.round(180 / STEP);
    while (world.state.phase !== 'finished' && steps < maxSteps) {
      const p = world.state.cars[world.state.playerIndex];
      const pInput = world.state.phase === 'countdown'
        ? { throttle: 1, brake: 0, steer: 0, boost: false }
        : computeAIInput(world.state, p, track, rng);
      world.step(STEP, pInput, { playerUseAI: world.state.phase !== 'countdown' });
      steps += 1;
    }

    assert.equal(world.state.phase, 'finished', `${track.id} did not finish within 180s`);
    assertAllFinite(world.state, `full-race-${track.id}`);

    const positions = world.state.cars.map((c) => c.position).sort((a, b) => a - b);
    assert.deepEqual(positions, [1, 2, 3, 4, 5, 6, 7, 8], `${track.id} standings not a permutation of 1..8`);

    const sorted = [...world.state.cars].sort((a, b) => a.position - b.position);
    for (let i = 0; i < sorted.length; i++) {
      assert.ok(Number.isFinite(sorted[i].finishTime) && sorted[i].finishTime > 0, `${track.id} non-finite finishTime`);
      if (i > 0) {
        assert.ok(
          sorted[i].finishTime >= sorted[i - 1].finishTime,
          `${track.id} finish times out of order: P${i}=${sorted[i - 1].finishTime} > P${i + 1}=${sorted[i].finishTime}`,
        );
      }
    }

    const firedIds = [...new Set(world.state.eventHistory.map((e) => e.id))];
    assert.ok(firedIds.length >= 3, `${track.id} fired too few unique events: ${firedIds.join(',')}`);
    summaries.push(`${track.id}:t=${sorted[0].finishTime.toFixed(2)}..${sorted[7].finishTime.toFixed(2)}s,events=${firedIds.length}/${RACE_EVENTS.length}(${world.state.eventHistory.length})`);
  }
  return summaries.join(' | ');
});

// 6. Determinism: same seed identical, different seed different
runTest('adversarial: determinism (identical seeds match; different seeds diverge)', () => {
  function runRace(seed) {
    const rng = createRandom(seed);
    const world = createWorld(rng);
    const track = TRACKS[1];
    world.reset(1, 0);
    for (let i = 0; i < Math.round(140 / STEP); i++) {
      if (world.state.phase === 'finished') break;
      const p = world.state.cars[world.state.playerIndex];
      const pInput = world.state.phase === 'countdown'
        ? { throttle: 1, brake: 0, steer: 0, boost: false }
        : computeAIInput(world.state, p, track, rng);
      world.step(STEP, pInput, { playerUseAI: world.state.phase !== 'countdown' });
    }
    const json = JSON.stringify(world.state);
    const hash = createHash('sha256').update(json).digest('hex');
    return { json, hash };
  }

  const a1 = runRace(777);
  const a2 = runRace(777);
  const b1 = runRace(778);
  assert.equal(a1.json, a2.json, 'Identical seeds produced different JSON');
  assert.equal(a1.hash, a2.hash, 'Identical seeds produced different hashes');
  assert.notEqual(a1.json, b1.json, 'Different seeds produced identical JSON');
  return `seed777=${a1.hash.slice(0, 12)}, seed778=${b1.hash.slice(0, 12)}, jsonBytes=${a1.json.length}`;
});

// 7. Results shot deciding-move consistency vs positionTimeline
runTest('adversarial: results decidingMoves never contradict positionTimeline', () => {
  const rng = createRandom(1);
  const world = createWorld(rng);
  stageShot('results', world, rng);
  const player = world.state.cars[world.state.playerIndex];
  const tl = world.state.positionTimeline;
  const playerPositions = tl.map((snap) => snap[player.id]);
  const bestTimelinePos = Math.min(...playerPositions);

  for (const m of world.state.decidingMoves) {
    const match = m.text.match(/for P(\d)/);
    if (match) {
      const claimedPos = Number(match[1]);
      // The lap's end snapshot index in timeline is m.lap (0=START, 1=LAP 1, 2=LAP 2, 3=FINISH)
      const lapSnapPos = playerPositions[Math.min(m.lap, playerPositions.length - 1)];
      assert.ok(
        claimedPos >= lapSnapPos && claimedPos >= bestTimelinePos,
        `Contradiction: "${m.text}" claims P${claimedPos}, but player timeline is [${playerPositions.join('->')}] (Lap ${m.lap} snap is P${lapSnapPos})`,
      );
    }
  }
  return `timeline=[${playerPositions.join('->')}], moves=${world.state.decidingMoves.length}`;
});

// 8. Chaos/fuzz round 2: 20,000 steps across all 3 circuits
const CHAOS_STEPS = 20000;
runTest(`chaos/fuzz round 2: ${CHAOS_STEPS} random steps across all 3 circuits`, () => {
  const fuzzRng = createRandom(20261203);
  const simRng = createRandom(8888);
  const world = createWorld(simRng);
  let nanCount = 0;
  let infCount = 0;
  let crashCount = 0;
  let resets = 0;

  for (let s = 0; s < CHAOS_STEPS; s++) {
    if (s % 2500 === 0 && s > 0) {
      resets += 1;
      world.reset(resets % TRACKS.length, resets % CARS.length);
    }
    const mode = fuzzRng();
    const input = {
      throttle: mode < 0.7 ? fuzzRng() : 0,
      brake: mode > 0.45 ? fuzzRng() : 0,
      steer: (fuzzRng() - 0.5) * 2.4,
      boost: fuzzRng() < 0.3,
    };
    try {
      const dt = fuzzRng() < 0.02 ? 0 : STEP;
      world.step(dt, input);
    } catch {
      crashCount += 1;
    }

    for (const c of world.state.cars) {
      for (const v of [c.x, c.y, c.vx, c.vy, c.angle, c.totalProgress, c.speed]) {
        if (Number.isNaN(v)) nanCount += 1;
        else if (!Number.isFinite(v)) infCount += 1;
      }
      if (Math.hypot(c.x, c.y) > 3500) crashCount += 1;
    }
  }

  assert.equal(nanCount, 0, `Found ${nanCount} NaNs`);
  assert.equal(infCount, 0, `Found ${infCount} Infinities`);
  assert.equal(crashCount, 0, `Found ${crashCount} crashes/OOBs`);
  return `steps=${CHAOS_STEPS}, resets=${resets}, NaN=${nanCount}, Inf=${infCount}, crashes=${crashCount}`;
});

console.log(`\nAdversarial Summary: ${passed} passed, ${failed} failed (chaos steps: ${CHAOS_STEPS})`);
if (failed > 0) process.exit(1);
