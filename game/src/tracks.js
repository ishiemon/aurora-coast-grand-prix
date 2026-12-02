// Closed-loop Catmull-Rom circuit definitions, arc-length resampling, named corners, boost pads,
// and deterministic off-road scenery placement. Pure data + math, no DOM dependencies.

import { NUM_CHECKPOINTS } from './config.js';
import { createRandom } from './random.js';

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function wrapIndex(i, len) {
  return ((i % len) + len) % len;
}

function buildTrack(def) {
  const pts = def.controlPoints;
  const n = pts.length;
  const rawSteps = 28;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[wrapIndex(i - 1, n)];
    const p1 = pts[i];
    const p2 = pts[wrapIndex(i + 1, n)];
    const p3 = pts[wrapIndex(i + 2, n)];
    for (let j = 0; j < rawSteps; j++) {
      const [x, y] = catmullRom(p0, p1, p2, p3, j / rawSteps);
      raw.push({ x, y, s: 0 });
    }
  }

  let totalRaw = 0;
  for (let i = 1; i < raw.length; i++) {
    totalRaw += Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y);
    raw[i].s = totalRaw;
  }
  const closingDist = Math.hypot(raw[0].x - raw[raw.length - 1].x, raw[0].y - raw[raw.length - 1].y);
  const totalLength = totalRaw + closingDist;

  // Resample to uniform arc-length samples
  const sampleCount = 280;
  const samples = [];
  let rawIdx = 0;
  for (let k = 0; k < sampleCount; k++) {
    const targetS = (k / sampleCount) * totalLength;
    while (rawIdx < raw.length - 1 && raw[rawIdx + 1].s < targetS) rawIdx++;
    const a = raw[rawIdx];
    const b = raw[(rawIdx + 1) % raw.length];
    const segLen = rawIdx === raw.length - 1 ? closingDist : (b.s - a.s);
    const localT = segLen > 1e-6 ? Math.min(1, Math.max(0, (targetS - a.s) / segLen)) : 0;
    samples.push({
      x: a.x + (b.x - a.x) * localT,
      y: a.y + (b.y - a.y) * localT,
      s: targetS,
      tx: 1,
      ty: 0,
      nx: 0,
      ny: 1,
      curvature: 0,
    });
  }

  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[wrapIndex(i - 1, sampleCount)];
    const next = samples[wrapIndex(i + 1, sampleCount)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    samples[i].tx = dx / len;
    samples[i].ty = dy / len;
    // Right-hand normal relative to forward tangent
    samples[i].nx = -samples[i].ty;
    samples[i].ny = samples[i].tx;
  }

  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[wrapIndex(i - 3, sampleCount)];
    const next = samples[wrapIndex(i + 3, sampleCount)];
    const cross = prev.tx * next.ty - prev.ty * next.tx;
    const dot = Math.max(-1, Math.min(1, prev.tx * next.tx + prev.ty * next.ty));
    const angle = Math.atan2(cross, dot);
    const span = (6 / sampleCount) * totalLength;
    samples[i].curvature = angle / span;
  }

  const checkpoints = [];
  for (let c = 0; c < NUM_CHECKPOINTS; c++) {
    checkpoints.push((c / NUM_CHECKPOINTS) * totalLength);
  }

  const corners = def.corners.map((c) => {
    const s = c.t * totalLength;
    const pt = sampleTrackAtS({ samples, totalLength }, s);
    return { name: c.name, t: c.t, s, x: pt.x, y: pt.y };
  });

  const boostPads = [];
  for (let i = 0; i < def.padFractions.length; i++) {
    const t = def.padFractions[i];
    const s = t * totalLength;
    const pt = sampleTrackAtS({ samples, totalLength }, s);
    const lanePattern = [-0.46, 0.46, -0.02];
    const lateral = lanePattern[i % lanePattern.length] * def.halfWidth;
    boostPads.push({
      s,
      x: pt.x + pt.nx * lateral,
      y: pt.y + pt.ny * lateral,
      tx: pt.tx,
      ty: pt.ty,
      lateral,
      radius: 26,
    });
  }

  // Deterministic scenery props well clear of the road surface
  const rng = createRandom(def.scenerySeed);
  const scenery = [];
  for (let i = 0; i < sampleCount; i += 4) {
    const sp = samples[i];
    for (const side of [-1, 1]) {
      if (rng() > 0.52) continue;
      const dist = def.halfWidth + 135 + rng() * 210;
      const px = sp.x + sp.nx * side * dist + (rng() - 0.5) * 40;
      const py = sp.y + sp.ny * side * dist + (rng() - 0.5) * 40;
      // Verify clearance from every part of the track
      let clear = true;
      for (let j = 0; j < sampleCount; j += 3) {
        if (Math.hypot(px - samples[j].x, py - samples[j].y) < def.halfWidth + 108) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      const roll = rng();
      const kind = def.theme.props[Math.floor(roll * def.theme.props.length)];
      scenery.push({
        x: px,
        y: py,
        kind,
        size: 18 + rng() * 24,
        angle: Math.atan2(sp.ty, sp.tx) + (rng() - 0.5) * 0.4,
        tone: rng(),
      });
    }
  }

  // Compute bounding box for hub & minimap rendering
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const sp of samples) {
    if (sp.x < minX) minX = sp.x;
    if (sp.x > maxX) maxX = sp.x;
    if (sp.y < minY) minY = sp.y;
    if (sp.y > maxY) maxY = sp.y;
  }

  return {
    id: def.id,
    name: def.name,
    tag: def.tag,
    subtitle: def.subtitle,
    halfWidth: def.halfWidth,
    totalLength,
    samples,
    checkpoints,
    corners,
    boostPads,
    scenery,
    theme: def.theme,
    bounds: { minX, maxX, minY, maxY },
  };
}

