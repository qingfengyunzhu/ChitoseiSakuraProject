import { fetchBandChartDetail, fetchBandCharts, saveCassetteTape } from "../api";
import type {
  BandChartData,
  BandChartNote,
  BandChartSummary,
  BandChartTrack,
  CassetteColor,
  InstrumentKind,
  RecordedNoteEvent,
} from "../types";
import { flatIcon, instrumentFlatIcon } from "../ui/flatIcons";
import { buildBuiltinStarterChart, remapChartTrackInstrument } from "./midiChart";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ============================================================================
// Pure Web Audio API Multi-Instrument Synthesizer (Piano / Acoustic Guitar / Drums)
// ============================================================================
export class CampusInstrumentSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volume = 0.72;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.005;
      comp.release.value = 0.15;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(comp);
      comp.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = ctx.sampleRate * 1.2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  getVolume(): number {
    return this.volume;
  }

  playPiano(freq: number, gainScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || freq <= 0) return;
    const now = ctx.currentTime;
    const amp = 0.34 * Math.max(0.05, Math.min(1.2, gainScale));

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(amp, now + 0.008);
    out.gain.exponentialRampToValueAtTime(amp * 0.42, now + 0.24);
    out.gain.exponentialRampToValueAtTime(0.0008, now + 1.85);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.min(7200, freq * 9), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(520, freq * 2.4), now + 0.85);
    filter.connect(out);
    out.connect(this.masterGain);

    // Rich upright piano overtones
    const osc1 = ctx.createOscillator();
    osc1.type = "triangle";
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(freq * 2, now);
    const g2 = ctx.createGain();
    g2.gain.value = 0.32;
    osc2.connect(g2).connect(filter);

    const osc3 = ctx.createOscillator();
    osc3.type = "sine";
    osc3.frequency.setValueAtTime(freq * 3, now);
    const g3 = ctx.createGain();
    g3.gain.value = 0.11;
    osc3.connect(g3).connect(filter);

    osc1.connect(filter);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc1.stop(now + 1.9);
    osc2.stop(now + 1.9);
    osc3.stop(now + 1.9);
  }

  playGuitarPluck(freq: number, gainScale = 1, delaySec = 0): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || freq <= 0) return;
    const now = ctx.currentTime + delaySec;
    const amp = 0.28 * Math.max(0.05, Math.min(1.2, gainScale));

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(amp, now + 0.005);
    out.gain.exponentialRampToValueAtTime(amp * 0.35, now + 0.18);
    out.gain.exponentialRampToValueAtTime(0.0008, now + 1.45);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(Math.min(5400, freq * 8.5), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(460, freq * 1.9), now + 0.48);

    const body = ctx.createBiquadFilter();
    body.type = "peaking";
    body.frequency.value = 210;
    body.gain.value = 3.5;

    filter.connect(body).connect(out).connect(this.masterGain);

    const saw = ctx.createOscillator();
    saw.type = "sawtooth";
    saw.frequency.setValueAtTime(freq, now);
    const gSaw = ctx.createGain();
    gSaw.gain.value = 0.45;
    saw.connect(gSaw).connect(filter);

    const tri = ctx.createOscillator();
    tri.type = "triangle";
    tri.frequency.setValueAtTime(freq, now);
    tri.detune.value = 2.5;
    const gTri = ctx.createGain();
    gTri.gain.value = 0.65;
    tri.connect(gTri).connect(filter);

    saw.start(now);
    tri.start(now);
    saw.stop(now + 1.5);
    tri.stop(now + 1.5);
  }

  playGuitarChord(freqs: number[], gainScale = 1): void {
    freqs.forEach((f, idx) => {
      this.playGuitarPluck(f, gainScale * 0.72, idx * 0.022);
    });
  }

  /** Warm electric bass pluck (deep fundamental + punchy lowpass envelope) */
  playBass(freq: number, gainScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || freq <= 0) return;
    const now = ctx.currentTime;
    const amp = 0.42 * Math.max(0.05, Math.min(1.2, gainScale));

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(amp, now + 0.008);
    out.gain.exponentialRampToValueAtTime(amp * 0.48, now + 0.22);
    out.gain.exponentialRampToValueAtTime(0.0008, now + 1.55);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 1.8;
    filter.frequency.setValueAtTime(Math.min(1800, freq * 7.5), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 2.1), now + 0.35);

    filter.connect(out).connect(this.masterGain);

    const sub = ctx.createOscillator();
    sub.type = "triangle";
    sub.frequency.setValueAtTime(freq, now);
    const gSub = ctx.createGain();
    gSub.gain.value = 0.78;
    sub.connect(gSub).connect(filter);

    const saw = ctx.createOscillator();
    saw.type = "sawtooth";
    saw.frequency.setValueAtTime(freq, now);
    const gSaw = ctx.createGain();
    gSaw.gain.value = 0.32;
    saw.connect(gSaw).connect(filter);

    sub.start(now);
    saw.start(now);
    sub.stop(now + 1.6);
    saw.stop(now + 1.6);
  }

  /** Bright brass trumpet tone (sawtooth + brass formant filter + lip attack) */
  playTrumpet(freq: number, gainScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || freq <= 0) return;
    const now = ctx.currentTime;
    const amp = 0.28 * Math.max(0.05, Math.min(1.2, gainScale));

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(amp, now + 0.038);
    out.gain.setValueAtTime(amp * 0.88, now + 0.14);
    out.gain.exponentialRampToValueAtTime(amp * 0.62, now + 0.55);
    out.gain.exponentialRampToValueAtTime(0.0008, now + 1.05);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 2.6;
    filter.frequency.setValueAtTime(Math.max(480, freq * 1.4), now);
    filter.frequency.linearRampToValueAtTime(Math.min(5800, freq * 6.5), now + 0.055);
    filter.frequency.exponentialRampToValueAtTime(Math.min(3400, freq * 3.8), now + 0.45);

    const formant = ctx.createBiquadFilter();
    formant.type = "peaking";
    formant.frequency.value = 1250;
    formant.Q.value = 1.6;
    formant.gain.value = 4.5;

    filter.connect(formant).connect(out).connect(this.masterGain);

    const osc1 = ctx.createOscillator();
    osc1.type = "sawtooth";
    osc1.frequency.setValueAtTime(freq * 0.992, now);
    osc1.frequency.linearRampToValueAtTime(freq, now + 0.032);

    const osc2 = ctx.createOscillator();
    osc2.type = "sawtooth";
    osc2.frequency.setValueAtTime(freq, now);
    osc2.detune.value = 4.5;
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;

    osc1.connect(filter);
    osc2.connect(g2).connect(filter);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.1);
    osc2.stop(now + 1.1);
  }

  /** Expressive bowed violin (detuned dual sawtooth + soft bow attack + 5.5Hz vibrato) */
  playViolin(freq: number, gainScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || freq <= 0) return;
    const now = ctx.currentTime;
    const amp = 0.25 * Math.max(0.05, Math.min(1.2, gainScale));

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(amp, now + 0.095);
    out.gain.setValueAtTime(amp * 0.9, now + 0.38);
    out.gain.exponentialRampToValueAtTime(0.0008, now + 1.25);

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(Math.min(5200, freq * 5.2), now);
    lp.Q.value = 1.1;

    const body = ctx.createBiquadFilter();
    body.type = "peaking";
    body.frequency.value = 540;
    body.Q.value = 1.2;
    body.gain.value = 4.0;

    lp.connect(body).connect(out).connect(this.masterGain);

    const vib = ctx.createOscillator();
    vib.type = "sine";
    vib.frequency.value = 5.5;
    const vibGain = ctx.createGain();
    vibGain.gain.setValueAtTime(0.0, now);
    vibGain.gain.linearRampToValueAtTime(freq * 0.0085, now + 0.22);
    vib.connect(vibGain);

    const osc1 = ctx.createOscillator();
    osc1.type = "sawtooth";
    osc1.frequency.setValueAtTime(freq, now);
    vibGain.connect(osc1.frequency);

    const osc2 = ctx.createOscillator();
    osc2.type = "sawtooth";
    osc2.frequency.setValueAtTime(freq, now);
    osc2.detune.value = -5;
    vibGain.connect(osc2.frequency);
    const g2 = ctx.createGain();
    g2.gain.value = 0.45;

    osc1.connect(lp);
    osc2.connect(g2).connect(lp);

    vib.start(now);
    osc1.start(now);
    osc2.start(now);
    vib.stop(now + 1.3);
    osc1.stop(now + 1.3);
    osc2.stop(now + 1.3);
  }

  playDrum(pieceId: string, gainScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const s = Math.max(0.05, Math.min(1.2, gainScale));

    if (pieceId === "kick") {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(155, now);
      osc.frequency.exponentialRampToValueAtTime(44, now + 0.13);
      g.gain.setValueAtTime(0.72 * s, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.36);
      return;
    }

    if (pieceId === "snare") {
      // Snare wires noise
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 2100;
      bp.Q.value = 0.8;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.42 * s, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      src.connect(bp).connect(ng).connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.21);

      // Snare drum shell body
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(125, now + 0.08);
      og.gain.setValueAtTime(0.32 * s, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(og).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.13);
      return;
    }

    if (pieceId === "hihat_c" || pieceId === "hihat_o" || pieceId === "crash" || pieceId === "ride") {
      const dur =
        pieceId === "hihat_c" ? 0.065 : pieceId === "hihat_o" ? 0.36 : pieceId === "ride" ? 0.52 : 0.88;
      const cutoff =
        pieceId === "crash" ? 4200 : pieceId === "ride" ? 5600 : 6800;
      const vol = pieceId === "crash" ? 0.32 : pieceId === "hihat_c" ? 0.24 : 0.26;

      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = cutoff;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol * s, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(hp).connect(g).connect(this.masterGain);
      src.start(now);
      src.stop(now + dur + 0.02);

      if (pieceId === "ride") {
        const bell = ctx.createOscillator();
        const bg = ctx.createGain();
        bell.type = "sine";
        bell.frequency.value = 2640;
        bg.gain.setValueAtTime(0.09 * s, now);
        bg.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        bell.connect(bg).connect(this.masterGain);
        bell.start(now);
        bell.stop(now + 0.37);
      }
      return;
    }

    // Toms (tom_hi, tom_mid, tom_fl)
    const [fStart, fEnd, dur] =
      pieceId === "tom_hi"
        ? [225, 122, 0.26]
        : pieceId === "tom_mid"
          ? [168, 92, 0.31]
          : [118, 60, 0.38];
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(fStart, now);
    osc.frequency.exponentialRampToValueAtTime(fEnd, now + dur * 0.65);
    g.gain.setValueAtTime(0.52 * s, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playRemoteNote(
    instrument: InstrumentKind,
    noteId: string,
    freq: number,
    distanceMeters: number,
  ): void {
    if (distanceMeters > 19) return;
    const falloff = Math.max(0.08, (1 - distanceMeters / 19) * 0.72);
    if (instrument === "piano") {
      this.playPiano(freq, falloff);
    } else if (instrument === "guitar") {
      const chord = GUITAR_CHORD_BY_ID.get(noteId);
      if (chord) this.playGuitarChord(chord.freqs, falloff);
      else this.playGuitarPluck(freq, falloff);
    } else if (instrument === "bass") {
      this.playBass(freq, falloff);
    } else if (instrument === "trumpet") {
      this.playTrumpet(freq, falloff);
    } else if (instrument === "violin") {
      this.playViolin(freq, falloff);
    } else if (instrument === "drum") {
      this.playDrum(noteId, falloff);
    }
  }
}

