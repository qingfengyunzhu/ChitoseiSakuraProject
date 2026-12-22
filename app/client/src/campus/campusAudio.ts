import type { WeatherType } from "../types";

export type FootstepSurface = "wood" | "stone" | "grass" | "track" | "asphalt" | "tatami";

const AUDIO_MUTED_KEY = "chitosei_sfx_muted_v1";
const AUDIO_VOL_KEY = "chitosei_sfx_vol_v1";

/**
 * Pure Web Audio API Procedural Ambient & Interaction Audio Engine (zero external audio files).
 * - Clearly audible, normalized Onagawa coastal wind + rhythmic ocean surf swell
 * - Daytime distant coastal birds & nighttime soft crickets outdoors (muffled indoors)
 * - Rain ambience when raining
 * - Surface-aware footsteps (wood, stone/terrazzo, grass, athletic track, asphalt, tatami)
 * - Jump landing thud, wooden door open/close latch & creak, chair sit/stand rustle
 */
export class CampusAmbientAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;

  // Continuous ambient beds
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private surfGain: GainNode | null = null;
  private surfFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private ambientStarted = false;

  private volume = 0.8;
  private muted = false;
  private stepDistAccum = 0;
  private lastStepFoot = 0;
  private nextNatureChirpSec = 2.5;

  private readonly onFirstGesture = () => {
    this.unlock();
  };

  constructor() {
    try {
      const m = localStorage.getItem(AUDIO_MUTED_KEY);
      if (m === "1" || m === "true") this.muted = true;
      const v = Number(localStorage.getItem(AUDIO_VOL_KEY));
      if (!Number.isNaN(v) && v >= 0 && v <= 1) this.volume = v;
    } catch {
      // ignore storage errors
    }
    if (typeof window !== "undefined") {
      window.addEventListener("pointerdown", this.onFirstGesture, { passive: true });
      window.addEventListener("keydown", this.onFirstGesture, { passive: true });
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  getVolume(): number {
    return this.volume;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(AUDIO_MUTED_KEY, muted ? "1" : "0");
    } catch {
      // ignore
    }
    this.applyMasterGain();
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    try {
      localStorage.setItem(AUDIO_VOL_KEY, this.volume.toFixed(2));
    } catch {
      // ignore
    }
    this.applyMasterGain();
  }

  private applyMasterGain(): void {
    if (!this.masterGain || !this.ctx) return;
    this.masterGain.gain.setTargetAtTime(
      this.muted ? 0 : this.volume,
      this.ctx.currentTime,
      0.04,
    );
  }

  /** Call inside a user pointer/key gesture to unlock Web Audio cleanly. */
  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (!this.ambientStarted) {
      this.startAmbientBeds(ctx);
    }
  }

  private ensureContext(): AudioContext | null {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      const sr = this.ctx.sampleRate;
      const len = sr * 3;

      // 1. Normalized warm pink-ish noise buffer (RMS ~0.55 so filters stay clearly audible)
      const pinkBuf = this.ctx.createBuffer(1, len, sr);
      const pData = pinkBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0;
      let peak = 0.001;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.030;
        b1 = 0.985 * b1 + w * 0.035;
        b2 = 0.950 * b2 + w * 0.050;
        b3 = 0.850 * b3 + w * 0.070;
        const val = b0 + b1 + b2 + b3 + w * 0.14;
        pData[i] = val;
        if (Math.abs(val) > peak) peak = Math.abs(val);
      }
      const norm = 0.92 / peak;
      for (let i = 0; i < len; i++) pData[i] *= norm;
      this.noiseBuffer = pinkBuf;

      // 2. Full-spectrum white noise buffer for crisp footsteps, rain & coastal spray
      const whiteBuf = this.ctx.createBuffer(1, len, sr);
      const wData = whiteBuf.getChannelData(0);
      for (let i = 0; i < len; i++) wData[i] = Math.random() * 2 - 1;
      this.whiteNoiseBuffer = whiteBuf;
    }
    return this.ctx;
  }

  private startAmbientBeds(ctx: AudioContext): void {
    if (!this.masterGain || !this.noiseBuffer || !this.whiteNoiseBuffer || this.ambientStarted) return;
    this.ambientStarted = true;

    // 1. Coastal Tohoku breeze bed (gentle low-passed pink noise)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 460;
    windFilter.Q.value = 0.7;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.masterGain);
    windSrc.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    // 2. Distant Onagawa Bay surf / ocean wave swell bed
    const surfSrc = ctx.createBufferSource();
    surfSrc.buffer = this.noiseBuffer;
    surfSrc.loop = true;
    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = "bandpass";
    surfFilter.frequency.value = 260;
    surfFilter.Q.value = 0.55;
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0.0;
    surfSrc.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(this.masterGain);
    surfSrc.start(0, 1.1);
    this.surfFilter = surfFilter;
    this.surfGain = surfGain;

    // 3. Rain patter bed (white noise shaped for crisp rain drops, muffled indoors)
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = this.whiteNoiseBuffer;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = "bandpass";
    rainFilter.frequency.value = 1600;
    rainFilter.Q.value = 0.5;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(this.masterGain);
    rainSrc.start();
    this.rainFilter = rainFilter;
    this.rainGain = rainGain;
  }

  /** Smoothly adapts outdoor coastal breeze, ocean surf, nature chirps & rain to indoor/outdoor transitions. */
  updateEnvironment(
    elapsedSec: number,
    isIndoors: boolean,
    weather: WeatherType,
    isAtObservatoryRoof = false,
    isNight = false,
  ): void {
    if (
      !this.ctx ||
      !this.windGain ||
      !this.windFilter ||
      !this.surfGain ||
      !this.surfFilter ||
      !this.rainGain ||
      !this.rainFilter
    ) {
      return;
    }
    if (this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;

    const gust = 0.72 + 0.28 * Math.sin(elapsedSec * 0.41) * Math.cos(elapsedSec * 0.17);
    const weatherWindScale =
      weather === "rain" || weather === "snow" ? 1.35 : weather === "overcast" ? 1.12 : 0.92;
    const roofBoost = isAtObservatoryRoof ? 1.45 : 1.0;

    // Audible warm coastal wind outdoors, softly muffled room-tone indoors
    const targetWindGain = isIndoors ? 0.032 : 0.16 * gust * weatherWindScale * roofBoost;
    const targetWindFreq = isIndoors ? 220 : 420 + 220 * gust;
    this.windGain.gain.setTargetAtTime(targetWindGain, now, 0.35);
    this.windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.35);

    // Gentle 8.5s rhythmic ocean wave swell from Onagawa Bay
    const waveCycle = 0.5 + 0.5 * Math.sin(elapsedSec * 0.74);
    const waveShape = waveCycle * waveCycle;
    const targetSurfGain = isIndoors ? 0.012 : (0.06 + 0.11 * waveShape) * roofBoost;
    const targetSurfFreq = isIndoors ? 180 : 210 + 280 * waveShape;
    this.surfGain.gain.setTargetAtTime(targetSurfGain, now, 0.4);
    this.surfFilter.frequency.setTargetAtTime(targetSurfFreq, now, 0.4);

    // Rain patter
    const isRaining = weather === "rain";
    const targetRainGain = isRaining ? (isIndoors ? 0.045 : 0.17) : 0.0;
    const targetRainFreq = isIndoors ? 520 : 1650;
    this.rainGain.gain.setTargetAtTime(targetRainGain, now, 0.35);
    this.rainFilter.frequency.setTargetAtTime(targetRainFreq, now, 0.35);

    // Occasional distant outdoor birds (daytime clear/cloudy) or gentle crickets (night)
    if (!this.muted && !isIndoors && !isRaining && elapsedSec >= this.nextNatureChirpSec) {
      this.nextNatureChirpSec = elapsedSec + (isNight ? 3.5 + Math.random() * 4.5 : 5.5 + Math.random() * 7.5);
      if (isNight) {
        this.playNightCricket(now);
      } else {
        this.playDistantBird(now);
      }
    }
  }

  private playDistantBird(startTime: number): void {
    if (!this.ctx || !this.masterGain) return;
    const baseHz = 2300 + Math.random() * 900;
    const notes = Math.random() < 0.5 ? 2 : 3;
    for (let i = 0; i < notes; i++) {
      const t = startTime + i * (0.13 + Math.random() * 0.05);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(baseHz, t);
      osc.frequency.exponentialRampToValueAtTime(baseHz * (1.16 + Math.random() * 0.14), t + 0.05);
      osc.frequency.exponentialRampToValueAtTime(baseHz * 0.94, t + 0.11);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.032, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.115);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.13);
    }
  }

  private playNightCricket(startTime: number): void {
    if (!this.ctx || !this.masterGain) return;
    const freq = 4150 + Math.random() * 350;
    for (let i = 0; i < 4; i++) {
      const t = startTime + i * 0.065;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.018, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.052);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.06);
    }
  }

  /** Accumulates planar movement distance and triggers surface-matched footsteps. */
  tickMovement(
    movedDistMeters: number,
    isRunning: boolean,
    isGrounded: boolean,
    surface: FootstepSurface,
  ): void {
    if (!isGrounded || movedDistMeters <= 0.0005) {
      if (!isGrounded) this.stepDistAccum = 0;
      return;
    }
    const stride = isRunning ? 1.65 : 1.25;
    this.stepDistAccum += movedDistMeters;
    if (this.stepDistAccum >= stride) {
      this.stepDistAccum %= stride;
      this.playFootstep(surface, isRunning);
    }
  }

  playFootstep(surface: FootstepSurface, isRunning: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain || !this.whiteNoiseBuffer) return;
    if (this.ctx.state !== "running") return;

    const now = this.ctx.currentTime;
    this.lastStepFoot = 1 - this.lastStepFoot;
    const pitchJitter = 0.92 + Math.random() * 0.16 + (this.lastStepFoot ? 0.04 : -0.04);
    const vol = (isRunning ? 0.34 : 0.22) * (0.9 + Math.random() * 0.2);

    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    let freq = 640;
    let q = 1.4;
    let decay = 0.085;
    let thudHz = 115;
    let thudGain = 0.55;

    if (surface === "wood") {
      freq = 560 * pitchJitter;
      q = 1.6;
      decay = 0.095;
      thudHz = 132 * pitchJitter;
      thudGain = 0.68;
    } else if (surface === "stone" || surface === "asphalt") {
      freq = 1280 * pitchJitter;
      q = 1.1;
      decay = 0.068;
      thudHz = 175 * pitchJitter;
      thudGain = 0.48;
    } else if (surface === "grass") {
      freq = 1850 * pitchJitter;
      q = 0.65;
      decay = 0.115;
      thudHz = 84 * pitchJitter;
      thudGain = 0.25;
    } else if (surface === "track") {
      freq = 860 * pitchJitter;
      q = 1.05;
      decay = 0.075;
      thudHz = 98 * pitchJitter;
      thudGain = 0.52;
    } else if (surface === "tatami") {
      freq = 460 * pitchJitter;
      q = 0.85;
      decay = 0.105;
      thudHz = 92 * pitchJitter;
      thudGain = 0.32;
    }

    filter.type = "bandpass";
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + decay);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 2.0, decay + 0.03);

    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(thudHz, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, thudHz * 0.42), now + 0.07);
    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(vol * thudGain, now + 0.006);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playLanding(surface: FootstepSurface, impactSpeed: number): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== "running") return;
    const strength = Math.max(0.4, Math.min(1.0, Math.abs(impactSpeed) / 5.5));
    this.playFootstep(surface, true);
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(surface === "wood" ? 120 : 92, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.13);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.32 * strength, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /** Wooden Taisho door latch click + subtle hinge swing resonance. */
  playDoorToggle(opening: boolean): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;

    const latch = this.ctx.createOscillator();
    const latchG = this.ctx.createGain();
    latch.type = "triangle";
    latch.frequency.setValueAtTime(opening ? 940 : 680, now);
    latch.frequency.exponentialRampToValueAtTime(opening ? 380 : 210, now + 0.045);
    latchG.gain.setValueAtTime(0.0001, now);
    latchG.gain.linearRampToValueAtTime(0.28, now + 0.004);
    latchG.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    latch.connect(latchG);
    latchG.connect(this.masterGain);
    latch.start(now);
    latch.stop(now + 0.07);

    const whoosh = this.ctx.createBufferSource();
    whoosh.buffer = this.noiseBuffer;
    const wf = this.ctx.createBiquadFilter();
    wf.type = "bandpass";
    wf.frequency.setValueAtTime(opening ? 320 : 230, now + 0.04);
    wf.frequency.linearRampToValueAtTime(opening ? 480 : 150, now + 0.25);
    wf.Q.value = 1.6;
    const wg = this.ctx.createGain();
    wg.gain.setValueAtTime(0.0001, now + 0.03);
    wg.gain.linearRampToValueAtTime(opening ? 0.18 : 0.24, now + 0.09);
    wg.gain.exponentialRampToValueAtTime(0.0001, now + (opening ? 0.28 : 0.23));
    whoosh.connect(wf);
    wf.connect(wg);
    wg.connect(this.masterGain);
    whoosh.start(now + 0.03, Math.random() * 1.2, 0.30);

    if (!opening) {
      const thud = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      thud.type = "sine";
      thud.frequency.setValueAtTime(150, now + 0.16);
      thud.frequency.exponentialRampToValueAtTime(48, now + 0.28);
      tg.gain.setValueAtTime(0.0001, now + 0.155);
      tg.gain.linearRampToValueAtTime(0.32, now + 0.165);
      tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.29);
      thud.connect(tg);
      tg.connect(this.masterGain);
      thud.start(now + 0.155);
      thud.stop(now + 0.31);
    }
  }

  /** Soft chair/sofa sit-down or stand-up fabric & wood sound. */
  playSeatTransition(sitting: boolean): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.setValueAtTime(sitting ? 520 : 680, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.20, now + 0.035);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.20);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 1.5, 0.23);
  }

  dispose(): void {
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", this.onFirstGesture);
      window.removeEventListener("keydown", this.onFirstGesture);
    }
    this.ambientStarted = false;
    this.windGain = null;
    this.windFilter = null;
    this.surfGain = null;
    this.surfFilter = null;
    this.rainGain = null;
    this.rainFilter = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