export function sampleTrackAtS(track, s) {
  const len = track.totalLength;
  const wrapped = ((s % len) + len) % len;
  const fIdx = (wrapped / len) * track.samples.length;
  const i0 = Math.floor(fIdx) % track.samples.length;
  const i1 = (i0 + 1) % track.samples.length;
  const frac = fIdx - Math.floor(fIdx);
  const a = track.samples[i0];
  const b = track.samples[i1];
  const tx = a.tx + (b.tx - a.tx) * frac;
  const ty = a.ty + (b.ty - a.ty) * frac;
  const tLen = Math.hypot(tx, ty) || 1;
  return {
    x: a.x + (b.x - a.x) * frac,
    y: a.y + (b.y - a.y) * frac,
    tx: tx / tLen,
    ty: ty / tLen,
    nx: -(ty / tLen),
    ny: tx / tLen,
    s: wrapped,
    curvature: a.curvature + (b.curvature - a.curvature) * frac,
    index: i0,
  };
}

export function projectOntoTrack(track, x, y, hintIndex = -1) {
  const samples = track.samples;
  const count = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex >= 0 && hintIndex < count) {
    for (let offset = -24; offset <= 24; offset++) {
      const idx = wrapIndex(hintIndex + offset, count);
      const dx = x - samples[idx].x;
      const dy = y - samples[idx].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }
  }

  // Fallback full scan if far from hint
  if (hintIndex < 0 || bestDistSq > 260 * 260) {
    for (let idx = 0; idx < count; idx++) {
      const dx = x - samples[idx].x;
      const dy = y - samples[idx].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }
  }

  const sp = samples[bestIdx];
  const dx = x - sp.x;
  const dy = y - sp.y;
  const along = dx * sp.tx + dy * sp.ty;
  const lateral = dx * sp.nx + dy * sp.ny;
  const s = ((sp.s + along) % track.totalLength + track.totalLength) % track.totalLength;
  return {
    index: bestIdx,
    s,
    lateral,
    sample: sp,
  };
}

export function getCornerNear(track, s) {
  let best = track.corners[0];
  let bestDiff = Infinity;
  for (const corner of track.corners) {
    let diff = Math.abs(corner.s - s);
    if (diff > track.totalLength * 0.5) diff = track.totalLength - diff;
    if (diff < bestDiff) {
      bestDiff = diff;
      best = corner;
    }
  }
  return bestDiff < track.totalLength * 0.11 ? best : null;
}