export const sharedInstrumentSynth = new CampusInstrumentSynth();

// ============================================================================
// Note Maps & Layouts
// ============================================================================
function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface PianoKeySpec {
  id: string;
  keyCode: string;
  keyLabel: string;
  noteBase: string;
  displayName: string;
  semitone: number; // offset from base C (0..24)
  isBlack: boolean;
  /** Left position in white-key units (for black keys) */
  whiteIndex: number;
}

// 2 full octaves (C..C+2): lower octave Z-M + S D G H J, upper octave Q-I + 2 3 5 6 7
const PIANO_KEYS: PianoKeySpec[] = [
  // Lower octave (semitone 0..11)
  { id: "p0", keyCode: "KeyZ", keyLabel: "Z", noteBase: "C", displayName: "低八度 C (Do)", semitone: 0, isBlack: false, whiteIndex: 0 },
  { id: "p1", keyCode: "KeyS", keyLabel: "S", noteBase: "C#", displayName: "低八度 C#", semitone: 1, isBlack: true, whiteIndex: 0 },
  { id: "p2", keyCode: "KeyX", keyLabel: "X", noteBase: "D", displayName: "低八度 D (Re)", semitone: 2, isBlack: false, whiteIndex: 1 },
  { id: "p3", keyCode: "KeyD", keyLabel: "D", noteBase: "D#", displayName: "低八度 D#", semitone: 3, isBlack: true, whiteIndex: 1 },
  { id: "p4", keyCode: "KeyC", keyLabel: "C", noteBase: "E", displayName: "低八度 E (Mi)", semitone: 4, isBlack: false, whiteIndex: 2 },
  { id: "p5", keyCode: "KeyV", keyLabel: "V", noteBase: "F", displayName: "低八度 F (Fa)", semitone: 5, isBlack: false, whiteIndex: 3 },
  { id: "p6", keyCode: "KeyG", keyLabel: "G", noteBase: "F#", displayName: "低八度 F#", semitone: 6, isBlack: true, whiteIndex: 3 },
  { id: "p7", keyCode: "KeyB", keyLabel: "B", noteBase: "G", displayName: "低八度 G (Sol)", semitone: 7, isBlack: false, whiteIndex: 4 },
  { id: "p8", keyCode: "KeyH", keyLabel: "H", noteBase: "G#", displayName: "低八度 G#", semitone: 8, isBlack: true, whiteIndex: 4 },
  { id: "p9", keyCode: "KeyN", keyLabel: "N", noteBase: "A", displayName: "低八度 A (La)", semitone: 9, isBlack: false, whiteIndex: 5 },
  { id: "p10", keyCode: "KeyJ", keyLabel: "J", noteBase: "A#", displayName: "低八度 A#", semitone: 10, isBlack: true, whiteIndex: 5 },
  { id: "p11", keyCode: "KeyM", keyLabel: "M", noteBase: "B", displayName: "低八度 B (Si)", semitone: 11, isBlack: false, whiteIndex: 6 },
  // Upper octave (semitone 12..24)
  { id: "p12", keyCode: "KeyQ", keyLabel: "Q", noteBase: "C", displayName: "高八度 C (Do+)", semitone: 12, isBlack: false, whiteIndex: 7 },
  { id: "p13", keyCode: "Digit2", keyLabel: "2", noteBase: "C#", displayName: "高八度 C#", semitone: 13, isBlack: true, whiteIndex: 7 },
  { id: "p14", keyCode: "KeyW", keyLabel: "W", noteBase: "D", displayName: "高八度 D (Re+)", semitone: 14, isBlack: false, whiteIndex: 8 },
  { id: "p15", keyCode: "Digit3", keyLabel: "3", noteBase: "D#", displayName: "高八度 D#", semitone: 15, isBlack: true, whiteIndex: 8 },
  { id: "p16", keyCode: "KeyE", keyLabel: "E", noteBase: "E", displayName: "高八度 E (Mi+)", semitone: 16, isBlack: false, whiteIndex: 9 },
  { id: "p17", keyCode: "KeyR", keyLabel: "R", noteBase: "F", displayName: "高八度 F (Fa+)", semitone: 17, isBlack: false, whiteIndex: 10 },
  { id: "p18", keyCode: "Digit5", keyLabel: "5", noteBase: "F#", displayName: "高八度 F#", semitone: 18, isBlack: true, whiteIndex: 10 },
  { id: "p19", keyCode: "KeyT", keyLabel: "T", noteBase: "G", displayName: "高八度 G (Sol+)", semitone: 19, isBlack: false, whiteIndex: 11 },
  { id: "p20", keyCode: "Digit6", keyLabel: "6", noteBase: "G#", displayName: "高八度 G#", semitone: 20, isBlack: true, whiteIndex: 11 },
  { id: "p21", keyCode: "KeyY", keyLabel: "Y", noteBase: "A", displayName: "高八度 A (La+)", semitone: 21, isBlack: false, whiteIndex: 12 },
  { id: "p22", keyCode: "Digit7", keyLabel: "7", noteBase: "A#", displayName: "高八度 A#", semitone: 22, isBlack: true, whiteIndex: 12 },
  { id: "p23", keyCode: "KeyU", keyLabel: "U", noteBase: "B", displayName: "高八度 B (Si+)", semitone: 23, isBlack: false, whiteIndex: 13 },
  { id: "p24", keyCode: "KeyI", keyLabel: "I", noteBase: "C", displayName: "高八度 C2 (Do++)", semitone: 24, isBlack: false, whiteIndex: 14 },
];

interface GuitarChordSpec {
  id: string;
  keyCode: string;
  keyLabel: string;
  name: string;
  freqs: number[];
}

const GUITAR_CHORDS: GuitarChordSpec[] = [
  { id: "ch_C", keyCode: "Digit1", keyLabel: "1", name: "C", freqs: [130.81, 164.81, 196.0, 261.63, 329.63] },
  { id: "ch_Dm", keyCode: "Digit2", keyLabel: "2", name: "Dm", freqs: [146.83, 220.0, 293.66, 349.23] },
  { id: "ch_Em", keyCode: "Digit3", keyLabel: "3", name: "Em", freqs: [82.41, 123.47, 164.81, 196.0, 246.94, 329.63] },
  { id: "ch_F", keyCode: "Digit4", keyLabel: "4", name: "F", freqs: [87.31, 130.81, 174.61, 220.0, 261.63, 349.23] },
  { id: "ch_G", keyCode: "Digit5", keyLabel: "5", name: "G", freqs: [98.0, 123.47, 146.83, 196.0, 246.94, 392.0] },
  { id: "ch_Am", keyCode: "Digit6", keyLabel: "6", name: "Am", freqs: [110.0, 164.81, 220.0, 261.63, 329.63] },
  { id: "ch_G7", keyCode: "Digit7", keyLabel: "7", name: "G7", freqs: [98.0, 123.47, 146.83, 196.0, 246.94, 349.23] },
];

const GUITAR_CHORD_BY_ID = new Map(GUITAR_CHORDS.map((c) => [c.id, c]));

interface GuitarNoteSpec {
  id: string;
  keyCode: string;
  keyLabel: string;
  label: string;
  semitone: number; // offset from C3 (MIDI 48)
  stringIdx: number; // 0..5 for visual string vibration
}

const GUITAR_SINGLE_NOTES: GuitarNoteSpec[] = [
  { id: "gn0", keyCode: "KeyA", keyLabel: "A", label: "Do", semitone: 0, stringIdx: 4 },
  { id: "gn1", keyCode: "KeyS", keyLabel: "S", label: "Re", semitone: 2, stringIdx: 3 },
  { id: "gn2", keyCode: "KeyD", keyLabel: "D", label: "Mi", semitone: 4, stringIdx: 3 },
  { id: "gn3", keyCode: "KeyF", keyLabel: "F", label: "Fa", semitone: 5, stringIdx: 3 },
  { id: "gn4", keyCode: "KeyG", keyLabel: "G", label: "Sol", semitone: 7, stringIdx: 2 },
  { id: "gn5", keyCode: "KeyH", keyLabel: "H", label: "La", semitone: 9, stringIdx: 2 },
  { id: "gn6", keyCode: "KeyJ", keyLabel: "J", label: "Si", semitone: 11, stringIdx: 1 },
  { id: "gn7", keyCode: "KeyQ", keyLabel: "Q", label: "Do+", semitone: 12, stringIdx: 1 },
  { id: "gn8", keyCode: "KeyW", keyLabel: "W", label: "Re+", semitone: 14, stringIdx: 1 },
  { id: "gn9", keyCode: "KeyE", keyLabel: "E", label: "Mi+", semitone: 16, stringIdx: 0 },
  { id: "gn10", keyCode: "KeyR", keyLabel: "R", label: "Fa+", semitone: 17, stringIdx: 0 },
  { id: "gn11", keyCode: "KeyT", keyLabel: "T", label: "Sol+", semitone: 19, stringIdx: 0 },
  { id: "gn12", keyCode: "KeyY", keyLabel: "Y", label: "La+", semitone: 21, stringIdx: 0 },
  { id: "gn13", keyCode: "KeyU", keyLabel: "U", label: "Si+", semitone: 23, stringIdx: 0 },
  { id: "gn14", keyCode: "KeyI", keyLabel: "I", label: "Do++", semitone: 24, stringIdx: 0 },
];

