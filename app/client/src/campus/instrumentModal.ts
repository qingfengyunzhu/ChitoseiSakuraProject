import type { InstrumentKind } from "../types";
import { flatIcon, instrumentFlatIcon } from "../ui/flatIcons";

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
  if (instrument === "piano") {
    return PIANO_KEYS.map((k) => ({
      id: k.id,
      label: k.displayName,
      defaultCode: k.keyCode,
    }));
  }
  if (instrument === "guitar") {
    return [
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
  }
  return DRUM_PADS.map((p) => ({
    id: p.id,
    label: `${p.name} (${p.sub})`,
    defaultCode: p.keyCode,
  }));
}

function loadStoredKeybinds(): StoredInstrumentKeybinds {
  try {
    const raw = localStorage.getItem(INST_KEYBIND_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveStoredKeybinds(data: StoredInstrumentKeybinds): void {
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
  const items = getInstrumentKeybindItems(instrument);
  return items.find((i) => i.id === actionId)?.defaultCode || "";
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
  const all = loadStoredKeybinds();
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
    localStorage.removeItem(INST_KEYBIND_STORAGE_KEY);
    return;
  }
  const all = loadStoredKeybinds();
  delete all[instrument];
  saveStoredKeybinds(all);
}

// ============================================================================
// Floating Bottom-Docked Instrument Performance Console
// ============================================================================
export interface InstrumentModalController {
  close: () => void;
}

export function openInstrumentModal(opts: {
  rootEl: HTMLElement;
  instrument: InstrumentKind;
  roomName: string;
  onPlayNote: (instrument: InstrumentKind, noteId: string, freq: number) => void;
  onClose: () => void;
}): InstrumentModalController {
  const { rootEl, instrument, roomName, onPlayNote, onClose } = opts;

  let closed = false;
  let octaveOffset = 0; // -1, 0, +1
  let lastChord: GuitarChordSpec = GUITAR_CHORDS[0];
  let recentNotes: string[] = [];

  const titleMeta =
    instrument === "piano"
      ? { icon: instrumentFlatIcon("piano", 22), name: "立式钢琴", tip: "[-/+] 调八度 · ESC 退出" }
      : instrument === "guitar"
        ? { icon: instrumentFlatIcon("guitar", 22), name: "木吉他", tip: "[-/+] 调八度 · ESC 退出" }
        : { icon: instrumentFlatIcon("drum", 22), name: "架子鼓", tip: "ESC 退出" };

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

  const triggerPianoKey = (k: PianoKeySpec) => {
    const baseMidi = 60 + octaveOffset * 12; // C4 default
    const midi = baseMidi + k.semitone;
    const freq = midiToFreq(midi);
    const oct = Math.floor(midi / 12) - 1;
    sharedInstrumentSynth.playPiano(freq, 1);
    onPlayNote("piano", k.id, freq);
    flashPad(`inst-pk-${k.id}`, 190);
    pushTicker(`${k.noteBase}${oct}`);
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
  };

  const triggerGuitarNote = (n: GuitarNoteSpec) => {
    const baseMidi = 48 + (octaveOffset + 1) * 12; // C4 default
    const freq = midiToFreq(baseMidi + n.semitone);
    sharedInstrumentSynth.playGuitarPluck(freq, 1);
    onPlayNote("guitar", n.id, freq);
    flashPad(`inst-gn-${n.id}`, 180);
    vibrateGuitarStrings([n.stringIdx]);
    pushTicker(n.label);
  };

  const triggerDrumPad = (pad: DrumPadSpec) => {
    sharedInstrumentSynth.playDrum(pad.id, 1);
    onPlayNote("drum", pad.id, 0);
    flashPad(`inst-dp-${pad.id}`, 150);
    pushTicker(pad.name);
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener("keydown", onKeyDown, true);
    rootEl.innerHTML = "";
    onClose();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (closed) return;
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

    if (instrument === "piano") {
      const keySpec = PIANO_KEYS.find(
        (k) => getInstrumentBindingCode("piano", k.id) === e.code,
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
    if (instrument === "piano") {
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
                <span class="inst-k-cap">${escapeHtml(getInstrumentBindingLabel("piano", k.id))}</span>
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
                    <span class="inst-k-cap">${escapeHtml(getInstrumentBindingLabel("piano", k.id))}</span>
                  </button>
                `;
              })
              .join("")}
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
  if (instrument === "piano") {
    rootEl.querySelectorAll<HTMLButtonElement>("[data-pk]").forEach((btn) => {
      btn.onpointerdown = (e) => {
        e.preventDefault();
        const spec = PIANO_KEYS.find((k) => k.id === btn.dataset.pk);
        if (spec) triggerPianoKey(spec);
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
