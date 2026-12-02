// Global tuning constants, logical viewport, palette, screen IDs, and Race Director events.
// Shared cleanly between browser rendering and headless Node tests (no DOM dependencies).

export const VIEW = { width: 1280, height: 720 };

/** Fixed simulation step (60 Hz). */
export const STEP = 1 / 60;

export const TOTAL_LAPS = 3;
export const COUNTDOWN_SECONDS = 3.0;
export const NUM_CHECKPOINTS = 8;

/** Logical car dimensions in world units. At zoom 1.74..1.88, hero car renders 118..128 px long. */
export const CAR_SIZE = { length: 68, width: 34 };

/** World units per meter for race distance & speed telemetry. */
export const UNITS_PER_METER = 4.0;
export const SPEED_KMH_SCALE = 0.44;

export const SCREEN_HUB = 0;
export const SCREEN_PLAY = 1;
export const SCREEN_PAUSED = 2;
export const SCREEN_RESULTS = 3;

export const RACE_EVENTS = [
  {
    id: 'tide_gate',
    name: 'TIDE GATE',
    headline: 'TIDE GATE — BOOST PADS LIT!',
    shortLabel: 'Tide Gate',
    color: '#22e5ff',
    duration: 9.0,
    summary: 'Boost pads lit along the coast straight',
  },
  {
    id: 'squall',
    name: 'SQUALL',
    headline: 'SQUALL — COAST GRIP DOWN!',
    shortLabel: 'Squall',
    color: '#6ba8ff',
    duration: 8.5,
    summary: 'Coastal crosswind rain cuts cornering grip',
  },
  {
    id: 'safety_drone',
    name: 'SAFETY DRONE',
    headline: 'SAFETY DRONE — FIELD BUNCHES!',
    shortLabel: 'Safety Drone',
    color: '#ffb81c',
    duration: 7.5,
    summary: 'Drone paces the leader so the pack closes up',
  },
  {
    id: 'tailwind',
    name: 'TAILWIND',
    headline: 'TAILWIND — SLIPSTREAM SURGE!',
    shortLabel: 'Tailwind',
    color: '#5ef2a0',
    duration: 8.0,
    summary: 'Drafting behind rivals gives extra top speed',
  },
];

export const PALETTE = {
  bgDeep: '#09111e',
  panel: 'rgba(11, 19, 34, 0.90)',
  panelSolid: '#0e192b',
  panelBorder: 'rgba(130, 195, 255, 0.28)',
  text: '#f3f7ff',
  muted: '#9ab0cb',
  cyan: '#22e5ff',
  amber: '#ffb81c',
  crimson: '#ff355e',
  emerald: '#2ce69b',
  asphalt: '#28303e',
  asphaltEdge: '#394354',
  shoulder: '#192231',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const MONO_FONT = '"Cascadia Mono", "Consolas", ui-monospace, monospace';

export const BEST_KEY = 'aurora-coast-gp.best-laps.v1';