interface DrumPadSpec {
  id: string;
  keyCode: string;
  altCode?: string;
  keyLabel: string;
  name: string;
  sub: string;
  row: "top" | "bottom";
  accent: "cymbal" | "tom" | "snare" | "kick";
}

const DRUM_PADS: DrumPadSpec[] = [
  { id: "crash", keyCode: "KeyU", keyLabel: "U", name: "吊镲", sub: "Crash", row: "top", accent: "cymbal" },
  { id: "hihat_o", keyCode: "KeyJ", keyLabel: "J", name: "开镲", sub: "Open HH", row: "top", accent: "cymbal" },
  { id: "tom_hi", keyCode: "KeyR", keyLabel: "R", name: "高通鼓", sub: "High Tom", row: "top", accent: "tom" },
  { id: "tom_mid", keyCode: "KeyT", keyLabel: "T", name: "中通鼓", sub: "Mid Tom", row: "top", accent: "tom" },
  { id: "ride", keyCode: "KeyI", keyLabel: "I", name: "叮叮镲", sub: "Ride", row: "top", accent: "cymbal" },
  { id: "hihat_c", keyCode: "KeyH", keyLabel: "H", name: "闭镲", sub: "Closed HH", row: "bottom", accent: "cymbal" },
  { id: "snare", keyCode: "KeyF", altCode: "KeyG", keyLabel: "F / G", name: "军鼓", sub: "Snare", row: "bottom", accent: "snare" },
  { id: "kick", keyCode: "Space", altCode: "KeyB", keyLabel: "Space", name: "底鼓", sub: "Kick", row: "bottom", accent: "kick" },
  { id: "tom_fl", keyCode: "KeyY", keyLabel: "Y", name: "落地鼓", sub: "Floor Tom", row: "bottom", accent: "tom" },
];

// 15 diatonic electric bass single notes (C2..C4, 4 thick strings)
const BASS_NOTES: GuitarNoteSpec[] = GUITAR_SINGLE_NOTES.map((n, idx) => ({
  ...n,
  id: `bn${idx}`,
  stringIdx: Math.min(3, Math.floor(idx / 4)),
}));

// ============================================================================
// Customizable Instrument Keybindings (localStorage persisted + Settings UI API)
// ============================================================================
const INST_KEYBIND_STORAGE_KEY = "chitosei_instrument_keybinds_v1";

export interface InstrumentKeybindItem {
  id: string;
  label: string;
  defaultCode: string;
}

type StoredInstrumentKeybinds = Partial<Record<InstrumentKind, Record<string, string>>>;

let cachedStoredKeybinds: StoredInstrumentKeybinds | null = null;
const cachedKeybindItems = new Map<InstrumentKind, InstrumentKeybindItem[]>();
const cachedDefaultCodeMap = new Map<InstrumentKind, Record<string, string>>();

export function formatKeyCodeLabel(code: string): string {
  if (!code) return "未绑定";
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return `Num${code.slice(6)}`;
  const map: Record<string, string> = {
    Space: "Space",
    Semicolon: ";",
    Quote: "'",
    Comma: ",",
    Period: ".",
    Slash: "/",
    Backslash: "\\",
    BracketLeft: "[",
    BracketRight: "]",
    Minus: "-",
    Equal: "=",
    Backquote: "`",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    Enter: "Enter",
    ShiftLeft: "LShift",
    ShiftRight: "RShift",
  };
  return map[code] || code;
}

export function getInstrumentKeybindItems(instrument: InstrumentKind): InstrumentKeybindItem[] {
  const existing = cachedKeybindItems.get(instrument);
  if (existing) return existing;
  let items: InstrumentKeybindItem[];
  if (instrument === "piano" || instrument === "trumpet" || instrument === "violin") {
    items = PIANO_KEYS.map((k) => ({
      id: k.id,
      label: k.displayName,
      defaultCode: k.keyCode,
    }));
  } else if (instrument === "bass") {
    items = BASS_NOTES.map((n) => ({
      id: n.id,
      label: `低音 ${n.label}`,
      defaultCode: n.keyCode,
    }));
  } else if (instrument === "guitar") {
    items = [
      ...GUITAR_CHORDS.map((c) => ({
        id: c.id,
        label: `和弦 ${c.name}`,
        defaultCode: c.keyCode,
      })),
      { id: "gc_strum", label: "再次扫弦", defaultCode: "Space" },
      ...GUITAR_SINGLE_NOTES.map((n) => ({
        id: n.id,
        label: `单音 ${n.label}`,
        defaultCode: n.keyCode,
      })),
    ];
  } else {
    items = DRUM_PADS.map((p) => ({
      id: p.id,
      label: `${p.name} (${p.sub})`,
      defaultCode: p.keyCode,
    }));
  }
  cachedKeybindItems.set(instrument, items);
  const defMap: Record<string, string> = {};
  for (const item of items) defMap[item.id] = item.defaultCode;
  cachedDefaultCodeMap.set(instrument, defMap);
  return items;
}

function loadStoredKeybinds(): StoredInstrumentKeybinds {
  if (cachedStoredKeybinds) return cachedStoredKeybinds;
  try {
    const raw = localStorage.getItem(INST_KEYBIND_STORAGE_KEY);
    if (!raw) {
      cachedStoredKeybinds = {};
      return cachedStoredKeybinds;
    }
    const parsed = JSON.parse(raw);
    const resolved: StoredInstrumentKeybinds =
      parsed && typeof parsed === "object" ? (parsed as StoredInstrumentKeybinds) : {};
    cachedStoredKeybinds = resolved;
    return resolved;
  } catch {
    cachedStoredKeybinds = {};
    return cachedStoredKeybinds;
  }
}