const TRACK_DEFS = [
  {
    id: 'aurora',
    name: 'Aurora Coast',
    tag: 'FLOWING COAST',
    subtitle: 'High-speed fjord sweepers & Breakwater Hairpin',
    halfWidth: 118,
    scenerySeed: 101,
    controlPoints: [
      [-650, 580],
      [50, 580],
      [720, 560],
      [1080, 340],
      [1050, -40],
      [720, -480],
      [200, -640],
      [-360, -640],
      [-720, -460],
      [-620, -180],
      [-160, -140],
      [80, 110],
      [-380, 220],
      [-940, 160],
      [-1080, 420],
    ],
    corners: [
      { name: 'Fjord Sweep', t: 0.14 },
      { name: 'Tide Straight', t: 0.28 },
      { name: 'North Overlook', t: 0.44 },
      { name: 'Breakwater Hairpin', t: 0.65 },
      { name: 'Lighthouse Esses', t: 0.79 },
      { name: 'Aurora Final', t: 0.91 },
    ],
    padFractions: [0.225, 0.242, 0.260, 0.278, 0.296, 0.314, 0.332],
    theme: {
      ground: '#12272e',
      groundAccent: '#18363e',
      water: '#0c2d48',
      kerbA: '#ff355e',
      kerbB: '#f4f8ff',
      props: ['pine', 'pine', 'rock', 'stand'],
    },
  },
  {
    id: 'harbor',
    name: 'Harbor Hairpins',
    tag: 'TIGHT TECHNICAL',
    subtitle: 'Dockside 180s demanding early braking',
    halfWidth: 108,
    scenerySeed: 202,
    controlPoints: [
      [-680, 560],
      [80, 560],
      [780, 560],
      [1040, 360],
      [860, 60],
      [280, 120],
      [220, -180],
      [780, -320],
      [820, -660],
      [160, -660],
      [-320, -460],
      [-520, -140],
      [-960, -140],
      [-1020, 340],
    ],
    corners: [
      { name: 'Quay Hairpin', t: 0.19 },
      { name: 'Gantry Switch', t: 0.30 },
      { name: 'Drydock Bend', t: 0.43 },
      { name: 'Crane Hairpin', t: 0.56 },
      { name: 'Slipway Chicane', t: 0.75 },
      { name: 'Harbor Return', t: 0.90 },
    ],
    padFractions: [0.045, 0.065, 0.085, 0.105, 0.125, 0.145],
    theme: {
      ground: '#1b2230',
      groundAccent: '#252e40',
      water: '#10253a',
      kerbA: '#ffb81c',
      kerbB: '#182131',
      props: ['container', 'crane', 'stand', 'rock'],
    },
  },
  {
    id: 'summit',
    name: 'Summit Switchbacks',
    tag: 'ELEVATION PASS',
    subtitle: 'Alpine contour cliffs & blind ridge crests',
    halfWidth: 112,
    scenerySeed: 303,
    controlPoints: [
      [-620, 580],
      [120, 580],
      [760, 520],
      [1080, 220],
      [620, 40],
      [960, -280],
      [580, -640],
      [-40, -660],
      [-620, -560],
      [-980, -300],
      [-480, -40],
      [-1020, 200],
      [-940, 460],
    ],
    corners: [
      { name: 'Timber Climb', t: 0.15 },
      { name: 'Cairn Switchback', t: 0.27 },
      { name: 'Ridge Crest', t: 0.44 },
      { name: 'Overlook Hairpin', t: 0.62 },
      { name: 'Glacier Sweep', t: 0.75 },
      { name: 'Summit Drop', t: 0.90 },
    ],
    padFractions: [0.425, 0.445, 0.465, 0.485, 0.505, 0.525],
    theme: {
      ground: '#1d2633',
      groundAccent: '#273445',
      water: '#162030',
      kerbA: '#22e5ff',
      kerbB: '#f4f8ff',
      props: ['pine', 'rock', 'ridge', 'stand'],
    },
  },
];

export const TRACKS = TRACK_DEFS.map(buildTrack);
