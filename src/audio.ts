/**
 * Every sound in Just Following Orders is synthesized here with the Web Audio API.
 * No audio files are loaded.
 */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private surfFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private stormAmount = 0;
  private creakTimer: number | null = null;

  get isMuted() {
    return this.muted;
  }

  get isReady() {
    return this.ctx !== null;
  }

  /** Must be called from a user gesture at least once. */
  unlock() {
    if (!this.ctx) {
      try {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new Ctor();
      } catch {
        this.ctx = null;
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      this.startSurf();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(muted ? 0 : 0.8, now, 0.035);
    }
  }

  /** 0 = calm sunset, 1 = full storm. */
  setStorm(amount: number) {
    this.stormAmount = Math.min(1, Math.max(0, amount));
    if (this.ctx && this.surfFilter && this.surfGain) {
      const now = this.ctx.currentTime;
      this.surfFilter.frequency.setTargetAtTime(430 + this.stormAmount * 620, now, 0.4);
      this.surfGain.gain.setTargetAtTime(0.12 + this.stormAmount * 0.085, now, 0.5);
    }
  }

  private createNoiseBuffer(ctx: AudioContext) {
    const seconds = 5;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28;
      const t = i / ctx.sampleRate;
      // Slow, seamless swell baked into the surf loop.
      const swell = 0.6 + 0.4 * Math.sin((t / seconds) * Math.PI * 2 * 2 - 0.6);
      data[i] = (white * 0.32 + last * 0.85) * swell;
    }
    return buffer;
  }

  private startSurf() {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    this.surfFilter = this.ctx.createBiquadFilter();
    this.surfFilter.type = 'lowpass';
    this.surfFilter.frequency.value = 430;
    this.surfFilter.Q.value = 0.45;
    this.surfGain = this.ctx.createGain();
    this.surfGain.gain.value = 0.12;
    source.connect(this.surfFilter).connect(this.surfGain).connect(this.master);
    source.start();
  }

  private noise(
    duration: number,
    type: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    gainValue: number,
    q = 0.8,
    delay = 0,
    attack = 0.006,
    playbackRate = 1,
  ) {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.playbackRate.value = playbackRate;
    source.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(20, freqStart), start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + duration);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(start);
    source.stop(start + duration + 0.05);
  }

  private tone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainValue: number,
    delay = 0,
    attack = 0.008,
  ) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(10, freqStart), start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(10, freqEnd), start + duration);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.04);
  }

  private canPlay() {
    return this.ctx !== null && !this.muted;
  }

  click() {
    if (!this.canPlay()) return;
    this.tone('sine', 1500, 820, 0.055, 0.075);
    this.noise(0.035, 'bandpass', 2100, 1400, 0.035, 2);
  }

  ui() {
    if (!this.canPlay()) return;
    this.tone('sine', 660, 880, 0.12, 0.055);
    this.tone('sine', 990, 1320, 0.16, 0.035, 0.05);
  }

  bell() {
    if (!this.canPlay()) return;
    const strike = (delay: number, base: number) => {
      this.tone('sine', base, base * 0.995, 1.4, 0.16, delay, 0.004);
      this.tone('sine', base * 1.5, base * 1.5, 0.95, 0.085, delay, 0.004);
      this.tone('sine', base * 2.63, base * 2.63, 0.55, 0.045, delay, 0.004);
      this.tone('triangle', base * 0.5, base * 0.5, 0.7, 0.035, delay, 0.004);
      this.noise(0.05, 'highpass', 3200, 2500, 0.05, 1, delay, 0.002);
    };
    strike(0, 784);
    strike(0.3, 784);
  }

  cannon() {
    if (!this.canPlay()) return;
    this.tone('sine', 115, 34, 0.55, 0.95);
    this.tone('triangle', 70, 28, 0.72, 0.45);
    this.noise(0.65, 'lowpass', 1100, 110, 0.8, 0.7, 0, 0.004);
    this.noise(0.18, 'highpass', 2600, 1100, 0.32, 0.6, 0, 0.003);
  }

  splash() {
    if (!this.canPlay()) return;
    this.noise(0.55, 'bandpass', 1300, 380, 0.28, 0.9, 0, 0.02);
    this.noise(0.3, 'highpass', 2200, 1200, 0.07, 0.8, 0.02, 0.01);
    this.tone('sine', 170, 62, 0.24, 0.18);
  }

  woodHit() {
    if (!this.canPlay()) return;
    this.noise(0.2, 'bandpass', 780, 280, 0.46, 1.3, 0, 0.003);
    this.tone('square', 130, 58, 0.15, 0.16);
    this.tone('triangle', 210, 80, 0.22, 0.12, 0.01);
  }

  hullHit() {
    if (!this.canPlay()) return;
    this.noise(0.34, 'lowpass', 420, 120, 0.7, 0.8, 0, 0.004);
    this.tone('sawtooth', 92, 36, 0.36, 0.3);
    this.woodHit();
  }

  thunder(delay = 0) {
    if (!this.canPlay()) return;
    this.noise(0.55, 'highpass', 1700, 420, 0.34, 0.5, delay, 0.01, 0.8);
    this.noise(2.8, 'lowpass', 240, 52, 0.95, 0.6, delay + 0.05, 0.05, 0.62);
    this.noise(1.6, 'lowpass', 130, 44, 0.6, 0.7, delay + 0.45, 0.12, 0.55);
    this.tone('sine', 48, 24, 2.2, 0.42, delay + 0.08, 0.08);
  }

  creak() {
    if (!this.canPlay()) return;
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const start = ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(62, start);
    osc.frequency.linearRampToValueAtTime(48, start + 0.22);
    osc.frequency.linearRampToValueAtTime(72, start + 0.46);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 310;
    filter.Q.value = 4.5;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.075, start + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.52);
    osc.connect(filter).connect(gain).connect(this.master);
    osc.start(start);
    osc.stop(start + 0.56);
  }

  /** Periodic low creak while sailing. */
  setCreaking(enabled: boolean, intervalMs = 6500) {
    if (!enabled) {
      if (this.creakTimer !== null) {
        window.clearInterval(this.creakTimer);
        this.creakTimer = null;
      }
      return;
    }
    if (this.creakTimer !== null) return;
    this.creakTimer = window.setInterval(() => {
      if (this.canPlay() && Math.random() < 0.68) this.creak();
    }, intervalMs);
  }

  explosion() {
    if (!this.canPlay()) return;
    this.tone('sine', 95, 22, 1.15, 1.0);
    this.tone('sawtooth', 65, 20, 0.85, 0.42);
    this.noise(1.5, 'lowpass', 1200, 60, 1.0, 0.6, 0, 0.004, 0.8);
    this.noise(0.34, 'highpass', 2800, 800, 0.46, 0.5, 0, 0.002);
    this.noise(1.9, 'bandpass', 180, 70, 0.5, 0.7, 0.18, 0.15, 0.55);
  }

  /** Paper rustle for unrolling notes and ledgers. Pass true for the heavy manifest reveal. */
  paperRustle(dramatic = false) {
    if (!this.canPlay()) return;
    this.noise(0.34, 'bandpass', 2600, 1100, 0.14, 0.9, 0, 0.05, 1.5);
    this.noise(0.18, 'highpass', 4300, 1900, 0.07, 0.7, 0.06, 0.02, 1.8);
    this.noise(0.42, 'bandpass', 950, 1700, 0.06, 0.6, 0.1, 0.09, 1.15);
    if (dramatic) {
      // Heavy ledger slap and stamp thud, timed to the stamp animation.
      this.noise(0.22, 'lowpass', 520, 160, 0.4, 0.8, 0.46, 0.006, 0.9);
      this.tone('sine', 120, 48, 0.26, 0.34, 0.47, 0.008);
    }
  }

  reloadReady() {
    if (!this.canPlay()) return;
    this.tone('triangle', 980, 1250, 0.07, 0.055);
    this.noise(0.04, 'bandpass', 1900, 1500, 0.05, 1.5);
  }
}
