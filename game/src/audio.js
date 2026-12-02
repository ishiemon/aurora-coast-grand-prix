// WebAudio procedural engine synth and race SFX (zero external audio files).

export function createAudio() {
  let ctx = null;
  let muted = false;
  let engineOsc = null;
  let engineGain = null;
  let engineFilter = null;

  function ensureContext() {
    if (muted) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (!engineOsc && ctx) {
      engineOsc = ctx.createOscillator();
      engineFilter = ctx.createBiquadFilter();
      engineGain = ctx.createGain();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 65;
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 240;
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(ctx.destination);
      engineOsc.start();
    }
    return ctx;
  }

  function playTone(freq, duration, type = 'triangle', gainPeak = 0.08, endFreq = freq) {
    const ac = ensureContext();
    if (!ac || muted) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function updateEngine(active, speedRatio, boosting) {
    if (!engineGain || !engineOsc || !ctx) return;
    const now = ctx.currentTime;
    if (!active || muted) {
      engineGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }
    const baseFreq = 58 + speedRatio * 125 + (boosting ? 38 : 0);
    engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.05);
    engineFilter.frequency.setTargetAtTime(200 + speedRatio * 520, now, 0.05);
    engineGain.gain.setTargetAtTime(0.024 + speedRatio * 0.022, now, 0.05);
  }

  return {
    unlock() {
      ensureContext();
    },
    toggleMute() {
      muted = !muted;
      if (muted && engineGain && ctx) {
        engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      }
      return muted;
    },
    isMuted() {
      return muted;
    },
    update(isPlaying, state) {
      if (!isPlaying) {
        updateEngine(false, 0, false);
        return;
      }
      const player = state.cars[state.playerIndex];
      const speedRatio = state.phase === 'countdown'
        ? state.countdownRev * 0.65
        : Math.min(1, player.speed / 650);
      updateEngine(true, speedRatio, player.boostTimer > 0);

      const h = state.audioHints;
      if (h.countdownTick > 0) playTone(380, 0.14, 'square', 0.06);
      if (h.go) playTone(760, 0.28, 'triangle', 0.09, 880);
      if (h.scrape) playTone(150, 0.09, 'sawtooth', 0.06, 75);
      if (h.boostPad) playTone(440, 0.22, 'sine', 0.08, 860);
      if (h.lap) {
        playTone(587, 0.14, 'triangle', 0.07);
        setTimeout(() => playTone(880, 0.2, 'triangle', 0.07), 90);
      }
      if (h.finish) {
        playTone(523, 0.16, 'triangle', 0.08);
        setTimeout(() => playTone(659, 0.16, 'triangle', 0.08), 110);
        setTimeout(() => playTone(784, 0.28, 'triangle', 0.09), 220);
      }
    },
  };
}