function saveStoredKeybinds(data: StoredInstrumentKeybinds): void {
  cachedStoredKeybinds = data;
  try {
    localStorage.setItem(INST_KEYBIND_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

export function getInstrumentBindingCode(instrument: InstrumentKind, actionId: string): string {
  const stored = loadStoredKeybinds()[instrument];
  if (stored && typeof stored[actionId] === "string" && stored[actionId]) {
    return stored[actionId];
  }
  let defMap = cachedDefaultCodeMap.get(instrument);
  if (!defMap) {
    getInstrumentKeybindItems(instrument);
    defMap = cachedDefaultCodeMap.get(instrument);
  }
  return defMap?.[actionId] || "";
}

export function getInstrumentBindingLabel(instrument: InstrumentKind, actionId: string): string {
  return formatKeyCodeLabel(getInstrumentBindingCode(instrument, actionId));
}

export function setInstrumentBinding(
  instrument: InstrumentKind,
  actionId: string,
  newCode: string,
): void {
  const items = getInstrumentKeybindItems(instrument);
  const all = { ...loadStoredKeybinds() };
  const map: Record<string, string> = { ...(all[instrument] || {}) };
  const prevCode = getInstrumentBindingCode(instrument, actionId);

  // Swap cleanly if newCode is already bound to another action on the same instrument
  for (const item of items) {
    if (item.id === actionId) continue;
    const curCode = map[item.id] || item.defaultCode;
    if (curCode === newCode) {
      map[item.id] = prevCode;
    }
  }
  map[actionId] = newCode;
  all[instrument] = map;
  saveStoredKeybinds(all);
}

export function resetInstrumentBindings(instrument?: InstrumentKind): void {
  if (!instrument) {
    cachedStoredKeybinds = {};
    localStorage.removeItem(INST_KEYBIND_STORAGE_KEY);
    return;
  }
  const all = { ...loadStoredKeybinds() };
  delete all[instrument];
  saveStoredKeybinds(all);
}

/**
 * Renders the exact visual instrument keyboard/fretboard/drum-kit HTML
 * for interactive keybinding customization (Phone Settings -> 演奏).
 */
export function renderInstrumentKeybindBoardHtml(
  instrument: InstrumentKind,
  listeningActionId: string | null = null,
): string {
  const capFor = (actionId: string) =>
    listeningActionId === actionId ? "请按键" : getInstrumentBindingLabel(instrument, actionId);
  const listenCls = (actionId: string) => (listeningActionId === actionId ? " listening" : "");

  if (instrument === "piano" || instrument === "trumpet" || instrument === "violin") {
    const whites = PIANO_KEYS.filter((k) => !k.isBlack);
    const blacks = PIANO_KEYS.filter((k) => k.isBlack);
    const whitePct = 100 / whites.length;
    return `
      <div class="inst-piano-wrap inst-rebind-piano">
        <div class="inst-piano-whites">
          ${whites
            .map(
              (k) => `
            <button class="inst-white-key${listenCls(k.id)}" data-rebind-id="${k.id}" data-rebind-label="${escapeHtml(k.displayName)}" type="button">
              <span class="inst-k-note">${k.noteBase}</span>
              <span class="inst-k-cap">${escapeHtml(capFor(k.id))}</span>
            </button>
          `,
            )
            .join("")}
        </div>
        <div class="inst-piano-blacks">
          ${blacks
            .map((k) => {
              const leftPct = (k.whiteIndex + 0.67) * whitePct;
              return `
                <button class="inst-black-key${listenCls(k.id)}" data-rebind-id="${k.id}" data-rebind-label="${escapeHtml(k.displayName)}" style="left:${leftPct.toFixed(3)}%; width:${(whitePct * 0.66).toFixed(3)}%;" type="button">
                  <span class="inst-k-cap">${escapeHtml(capFor(k.id))}</span>
                </button>
              `;
            })
            .join("")}
        </div>
      </div>
    `;
  }

  if (instrument === "bass") {
    return `
      <div class="inst-guitar-wrap">
        <div class="inst-guitar-strings" aria-hidden="true">
          ${[0, 1, 2, 3]
            .map((i) => `<div class="inst-gstring" style="height:${2.2 + i * 0.55}px;"></div>`)
            .join("")}
        </div>
        <div class="inst-guitar-notes">
          ${BASS_NOTES.map(
            (n) => `
            <button class="inst-gnote-btn${listenCls(n.id)}" data-rebind-id="${n.id}" data-rebind-label="低音 ${escapeHtml(n.label)}" type="button">
              <span class="inst-gnote-lbl">${n.label}</span>
              <span class="inst-k-cap">${escapeHtml(capFor(n.id))}</span>
            </button>
          `,
          ).join("")}
        </div>
      </div>
    `;
  }

  if (instrument === "guitar") {
    return `
      <div class="inst-guitar-wrap">
        <div class="inst-guitar-chords">
          <span class="inst-section-tag">和弦扫弦</span>
          ${GUITAR_CHORDS.map(
            (c) => `
            <button class="inst-chord-btn${listenCls(c.id)}" data-rebind-id="${c.id}" data-rebind-label="和弦 ${escapeHtml(c.name)}" type="button">
              <span class="inst-chord-name">${c.name}</span>
              <span class="inst-k-cap">${escapeHtml(capFor(c.id))}</span>
            </button>
          `,
          ).join("")}
          <button class="inst-chord-btn strum${listenCls("gc_strum")}" data-rebind-id="gc_strum" data-rebind-label="再次扫弦" type="button">
            <span class="inst-chord-name">扫弦</span>
            <span class="inst-k-cap">${escapeHtml(capFor("gc_strum"))}</span>
          </button>
        </div>
        <div class="inst-guitar-strings" aria-hidden="true">
          ${[0, 1, 2, 3, 4, 5]
            .map((i) => `<div class="inst-gstring" style="height:${1 + i * 0.35}px;"></div>`)
            .join("")}
        </div>
        <div class="inst-guitar-notes">
          ${GUITAR_SINGLE_NOTES.map(
            (n) => `
            <button class="inst-gnote-btn${listenCls(n.id)}" data-rebind-id="${n.id}" data-rebind-label="单音 ${escapeHtml(n.label)}" type="button">
              <span class="inst-gnote-lbl">${n.label}</span>
              <span class="inst-k-cap">${escapeHtml(capFor(n.id))}</span>
            </button>
          `,
          ).join("")}
        </div>
      </div>
    `;
  }

  const topRow = DRUM_PADS.filter((p) => p.row === "top");
  const bottomRow = DRUM_PADS.filter((p) => p.row === "bottom");
  const renderPad = (p: DrumPadSpec) => `
    <button class="inst-drum-pad accent-${p.accent}${listenCls(p.id)}" data-rebind-id="${p.id}" data-rebind-label="${escapeHtml(p.name)} (${escapeHtml(p.sub)})" type="button">
      <span class="inst-drum-name">${p.name}</span>
      <span class="inst-drum-sub">${p.sub}</span>
      <span class="inst-k-cap">${escapeHtml(capFor(p.id))}</span>
    </button>
  `;
  return `
    <div class="inst-drum-wrap">
      <div class="inst-drum-row">${topRow.map(renderPad).join("")}</div>
      <div class="inst-drum-row">${bottomRow.map(renderPad).join("")}</div>
    </div>
  `;
}

// ============================================================================
// Floating Bottom-Docked Instrument Performance Console
// ============================================================================
export interface InstrumentModalController {
  close: () => void;
}

export interface BandPerformanceSession {
  chart: BandChartData;
  trackIndex: number;
  speed: number;
  startAt: number;
  backingAutoPlay: boolean;
  claimedTrackIndices: number[];
  onFinish?: () => void;
}

export function openInstrumentModal(opts: {
  rootEl: HTMLElement;
  instrument: InstrumentKind;
  roomName: string;
  roomKey?: string;
  bandSession?: BandPerformanceSession;
  onPlayNote: (instrument: InstrumentKind, noteId: string, freq: number) => void;
  onToast?: (msg: string, ms?: number) => void;
  onClose: () => void;
}): InstrumentModalController {
  const {
    rootEl,
    instrument,
    roomName,
    roomKey = "",
    bandSession,
    onPlayNote,
    onToast,
    onClose,
  } = opts;

  let closed = false;
  let octaveOffset = 0; // -1, 0, +1
  let lastChord: GuitarChordSpec = GUITAR_CHORDS[0];
  let recentNotes: string[] = [];

  // ==================== Discussion 04: Event-Stream Recording State ====================
  let isRecording = false;
  let recordAnchorPerf = 0;
  let recordedEvents: RecordedNoteEvent[] = [];
  let pendingTapeEvents: RecordedNoteEvent[] | null = null;
  let pendingTapeDurationMs = 0;
  let selectedTapeColor: CassetteColor = "classic_blue";
  let savingTape = false;

  // ==================== Discussion 03 & 04: Falling-Note Rhythm & Follow-Wait State ====================
  interface RuntimeChartNote extends BandChartNote {
    hit: boolean;
    missed: boolean;
  }
  interface RuntimeBackingEvent {
    tMs: number;
    instrument: InstrumentKind;
    noteId: string;
    freq: number;
    played: boolean;
  }
  interface RhythmRuntime {
    chart: BandChartData;
    track: BandChartTrack;
    notes: RuntimeChartNote[];
    backing: RuntimeBackingEvent[];
    speed: number;
    waitMode: boolean;
    backingAutoPlay: boolean;
    songMs: number;
    lastPerf: number;
    pausedForWait: boolean;
    finished: boolean;
    perfect: number;
    good: number;
    miss: number;
    combo: number;
    maxCombo: number;
    lastJudge: { text: string; color: string; at: number } | null;
    isBand: boolean;
    finishReported: boolean;
  }

  let rhythm: RhythmRuntime | null = null;
  let rhythmRafId: number | null = null;
  let chartPickerOpen = false;
  let chartListLoaded = false;
  let chartSummaries: BandChartSummary[] = [];
  let pickerSelectedChartId = "";
  let pickerLoadedChart: BandChartData | null = null;
  let pickerTrackIndex = 0;
  let pickerSpeed = 1.0;
  let pickerWaitMode = false;
  let pickerBacking = true;
  let highlightedWaitIds = new Set<string>();

  const TITLE_META_MAP: Record<InstrumentKind, { icon: string; name: string; tip: string }> = {
    piano: { icon: instrumentFlatIcon("piano", 22), name: "立式钢琴", tip: "[-/+] 调八度 · ESC 退出" },
    guitar: { icon: instrumentFlatIcon("guitar", 22), name: "木吉他", tip: "[-/+] 调八度 · ESC 退出" },
    drum: { icon: instrumentFlatIcon("drum", 22), name: "架子鼓", tip: "ESC 退出" },
    bass: { icon: instrumentFlatIcon("bass", 22), name: "电贝斯", tip: "[-/+] 调八度 · ESC 退出" },
    trumpet: { icon: instrumentFlatIcon("trumpet", 22), name: "小号", tip: "[-/+] 调八度 · ESC 退出" },
    violin: { icon: instrumentFlatIcon("violin", 22), name: "小提琴", tip: "[-/+] 调八度 · ESC 退出" },
  };
  const titleMeta = TITLE_META_MAP[instrument];

  const pushTicker = (label: string) => {
    recentNotes.push(label);
    if (recentNotes.length > 10) recentNotes.shift();
    const el = document.getElementById("inst-note-ticker");
    if (el) el.textContent = recentNotes.join(" · ");
  };

  const flashPad = (domId: string, ms = 170) => {
    const el = document.getElementById(domId);
    if (!el) return;
    el.classList.add("pressed");
    window.setTimeout(() => el.classList.remove("pressed"), ms);
  };

  const vibrateGuitarStrings = (indices: number[]) => {
    for (const idx of indices) {
      const strEl = document.getElementById(`inst-gstr-${idx}`);
      if (!strEl) continue;
      strEl.classList.remove("vibrating");
      void strEl.offsetWidth;
      strEl.classList.add("vibrating");
    }
  };

  const getPadDomId = (inst: InstrumentKind, noteId: string): string => {
    if (inst === "piano" || inst === "trumpet" || inst === "violin") return `inst-pk-${noteId}`;
    if (inst === "bass") return `inst-bn-${noteId}`;
    if (inst === "guitar") {
      return noteId.startsWith("ch_") ? `inst-gc-${noteId}` : `inst-gn-${noteId}`;
    }
    return `inst-dp-${noteId}`;
  };

  const updateWaitHighlights = (nextIds: Set<string>) => {
    for (const oldId of highlightedWaitIds) {
      if (!nextIds.has(oldId)) {
        document.getElementById(getPadDomId(instrument, oldId))?.classList.remove("inst-wait-hint");
      }
    }
    for (const id of nextIds) {
      if (!highlightedWaitIds.has(id)) {
        document.getElementById(getPadDomId(instrument, id))?.classList.add("inst-wait-hint");
      }
    }
    highlightedWaitIds = nextIds;
  };

  const clearWaitHighlights = () => {
    updateWaitHighlights(new Set());
  };

  const recordAndJudgeNote = (inst: InstrumentKind, noteId: string, freq: number) => {
    // 1) Event-stream recording
    if (isRecording) {
      const nowPerf = performance.now();
      if (recordedEvents.length === 0) recordAnchorPerf = nowPerf;
      const tMs = Math.max(0, Math.round(nowPerf - recordAnchorPerf));
      if (recordedEvents.length < 3000) {
        recordedEvents.push({ tMs, instrument: inst, noteId, freq });
        const cntEl = document.getElementById("inst-rec-count");
        if (cntEl) cntEl.textContent = `${recordedEvents.length} 音`;
      }
    }

    // 2) Rhythm / Follow-Chart hit evaluation
    if (!rhythm || rhythm.finished || inst !== instrument) return;
    const nowSong = rhythm.songMs;

    if (rhythm.waitMode) {
      // In Follow-Wait mode, accept any unhit note within [-120ms, +380ms] of current frozen/active songMs
      const target = rhythm.notes.find(
        (n) => !n.hit && !n.missed && n.noteId === noteId && n.tMs >= nowSong - 180 && n.tMs <= nowSong + 380,
      );
      if (target) {
        target.hit = true;
        rhythm.perfect += 1;
        rhythm.combo += 1;
        if (rhythm.combo > rhythm.maxCombo) rhythm.maxCombo = rhythm.combo;
        rhythm.lastJudge = { text: "GREAT", color: "#4ade80", at: performance.now() };
      }
      return;
    }

    // Standard / Band rhythm timing window
    let best: RuntimeChartNote | null = null;
    let bestAbs = 9999;
    for (const n of rhythm.notes) {
      if (n.hit || n.missed) continue;
      if (n.noteId !== noteId) continue;
      const diff = Math.abs(n.tMs - nowSong);
      if (diff <= 240 && diff < bestAbs) {
        bestAbs = diff;
        best = n;
      }
    }
    if (best) {
      best.hit = true;
      rhythm.combo += 1;
      if (rhythm.combo > rhythm.maxCombo) rhythm.maxCombo = rhythm.combo;
      if (bestAbs <= 105) {
        rhythm.perfect += 1;
        rhythm.lastJudge = { text: "PERFECT", color: "#facc15", at: performance.now() };
      } else {
        rhythm.good += 1;
        rhythm.lastJudge = { text: "GOOD", color: "#38bdf8", at: performance.now() };
      }
    }
  };

  const triggerPianoKey = (k: PianoKeySpec) => {
    const baseMidi = 60 + octaveOffset * 12; // C4 default
    const midi = baseMidi + k.semitone;
    const freq = midiToFreq(midi);
    const oct = Math.floor(midi / 12) - 1;
    if (instrument === "trumpet") sharedInstrumentSynth.playTrumpet(freq, 1);
    else if (instrument === "violin") sharedInstrumentSynth.playViolin(freq, 1);
    else sharedInstrumentSynth.playPiano(freq, 1);
    onPlayNote(instrument, k.id, freq);
    flashPad(`inst-pk-${k.id}`, 190);
    pushTicker(`${k.noteBase}${oct}`);
    recordAndJudgeNote(instrument, k.id, freq);
  };

  const triggerBassNote = (n: GuitarNoteSpec) => {
    const baseMidi = 36 + octaveOffset * 12; // C2 default (deep electric bass)
    const freq = midiToFreq(baseMidi + n.semitone);
    sharedInstrumentSynth.playBass(freq, 1);
    onPlayNote("bass", n.id, freq);
    flashPad(`inst-bn-${n.id}`, 190);
    vibrateGuitarStrings([n.stringIdx]);
    pushTicker(n.label);
    recordAndJudgeNote("bass", n.id, freq);
  };

  const triggerGuitarChord = (ch: GuitarChordSpec) => {
    lastChord = ch;
    const mult = Math.pow(2, octaveOffset);
    const shifted = ch.freqs.map((f) => f * mult);
    sharedInstrumentSynth.playGuitarChord(shifted, 1);
    onPlayNote("guitar", ch.id, shifted[0]);
    flashPad(`inst-gc-${ch.id}`, 220);
    vibrateGuitarStrings([0, 1, 2, 3, 4, 5]);
    pushTicker(`${ch.name}和弦`);
    recordAndJudgeNote("guitar", ch.id, shifted[0]);
  };

  const triggerGuitarNote = (n: GuitarNoteSpec) => {
    const baseMidi = 48 + (octaveOffset + 1) * 12; // C4 default
    const freq = midiToFreq(baseMidi + n.semitone);
    sharedInstrumentSynth.playGuitarPluck(freq, 1);
    onPlayNote("guitar", n.id, freq);
    flashPad(`inst-gn-${n.id}`, 180);
    vibrateGuitarStrings([n.stringIdx]);
    pushTicker(n.label);
    recordAndJudgeNote("guitar", n.id, freq);
  };

  const triggerDrumPad = (pad: DrumPadSpec) => {
    sharedInstrumentSynth.playDrum(pad.id, 1);
    onPlayNote("drum", pad.id, 0);
    flashPad(`inst-dp-${pad.id}`, 150);
    pushTicker(pad.name);
    recordAndJudgeNote("drum", pad.id, 0);
  };

  const stopRhythm = () => {
    if (rhythmRafId !== null) {
      window.cancelAnimationFrame(rhythmRafId);
      rhythmRafId = null;
    }
    rhythm = null;
    clearWaitHighlights();
    const wrap = document.getElementById("inst-rhythm-stage");
    if (wrap) wrap.style.display = "none";
  };

  const getLaneXAndWidth = (
    noteId: string,
    width: number,
  ): { x: number; w: number; color: string; cap: string } => {
    if (instrument === "piano" || instrument === "trumpet" || instrument === "violin") {
      const k = PIANO_KEYS.find((p) => p.id === noteId) || PIANO_KEYS[0];
      const whiteW = width / 15;
      const whiteCol =
        instrument === "trumpet" ? "#eab308" : instrument === "violin" ? "#f472b6" : "#60a5fa";
      if (k.isBlack) {
        return {
          x: (k.whiteIndex + 0.67) * whiteW,
          w: whiteW * 0.66,
          color: "#f59e0b",
          cap: getInstrumentBindingLabel(instrument, k.id),
        };
      }
      return {
        x: k.whiteIndex * whiteW + 2,
        w: whiteW - 4,
        color: whiteCol,
        cap: getInstrumentBindingLabel(instrument, k.id),
      };
    }
    if (instrument === "bass") {
      const idx = Math.max(0, BASS_NOTES.findIndex((n) => n.id === noteId));
      const laneW = width / BASS_NOTES.length;
      return {
        x: idx * laneW + 2,
        w: laneW - 4,
        color: "#34d399",
        cap: getInstrumentBindingLabel("bass", BASS_NOTES[idx]?.id || "bn0"),
      };
    }
    if (instrument === "guitar") {
      const idx = Math.max(0, GUITAR_SINGLE_NOTES.findIndex((n) => n.id === noteId));
      const laneW = width / GUITAR_SINGLE_NOTES.length;
      return {
        x: idx * laneW + 2,
        w: laneW - 4,
        color: "#fb923c",
        cap: getInstrumentBindingLabel("guitar", GUITAR_SINGLE_NOTES[idx]?.id || "gn0"),
      };
    }
    const dIdx = Math.max(0, DRUM_PADS.findIndex((p) => p.id === noteId));
    const laneW = width / DRUM_PADS.length;
    const pad = DRUM_PADS[dIdx] || DRUM_PADS[0];
    const col =
      pad.accent === "kick"
        ? "#ef4444"
        : pad.accent === "cymbal"
          ? "#eab308"
          : pad.accent === "snare"
            ? "#38bdf8"
            : "#a78bfa";
    return {
      x: dIdx * laneW + 4,
      w: laneW - 8,
      color: col,
      cap: getInstrumentBindingLabel("drum", pad.id),
    };
  };

  const renderRhythmCanvas = (r: RhythmRuntime, nowPerf: number) => {
    const canvas = document.getElementById("inst-chart-canvas") as HTMLCanvasElement | null;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width || 720));
    const cssH = Math.max(120, Math.round(rect.height || 156));
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Dark stage background
    ctx.fillStyle = "#111622";
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle vertical lane dividers
    const laneCount = instrument === "drum" ? DRUM_PADS.length : 15;
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    for (let i = 1; i < laneCount; i++) {
      const lx = (i / laneCount) * cssW;
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, cssH);
      ctx.stroke();
    }

    const hitY = cssH - 24;
    const lookAheadMs = 2200 / Math.max(0.5, r.speed);

    // Hit line glow
    ctx.fillStyle = r.pausedForWait ? "rgba(250, 204, 21, 0.25)" : "rgba(96, 165, 250, 0.16)";
    ctx.fillRect(0, hitY - 5, cssW, 10);
    ctx.strokeStyle = r.pausedForWait ? "#facc15" : "#60a5fa";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, hitY);
    ctx.lineTo(cssW, hitY);
    ctx.stroke();

    // Draw approaching notes
    for (const n of r.notes) {
      if (n.hit) continue;
      const dt = n.tMs - r.songMs;
      if (dt > lookAheadMs + 200 || dt < -280) continue;
      const yBottom = hitY - (dt / lookAheadMs) * (hitY - 10);
      const barH = Math.max(16, Math.min(54, (n.durMs / lookAheadMs) * (hitY - 10)));
      const yTop = yBottom - barH;
      const lane = getLaneXAndWidth(n.noteId, cssW);

      ctx.globalAlpha = n.missed ? 0.35 : 0.95;
      ctx.fillStyle = n.missed ? "#64748b" : lane.color;
      ctx.beginPath();
      ctx.roundRect(lane.x, yTop, lane.w, barH, 4);
      ctx.fill();

      // Keycap hint inside note bar
      ctx.fillStyle = "#0b101a";
      ctx.font = "700 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(lane.cap, lane.x + lane.w * 0.5, yBottom - 8);
    }
    ctx.globalAlpha = 1;

    // 3-2-1 Countdown overlay before songMs reaches 0
    if (r.songMs < 0) {
      const secLeft = Math.ceil(-r.songMs / (1000 * r.speed));
      ctx.fillStyle = "rgba(10, 14, 24, 0.55)";
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.fillStyle = "#facc15";
      ctx.font = "800 44px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(secLeft > 0 ? String(secLeft) : "GO!", cssW * 0.5, cssH * 0.45);
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 13px system-ui, sans-serif";
      ctx.fillText(
        r.isBand ? "乐队合奏倒计时 · 准备按对应键位" : "跟弹准备中...",
        cssW * 0.5,
        cssH * 0.76,
      );
    } else if (r.pausedForWait) {
      ctx.fillStyle = "#fde047";
      ctx.font = "700 12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("⏸ 跟弹等待：请按下高亮键位继续", cssW * 0.5, 16);
    } else if (r.finished) {
      const total = r.notes.length || 1;
      const acc = Math.round(((r.perfect + r.good * 0.7) / total) * 100);
      ctx.fillStyle = "rgba(10, 14, 24, 0.78)";
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.fillStyle = "#4ade80";
      ctx.font = "800 22px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`演奏完成！准确率 ${acc}% · 最大连击 ${r.maxCombo}`, cssW * 0.5, cssH * 0.44);
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "500 12.5px system-ui, sans-serif";
      ctx.fillText(
        `PERFECT ${r.perfect}  ·  GOOD ${r.good}  ·  MISS ${r.miss}`,
        cssW * 0.5,
        cssH * 0.68,
      );
    }

    // Floating judgement badge
    if (r.lastJudge && nowPerf - r.lastJudge.at < 650) {
      const prog = (nowPerf - r.lastJudge.at) / 650;
      ctx.globalAlpha = 1 - prog;
      ctx.fillStyle = r.lastJudge.color;
      ctx.font = "800 16px system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(
        r.combo >= 2 ? `${r.lastJudge.text}  ${r.combo} COMBO` : r.lastJudge.text,
        cssW - 14,
        22 - prog * 8,
      );
      ctx.globalAlpha = 1;
    }

    // Top-left status text
    const pct = r.chart.durationMs > 0 ? Math.max(0, Math.min(100, Math.round((r.songMs / r.chart.durationMs) * 100))) : 0;
    ctx.fillStyle = "rgba(226, 232, 240, 0.86)";
    ctx.font = "600 11.5px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(
      `${r.chart.title} · ${r.track.name} (${r.speed}x) · ${pct}%`,
      10,
      16,
    );

    ctx.restore();
  };

  const startRhythmRuntime = (params: {
    chart: BandChartData;
    trackIndex: number;
    speed: number;
    waitMode: boolean;
    backingAutoPlay: boolean;
    startDelayMs: number;
    isBand: boolean;
    claimedTrackIndices?: number[];
  }) => {
    stopRhythm();
    const {
      chart,
      trackIndex,
      speed,
      waitMode,
      backingAutoPlay,
      startDelayMs,
      isBand,
      claimedTrackIndices = [trackIndex],
    } = params;

    const rawTrack =
      chart.tracks.find((t) => t.trackIndex === trackIndex) || chart.tracks[0];
    if (!rawTrack) return;

    const mappedTrack =
      rawTrack.instrument === instrument
        ? rawTrack
        : remapChartTrackInstrument(rawTrack, instrument);

    const runtimeNotes: RuntimeChartNote[] = mappedTrack.notes.map((n) => ({
      ...n,
      hit: false,
      missed: false,
    }));

    const backing: RuntimeBackingEvent[] = [];
    if (backingAutoPlay) {
      const claimedSet = new Set(claimedTrackIndices);
      for (const tr of chart.tracks) {
        if (claimedSet.has(tr.trackIndex)) continue;
        for (const n of tr.notes) {
          backing.push({
            tMs: n.tMs,
            instrument: tr.instrument,
            noteId: n.noteId,
            freq: n.freq,
            played: false,
          });
        }
      }
      backing.sort((a, b) => a.tMs - b.tMs);
    }

    const nowPerf = performance.now();
    rhythm = {
      chart,
      track: mappedTrack,
      notes: runtimeNotes,
      backing,
      speed,
      waitMode,
      backingAutoPlay,
      songMs: -startDelayMs * speed,
      lastPerf: nowPerf,
      pausedForWait: false,
      finished: false,
      perfect: 0,
      good: 0,
      miss: 0,
      combo: 0,
      maxCombo: 0,
      lastJudge: null,
      isBand,
      finishReported: false,
    };

    const wrap = document.getElementById("inst-rhythm-stage");
    if (wrap) wrap.style.display = "block";

    const tick = (now: number) => {
      if (closed || !rhythm) return;
      const dtMs = Math.min(80, Math.max(0, now - rhythm.lastPerf));
      rhythm.lastPerf = now;

      if (!rhythm.finished) {
        let nextSongMs = rhythm.songMs + dtMs * rhythm.speed;
        rhythm.pausedForWait = false;

        if (rhythm.waitMode) {
          const nextUnhit = rhythm.notes.find((n) => !n.hit && !n.missed);
          if (nextUnhit && nextSongMs >= nextUnhit.tMs) {
            nextSongMs = nextUnhit.tMs;
            rhythm.pausedForWait = true;
            const hintSet = new Set<string>();
            for (const n of rhythm.notes) {
              if (!n.hit && !n.missed && Math.abs(n.tMs - nextUnhit.tMs) <= 40) {
                hintSet.add(n.noteId);
              }
            }
            updateWaitHighlights(hintSet);
          } else {
            clearWaitHighlights();
          }
        } else {
          // Mark missed notes in non-wait mode
          for (const n of rhythm.notes) {
            if (!n.hit && !n.missed && nextSongMs - n.tMs > 240) {
              n.missed = true;
              rhythm.miss += 1;
              rhythm.combo = 0;
              rhythm.lastJudge = { text: "MISS", color: "#f87171", at: now };
            }
          }
        }

        rhythm.songMs = nextSongMs;

        // Trigger auto-backing notes softly
        if (rhythm.backingAutoPlay && rhythm.songMs >= 0) {
          for (const ev of rhythm.backing) {
            if (ev.played) continue;
            if (ev.tMs <= rhythm.songMs) {
              ev.played = true;
              if (ev.instrument === "piano") sharedInstrumentSynth.playPiano(ev.freq, 0.36);
              else if (ev.instrument === "guitar") sharedInstrumentSynth.playGuitarPluck(ev.freq, 0.36);
              else if (ev.instrument === "bass") sharedInstrumentSynth.playBass(ev.freq, 0.40);
              else if (ev.instrument === "trumpet") sharedInstrumentSynth.playTrumpet(ev.freq, 0.34);
              else if (ev.instrument === "violin") sharedInstrumentSynth.playViolin(ev.freq, 0.34);
              else sharedInstrumentSynth.playDrum(ev.noteId, 0.36);
            } else {
              break;
            }
          }
        }

        const endTime = Math.max(
          rhythm.chart.durationMs,
          (rhythm.notes[rhythm.notes.length - 1]?.tMs ?? 0) + 600,
        );
        const allHandled = rhythm.notes.every((n) => n.hit || n.missed);
        if (rhythm.songMs >= endTime + 450 && (allHandled || !rhythm.waitMode)) {
          rhythm.finished = true;
          clearWaitHighlights();
          if (rhythm.isBand && !rhythm.finishReported) {
            rhythm.finishReported = true;
            bandSession?.onFinish?.();
          }
        }
      }

      renderRhythmCanvas(rhythm, now);
      rhythmRafId = window.requestAnimationFrame(tick);
    };

    rhythmRafId = window.requestAnimationFrame(tick);
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    stopRhythm();
    window.removeEventListener("keydown", onKeyDown, true);
    rootEl.innerHTML = "";
    onClose();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (closed) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "SELECT" ||
        target.tagName === "TEXTAREA")
    ) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        target.blur();
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
      return;
    }

    // Consume gameplay hotkeys while performing so character doesn't wander/open phone
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;

    if (instrument === "piano" || instrument === "trumpet" || instrument === "violin") {
      const keySpec = PIANO_KEYS.find(
        (k) => getInstrumentBindingCode(instrument, k.id) === e.code,
      );
      if (keySpec) {
        triggerPianoKey(keySpec);
        return;
      }
      if (e.code === "Minus" || e.code === "BracketLeft") {
        octaveOffset = Math.max(-1, octaveOffset - 1);
        updateOctaveBadge();
        return;
      }
      if (e.code === "Equal" || e.code === "BracketRight") {
        octaveOffset = Math.min(1, octaveOffset + 1);
        updateOctaveBadge();
        return;
      }
      return;
    }

    if (instrument === "bass") {
      const bn = BASS_NOTES.find(
        (n) => getInstrumentBindingCode("bass", n.id) === e.code,
      );
      if (bn) {
        triggerBassNote(bn);
        return;
      }
      if (e.code === "Minus") {
        octaveOffset = Math.max(-1, octaveOffset - 1);
        updateOctaveBadge();
        return;
      }
      if (e.code === "Equal") {
        octaveOffset = Math.min(1, octaveOffset + 1);
        updateOctaveBadge();
        return;
      }
      return;
    }

    if (instrument === "guitar") {
      if (getInstrumentBindingCode("guitar", "gc_strum") === e.code) {
        triggerGuitarChord(lastChord);
        return;
      }
      const ch = GUITAR_CHORDS.find(
        (c) => getInstrumentBindingCode("guitar", c.id) === e.code,
      );
      if (ch) {
        triggerGuitarChord(ch);
        return;
      }
      const gn = GUITAR_SINGLE_NOTES.find(
        (n) => getInstrumentBindingCode("guitar", n.id) === e.code,
      );
      if (gn) {
        triggerGuitarNote(gn);
        return;
      }
      if (e.code === "Minus") {
        octaveOffset = Math.max(-1, octaveOffset - 1);
        updateOctaveBadge();
        return;
      }
      if (e.code === "Equal") {
        octaveOffset = Math.min(1, octaveOffset + 1);
        updateOctaveBadge();
        return;
      }
      return;
    }

    if (instrument === "drum") {
      const pad = DRUM_PADS.find((p) => {
        const bound = getInstrumentBindingCode("drum", p.id);
        return bound === e.code || (bound === p.keyCode && p.altCode === e.code);
      });
      if (pad) triggerDrumPad(pad);
    }
  };

  const updateOctaveBadge = () => {
    const el = document.getElementById("inst-oct-val");
    if (el) {
      const label = octaveOffset === 0 ? "标准" : octaveOffset > 0 ? `+${octaveOffset} 八度` : `${octaveOffset} 八度`;
      el.textContent = label;
    }
  };

  const renderInstrumentBody = (): string => {
    if (instrument === "piano" || instrument === "trumpet" || instrument === "violin") {
      const whites = PIANO_KEYS.filter((k) => !k.isBlack);
      const blacks = PIANO_KEYS.filter((k) => k.isBlack);
      const whitePct = 100 / whites.length;
      return `
        <div class="inst-piano-wrap">
          <div class="inst-piano-whites">
            ${whites
              .map(
                (k) => `
              <button id="inst-pk-${k.id}" class="inst-white-key" data-pk="${k.id}" type="button">
                <span class="inst-k-note">${k.noteBase}</span>
                <span class="inst-k-cap">${escapeHtml(getInstrumentBindingLabel(instrument, k.id))}</span>
              </button>
            `,
              )
              .join("")}
          </div>
          <div class="inst-piano-blacks">
            ${blacks
              .map((k) => {
                const leftPct = (k.whiteIndex + 0.67) * whitePct;
                return `
                  <button id="inst-pk-${k.id}" class="inst-black-key" data-pk="${k.id}" style="left:${leftPct.toFixed(3)}%; width:${(whitePct * 0.66).toFixed(3)}%;" type="button">
                    <span class="inst-k-cap">${escapeHtml(getInstrumentBindingLabel(instrument, k.id))}</span>
                  </button>
                `;
              })
              .join("")}
          </div>
        </div>
      `;
    }

    if (instrument === "bass") {
      return `
        <div class="inst-guitar-wrap">
          <div class="inst-guitar-strings" aria-hidden="true">
            ${[0, 1, 2, 3]
              .map(
                (i) =>
                  `<div id="inst-gstr-${i}" class="inst-gstring" style="height:${2.2 + i * 0.55}px;"></div>`,
              )
              .join("")}
          </div>
          <div class="inst-guitar-notes">
            ${BASS_NOTES.map(
              (n) => `
              <button id="inst-bn-${n.id}" class="inst-gnote-btn" data-bn="${n.id}" type="button">
                <span class="inst-gnote-lbl">${n.label}</span>
                <span class="inst-k-cap">${escapeHtml(getInstrumentBindingLabel("bass", n.id))}</span>
              </button>
            `,
            ).join("")}
          </div>
        </div>
      `;
    }

    if (instrument === "guitar") {
      return `
        <div class="inst-guitar-wrap">
          <div class="inst-guitar-chords">
            <span class="inst-section-tag">和弦扫弦</span>
            ${GUITAR_CHORDS.map(
              (c) => `
              <button id="inst-gc-${c.id}" class="inst-chord-btn" data-gc="${c.id}" type="button">
                <span class="inst-chord-name">${c.name}</span>
                <span class="inst-k-cap">${escapeHtml(getInstrumentBindingLabel("guitar", c.id))}</span>
              </button>
            `,
            ).join("")}
            <button id="inst-gc-strum" class="inst-chord-btn strum" type="button">
              <span class="inst-chord-name">扫弦</span>
              <span class="inst-k-cap">${escapeHtml(getInstrumentBindingLabel("guitar", "gc_strum"))}</span>
            </button>
          </div>
          <div class="inst-guitar-strings" aria-hidden="true">
            ${[0, 1, 2, 3, 4, 5]
              .map(
                (i) =>
                  `<div id="inst-gstr-${i}" class="inst-gstring" style="height:${1 + i * 0.35}px;"></div>`,
              )
              .join("")}
          </div>
          <div class="inst-guitar-notes">
            ${GUITAR_SINGLE_NOTES.map(
              (n) => `
              <button id="inst-gn-${n.id}" class="inst-gnote-btn" data-gn="${n.id}" type="button">
                <span class="inst-gnote-lbl">${n.label}</span>
                <span class="inst-k-cap">${escapeHtml(getInstrumentBindingLabel("guitar", n.id))}</span>
              </button>
            `,
            ).join("")}
          </div>
        </div>
      `;
    }

    // Drum kit
    const topRow = DRUM_PADS.filter((p) => p.row === "top");
    const bottomRow = DRUM_PADS.filter((p) => p.row === "bottom");
    const renderPad = (p: DrumPadSpec) => `
      <button id="inst-dp-${p.id}" class="inst-drum-pad accent-${p.accent}" data-dp="${p.id}" type="button">
        <span class="inst-drum-name">${p.name}</span>
        <span class="inst-drum-sub">${p.sub}</span>
        <span class="inst-k-cap">${escapeHtml(getInstrumentBindingLabel("drum", p.id))}</span>
      </button>
    `;
    return `
      <div class="inst-drum-wrap">
        <div class="inst-drum-row">${topRow.map(renderPad).join("")}</div>
        <div class="inst-drum-row">${bottomRow.map(renderPad).join("")}</div>
      </div>
    `;
  };

  rootEl.innerHTML = `
    <div class="inst-stage-dock">
      <div class="inst-console-card">
        <div class="inst-console-head">
          <div class="inst-head-left">
            <span class="inst-head-icon">${titleMeta.icon}</span>
            <div>
              <div class="inst-head-title">${escapeHtml(roomName)} · ${titleMeta.name}</div>
              <div class="inst-head-tip">${titleMeta.tip}</div>
            </div>
          </div>

          <div class="inst-head-right">
            <span id="inst-note-ticker" class="inst-note-ticker">按键开始演奏...</span>
            ${
              !bandSession
                ? `
              <button id="inst-btn-chart-picker" class="decor-btn" type="button">选谱跟弹</button>
              <button id="inst-btn-record" class="decor-btn" type="button">● 录音 <span id="inst-rec-count" style="opacity:0.75;"></span></button>
            `
                : `<span class="inst-band-badge">乐队合奏中</span>`
            }
            ${
              instrument !== "drum"
                ? `
              <div class="inst-oct-ctrl">
                <button id="inst-oct-down" class="decor-btn" type="button">-</button>
                <span id="inst-oct-val" class="inst-oct-val">标准</span>
                <button id="inst-oct-up" class="decor-btn" type="button">+</button>
              </div>
            `
                : ""
            }
            <label class="inst-vol-wrap" title="音量">
              <span>${flatIcon("volumeOn", 16)}</span>
              <input id="inst-vol-slider" type="range" min="0" max="100" value="${Math.round(sharedInstrumentSynth.getVolume() * 100)}" />
            </label>
            <button id="inst-btn-exit" class="decor-btn primary" type="button">退出 [ESC]</button>
          </div>
        </div>

        <div id="inst-chart-picker-bar" class="inst-subbar" style="display:none;"></div>
        <div id="inst-rec-save-bar" class="inst-subbar" style="display:none;"></div>

        <div id="inst-rhythm-stage" class="inst-rhythm-stage" style="display:none;">
          <canvas id="inst-chart-canvas" class="inst-chart-canvas"></canvas>
          ${
            !bandSession
              ? `<button id="inst-rhythm-stop" class="decor-btn inst-rhythm-stop-btn" type="button">■ 停止跟弹</button>`
              : ""
          }
        </div>

        ${renderInstrumentBody()}
      </div>
    </div>
  `;

  window.addEventListener("keydown", onKeyDown, true);

  document.getElementById("inst-btn-exit")!.onclick = cleanup;
  const volSlider = document.getElementById("inst-vol-slider") as HTMLInputElement;
  volSlider.oninput = () => {
    sharedInstrumentSynth.setVolume(Number(volSlider.value) / 100);
  };

  const stopRhythmBtn = document.getElementById("inst-rhythm-stop");
  if (stopRhythmBtn) {
    stopRhythmBtn.onclick = () => stopRhythm();
  }

  // ==================== Solo Chart Picker Drawer ====================
  const renderChartPickerBar = () => {
    const bar = document.getElementById("inst-chart-picker-bar");
    if (!bar) return;
    if (!chartPickerOpen) {
      bar.style.display = "none";
      return;
    }
    bar.style.display = "flex";

    const tracks = pickerLoadedChart?.tracks || [];
    const instLabel: Record<InstrumentKind, string> = {
      piano: "钢琴",
      guitar: "吉他",
      drum: "架子鼓",
      bass: "贝斯",
      trumpet: "小号",
      violin: "小提琴",
    };

    bar.innerHTML = `
      <div class="inst-subbar-group">
        <label class="inst-subbar-label">曲谱</label>
        <select id="inst-pick-chart" class="inst-subbar-select">
          ${
            chartSummaries.length === 0
              ? `<option value="">加载中...</option>`
              : chartSummaries
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c.id)}" ${c.id === pickerSelectedChartId ? "selected" : ""}>${escapeHtml(c.title)} (${c.bpm} BPM)</option>`,
                  )
                  .join("")
          }
        </select>
      </div>
      <div class="inst-subbar-group">
        <label class="inst-subbar-label">声部</label>
        <select id="inst-pick-track" class="inst-subbar-select">
          ${
            tracks.length === 0
              ? `<option value="0">默认主轨</option>`
              : tracks
                  .map(
                    (t) =>
                      `<option value="${t.trackIndex}" ${t.trackIndex === pickerTrackIndex ? "selected" : ""}>${escapeHtml(t.name)} (${instLabel[t.instrument]}${t.instrument !== instrument ? "→自动适配" : ""})</option>`,
                  )
                  .join("")
          }
        </select>
      </div>
      <div class="inst-subbar-group">
        <label class="inst-subbar-label">速度</label>
        <select id="inst-pick-speed" class="inst-subbar-select" style="min-width:74px;">
          ${[0.5, 0.75, 1.0, 1.25]
            .map(
              (sp) =>
                `<option value="${sp}" ${pickerSpeed === sp ? "selected" : ""}>${sp}x</option>`,
            )
            .join("")}
        </select>
      </div>
      <label class="inst-subbar-check" title="开启后音符到达判定线会暂停等待，直到你按下高亮键位">
        <input id="inst-pick-wait" type="checkbox" ${pickerWaitMode ? "checked" : ""} />
        <span>跟弹等待</span>
      </label>
      <label class="inst-subbar-check" title="由系统自动柔和演奏其他声部作为伴奏">
        <input id="inst-pick-backing" type="checkbox" ${pickerBacking ? "checked" : ""} />
        <span>自动伴奏</span>
      </label>
      <button id="inst-pick-start" class="decor-btn primary" type="button">▶ 开始跟弹</button>
    `;

    const selChart = document.getElementById("inst-pick-chart") as HTMLSelectElement | null;
    if (selChart) {
      selChart.onchange = () => {
        pickerSelectedChartId = selChart.value;
        void loadPickerChartDetail(pickerSelectedChartId);
      };
    }
    const selTrack = document.getElementById("inst-pick-track") as HTMLSelectElement | null;
    if (selTrack) {
      selTrack.onchange = () => {
        pickerTrackIndex = Number(selTrack.value) || 0;
      };
    }
    const selSpeed = document.getElementById("inst-pick-speed") as HTMLSelectElement | null;
    if (selSpeed) {
      selSpeed.onchange = () => {
        pickerSpeed = Number(selSpeed.value) || 1.0;
      };
    }
    const waitChk = document.getElementById("inst-pick-wait") as HTMLInputElement | null;
    if (waitChk) {
      waitChk.onchange = () => {
        pickerWaitMode = waitChk.checked;
      };
    }
    const backChk = document.getElementById("inst-pick-backing") as HTMLInputElement | null;
    if (backChk) {
      backChk.onchange = () => {
        pickerBacking = backChk.checked;
      };
    }
    const startBtn = document.getElementById("inst-pick-start");
    if (startBtn) {
      startBtn.onclick = () => {
        const chartToUse = pickerLoadedChart || buildBuiltinStarterChart();
        chartPickerOpen = false;
        renderChartPickerBar();
        startRhythmRuntime({
          chart: chartToUse,
          trackIndex: pickerTrackIndex,
          speed: pickerSpeed,
          waitMode: pickerWaitMode,
          backingAutoPlay: pickerBacking,
          startDelayMs: 2200,
          isBand: false,
          claimedTrackIndices: [pickerTrackIndex],
        });
      };
    }
  };

  const loadPickerChartDetail = async (chartId: string) => {
    if (!chartId) return;
    if (chartId === "builtin_twinkle_band_local") {
      pickerLoadedChart = buildBuiltinStarterChart();
    } else {
      try {
        const res = await fetchBandChartDetail(chartId);
        if (closed) return;
        pickerLoadedChart = res.chart;
      } catch {
        pickerLoadedChart = buildBuiltinStarterChart();
      }
    }
    // Prefer a track matching the current instrument
    const matched = pickerLoadedChart.tracks.find((t) => t.instrument === instrument);
    pickerTrackIndex = matched ? matched.trackIndex : pickerLoadedChart.tracks[0]?.trackIndex ?? 0;
    renderChartPickerBar();
  };

  const chartPickerBtn = document.getElementById("inst-btn-chart-picker");
  if (chartPickerBtn) {
    chartPickerBtn.onclick = async () => {
      chartPickerOpen = !chartPickerOpen;
      renderChartPickerBar();
      if (chartPickerOpen && !chartListLoaded) {
        chartListLoaded = true;
        try {
          const res = await fetchBandCharts();
          if (closed) return;
          chartSummaries = res.charts || [];
        } catch {
          chartSummaries = [];
        }
        if (chartSummaries.length === 0) {
          const starter = buildBuiltinStarterChart();
          chartSummaries = [
            {
              id: "builtin_twinkle_band_local",
              title: starter.title,
              bpm: starter.bpm,
              durationMs: starter.durationMs,
              trackSummary: starter.tracks.map((t) => ({
                trackIndex: t.trackIndex,
                name: t.name,
                instrument: t.instrument,
                noteCount: t.notes.length,
              })),
              uploaderQq: "system",
              uploaderNickname: "轻音部",
              createdAt: Date.now(),
            },
          ];
        }
        pickerSelectedChartId = chartSummaries[0].id;
        await loadPickerChartDetail(pickerSelectedChartId);
      }
    };
  }

  // ==================== Event-Stream Cassette Recorder Bar ====================
  const TAPE_SWATCHES: Array<{ id: CassetteColor; hex: string; name: string }> = [
    { id: "classic_blue", hex: "#2f5f8f", name: "海蓝" },
    { id: "sakura_pink", hex: "#c96a84", name: "樱粉" },
    { id: "retro_black", hex: "#2b2b30", name: "黑胶" },
    { id: "mustard_yellow", hex: "#b88928", name: "芥黄" },
    { id: "mint_green", hex: "#358873", name: "薄荷" },
  ];

  const renderRecSaveBar = () => {
    const bar = document.getElementById("inst-rec-save-bar");
    if (!bar) return;
    if (!pendingTapeEvents || pendingTapeEvents.length === 0) {
      bar.style.display = "none";
      return;
    }
    bar.style.display = "flex";
    const defaultTitle = rhythm?.chart?.title
      ? `${rhythm.chart.title}（${titleMeta.name}）`
      : `${roomName} · ${titleMeta.name}录音`;
    bar.innerHTML = `
      <span class="inst-subbar-label" style="font-weight:700; color:var(--primary);">灌录磁带（${pendingTapeEvents.length} 音符）</span>
      <input id="inst-rec-title-input" class="inst-subbar-input" type="text" maxlength="48" value="${escapeHtml(defaultTitle)}" placeholder="输入磁带标题..." />
      <div class="inst-tape-swatches">
        ${TAPE_SWATCHES.map(
          (sw) => `
          <button type="button" class="inst-tape-swatch ${selectedTapeColor === sw.id ? "active" : ""}" data-swatch="${sw.id}" style="background:${sw.hex};" title="${sw.name}"></button>
        `,
        ).join("")}
      </div>
      <button id="inst-rec-save-btn" class="decor-btn primary" type="button" ${savingTape ? "disabled" : ""}>${savingTape ? "灌录中..." : "保存磁带"}</button>
      <button id="inst-rec-cancel-btn" class="decor-btn" type="button">丢弃</button>
    `;

    bar.querySelectorAll<HTMLButtonElement>("[data-swatch]").forEach((btn) => {
      btn.onclick = () => {
        selectedTapeColor = (btn.dataset.swatch as CassetteColor) || "classic_blue";
        bar.querySelectorAll(".inst-tape-swatch").forEach((el) => el.classList.remove("active"));
        btn.classList.add("active");
      };
    });
    const cancelBtn = document.getElementById("inst-rec-cancel-btn");
    if (cancelBtn) {
      cancelBtn.onclick = () => {
        pendingTapeEvents = null;
        renderRecSaveBar();
      };
    }
    const saveBtn = document.getElementById("inst-rec-save-btn");
    if (saveBtn) {
      saveBtn.onclick = async () => {
        const titleInput = document.getElementById("inst-rec-title-input") as HTMLInputElement | null;
        const title = (titleInput?.value || "").trim() || defaultTitle;
        if (!pendingTapeEvents || pendingTapeEvents.length === 0 || savingTape) return;
        savingTape = true;
        renderRecSaveBar();
        try {
          await saveCassetteTape({
            title,
            color: selectedTapeColor,
            instrument,
            durationMs: pendingTapeDurationMs,
            events: pendingTapeEvents,
            roomKey,
            roomName,
            chartId: rhythm?.chart?.id || "",
            speed: rhythm?.speed || 1.0,
          });
          pendingTapeEvents = null;
          onToast?.(`磁带「${title}」已灌录！可前往桌面复古卡带录音机放入播放`, 3000);
        } catch (err: any) {
          onToast?.(err?.message || "保存磁带失败", 2400);
        } finally {
          savingTape = false;
          if (!closed) renderRecSaveBar();
        }
      };
    }
  };

  const recBtn = document.getElementById("inst-btn-record");
  if (recBtn) {
    recBtn.onclick = () => {
      if (!isRecording) {
        isRecording = true;
        recordAnchorPerf = performance.now();
        recordedEvents = [];
        pendingTapeEvents = null;
        renderRecSaveBar();
        recBtn.classList.add("recording");
        recBtn.innerHTML = `■ 停止灌录 <span id="inst-rec-count" style="opacity:0.85;">0 音</span>`;
        onToast?.("开始录制演奏事件流，演奏完成后点击「■ 停止灌录」即可保存为卡带！", 2400);
      } else {
        isRecording = false;
        recBtn.classList.remove("recording");
        recBtn.innerHTML = `● 录音 <span id="inst-rec-count" style="opacity:0.75;"></span>`;
        if (recordedEvents.length === 0) {
          onToast?.("未录制到任何音符，已取消", 1800);
          return;
        }
        pendingTapeEvents = [...recordedEvents];
        pendingTapeDurationMs = Math.max(
          1000,
          (recordedEvents[recordedEvents.length - 1]?.tMs ?? 0) + 500,
        );
        renderRecSaveBar();
      }
    };
  }

  // Auto-launch Band Performance session if opened from 「组乐队吧！」
  if (bandSession) {
    const remainMs = Math.max(500, bandSession.startAt - Date.now());
    startRhythmRuntime({
      chart: bandSession.chart,
      trackIndex: bandSession.trackIndex,
      speed: bandSession.speed,
      waitMode: false,
      backingAutoPlay: bandSession.backingAutoPlay,
      startDelayMs: remainMs,
      isBand: true,
      claimedTrackIndices: bandSession.claimedTrackIndices,
    });
  }

  const octDown = document.getElementById("inst-oct-down");
  const octUp = document.getElementById("inst-oct-up");
  if (octDown) {
    octDown.onclick = () => {
      octaveOffset = Math.max(-1, octaveOffset - 1);
      updateOctaveBadge();
    };
  }
  if (octUp) {
    octUp.onclick = () => {
      octaveOffset = Math.min(1, octaveOffset + 1);
      updateOctaveBadge();
    };
  }

  // Pointer bindings for mouse/touch playability
  if (instrument === "piano" || instrument === "trumpet" || instrument === "violin") {
    rootEl.querySelectorAll<HTMLButtonElement>("[data-pk]").forEach((btn) => {
      btn.onpointerdown = (e) => {
        e.preventDefault();
        const spec = PIANO_KEYS.find((k) => k.id === btn.dataset.pk);
        if (spec) triggerPianoKey(spec);
      };
    });
  } else if (instrument === "bass") {
    rootEl.querySelectorAll<HTMLButtonElement>("[data-bn]").forEach((btn) => {
      btn.onpointerdown = (e) => {
        e.preventDefault();
        const bn = BASS_NOTES.find((n) => n.id === btn.dataset.bn);
        if (bn) triggerBassNote(bn);
      };
    });
  } else if (instrument === "guitar") {
    rootEl.querySelectorAll<HTMLButtonElement>("[data-gc]").forEach((btn) => {
      btn.onpointerdown = (e) => {
        e.preventDefault();
        const ch = GUITAR_CHORDS.find((c) => c.id === btn.dataset.gc);
        if (ch) triggerGuitarChord(ch);
      };
    });
    const strumBtn = document.getElementById("inst-gc-strum");
    if (strumBtn) {
      strumBtn.onpointerdown = (e) => {
        e.preventDefault();
        triggerGuitarChord(lastChord);
      };
    }
    rootEl.querySelectorAll<HTMLButtonElement>("[data-gn]").forEach((btn) => {
      btn.onpointerdown = (e) => {
        e.preventDefault();
        const gn = GUITAR_SINGLE_NOTES.find((n) => n.id === btn.dataset.gn);
        if (gn) triggerGuitarNote(gn);
      };
    });
  } else {
    rootEl.querySelectorAll<HTMLButtonElement>("[data-dp]").forEach((btn) => {
      btn.onpointerdown = (e) => {
        e.preventDefault();
        const pad = DRUM_PADS.find((p) => p.id === btn.dataset.dp);
        if (pad) triggerDrumPad(pad);
      };
    });
  }

  return { close: cleanup };
}
