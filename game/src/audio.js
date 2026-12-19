// Generated sound only — no audio files, nothing fetched. The engine is two
// detuned oscillators through a low-pass filter, the wind is filtered noise,
// and the lantern chime is a little pentatonic arpeggio that climbs with each
// ring. Everything starts on the first user gesture, as browsers require.

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ringStep = 0;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // Engine: saw + square sub, muffled like a radial behind a cowling.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    this.oscA = ctx.createOscillator();
    this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator();
    this.oscB.type = 'square';
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    this.oscA.connect(engineFilter);
    this.oscB.connect(subGain).connect(engineFilter);
    engineFilter.connect(this.engineGain).connect(this.master);
    this.oscA.start();
    this.oscB.start();

    // Wind: looping noise buffer through a band-pass that opens with speed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 600;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(this.windFilter).connect(this.windGain).connect(this.master);
    noise.start();
  }

  /** Called every frame while flying. */
  update(throttle, speed, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 46 + throttle * 74 + speed * 0.22;
    this.oscA.frequency.setTargetAtTime(rpm, t, 0.08);
    this.oscB.frequency.setTargetAtTime(rpm / 2, t, 0.08);
    this.engineGain.gain.setTargetAtTime(flying ? 0.05 + throttle * 0.075 : 0, t, 0.12);
    this.windFilter.frequency.setTargetAtTime(380 + speed * 16, t, 0.15);
    this.windGain.gain.setTargetAtTime(flying ? Math.min(0.14, speed * 0.0016) : 0, t, 0.15);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }

  tone(freq, when, dur, gain, type = 'sine') {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(gain, when + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(g).connect(this.master);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  /** Lantern chime: each ring adds a note to the scale. */
  chime(centred) {
    if (!this.ctx) return;
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.7, 1318.5, 1568, 1760];
    const base = scale[Math.min(this.ringStep, scale.length - 1)];
    this.ringStep += 1;
    const t = this.ctx.currentTime;
    this.tone(base, t, 0.9, 0.16, 'triangle');
    this.tone(base * 2, t + 0.07, 0.7, 0.07);
    if (centred) this.tone(base * 3, t + 0.14, 0.55, 0.045);
  }

  thud(hard) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(hard ? 58 : 84, t, hard ? 0.7 : 0.35, hard ? 0.5 : 0.22, 'sine');
    this.tone(41, t, 0.9, hard ? 0.4 : 0.12, 'triangle');
  }

  fanfare() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(f, t + i * 0.16, 1.1, 0.15, 'triangle');
      this.tone(f / 2, t + i * 0.16, 1.1, 0.06);
    });
  }

  resetRings() {
    this.ringStep = 0;
  }
}
