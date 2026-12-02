// Entry point, fixed-timestep loop, screen state machine, audio/input wiring, and ?shot= runner.

import {
  BEST_KEY,
  SCREEN_HUB,
  SCREEN_PAUSED,
  SCREEN_PLAY,
  SCREEN_RESULTS,
  STEP,
} from './config.js';
import { createRandom } from './random.js';
import { createWorld } from './world.js';
import {
  ACTION_CONFIRM,
  ACTION_HUB,
  ACTION_MUTE,
  ACTION_PAUSE,
  ACTION_RESTART,
  ACTION_TRACK_1,
  ACTION_TRACK_2,
  ACTION_TRACK_3,
  createInput,
} from './input.js';
import { createAudio } from './audio.js';
import { createRenderer } from './render.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 1;

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const rng = createRandom(seed);
const world = createWorld(rng);
const renderer = createRenderer(canvas);

function saveBestLap(trackId, sec) {
  if (!Number.isFinite(sec)) return;
  try {
    const raw = window.localStorage.getItem(BEST_KEY);
    const data = raw ? JSON.parse(raw) : {};
    if (!data[trackId] || sec < data[trackId]) {
      data[trackId] = sec;
      window.localStorage.setItem(BEST_KEY, JSON.stringify(data));
    }
  } catch {
    // Ignore storage errors in private browsing
  }
}

function runShot(name) {
  const scene = stageShot(name, world, rng);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  const audio = createAudio();
  let screen = SCREEN_HUB;
  let selectedTrack = 0;
  let selectedCar = 0;
  let accumulator = 0;
  let last = performance.now();

  function announce(msg) {
    if (statusEl) statusEl.textContent = msg;
  }

  function startRace() {
    audio.unlock();
    world.reset(selectedTrack, selectedCar);
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce('Race starting. Countdown active.');
  }

  function handleUIButton(btn) {
    if (!btn) return;
    audio.unlock();
    if (btn.action === 'track') {
      selectedTrack = btn.index;
      world.reset(selectedTrack, selectedCar);
    } else if (btn.action === 'car') {
      selectedCar = btn.index;
      world.reset(selectedTrack, selectedCar);
    } else if (btn.action === 'start' || btn.action === 'restart') {
      startRace();
    } else if (btn.action === 'resume') {
      screen = SCREEN_PLAY;
    } else if (btn.action === 'hub') {
      screen = SCREEN_HUB;
      world.reset(selectedTrack, selectedCar);
    }
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Audio muted.' : 'Audio unmuted.');
    }

    const clicks = input.takeClicks();
    for (const pt of clicks) {
      handleUIButton(renderer.hitTest(pt.x, pt.y));
    }

    if (screen === SCREEN_HUB) {
      if (actions & ACTION_TRACK_1) {
        selectedTrack = 0;
        world.reset(selectedTrack, selectedCar);
      } else if (actions & ACTION_TRACK_2) {
        selectedTrack = 1;
        world.reset(selectedTrack, selectedCar);
      } else if (actions & ACTION_TRACK_3) {
        selectedTrack = 2;
        world.reset(selectedTrack, selectedCar);
      }
      if (actions & ACTION_CONFIRM) startRace();
    } else if (screen === SCREEN_PLAY) {
      if (actions & ACTION_PAUSE) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (actions & ACTION_RESTART) {
        startRace();
      }
    } else if (screen === SCREEN_PAUSED) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM)) screen = SCREEN_PLAY;
      else if (actions & ACTION_RESTART) startRace();
      else if (actions & ACTION_HUB) screen = SCREEN_HUB;
    } else if (screen === SCREEN_RESULTS) {
      if (actions & (ACTION_CONFIRM | ACTION_RESTART)) startRace();
      else if (actions & ACTION_HUB) screen = SCREEN_HUB;
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;

    handleActions();

    if (screen === SCREEN_PLAY) {
      const drive = input.driveInput();
      while (accumulator >= STEP && screen === SCREEN_PLAY) {
        world.step(STEP, drive);
        accumulator -= STEP;
        if (world.state.phase === 'finished') {
          const p = world.state.cars[world.state.playerIndex];
          saveBestLap(world.state.trackIndex, p.bestLap);
          screen = SCREEN_RESULTS;
          announce(`Race finished in position ${p.position}. Grade ${world.state.grade}.`);
        }
      }
    } else {
      accumulator = 0;
    }

    audio.update(screen === SCREEN_PLAY, world.state);
    renderer.draw(world.state, screen);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Aurora Coast Grand Prix. Select a circuit and machine, then press Enter to race.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
