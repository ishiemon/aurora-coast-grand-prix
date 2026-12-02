// Canvas 2D renderer for Aurora Coast Grand Prix:
// - Rich world view (themed terrain, scenery, asphalt, kerbs, boost pads, skid marks, 4 car silhouettes)
// - Edge-only motorsport HUD (big readable type at 768px+ width, unobstructed center road)
// - Grand Prix Hub (3 circuit maps, 8-machine roster with stat bars, live-computed scale sign)
// - Results Judgment Screen (podium, top-5 position-transition graph, deciding moves, letter grade)

import {
  CAR_SIZE,
  FONT,
  MONO_FONT,
  PALETTE,
  RACE_EVENTS,
  SCREEN_HUB,
  SCREEN_PAUSED,
  SCREEN_PLAY,
  SCREEN_RESULTS,
  TOTAL_LAPS,
  VIEW,
} from './config.js';
import { CARS } from './cars.js';
import { getCornerNear, TRACKS } from './tracks.js';

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fillRoundRect(ctx, x, y, w, h, r, fill, stroke = null, lineWidth = 1.5) {
  roundRectPath(ctx, x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '--:--.--';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}

/** Draw a detailed top-down car centered at (0, 0) facing +X, sized to length x width. */
function drawCarSprite(ctx, carDef, length, width, opts = {}) {
  const L = length;
  const W = width;
  const hl = L * 0.5;
  const hw = W * 0.5;
  const steer = opts.steer ?? 0;

  // Drop shadow
  ctx.save();
  ctx.translate(3, 5);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  roundRectPath(ctx, -hl, -hw, L, W, 9);
  ctx.fill();
  ctx.restore();

  // Four tyres (front pair turn with steering input)
  const wheelW = L * 0.20;
  const wheelH = W * 0.22;
  const wheelPositions = [
    { x: -hl * 0.54, y: -hw - 1.5, angle: 0 },
    { x: -hl * 0.54, y: hw + 1.5, angle: 0 },
    { x: hl * 0.52, y: -hw - 1.5, angle: steer * 0.34 },
    { x: hl * 0.52, y: hw + 1.5, angle: steer * 0.34 },
  ];
  ctx.fillStyle = '#0e1117';
  for (const wp of wheelPositions) {
    ctx.save();
    ctx.translate(wp.x, wp.y);
    ctx.rotate(wp.angle);
    roundRectPath(ctx, -wheelW * 0.5, -wheelH * 0.5, wheelW, wheelH, 2.5);
    ctx.fill();
    ctx.restore();
  }

  // Boost exhaust glow
  if (opts.boosting) {
    ctx.save();
    const grad = ctx.createLinearGradient(-hl, 0, -hl - L * 0.55, 0);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.35, '#22e5ff');
    grad.addColorStop(1, 'rgba(34, 229, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-hl + 2, -hw * 0.42);
    ctx.lineTo(-hl - L * 0.56, 0);
    ctx.lineTo(-hl + 2, hw * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  const sil = carDef.silhouette || 'gt';

  // Main chassis silhouette
  ctx.beginPath();
  if (sil === 'wedge') {
    ctx.moveTo(-hl, -hw * 0.92);
    ctx.lineTo(hl * 0.15, -hw * 0.95);
    ctx.lineTo(hl, -hw * 0.42);
    ctx.lineTo(hl, hw * 0.42);
    ctx.lineTo(hl * 0.15, hw * 0.95);
    ctx.lineTo(-hl, hw * 0.92);
  } else if (sil === 'open') {
    ctx.moveTo(-hl * 0.92, -hw * 0.72);
    ctx.lineTo(hl * 0.1, -hw * 0.78);
    ctx.lineTo(hl * 0.55, -hw * 0.35);
    ctx.lineTo(hl, -hw * 0.24);
    ctx.lineTo(hl, hw * 0.24);
    ctx.lineTo(hl * 0.55, hw * 0.35);
    ctx.lineTo(hl * 0.1, hw * 0.78);
    ctx.lineTo(-hl * 0.92, hw * 0.72);
  } else if (sil === 'interceptor') {
    ctx.moveTo(-hl, -hw * 0.84);
    ctx.lineTo(-hl * 0.3, -hw);
    ctx.lineTo(hl * 0.48, -hw * 0.88);
    ctx.lineTo(hl, -hw * 0.54);
    ctx.lineTo(hl, hw * 0.54);
    ctx.lineTo(hl * 0.48, hw * 0.88);
    ctx.lineTo(-hl * 0.3, hw);
    ctx.lineTo(-hl, hw * 0.84);
  } else {
    // 'gt' muscular touring silhouette
    ctx.moveTo(-hl, -hw * 0.88);
    ctx.lineTo(hl * 0.72, -hw * 0.92);
    ctx.quadraticCurveTo(hl, -hw * 0.75, hl, 0);
    ctx.quadraticCurveTo(hl, hw * 0.75, hl * 0.72, hw * 0.92);
    ctx.lineTo(-hl, hw * 0.88);
  }
  ctx.closePath();
  ctx.fillStyle = carDef.primary;
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(255,255,255,0.48)';
  ctx.stroke();

  // Secondary center racing stripe
  ctx.fillStyle = carDef.secondary;
  roundRectPath(ctx, -hl * 0.86, -hw * 0.28, L * 0.82, W * 0.28, 3);
  ctx.fill();

  // Front wing for open-wheelers / splitter accent
  if (sil === 'open') {
    fillRoundRect(ctx, hl * 0.72, -hw * 1.02, L * 0.16, W * 1.02, 2, carDef.secondary);
  } else {
    fillRoundRect(ctx, hl * 0.80, -hw * 0.70, L * 0.12, W * 0.70, 2, carDef.accent);
  }

  // Rear aero wing
  fillRoundRect(ctx, -hl - 1, -hw * 0.96, L * 0.15, W * 0.96, 2, carDef.secondary, carDef.accent, 1);

  // Cockpit canopy
  ctx.fillStyle = '#0f1826';
  roundRectPath(ctx, -hl * 0.30, -hw * 0.44, L * 0.42, W * 0.44, 5);
  ctx.fill();
  ctx.fillStyle = 'rgba(130, 215, 255, 0.38)';
  roundRectPath(ctx, -hl * 0.10, -hw * 0.34, L * 0.18, W * 0.34, 3);
  ctx.fill();

  // Headlights
  ctx.fillStyle = '#fff9d6';
  ctx.fillRect(hl * 0.84, -hw * 0.68, L * 0.09, W * 0.16);
  ctx.fillRect(hl * 0.84, hw * 0.52, L * 0.09, W * 0.16);

  // Brake lights
  ctx.fillStyle = opts.braking ? '#ff294b' : '#701425';
  ctx.fillRect(-hl + 1, -hw * 0.68, L * 0.06, W * 0.20);
  ctx.fillRect(-hl + 1, hw * 0.48, L * 0.06, W * 0.20);
}

/** Draw a closed-loop track mini-map inside a box. */
function drawTrackOutline(ctx, track, box, opts = {}) {
  const b = track.bounds;
  const pad = opts.pad ?? 12;
  const spanX = Math.max(1, b.maxX - b.minX);
  const spanY = Math.max(1, b.maxY - b.minY);
  const scale = Math.min((box.w - pad * 2) / spanX, (box.h - pad * 2) / spanY);
  const cx = box.x + box.w * 0.5;
  const cy = box.y + box.h * 0.5;
  const midX = (b.minX + b.maxX) * 0.5;
  const midY = (b.minY + b.maxY) * 0.5;

  const mapX = (wx) => cx + (wx - midX) * scale;
  const mapY = (wy) => cy + (wy - midY) * scale;

  ctx.beginPath();
  for (let i = 0; i < track.samples.length; i++) {
    const sp = track.samples[i];
    const px = mapX(sp.x);
    const py = mapY(sp.y);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = opts.outerWidth ?? 9;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.stroke();

  ctx.lineWidth = opts.innerWidth ?? 5;
  ctx.strokeStyle = opts.stroke ?? '#3c506b';
  ctx.stroke();

  // Start/finish tick
  const s0 = track.samples[0];
  const sx = mapX(s0.x);
  const sy = mapY(s0.y);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(sx - s0.nx * 7, sy - s0.ny * 7);
  ctx.lineTo(sx + s0.nx * 7, sy + s0.ny * 7);
  ctx.stroke();

  return { mapX, mapY };
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let layoutButtons = [];

  function syncCanvasSize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = canvas.clientWidth || VIEW.width;
    const ch = canvas.clientHeight || VIEW.height;
    const targetW = Math.round(cw * dpr);
    const targetH = Math.round(ch * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const scale = Math.min(cw / VIEW.width, ch / VIEW.height);
    const offX = (cw - VIEW.width * scale) * 0.5;
    const offY = (ch - VIEW.height * scale) * 0.5;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PALETTE.bgDeep;
    ctx.fillRect(0, 0, cw, ch);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offX, dpr * offY);
    ctx.beginPath();
    ctx.rect(0, 0, VIEW.width, VIEW.height);
    ctx.clip();
  }

  function drawSceneryProp(prop) {
    ctx.save();
    ctx.translate(prop.x, prop.y);
    ctx.rotate(prop.angle);
    const s = prop.size;
    if (prop.kind === 'pine') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.arc(4, 5, s * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = prop.tone > 0.5 ? '#1c4d3e' : '#245e49';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.70, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d765b';
      ctx.beginPath();
      ctx.arc(-s * 0.12, -s * 0.12, s * 0.42, 0, Math.PI * 2);
      ctx.fill();
    } else if (prop.kind === 'rock' || prop.kind === 'ridge') {
      ctx.fillStyle = prop.kind === 'ridge' ? '#36465c' : '#2f3b4a';
      ctx.beginPath();
      ctx.moveTo(-s * 0.8, -s * 0.3);
      ctx.lineTo(0, -s * 0.75);
      ctx.lineTo(s * 0.85, -s * 0.15);
      ctx.lineTo(s * 0.55, s * 0.65);
      ctx.lineTo(-s * 0.65, s * 0.55);
      ctx.closePath();
      ctx.fill();
    } else if (prop.kind === 'container') {
      const colors = ['#d94e4e', '#2f80ed', '#e69b24', '#27ae60'];
      fillRoundRect(ctx, -s * 1.1, -s * 0.45, s * 2.2, s * 0.9, 2, colors[Math.floor(prop.tone * 4) % 4], 'rgba(255,255,255,0.2)', 1);
    } else if (prop.kind === 'crane') {
      fillRoundRect(ctx, -s * 1.3, -s * 0.25, s * 2.6, s * 0.5, 2, '#d48b1c');
      fillRoundRect(ctx, -s * 0.4, -s * 0.55, s * 0.8, s * 1.1, 2, '#3a4659');
    } else {
      // grandstand
      fillRoundRect(ctx, -s * 1.4, -s * 0.55, s * 2.8, s * 1.1, 4, '#273549', 'rgba(255,255,255,0.22)', 1.5);
      ctx.fillStyle = '#3d516e';
      ctx.fillRect(-s * 1.2, -s * 0.32, s * 2.4, s * 0.18);
      ctx.fillRect(-s * 1.2, s * 0.08, s * 2.4, s * 0.18);
    }
    ctx.restore();
  }

  function drawWorldScene(state) {
    const track = TRACKS[state.trackIndex];
    const cam = state.camera;

    // Background theme
    ctx.fillStyle = track.theme.ground;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    ctx.save();
    ctx.translate(VIEW.width * 0.5, VIEW.height * 0.5);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // Coastal water / alpine contour bands in world space
    ctx.fillStyle = track.theme.water;
    ctx.beginPath();
    ctx.ellipse(1200, 700, 900, 560, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-1100, -700, 750, 480, -0.3, 0, Math.PI * 2);
    ctx.fill();

    // Subtle ground grid / contour rings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.lineWidth = 2;
    for (let gx = -1600; gx <= 1600; gx += 320) {
      ctx.beginPath();
      ctx.moveTo(gx, -1200);
      ctx.lineTo(gx, 1200);
      ctx.stroke();
    }
    for (let gy = -1200; gy <= 1200; gy += 320) {
      ctx.beginPath();
      ctx.moveTo(-1600, gy);
      ctx.lineTo(1600, gy);
      ctx.stroke();
    }

    // Scenery props outside track
    for (const prop of track.scenery) {
      if (Math.abs(prop.x - cam.x) > 650 || Math.abs(prop.y - cam.y) > 450) continue;
      drawSceneryProp(prop);
    }

    // Build closed track center path
    const traceTrackPath = () => {
      ctx.beginPath();
      for (let i = 0; i < track.samples.length; i++) {
        const sp = track.samples[i];
        if (i === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      }
      ctx.closePath();
    };

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Guardrail outer barrier wall
    traceTrackPath();
    ctx.lineWidth = track.halfWidth * 2 + 148;
    ctx.strokeStyle = '#324259';
    ctx.stroke();

    // Run-off shoulder
    traceTrackPath();
    ctx.lineWidth = track.halfWidth * 2 + 128;
    ctx.strokeStyle = PALETTE.shoulder;
    ctx.stroke();

    // Painted kerbs along curved track segments
    for (let i = 0; i < track.samples.length; i++) {
      const a = track.samples[i];
      const b = track.samples[(i + 1) % track.samples.length];
      if (Math.abs(a.curvature) < 0.0014) continue;
      const kerbColor = i % 2 === 0 ? track.theme.kerbA : track.theme.kerbB;
      ctx.strokeStyle = kerbColor;
      ctx.lineWidth = 14;
      for (const side of [-1, 1]) {
        const off = (track.halfWidth + 4) * side;
        ctx.beginPath();
        ctx.moveTo(a.x + a.nx * off, a.y + a.ny * off);
        ctx.lineTo(b.x + b.nx * off, b.y + b.ny * off);
        ctx.stroke();
      }
    }

    // Main asphalt road
    traceTrackPath();
    ctx.lineWidth = track.halfWidth * 2;
    ctx.strokeStyle = PALETTE.asphalt;
    ctx.stroke();

    // Subtle inner racing groove
    traceTrackPath();
    ctx.lineWidth = track.halfWidth * 1.1;
    ctx.strokeStyle = 'rgba(15, 20, 30, 0.25)';
    ctx.stroke();

    // Dashed centerline guide
    traceTrackPath();
    ctx.save();
    ctx.setLineDash([28, 36]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.stroke();
    ctx.restore();

    // Start / Finish chequered line + gantry pillars
    const sf = track.samples[0];
    ctx.save();
    ctx.translate(sf.x, sf.y);
    ctx.rotate(Math.atan2(sf.ty, sf.tx));
    const rows = 2;
    const cols = 12;
    const cellW = 14;
    const cellH = (track.halfWidth * 2) / cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#121722';
        ctx.fillRect((r - 1) * cellW, -track.halfWidth + c * cellH, cellW, cellH);
      }
    }
    // Overhead gantry bar
    fillRoundRect(ctx, -6, -track.halfWidth - 18, 12, track.halfWidth * 2 + 36, 3, 'rgba(16, 26, 44, 0.85)', '#22e5ff', 1.5);
    ctx.restore();

    // Boost pads: sleek recessed pads embedded flush into the road surface
    const tideLit = state.activeEvent && state.activeEvent.id === 'tide_gate';
    for (const pad of track.boostPads) {
      ctx.save();
      ctx.translate(pad.x, pad.y);
      ctx.rotate(Math.atan2(pad.ty, pad.tx));
      const padL = 54;
      const padW = 22;
      if (tideLit) {
        // Tight longitudinal surface sheen along the asphalt strip (not a giant floating halo)
        const sheen = ctx.createLinearGradient(-padL * 0.85, 0, padL * 0.85, 0);
        sheen.addColorStop(0, 'rgba(34, 229, 255, 0)');
        sheen.addColorStop(0.5, 'rgba(34, 229, 255, 0.28)');
        sheen.addColorStop(1, 'rgba(34, 229, 255, 0)');
        ctx.fillStyle = sheen;
        roundRectPath(ctx, -padL * 0.82, -padW * 0.78, padL * 1.64, padW * 1.56, 6);
        ctx.fill();
      }
      // Dark recessed tarmac slot
      fillRoundRect(
        ctx,
        -padL * 0.5,
        -padW * 0.5,
        padL,
        padW,
        3,
        tideLit ? 'rgba(12, 46, 66, 0.88)' : 'rgba(20, 28, 40, 0.65)',
        tideLit ? 'rgba(34, 229, 255, 0.75)' : 'rgba(120, 155, 195, 0.28)',
        1.2,
      );
      // Glowing side rails flush with road
      ctx.fillStyle = tideLit ? '#22e5ff' : 'rgba(90, 125, 165, 0.45)';
      ctx.fillRect(-padL * 0.46, -padW * 0.5 + 1.5, padL * 0.92, 2);
      ctx.fillRect(-padL * 0.46, padW * 0.5 - 3.5, padL * 0.92, 2);
      // Three crisp surface-painted forward chevrons
      ctx.strokeStyle = tideLit ? '#aef9ff' : '#58789c';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const cx of [-14, 0, 14]) {
        ctx.beginPath();
        ctx.moveTo(cx - 5, -6);
        ctx.lineTo(cx + 3, 0);
        ctx.lineTo(cx - 5, 6);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Skid marks
    ctx.lineWidth = 4.2;
    for (const sk of state.skidMarks) {
      ctx.strokeStyle = `rgba(12, 14, 20, ${sk.alpha})`;
      ctx.beginPath();
      ctx.moveTo(sk.x1, sk.y1);
      ctx.lineTo(sk.x2, sk.y2);
      ctx.stroke();
    }

    // Particles drawn BEFORE cars (exhaust streaks, tyre smoke) so they never obscure car bodies or name badges
    for (const p of state.particles) {
      const a = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = p.streak ? a * 0.78 : a * 0.68;
      if (p.streak) {
        const spd = Math.hypot(p.vx, p.vy) || 1;
        const ux = p.vx / spd;
        const uy = p.vy / spd;
        const len = Math.max(8, p.size * 5.2 * a);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.4, p.size * 0.72);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - ux * len, p.y - uy * len);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.65 + (1 - a) * 0.55), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // All 8 cars
    for (const car of state.cars) {
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.angle);
      drawCarSprite(ctx, car, CAR_SIZE.length, CAR_SIZE.width, {
        steer: car.steerVisual,
        braking: car.braking,
        boosting: car.boostTimer > 0,
      });
      ctx.restore();
    }

    // Safety Drone visual ahead of P1 when active
    if (state.activeEvent && state.activeEvent.id === 'safety_drone') {
      const leader = state.cars.find((c) => c.position === 1) ?? state.cars[0];
      const dx = leader.x + Math.cos(leader.angle) * 115;
      const dy = leader.y + Math.sin(leader.angle) * 115;
      ctx.fillStyle = 'rgba(255, 184, 28, 0.16)';
      ctx.beginPath();
      ctx.arc(dx, dy, 46, 0, Math.PI * 2);
      ctx.fill();
      fillRoundRect(ctx, dx - 16, dy - 10, 32, 20, 6, '#141e30', '#ffb81c', 2);
      ctx.fillStyle = '#ffb81c';
      ctx.beginPath();
      ctx.arc(dx, dy, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Screen-space speed motion streaks (especially vivid at high speed or Tide Gate!)
    const player = state.cars[state.playerIndex];
    const streakIntensity = (player.boostTimer > 0 || tideLit)
      ? 1.0
      : Math.max(0, (player.speed - 380) / 260);
    if (streakIntensity > 0.05) {
      ctx.save();
      const count = tideLit ? 36 : 20;
      ctx.lineWidth = tideLit ? 2.6 : 2.0;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + state.raceTime * 0.35;
        const rInner = 340 + ((i * 53) % 140);
        const rOuter = rInner + 110 + streakIntensity * 145;
        ctx.strokeStyle = tideLit
          ? `rgba(34, 229, 255, ${0.24 * streakIntensity})`
          : `rgba(220, 240, 255, ${0.14 * streakIntensity})`;
        ctx.beginPath();
        ctx.moveTo(VIEW.width * 0.5 + Math.cos(ang) * rInner, VIEW.height * 0.5 + Math.sin(ang) * rInner);
        ctx.lineTo(VIEW.width * 0.5 + Math.cos(ang) * rOuter, VIEW.height * 0.5 + Math.sin(ang) * rOuter);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Screen-space driver name callouts: never clip viewport edges, HUD panels, cars, or other labels
    const hudRects = [
      { x: 14, y: 12, w: 248, h: 124 },
      { x: VIEW.width - 246, y: 12, w: 234, h: 242 },
      { x: 14, y: VIEW.height - 160, w: 254, h: 148 },
      { x: VIEW.width - 272, y: VIEW.height - 140, w: 260, h: 128 },
    ];
    if (state.bannerTimer > 0 && state.bannerHeadline) {
      const bw = 754;
      hudRects.push({ x: (VIEW.width - bw) * 0.5, y: 12, w: bw, h: 104 });
    }
    const rectOverlapArea = (a, b) => {
      const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
      const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      return ox * oy;
    };

    const carScreenInfo = state.cars.map((car) => {
      const sx = VIEW.width * 0.5 + (car.x - cam.x) * cam.zoom;
      const sy = VIEW.height * 0.5 + (car.y - cam.y) * cam.zoom;
      const ac = Math.abs(Math.cos(car.angle));
      const as = Math.abs(Math.sin(car.angle));
      const rx = (ac * CAR_SIZE.length * 0.5 + as * CAR_SIZE.width * 0.5) * cam.zoom + 6;
      const ry = (as * CAR_SIZE.length * 0.5 + ac * CAR_SIZE.width * 0.5) * cam.zoom + 6;
      return { car, sx, sy, rx, ry, box: { x: sx - rx, y: sy - ry, w: rx * 2, h: ry * 2 } };
    });

    // Place player & arch-rival labels first, then other visible cars
    const orderedInfo = [...carScreenInfo].sort((a, b) => {
      const pa = a.car.isPlayer ? 0 : a.car.isRival ? 1 : 2;
      const pb = b.car.isPlayer ? 0 : b.car.isRival ? 1 : 2;
      return pa - pb || a.car.position - b.car.position;
    });

    const pillH = 26;
    const placedPills = [];
    ctx.font = `800 14px ${FONT}`;
    ctx.textAlign = 'center';

    for (const info of orderedInfo) {
      const { car, sx, sy, rx, ry } = info;
      // Only label cars clearly visible inside the viewport
      if (sx < 40 || sx > VIEW.width - 40 || sy < 40 || sy > VIEW.height - 40) continue;
      // Skip cars mostly hidden behind a HUD panel
      const carCenterInHud = hudRects.some((h) => sx >= h.x && sx <= h.x + h.w && sy >= h.y && sy <= h.y + h.h);
      if (carCenterInHud) continue;

      const label = car.isPlayer ? 'YOU' : car.isRival ? `${car.shortName} · RIVAL` : car.shortName;
      const tw = Math.ceil(ctx.measureText(label).width) + 20;

      const candidates = [
        { x: sx - tw * 0.5, y: sy - ry - pillH - 6 },
        { x: sx - tw * 0.5, y: sy + ry + 6 },
        { x: sx + rx + 8, y: sy - pillH * 0.5 },
        { x: sx - rx - tw - 8, y: sy - pillH * 0.5 },
        { x: sx + rx + 6, y: sy - ry - pillH * 0.3 },
        { x: sx - rx - tw - 6, y: sy - ry - pillH * 0.3 },
        { x: sx + rx + 6, y: sy + ry - pillH * 0.7 },
        { x: sx - rx - tw - 6, y: sy + ry - pillH * 0.7 },
        { x: sx - tw * 0.5, y: sy - ry - pillH - 36 },
        { x: sx - tw * 0.5, y: sy + ry + 36 },
      ];

      let bestCand = null;
      let bestPenalty = Infinity;
      for (let ci = 0; ci < candidates.length; ci++) {
        const cx = Math.max(12, Math.min(VIEW.width - 12 - tw, candidates[ci].x));
        const cy = Math.max(12, Math.min(VIEW.height - 12 - pillH, candidates[ci].y));
        const rect = { x: cx - 3, y: cy - 3, w: tw + 6, h: pillH + 6 };
        let penalty = ci * 0.5;
        for (const h of hudRects) penalty += rectOverlapArea(rect, h) * 100;
        for (const p of placedPills) penalty += rectOverlapArea(rect, p) * 120;
        for (const other of carScreenInfo) penalty += rectOverlapArea(rect, other.box) * 12;
        if (penalty < bestPenalty) {
          bestPenalty = penalty;
          bestCand = { x: cx, y: cy, w: tw, h: pillH };
          if (penalty < 10) break;
        }
      }

      if (!bestCand) continue;
      placedPills.push(bestCand);

      fillRoundRect(
        ctx,
        bestCand.x,
        bestCand.y,
        bestCand.w,
        bestCand.h,
        7,
        car.isPlayer ? 'rgba(9, 44, 66, 0.94)' : car.isRival ? 'rgba(66, 12, 28, 0.94)' : 'rgba(11, 19, 34, 0.90)',
        car.isPlayer ? '#22e5ff' : car.isRival ? '#ff355e' : 'rgba(255,255,255,0.34)',
        1.6,
      );
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, bestCand.x + bestCand.w * 0.5, bestCand.y + 18);
    }
    ctx.textAlign = 'left';
  }

  function drawRacingHUD(state) {
    const track = TRACKS[state.trackIndex];
    const player = state.cars[state.playerIndex];
    const corner = getCornerNear(track, player.s);

    // 1) Top-Left: Position, Lap, and Named Corner
    fillRoundRect(ctx, 18, 16, 238, 114, 12, PALETTE.panel, PALETTE.panelBorder, 1.5);
    ctx.textAlign = 'left';
    ctx.font = `900 42px ${FONT}`;
    ctx.fillStyle = player.position === 1 ? PALETTE.amber : PALETTE.cyan;
    ctx.fillText(`P${player.position}`, 34, 60);
    ctx.font = `700 20px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(`/ ${state.cars.length}`, 96, 58);

    ctx.font = `800 28px ${FONT}`;
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(`LAP ${player.lap}/${TOTAL_LAPS}`, 34, 96);

    ctx.font = `700 13px ${FONT}`;
    ctx.fillStyle = corner ? PALETTE.cyan : PALETTE.muted;
    ctx.fillText((corner ? corner.name : track.name).toUpperCase(), 34, 118);

    // 2) Top-Right: Compact 8-car Standings Tower
    const towerW = 224;
    const towerX = VIEW.width - towerW - 18;
    fillRoundRect(ctx, towerX, 16, towerW, 232, 12, PALETTE.panel, PALETTE.panelBorder, 1.5);
    ctx.font = `800 12px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('STANDINGS', towerX + 14, 35);

    const sorted = [...state.cars].sort((a, b) => a.position - b.position);
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i];
      const ry = 46 + i * 24;
      if (c.isPlayer) {
        fillRoundRect(ctx, towerX + 8, ry - 3, towerW - 16, 21, 5, 'rgba(34, 229, 255, 0.20)', 'rgba(34, 229, 255, 0.55)', 1);
      } else if (c.isRival) {
        fillRoundRect(ctx, towerX + 8, ry - 3, towerW - 16, 21, 5, 'rgba(255, 53, 94, 0.16)');
      }
      ctx.fillStyle = c.primary;
      ctx.fillRect(towerX + 14, ry + 1, 5, 13);

      ctx.font = `800 13px ${MONO_FONT}`;
      ctx.fillStyle = PALETTE.muted;
      ctx.fillText(`${c.position}`, towerX + 26, ry + 12);

      ctx.font = `800 14px ${FONT}`;
      ctx.fillStyle = c.isPlayer ? '#ffffff' : c.isRival ? '#ff9db1' : PALETTE.text;
      ctx.fillText(c.shortName, towerX + 46, ry + 12);

      ctx.textAlign = 'right';
      ctx.font = `700 11px ${FONT}`;
      ctx.fillStyle = c.isPlayer ? PALETTE.cyan : c.isRival ? PALETTE.crimson : PALETTE.muted;
      ctx.fillText(c.isPlayer ? 'YOU' : c.isRival ? 'RIVAL' : c.number, towerX + towerW - 14, ry + 12);
      ctx.textAlign = 'left';
    }

    // 3) Top-Center: Event / Rivalry Banner (40px+ headline + clear commentary sentence)
    if (state.bannerTimer > 0 && state.bannerHeadline) {
      const bw = 746;
      const bx = (VIEW.width - bw) * 0.5;
      fillRoundRect(ctx, bx, 16, bw, 94, 12, 'rgba(8, 15, 28, 0.93)', state.bannerColor, 2.2);
      ctx.textAlign = 'center';
      ctx.font = `900 40px ${FONT}`;
      ctx.fillStyle = state.bannerColor;
      ctx.fillText(state.bannerHeadline, VIEW.width * 0.5, 58, bw - 28);

      ctx.font = `700 16px ${FONT}`;
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(state.bannerCommentary, VIEW.width * 0.5, 90, bw - 32);
      ctx.textAlign = 'left';
    }

    // 4) Bottom-Left: Mini-map + Race Timer & Best Lap
    fillRoundRect(ctx, 18, VIEW.height - 154, 244, 138, 12, PALETTE.panel, PALETTE.panelBorder, 1.5);
    const mapBox = { x: 26, y: VIEW.height - 146, w: 122, h: 122 };
    const { mapX, mapY } = drawTrackOutline(ctx, track, mapBox, { outerWidth: 6, innerWidth: 3.5, pad: 10 });
    for (const c of state.cars) {
      ctx.fillStyle = c.primary;
      ctx.beginPath();
      ctx.arc(mapX(c.x), mapY(c.y), c.isPlayer ? 5 : 3.4, 0, Math.PI * 2);
      ctx.fill();
      if (c.isPlayer) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    ctx.font = `700 12px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('RACE TIME', 158, VIEW.height - 122);
    ctx.font = `800 18px ${MONO_FONT}`;
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(formatTime(state.raceTime), 158, VIEW.height - 99);

    ctx.font = `700 12px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('BEST LAP', 158, VIEW.height - 68);
    ctx.font = `800 17px ${MONO_FONT}`;
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillText(formatTime(player.bestLap), 158, VIEW.height - 45);

    // 5) Bottom-Right: Big Speed Readout + Boost Gauge
    const spdW = 248;
    const spdX = VIEW.width - spdW - 18;
    const spdY = VIEW.height - 134;
    fillRoundRect(ctx, spdX, spdY, spdW, 118, 12, PALETTE.panel, PALETTE.panelBorder, 1.5);
    ctx.textAlign = 'right';
    ctx.font = `900 54px ${MONO_FONT}`;
    ctx.fillStyle = player.boostTimer > 0 ? PALETTE.cyan : PALETTE.text;
    ctx.fillText(`${player.kmh}`, spdX + 168, spdY + 62);

    ctx.textAlign = 'left';
    ctx.font = `800 18px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('KM/H', spdX + 178, spdY + 60);

    // Boost meter bar
    const barX = spdX + 16;
    const barY = spdY + 82;
    const barW = spdW - 32;
    fillRoundRect(ctx, barX, barY, barW, 18, 6, 'rgba(255,255,255,0.10)');
    const boostFill = player.boostTimer > 0 ? (player.boostTimer / 1.85) : (player.boostMeter / 100);
    fillRoundRect(
      ctx,
      barX,
      barY,
      Math.max(8, barW * boostFill),
      18,
      6,
      player.boostTimer > 0 ? PALETTE.cyan : player.boostMeter >= 100 ? PALETTE.amber : '#3d8bff',
    );
    ctx.font = `800 11px ${FONT}`;
    ctx.fillStyle = '#07111d';
    ctx.fillText(
      player.boostTimer > 0 ? 'BOOST ACTIVE' : player.boostMeter >= 100 ? 'BOOST READY [SPACE]' : `BOOST ${Math.floor(player.boostMeter)}%`,
      barX + 8,
      barY + 13,
    );

    // 6) Countdown Gantry Overlay
    if (state.phase === 'countdown') {
      const gx = VIEW.width * 0.5 - 160;
      const gy = 140;
      fillRoundRect(ctx, gx, gy, 320, 128, 14, 'rgba(8, 14, 26, 0.92)', PALETTE.cyan, 2);
      const litCount = 4 - Math.ceil(state.countdownTimer);
      for (let i = 0; i < 3; i++) {
        const lx = gx + 70 + i * 90;
        const ly = gy + 44;
        ctx.beginPath();
        ctx.arc(lx, ly, 22, 0, Math.PI * 2);
        ctx.fillStyle = i < litCount ? PALETTE.crimson : '#262e3d';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.25)';
        ctx.stroke();
      }
      // Rev bar
      fillRoundRect(ctx, gx + 28, gy + 84, 264, 14, 5, 'rgba(255,255,255,0.12)');
      fillRoundRect(ctx, gx + 28, gy + 84, 264 * state.countdownRev, 14, 5, state.countdownRev > 0.55 ? PALETTE.emerald : PALETTE.amber);
      ctx.textAlign = 'center';
      ctx.font = `800 13px ${FONT}`;
      ctx.fillStyle = PALETTE.text;
      ctx.fillText('HOLD W / UP TO REV FOR LAUNCH', VIEW.width * 0.5, gy + 115);
      ctx.textAlign = 'left';
    }
  }

  function drawStatBar(x, y, w, label, value, color) {
    ctx.font = `800 12px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(label, x, y + 10);
    fillRoundRect(ctx, x + 38, y + 1, w - 38, 10, 4, 'rgba(255,255,255,0.10)');
    fillRoundRect(ctx, x + 38, y + 1, (w - 38) * (value / 100), 10, 4, color);
  }

  function drawHubScreen(state) {
    // Rich coastal navy gradient backdrop
    const bg = ctx.createLinearGradient(0, 0, VIEW.width, VIEW.height);
    bg.addColorStop(0, '#091322');
    bg.addColorStop(0.55, '#0e1d33');
    bg.addColorStop(1, '#08121f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    // Subtle diagonal decorative grid
    ctx.strokeStyle = 'rgba(34, 229, 255, 0.05)';
    ctx.lineWidth = 1.5;
    for (let x = -200; x < VIEW.width + 200; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 180, VIEW.height);
      ctx.stroke();
    }

    // Header + Live-computed Scale Sign
    const totalCorners = TRACKS.reduce((sum, t) => sum + t.corners.length, 0);
    const scaleLine = `${TRACKS.length} CIRCUITS  ·  ${CARS.length} MACHINES  ·  ${totalCorners} NAMED CORNERS  ·  ${RACE_EVENTS.length} LIVE EVENTS`;

    ctx.textAlign = 'left';
    ctx.font = `900 40px ${FONT}`;
    ctx.fillStyle = PALETTE.text;
    ctx.fillText('AURORA COAST GRAND PRIX', 32, 54);

    fillRoundRect(ctx, 32, 66, 650, 32, 8, 'rgba(34, 229, 255, 0.14)', PALETTE.cyan, 1.5);
    ctx.font = `800 15px ${MONO_FONT}`;
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillText(scaleLine, 48, 87);

    // Start Race CTA button
    const startBtn = { x: VIEW.width - 278, y: 26, w: 246, h: 66, action: 'start' };
    layoutButtons.push(startBtn);
    fillRoundRect(ctx, startBtn.x, startBtn.y, startBtn.w, startBtn.h, 12, PALETTE.cyan, '#ffffff', 2);
    ctx.textAlign = 'center';
    ctx.font = `900 24px ${FONT}`;
    ctx.fillStyle = '#06111c';
    ctx.fillText('START RACE', startBtn.x + startBtn.w * 0.5, startBtn.y + 34);
    ctx.font = `800 12px ${FONT}`;
    ctx.fillText('PRESS ENTER OR CLICK', startBtn.x + startBtn.w * 0.5, startBtn.y + 53);
    ctx.textAlign = 'left';

    // Section 1: 3 Circuit Select Cards
    ctx.font = `800 14px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('SELECT CIRCUIT (1-3)', 32, 122);

    const trackCardW = 392;
    const trackCardH = 196;
    const trackGap = 20;
    for (let i = 0; i < TRACKS.length; i++) {
      const tr = TRACKS[i];
      const cx = 32 + i * (trackCardW + trackGap);
      const cy = 132;
      const selected = i === state.trackIndex;
      layoutButtons.push({ x: cx, y: cy, w: trackCardW, h: trackCardH, action: 'track', index: i });

      fillRoundRect(
        ctx,
        cx,
        cy,
        trackCardW,
        trackCardH,
        12,
        selected ? 'rgba(20, 44, 72, 0.92)' : 'rgba(13, 24, 42, 0.86)',
        selected ? PALETTE.cyan : PALETTE.panelBorder,
        selected ? 2.5 : 1.5,
      );

      // Draw actual circuit shape
      drawTrackOutline(
        ctx,
        tr,
        { x: cx + 14, y: cy + 18, w: 152, h: 158 },
        { outerWidth: 11, innerWidth: 6, stroke: selected ? PALETTE.cyan : '#5d7ea6', pad: 12 },
      );

      const tx = cx + 178;
      const textMaxW = trackCardW - 194;
      ctx.font = `800 11px ${FONT}`;
      ctx.fillStyle = selected ? PALETTE.cyan : PALETTE.amber;
      ctx.fillText(tr.tag, tx, cy + 36);

      ctx.font = `900 20px ${FONT}`;
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(tr.name, tx, cy + 63, textMaxW);

      ctx.font = `600 13px ${FONT}`;
      ctx.fillStyle = PALETTE.muted;
      const words = tr.subtitle.split(' ');
      let line1 = '';
      let line2 = '';
      let onSecond = false;
      for (const w of words) {
        if (!onSecond && (line1 + ' ' + w).trim().length <= 24) {
          line1 = (line1 + ' ' + w).trim();
        } else {
          onSecond = true;
          line2 = (line2 + ' ' + w).trim();
        }
      }
      ctx.fillText(line1, tx, cy + 89, textMaxW);
      ctx.fillText(line2, tx, cy + 107, textMaxW);

      ctx.font = `700 13px ${MONO_FONT}`;
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(`${tr.corners.length} CORNERS · ${TOTAL_LAPS} LAPS`, tx, cy + 144);
      ctx.fillStyle = selected ? PALETTE.cyan : PALETTE.muted;
      ctx.fillText(selected ? '● SELECTED' : 'CLICK TO SELECT', tx, cy + 172);
    }

    // Section 2: 8-Machine Roster Grid (4x2)
    ctx.font = `800 14px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('SELECT MACHINE & RIVAL FIELD (8 MACHINES)', 32, 354);

    const cardW = 290;
    const cardH = 158;
    const gapX = 18;
    const gapY = 16;
    for (let i = 0; i < CARS.length; i++) {
      const car = CARS[i];
      const col = i % 4;
      const row = Math.floor(i / 4);
      const bx = 32 + col * (cardW + gapX);
      const by = 364 + row * (cardH + gapY);
      const selected = i === state.playerCarDefIndex;
      layoutButtons.push({ x: bx, y: by, w: cardW, h: cardH, action: 'car', index: i });

      fillRoundRect(
        ctx,
        bx,
        by,
        cardW,
        cardH,
        12,
        selected ? 'rgba(20, 44, 72, 0.94)' : 'rgba(13, 24, 42, 0.86)',
        selected ? PALETTE.cyan : car.isRival ? 'rgba(255, 53, 94, 0.55)' : PALETTE.panelBorder,
        selected ? 2.5 : 1.5,
      );

      // Rendered car preview
      ctx.save();
      ctx.translate(bx + 54, by + 50);
      ctx.rotate(-0.28);
      drawCarSprite(ctx, car, 64, 32, {});
      ctx.restore();

      // Badge
      if (selected || car.isRival) {
        const badgeText = selected ? 'YOUR RIDE' : 'ARCH RIVAL';
        const badgeCol = selected ? PALETTE.cyan : PALETTE.crimson;
        fillRoundRect(ctx, bx + cardW - 96, by + 10, 84, 20, 5, badgeCol);
        ctx.textAlign = 'center';
        ctx.font = `900 11px ${FONT}`;
        ctx.fillStyle = '#07101c';
        ctx.fillText(badgeText, bx + cardW - 54, by + 24);
        ctx.textAlign = 'left';
      }

      ctx.font = `900 19px ${FONT}`;
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(car.name, bx + 108, by + 48);

      ctx.font = `800 13px ${FONT}`;
      ctx.fillStyle = car.primary;
      ctx.fillText(`#${car.number} ${car.driver}`, bx + 108, by + 68, cardW - 118);

      drawStatBar(bx + 16, by + 92, cardW - 32, 'SPD', car.stats.speed, PALETTE.cyan);
      drawStatBar(bx + 16, by + 112, cardW - 32, 'ACC', car.stats.accel, PALETTE.emerald);
      drawStatBar(bx + 16, by + 132, cardW - 32, 'GRP', car.stats.grip, PALETTE.amber);
    }
  }

  function drawResultsScreen(state) {
    const track = TRACKS[state.trackIndex];
    const player = state.cars[state.playerIndex];
    const sorted = [...state.cars].sort((a, b) => a.position - b.position);

    const bg = ctx.createLinearGradient(0, 0, VIEW.width, VIEW.height);
    bg.addColorStop(0, '#091322');
    bg.addColorStop(1, '#0c182c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    // Header
    ctx.textAlign = 'left';
    ctx.font = `900 42px ${FONT}`;
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(`FINISH · P${player.position} AT ${track.name.toUpperCase()}`, 32, 56);
    ctx.font = `700 18px ${FONT}`;
    ctx.fillStyle = PALETTE.cyan;
    ctx.fillText(`${player.name} (${player.fullDriver})  ·  Total ${formatTime(player.finishTime)}  ·  Best Lap ${formatTime(player.bestLap)}  ·  Top ${player.topKmh} km/h`, 32, 84);

    // Big Grade Badge
    const gradeColors = { S: '#ffb81c', A: '#22e5ff', B: '#2ce69b', C: '#9ab0cb' };
    const gCol = gradeColors[state.grade] ?? PALETTE.cyan;
    fillRoundRect(ctx, VIEW.width - 178, 20, 146, 86, 14, 'rgba(13, 25, 44, 0.94)', gCol, 3);
    ctx.textAlign = 'center';
    ctx.font = `800 13px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('RACE GRADE', VIEW.width - 105, 42);
    ctx.font = `900 54px ${FONT}`;
    ctx.fillStyle = gCol;
    ctx.fillText(state.grade, VIEW.width - 105, 95);
    ctx.textAlign = 'left';

    // Left Panel: Podium (P1, P2, P3) + Full Order summary
    fillRoundRect(ctx, 32, 118, 520, 502, 14, PALETTE.panel, PALETTE.panelBorder, 1.5);
    ctx.font = `800 16px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('PODIUM & CLASSIFICATION', 52, 148);

    const podiumSlots = [
      { idx: 1, x: 54, y: 218, h: 182, label: 'P2' },
      { idx: 0, x: 214, y: 180, h: 220, label: 'P1' },
      { idx: 2, x: 374, y: 240, h: 160, label: 'P3' },
    ];
    for (const slot of podiumSlots) {
      const c = sorted[slot.idx];
      if (!c) continue;
      fillRoundRect(
        ctx,
        slot.x,
        slot.y,
        148,
        slot.h,
        10,
        c.isPlayer ? 'rgba(34, 229, 255, 0.18)' : 'rgba(255,255,255,0.06)',
        c.position === 1 ? PALETTE.amber : c.isPlayer ? PALETTE.cyan : 'rgba(255,255,255,0.2)',
        2,
      );
      ctx.save();
      ctx.translate(slot.x + 74, slot.y + 38);
      ctx.rotate(-0.2);
      drawCarSprite(ctx, c, 66, 33, {});
      ctx.restore();

      ctx.textAlign = 'center';
      ctx.font = `900 24px ${FONT}`;
      ctx.fillStyle = c.position === 1 ? PALETTE.amber : PALETTE.text;
      ctx.fillText(slot.label, slot.x + 74, slot.y + 82);

      ctx.font = `800 15px ${FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(c.shortName, slot.x + 74, slot.y + 105);

      ctx.font = `700 12px ${FONT}`;
      ctx.fillStyle = c.primary;
      ctx.fillText(c.name, slot.x + 74, slot.y + 123);

      ctx.font = `700 13px ${MONO_FONT}`;
      ctx.fillStyle = PALETTE.muted;
      ctx.fillText(formatTime(c.finishTime), slot.x + 74, slot.y + slot.h - 12);
      ctx.textAlign = 'left';
    }

    // P4..P8 compact list below podium
    for (let i = 3; i < sorted.length; i++) {
      const c = sorted[i];
      const ry = 420 + (i - 3) * 36;
      fillRoundRect(ctx, 52, ry, 480, 30, 6, c.isPlayer ? 'rgba(34,229,255,0.16)' : 'rgba(255,255,255,0.04)');
      ctx.fillStyle = c.primary;
      ctx.fillRect(62, ry + 6, 6, 18);
      ctx.font = `800 14px ${MONO_FONT}`;
      ctx.fillStyle = PALETTE.muted;
      ctx.fillText(`P${c.position}`, 78, ry + 20);
      ctx.font = `800 15px ${FONT}`;
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(`${c.fullDriver}  (${c.name})`, 116, ry + 20);
      ctx.textAlign = 'right';
      ctx.font = `700 14px ${MONO_FONT}`;
      ctx.fillStyle = PALETTE.muted;
      ctx.fillText(formatTime(c.finishTime), 518, ry + 20);
      ctx.textAlign = 'left';
    }

    // Right Top Panel: Position-Transition Graph (Top 5 Finishers across START, L1, L2, FIN)
    const gx = 576;
    const gy = 118;
    const gw = 672;
    const gh = 264;
    fillRoundRect(ctx, gx, gy, gw, gh, 14, PALETTE.panel, PALETTE.panelBorder, 1.5);
    ctx.font = `800 16px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('POSITION-TRANSITION GRAPH (TOP 5 FINISHERS)', gx + 20, gy + 30);

    const plotX = gx + 54;
    const plotY = gy + 54;
    const plotW = gw - 160;
    const plotH = gh - 92;
    const xLabels = ['START', 'LAP 1', 'LAP 2', 'FINISH'];
    for (let p = 1; p <= 8; p++) {
      const py = plotY + ((p - 1) / 7) * plotH;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotX, py);
      ctx.lineTo(plotX + plotW, py);
      ctx.stroke();
      ctx.font = `700 12px ${MONO_FONT}`;
      ctx.fillStyle = PALETTE.muted;
      ctx.fillText(`P${p}`, gx + 20, py + 4);
    }
    for (let xi = 0; xi < 4; xi++) {
      const px = plotX + (xi / 3) * plotW;
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(px, plotY);
      ctx.lineTo(px, plotY + plotH);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.font = `800 12px ${FONT}`;
      ctx.fillStyle = PALETTE.muted;
      ctx.fillText(xLabels[xi], px, plotY + plotH + 22);
    }
    ctx.textAlign = 'left';

    const timeline = state.positionTimeline;
    const top5 = sorted.slice(0, 5);
    for (const c of top5) {
      ctx.strokeStyle = c.primary;
      ctx.lineWidth = c.isPlayer ? 4.5 : 3;
      ctx.beginPath();
      let lastX = plotX;
      let lastY = plotY;
      for (let xi = 0; xi < Math.min(4, timeline.length); xi++) {
        const pos = timeline[xi][c.id] ?? c.position;
        const px = plotX + (xi / 3) * plotW;
        const py = plotY + ((pos - 1) / 7) * plotH;
        if (xi === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
        lastX = px;
        lastY = py;
      }
      ctx.stroke();

      for (let xi = 0; xi < Math.min(4, timeline.length); xi++) {
        const pos = timeline[xi][c.id] ?? c.position;
        const px = plotX + (xi / 3) * plotW;
        const py = plotY + ((pos - 1) / 7) * plotH;
        ctx.fillStyle = c.primary;
        ctx.beginPath();
        ctx.arc(px, py, c.isPlayer ? 5.5 : 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.font = `800 13px ${FONT}`;
      ctx.fillStyle = c.primary;
      ctx.fillText(`P${c.position} ${c.shortName}`, lastX + 10, lastY + 4);
    }

    // Right Bottom Panel: Deciding Moves
    const dx = 576;
    const dy = 398;
    const dw = 672;
    const dh = 222;
    fillRoundRect(ctx, dx, dy, dw, dh, 14, PALETTE.panel, PALETTE.panelBorder, 1.5);
    ctx.font = `800 16px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('DECIDING MOVES', dx + 20, dy + 30);

    const moves = state.decidingMoves.slice(0, 3);
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const my = dy + 46 + i * 54;
      fillRoundRect(ctx, dx + 20, my, dw - 40, 44, 8, 'rgba(34, 229, 255, 0.09)', 'rgba(34, 229, 255, 0.28)', 1);
      ctx.font = `800 16px ${FONT}`;
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(m.text, dx + 34, my + 27, dw - 68);
    }

    // Action Buttons
    const againBtn = { x: 576, y: 636, w: 326, h: 58, action: 'restart' };
    const hubBtn = { x: 922, y: 636, w: 326, h: 58, action: 'hub' };
    layoutButtons.push(againBtn, hubBtn);

    fillRoundRect(ctx, againBtn.x, againBtn.y, againBtn.w, againBtn.h, 12, PALETTE.cyan);
    fillRoundRect(ctx, hubBtn.x, hubBtn.y, hubBtn.w, hubBtn.h, 12, 'rgba(20, 36, 62, 0.94)', PALETTE.panelBorder, 2);
    ctx.textAlign = 'center';
    ctx.font = `900 20px ${FONT}`;
    ctx.fillStyle = '#07111d';
    ctx.fillText('RACE AGAIN [ENTER]', againBtn.x + againBtn.w * 0.5, againBtn.y + 36);
    ctx.fillStyle = PALETTE.text;
    ctx.fillText('GRAND PRIX HUB [H]', hubBtn.x + hubBtn.w * 0.5, hubBtn.y + 36);
    ctx.textAlign = 'left';
  }

  function drawPauseOverlay() {
    ctx.fillStyle = 'rgba(6, 12, 22, 0.72)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const px = VIEW.width * 0.5 - 210;
    const py = 180;
    fillRoundRect(ctx, px, py, 420, 330, 16, PALETTE.panelSolid, PALETTE.cyan, 2);
    ctx.textAlign = 'center';
    ctx.font = `900 38px ${FONT}`;
    ctx.fillStyle = PALETTE.text;
    ctx.fillText('PAUSED', VIEW.width * 0.5, py + 64);

    const btns = [
      { x: px + 44, y: py + 98, w: 332, h: 54, label: 'RESUME [ESC / P]', action: 'resume', bg: PALETTE.cyan, fg: '#07111d' },
      { x: px + 44, y: py + 168, w: 332, h: 54, label: 'RESTART RACE [R]', action: 'restart', bg: '#1b2b44', fg: PALETTE.text },
      { x: px + 44, y: py + 238, w: 332, h: 54, label: 'GRAND PRIX HUB [H]', action: 'hub', bg: '#1b2b44', fg: PALETTE.text },
    ];
    for (const b of btns) {
      layoutButtons.push(b);
      fillRoundRect(ctx, b.x, b.y, b.w, b.h, 10, b.bg, PALETTE.panelBorder, 1.5);
      ctx.font = `800 18px ${FONT}`;
      ctx.fillStyle = b.fg;
      ctx.fillText(b.label, b.x + b.w * 0.5, b.y + 34);
    }
    ctx.textAlign = 'left';
  }

  function draw(state, screen) {
    syncCanvasSize();
    layoutButtons = [];
    if (screen === SCREEN_HUB) {
      drawHubScreen(state);
    } else if (screen === SCREEN_RESULTS) {
      drawResultsScreen(state);
    } else {
      drawWorldScene(state);
      drawRacingHUD(state);
      if (screen === SCREEN_PAUSED) drawPauseOverlay();
    }
  }

  return {
    draw,
    hitTest(x, y) {
      for (const b of layoutButtons) {
        if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
      }
      return null;
    },
  };
}
