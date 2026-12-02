import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  CAR_SIZE,
  NUM_CHECKPOINTS,
  RACE_EVENTS,
  SCREEN_HUB,
  SCREEN_PLAY,
  SCREEN_RESULTS,
  STEP,
  TOTAL_LAPS,
} from '../game/src/config.js';
import { CARS } from '../game/src/cars.js';
import { TRACKS } from '../game/src/tracks.js';
import { createRandom } from '../game/src/random.js';
import { createWorld } from '../game/src/world.js';
import { computeAIInput } from '../game/src/ai.js';
import { stageShot } from '../game/src/shots.js';

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}\n  ${err.stack ?? err.message}`);
  }
}

function segmentsIntersect(a, b, c, d) {
  const ccw = (p1, p2, p3) => (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

test('data integrity: counts match depth sign (3 circuits, 8 machines, 18 corners, 4 events)', () => {
  assert.equal(TRACKS.length, 3);
  assert.equal(CARS.length, 8);
  assert.equal(RACE_EVENTS.length, 4);
  const totalCorners = TRACKS.reduce((s, t) => s + t.corners.length, 0);
  assert.equal(totalCorners, 18);

  const requiredDrivers = [
    'VEX MARLOWE',
    'SABLE IKO',
    'RUE TANAKA',
    'ORIN VALE',
    'PETRA LUND',
    'JOSS MERCER',
    'HALO QUINN',
  ];
  for (const driver of requiredDrivers) {
    assert.ok(CARS.some((c) => c.driver === driver), `Missing driver ${driver}`);
  }
  const nightjar = CARS.find((c) => c.driver === 'VEX MARLOWE');
  assert.equal(nightjar.name, 'Nightjar');
  assert.equal(nightjar.isRival, true);
});

test('data integrity: all 3 circuits close cleanly, have ordered checkpoints, and do not self-intersect', () => {
  for (const track of TRACKS) {
    assert.equal(track.checkpoints.length, NUM_CHECKPOINTS);
    for (let i = 1; i < track.checkpoints.length; i++) {
      assert.ok(track.checkpoints[i] > track.checkpoints[i - 1], `${track.id} checkpoint order`);
    }
    const first = track.samples[0];
    const last = track.samples[track.samples.length - 1];
    const gap = Math.hypot(first.x - last.x, first.y - last.y);
    const avgStep = track.totalLength / track.samples.length;
    assert.ok(gap < avgStep * 1.4, `${track.id} loop closure gap ${gap} vs avgStep ${avgStep}`);

    // Non-self-intersection check across non-adjacent segments
    const n = track.samples.length;
    for (let i = 0; i < n; i++) {
      const a = track.samples[i];
      const b = track.samples[(i + 1) % n];
      for (let j = i + 4; j < n; j++) {
        if (i === 0 && j >= n - 3) continue;
        const c = track.samples[j];
        const d = track.samples[(j + 1) % n];
        assert.ok(!segmentsIntersect(a, b, c, d), `${track.id} self-intersects at ${i},${j}`);
      }
    }
  }
});

test('simulation: 3-lap autopilot race completes with valid permutation of positions 1..8 and events', () => {
  const rng = createRandom(1);
  const world = createWorld(rng);
  const track = TRACKS[0];

  for (let i = 0; i < 120 / STEP; i++) {
    if (world.state.phase === 'finished') break;
    const p = world.state.cars[world.state.playerIndex];
    const input = world.state.phase === 'countdown'
      ? { throttle: 1, brake: 0, steer: 0, boost: false }
      : computeAIInput(world.state, p, track, rng, { paceBias: 1.04 });
    world.step(STEP, input, { playerUseAI: world.state.phase !== 'countdown', playerOpts: { paceBias: 1.04 } });

    if (i % 120 === 0) {
      const pos = world.state.cars.map((c) => c.position).sort((a, b) => a - b);
      assert.deepEqual(pos, [1, 2, 3, 4, 5, 6, 7, 8]);
    }
  }

  assert.equal(world.state.phase, 'finished');
  const p = world.state.cars[world.state.playerIndex];
  assert.equal(p.lap, TOTAL_LAPS);
  assert.equal(p.lapTimes.length, TOTAL_LAPS);
  const finalPositions = world.state.cars.map((c) => c.position).sort((a, b) => a - b);
  assert.deepEqual(finalPositions, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(world.state.eventHistory.length > 0, 'Expected at least one Race Director event');
});

test('simulation: lap counter never increments on reverse crossing or skipped checkpoints', () => {
  const rng = createRandom(7);
  const world = createWorld(rng);
  // Advance past countdown
  for (let i = 0; i < 3.2 / STEP; i++) world.step(STEP, { throttle: 0, brake: 0, steer: 0 });
  const player = world.state.cars[world.state.playerIndex];
  assert.equal(player.lap, 1);

  // Reverse across start/finish repeatedly
  for (let i = 0; i < 240; i++) {
    world.step(STEP, { throttle: 0, brake: 1, steer: 0 });
  }
  assert.equal(player.lap, 1, 'Reversing across start/finish must not increment lap');

  // Drive forward across s=0 without clearing checkpoints 1..7
  for (let i = 0; i < 260; i++) {
    world.step(STEP, { throttle: 1, brake: 0, steer: 0 });
  }
  assert.equal(player.lap, 1, 'Crossing start/finish without checkpoints must not increment lap');
});

test('determinism: same seed produces identical final state hash and JSON', () => {
  function runWithSeed(seed) {
    const rng = createRandom(seed);
    const world = createWorld(rng);
    const track = TRACKS[0];
    for (let i = 0; i < 40 / STEP; i++) {
      const p = world.state.cars[world.state.playerIndex];
      const input = world.state.phase === 'countdown'
        ? { throttle: 1, brake: 0, steer: 0, boost: false }
        : computeAIInput(world.state, p, track, rng);
      world.step(STEP, input, { playerUseAI: world.state.phase !== 'countdown' });
    }
    const json = JSON.stringify(world.state);
    const hash = createHash('sha256').update(json).digest('hex');
    return { json, hash };
  }

  const runA = runWithSeed(1);
  const runB = runWithSeed(1);
  assert.equal(runA.hash, runB.hash);
  assert.equal(runA.json, runB.json);
});

const FUZZ_STEPS = 10000;
test(`chaos/fuzz: ${FUZZ_STEPS} steps of extreme random inputs stay finite and within bounds`, () => {
  const fuzzRng = createRandom(99991);
  const simRng = createRandom(42);
  const world = createWorld(simRng);

  for (let stepIdx = 0; stepIdx < FUZZ_STEPS; stepIdx++) {
    if (stepIdx % 3400 === 0 && stepIdx > 0) {
      world.reset(Math.floor(stepIdx / 3400) % TRACKS.length, stepIdx % CARS.length);
    }
    const r = fuzzRng();
    const input = {
      throttle: r < 0.65 ? 1 : 0,
      brake: r >= 0.55 ? 1 : 0,
      steer: fuzzRng() < 0.5 ? -1 : 1,
      boost: fuzzRng() < 0.25,
    };
    world.step(STEP, input);

    for (const c of world.state.cars) {
      assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y), `Non-finite pos at step ${stepIdx}`);
      assert.ok(Number.isFinite(c.vx) && Number.isFinite(c.vy), `Non-finite vel at step ${stepIdx}`);
      assert.ok(Number.isFinite(c.angle) && Number.isFinite(c.totalProgress), `Non-finite angle/progress at step ${stepIdx}`);
      assert.ok(Math.hypot(c.x, c.y) < 3500, `Out of bounds (${c.x}, ${c.y}) at step ${stepIdx}`);
    }
  }
});

test('shots: cover, event, depth, and results stage valid deterministic simulation states', () => {
  const coverRng = createRandom(1);
  const coverWorld = createWorld(coverRng);
  const coverRes = stageShot('cover', coverWorld, coverRng);
  assert.equal(coverRes.screen, SCREEN_PLAY);
  const coverPlayer = coverWorld.state.cars[coverWorld.state.playerIndex];
  assert.equal(coverPlayer.lap, 2);
  assert.ok(CAR_SIZE.length * coverWorld.state.camera.zoom >= 110, 'Hero car length must be >= 110px');
  const nearbyCover = coverWorld.state.cars.filter(
    (c) => c.id !== coverPlayer.id && Math.hypot(c.x - coverPlayer.x, c.y - coverPlayer.y) < 380,
  );
  assert.ok(nearbyCover.length >= 3, `Expected >=3 nearby rivals in cover shot, got ${nearbyCover.length}`);
  assert.ok(coverWorld.state.skidMarks.length > 0, 'Expected skid marks in cover shot');

  const eventRng = createRandom(1);
  const eventWorld = createWorld(eventRng);
  const eventRes = stageShot('event', eventWorld, eventRng);
  assert.equal(eventRes.screen, SCREEN_PLAY);
  assert.equal(eventWorld.state.activeEvent?.id, 'tide_gate');
  const eventPlayer = eventWorld.state.cars[eventWorld.state.playerIndex];
  assert.ok(CAR_SIZE.length * eventWorld.state.camera.zoom >= 110);
  const nearbyEvent = eventWorld.state.cars.filter(
    (c) => c.id !== eventPlayer.id && Math.hypot(c.x - eventPlayer.x, c.y - eventPlayer.y) < 420,
  );
  assert.ok(nearbyEvent.length >= 3, `Expected >=3 nearby rivals in event shot, got ${nearbyEvent.length}`);

  const depthWorld = createWorld(createRandom(1));
  const depthRes = stageShot('depth', depthWorld, createRandom(1));
  assert.equal(depthRes.screen, SCREEN_HUB);

  const resultsRng = createRandom(1);
  const resultsWorld = createWorld(resultsRng);
  const resultsRes = stageShot('results', resultsWorld, resultsRng);
  assert.equal(resultsRes.screen, SCREEN_RESULTS);
  assert.equal(resultsWorld.state.phase, 'finished');
  assert.equal(resultsWorld.state.positionTimeline.length, 4);
  assert.ok(resultsWorld.state.decidingMoves.length >= 1);
  assert.ok(['S', 'A', 'B', 'C'].includes(resultsWorld.state.grade));
});

console.log(`\nSummary: ${passed} passed, ${failed} failed (fuzz steps: ${FUZZ_STEPS})`);
if (failed > 0) process.exit(1);
