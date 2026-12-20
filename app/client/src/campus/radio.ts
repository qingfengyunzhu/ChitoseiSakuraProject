import type { RadioState, RadioTrackInfo } from "../types";

export const CAMPUS_RADIO_TRACKS: RadioTrackInfo[] = [
  {
    id: "afternoon_breeze",
    title: "放课后的微风 (Afternoon Breeze)",
    artist: "千岁樱放送部",
    mood: "温柔电钢琴 · 午后校园",
  },
  {
    id: "sakura_drift",
    title: "千岁樱飘落之时 (Sakura Drift)",
    artist: "轻音部八音盒",
    mood: "清脆八音盒 · 樱花漫步",
  },
  {
    id: "sunset_corridor",
    title: "黄昏教学楼走廊 (Sunset Corridor)",
    artist: "放送室 Lo-Fi",
    mood: "温暖爵士和弦 · 放学黄昏",
  },
  {
    id: "velvet_night",
    title: "星夜与影时间 (Velvet Night)",
    artist: "P3R 致敬氛围",
    mood: "深蓝夜色合成器 · 夜晚校园",
  },
  {
    id: "light_music_club",
    title: "轻音部排练节拍 (After School Beat)",
    artist: "1F 轻音部",
    mood: "轻快校园节拍 · 社团活动",
  },
];

interface SynthPattern {
  bpm: number;
  wave: OscillatorType;
  padWave: OscillatorType;
  chords: number[][]; // MIDI note numbers per bar
  melody: number[]; // 16 eighth-note steps (0 = rest)
}

const PATTERNS: Record<string, SynthPattern> = {
  afternoon_breeze: {
    bpm: 86,
    wave: "triangle",
    padWave: "sine",
    chords: [
      [60, 64, 67, 71], // Cmaj7
      [57, 60, 64, 67], // Am7
      [53, 57, 60, 64], // Fmaj7
      [55, 59, 62, 67], // G6
    ],
    melody: [76, 0, 79, 76, 74, 0, 72, 0, 74, 76, 79, 0, 76, 74, 72, 0],
  },
  sakura_drift: {
    bpm: 94,
    wave: "sine",
    padWave: "triangle",
    chords: [
      [62, 66, 69, 73], // Dmaj7
      [59, 62, 66, 69], // Bm7
      [55, 59, 62, 66], // Gmaj7
      [57, 61, 64, 69], // A6
    ],
    melody: [81, 78, 74, 0, 76, 78, 81, 0, 83, 81, 78, 74, 76, 0, 73, 0],
  },
  sunset_corridor: {
    bpm: 76,
    wave: "triangle",
    padWave: "sine",
    chords: [
      [53, 57, 60, 64], // Fmaj7
      [52, 55, 59, 62], // Em7
      [50, 53, 57, 60], // Dm7
      [48, 52, 55, 59], // Cmaj7
    ],
    melody: [72, 0, 71, 69, 67, 0, 64, 0, 65, 69, 72, 0, 71, 67, 64, 0],
  },
  velvet_night: {
    bpm: 98,
    wave: "sine",
    padWave: "triangle",
    chords: [
      [50, 53, 57, 60], // Dm7
      [55, 59, 62, 65], // G7
      [48, 52, 55, 59], // Cmaj7
      [57, 60, 64, 67], // Am7
    ],
    melody: [74, 0, 77, 76, 74, 72, 0, 71, 72, 0, 76, 79, 76, 0, 72, 0],
  },
  light_music_club: {
    bpm: 112,
    wave: "triangle",
    padWave: "sine",
    chords: [
      [64, 68, 71, 76], // E
      [61, 64, 68, 71], // C#m7
      [57, 61, 64, 69], // A
      [59, 63, 66, 71], // B
    ],
    melody: [76, 76, 78, 80, 0, 76, 73, 76, 78, 0, 80, 78, 76, 73, 71, 0],
  },
};

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Zero-bandwidth Campus Radio Synthesizer (2F 放送室).
 * Server only broadcasts `{ trackId, playing, startedAt, djNickname }` (~150 bytes).
 * Client synthesizes pleasant ambient campus music locally via Web Audio API with zero audio traffic.
 */
export class CampusRadioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private stepTimer: number | null = null;
  private state: RadioState = {
    trackId: "afternoon_breeze",
    playing: false,
    startedAt: Date.now(),
    djNickname: "2F 放送室",
  };
  private volume = 0.28;
  private muted = false;

  getState(): RadioState {
    return this.state;
  }

  getTrackInfo(trackId = this.state.trackId): RadioTrackInfo {
    return (
      CAMPUS_RADIO_TRACKS.find((t) => t.id === trackId) || CAMPUS_RADIO_TRACKS[0]
    );
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.setVolume(this.volume);
  }

  isMuted(): boolean {
    return this.muted;
  }

  applyServerState(next: RadioState): void {
    this.state = next;
    if (next.playing) {
      this.startLoop();
    } else {
      this.stopLoop();
    }
  }

  /** Call inside a user click gesture if browser autoplay blocked AudioContext initially. */
  unlockAudio(): void {
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (this.state.playing && this.stepTimer === null) {
      this.startLoop();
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
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private startLoop(): void {
    this.stopLoop();
    const ctx = this.ensureContext();
    if (!ctx) return;

    const pattern = PATTERNS[this.state.trackId] || PATTERNS.afternoon_breeze;
    const stepMs = (60 / pattern.bpm / 2) * 1000; // eighth note

    // Sync beat phase roughly with server startedAt so all friends hear the same bar!
    const elapsed = Math.max(0, Date.now() - this.state.startedAt);
    let stepIdx = Math.floor(elapsed / stepMs);

    const playStep = () => {
      if (!this.ctx || !this.masterGain || this.ctx.state !== "running") return;
      const now = this.ctx.currentTime;
      const stepInLoop = stepIdx % 16;

      // Chord pad every 4 eighth notes (half bar)
      if (stepInLoop % 4 === 0) {
        const chordIdx = Math.floor(stepInLoop / 4) % pattern.chords.length;
        const chord = pattern.chords[chordIdx];
        for (const midi of chord) {
          this.triggerTone(midi, pattern.padWave, now, (stepMs * 3.8) / 1000, 0.085);
        }
      }

      // Melody note
      const melNote = pattern.melody[stepInLoop];
      if (melNote > 0) {
        this.triggerTone(melNote, pattern.wave, now, (stepMs * 1.7) / 1000, 0.16);
      }

      stepIdx += 1;
    };

    playStep();
    this.stepTimer = window.setInterval(playStep, stepMs);
  }

  private triggerTone(
    midi: number,
    wave: OscillatorType,
    startTime: number,
    durationSec: number,
    peakGain: number,
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(midiToHz(midi), startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.03);
  }

  private stopLoop(): void {
    if (this.stepTimer !== null) {
      clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
  }

  dispose(): void {
    this.stopLoop();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
