// Keyboard and pointer input mapped to logical 1280x720 canvas coordinates.

import { VIEW } from './config.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_MUTE = 4;
export const ACTION_RESTART = 8;
export const ACTION_HUB = 16;
export const ACTION_TRACK_1 = 32;
export const ACTION_TRACK_2 = 64;
export const ACTION_TRACK_3 = 128;

const ACCEL_KEYS = new Set(['ArrowUp', 'KeyW']);
const BRAKE_KEYS = new Set(['ArrowDown', 'KeyS']);
const LEFT_KEYS = new Set(['ArrowLeft', 'KeyA']);
const RIGHT_KEYS = new Set(['ArrowRight', 'KeyD']);

export function createInput(canvas) {
  const held = { up: false, down: false, left: false, right: false, boost: false };
  let actions = 0;
  const clicks = [];

  function toLogicalCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    const scale = Math.min(rect.width / VIEW.width, rect.height / VIEW.height);
    const drawW = VIEW.width * scale;
    const drawH = VIEW.height * scale;
    const offsetX = rect.left + (rect.width - drawW) * 0.5;
    const offsetY = rect.top + (rect.height - drawH) * 0.5;
    return {
      x: (clientX - offsetX) / scale,
      y: (clientY - offsetY) / scale,
    };
  }

  window.addEventListener('keydown', (e) => {
    if (ACCEL_KEYS.has(e.code)) held.up = true;
    else if (BRAKE_KEYS.has(e.code)) held.down = true;
    else if (LEFT_KEYS.has(e.code)) held.left = true;
    else if (RIGHT_KEYS.has(e.code)) held.right = true;
    else if (e.code === 'Space') held.boost = true;
    else if (e.code === 'Enter') {
      if (!e.repeat) actions |= ACTION_CONFIRM;
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (!e.repeat) actions |= ACTION_PAUSE;
    } else if (e.code === 'KeyM') {
      if (!e.repeat) actions |= ACTION_MUTE;
    } else if (e.code === 'KeyR') {
      if (!e.repeat) actions |= ACTION_RESTART;
    } else if (e.code === 'KeyH') {
      if (!e.repeat) actions |= ACTION_HUB;
    } else if (e.code === 'Digit1') {
      if (!e.repeat) actions |= ACTION_TRACK_1;
    } else if (e.code === 'Digit2') {
      if (!e.repeat) actions |= ACTION_TRACK_2;
    } else if (e.code === 'Digit3') {
      if (!e.repeat) actions |= ACTION_TRACK_3;
    } else return;
    e.preventDefault();
  });

  window.addEventListener('keyup', (e) => {
    if (ACCEL_KEYS.has(e.code)) held.up = false;
    else if (BRAKE_KEYS.has(e.code)) held.down = false;
    else if (LEFT_KEYS.has(e.code)) held.left = false;
    else if (RIGHT_KEYS.has(e.code)) held.right = false;
    else if (e.code === 'Space') held.boost = false;
  });

  window.addEventListener('blur', () => {
    held.up = false;
    held.down = false;
    held.left = false;
    held.right = false;
    held.boost = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    clicks.push(toLogicalCoords(e.clientX, e.clientY));
  });

  return {
    driveInput() {
      return {
        throttle: held.up ? 1 : 0,
        brake: held.down ? 1 : 0,
        steer: (held.right ? 1 : 0) - (held.left ? 1 : 0),
        boost: held.boost,
      };
    },
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    takeClicks() {
      if (clicks.length === 0) return [];
      return clicks.splice(0, clicks.length);
    },
  };
}
