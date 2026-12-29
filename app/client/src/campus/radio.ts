import type { RadioState, RadioTrackInfo } from "../types";

const RADIO_VOL_STORAGE_KEY = "chitosei_radio_vol_v1";
const RADIO_MUTED_STORAGE_KEY = "chitosei_radio_muted_v1";

/**
 * Cloudflare R2 Campus Radio Player (2F 放送室).
 * - Streams real album tracks hosted on Cloudflare R2 (`audioUrl`)
 * - Supports shared sequential looping playlist, exact resume-from-pause position,
 *   real-time progress readout, duration reporting, and automatic track-end handoff.
 */
export class CampusRadioEngine {
  private streamAudio: HTMLAudioElement | null = null;
  private currentStreamUrl = "";
  private tracks: RadioTrackInfo[] = [];
  private state: RadioState = {
    queue: [],
    currentIndex: 0,
    trackId: "",
    playing: false,
    positionSec: 0,
    updatedAt: Date.now(),
    startedAt: Date.now(),
    djNickname: "2F 放送室",
  };
  private volume = 0.45;
  private muted = false;
  private onStateChange?: () => void;
  private onTrackEnded?: (index: number, trackId: string) => void;
  private onDurationDiscovered?: (trackId: string, durationSec: number) => void;
  private lastReportedEndedKey = "";

  constructor() {
    try {
      const savedVol = Number(localStorage.getItem(RADIO_VOL_STORAGE_KEY));
      if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
        this.volume = savedVol;
      }
      this.muted = localStorage.getItem(RADIO_MUTED_STORAGE_KEY) === "1";
    } catch {
      // ignore storage errors
    }
  }

  setListeners(opts: {
    onStateChange?: () => void;
    onTrackEnded?: (index: number, trackId: string) => void;
    onDurationDiscovered?: (trackId: string, durationSec: number) => void;
  }): void {
    this.onStateChange = opts.onStateChange;
    this.onTrackEnded = opts.onTrackEnded;
    this.onDurationDiscovered = opts.onDurationDiscovered;
  }

  setOnTrackListChange(cb?: () => void): void {
    this.onStateChange = cb;
  }

  setCustomTracks(tracks: RadioTrackInfo[]): void {
    this.tracks = Array.isArray(tracks)
      ? tracks
          .filter((t) => Boolean(t?.audioUrl))
          .map((t) => ({ ...t, source: "r2" as const }))
      : [];
    this.onStateChange?.();
    if (this.state.playing) {
      const active = this.getTrackInfo(this.state.trackId);
      if (active?.audioUrl && this.currentStreamUrl !== active.audioUrl) {
        this.syncAudioToState(active.audioUrl, true);
      } else if (!active) {
        this.pauseStream();
      }
    }
  }

  getAllTracks(): RadioTrackInfo[] {
    return this.tracks;
  }

  getCustomTracks(): RadioTrackInfo[] {
    return this.tracks;
  }

  getState(): RadioState {
    return this.state;
  }

  getVolume(): number {
    return this.volume;
  }

  getTrackInfo(trackId = this.state.trackId): RadioTrackInfo | null {
    if (!trackId || this.tracks.length === 0) return null;
    return this.tracks.find((t) => t.id === trackId) || null;
  }

  /** Returns live playback progress (currentSec & durationSec) for the progress bar UI */
  getPlaybackProgress(): { currentSec: number; durationSec: number } {
    const track = this.getTrackInfo(this.state.trackId);
    const metaDur =
      this.streamAudio &&
      Number.isFinite(this.streamAudio.duration) &&
      this.streamAudio.duration > 1
        ? this.streamAudio.duration
        : track?.durationSec || 0;

    let currentSec = this.state.positionSec || 0;
    if (this.state.playing) {
      if (
        this.streamAudio &&
        !this.streamAudio.paused &&
        this.currentStreamUrl === (track?.audioUrl || "") &&
        Number.isFinite(this.streamAudio.currentTime)
      ) {
        currentSec = this.streamAudio.currentTime;
      } else {
        currentSec += Math.max(0, (Date.now() - this.state.updatedAt) / 1000);
      }
    }
    if (metaDur > 0) {
      currentSec = Math.max(0, Math.min(metaDur, currentSec));
    }
    return { currentSec, durationSec: metaDur };
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    try {
      localStorage.setItem(RADIO_VOL_STORAGE_KEY, String(this.volume));
    } catch {
      // ignore
    }
    if (this.streamAudio) {
      this.streamAudio.volume = this.muted ? 0 : this.volume;
      this.streamAudio.muted = this.muted;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(RADIO_MUTED_STORAGE_KEY, muted ? "1" : "0");
    } catch {
      // ignore
    }
    if (this.streamAudio) {
      this.streamAudio.volume = this.muted ? 0 : this.volume;
      this.streamAudio.muted = this.muted;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  applyServerState(next: RadioState): void {
    const prevTrack = this.state.trackId;
    const prevIdx = this.state.currentIndex;
    this.state = {
      queue: Array.isArray(next.queue) ? next.queue : [],
      currentIndex: Number(next.currentIndex) || 0,
      trackId: next.trackId || "",
      playing: Boolean(next.playing),
      positionSec: Math.max(0, Number(next.positionSec) || 0),
      updatedAt: Number(next.updatedAt) || Date.now(),
      startedAt: Number(next.startedAt) || Date.now(),
      djNickname: next.djNickname || "2F 放送室",
    };

    if (prevTrack !== this.state.trackId || prevIdx !== this.state.currentIndex) {
      this.lastReportedEndedKey = "";
    }

    const track = this.getTrackInfo(this.state.trackId);
    if (track?.audioUrl) {
      this.syncAudioToState(track.audioUrl, this.state.playing);
    } else {
      this.pauseStream();
    }
    this.onStateChange?.();
  }

  /** Call inside a user click gesture if browser autoplay blocked HTMLAudio initially. */
  unlockAudio(): void {
    if (!this.state.playing) return;
    const track = this.getTrackInfo(this.state.trackId);
    if (!track?.audioUrl) return;
    if (this.streamAudio && this.streamAudio.paused) {
      this.syncAudioToState(track.audioUrl, true);
    } else if (!this.streamAudio) {
      this.syncAudioToState(track.audioUrl, true);
    }
  }

  private computeTargetPositionSec(): number {
    const base = Math.max(0, this.state.positionSec || 0);
    if (!this.state.playing) return base;
    return base + Math.max(0, (Date.now() - this.state.updatedAt) / 1000);
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (this.streamAudio) return this.streamAudio;
    const el = new Audio();
    el.crossOrigin = "anonymous";
    el.loop = false; // Sequential playlist loop is managed by queue state!
    el.preload = "auto";
    el.onended = () => {
      if (!this.state.playing || !this.state.trackId) return;
      const key = `${this.state.currentIndex}:${this.state.trackId}:${this.state.updatedAt}`;
      if (this.lastReportedEndedKey === key) return;
      this.lastReportedEndedKey = key;
      this.onTrackEnded?.(this.state.currentIndex, this.state.trackId);
    };
    this.streamAudio = el;
    return el;
  }

  private syncAudioToState(url: string, shouldPlay: boolean): void {
    const audio = this.ensureAudioElement();
    audio.volume = this.muted ? 0 : this.volume;
    audio.muted = this.muted;

    const applySeek = () => {
      if (!Number.isFinite(audio.duration) || audio.duration <= 1) return;
      const activeTrack = this.getTrackInfo(this.state.trackId);
      if (
        activeTrack &&
        (!activeTrack.durationSec || Math.abs(activeTrack.durationSec - audio.duration) > 2)
      ) {
        const rounded = Math.round(audio.duration);
        activeTrack.durationSec = rounded;
        this.onDurationDiscovered?.(activeTrack.id, rounded);
      }

      const rawTarget = this.computeTargetPositionSec();
      const target = Math.max(0, Math.min(Math.max(0, audio.duration - 0.25), rawTarget));
      const driftTolerance = shouldPlay ? 1.4 : 0.35;
      if (Math.abs(audio.currentTime - target) > driftTolerance) {
        try {
          audio.currentTime = target;
        } catch {
          // ignore seek before buffered
        }
      }
    };

    if (this.currentStreamUrl !== url) {
      this.currentStreamUrl = url;
      audio.src = url;
      audio.onloadedmetadata = () => {
        applySeek();
        if (this.state.playing) {
          audio.play().catch(() => {});
        } else {
          audio.pause();
        }
        this.onStateChange?.();
      };
      audio.load();
    } else {
      applySeek();
    }

    if (shouldPlay) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }

  private pauseStream(): void {
    if (this.streamAudio) {
      this.streamAudio.pause();
    }
  }

  dispose(): void {
    this.pauseStream();
    if (this.streamAudio) {
      this.streamAudio.onended = null;
      this.streamAudio.onloadedmetadata = null;
      this.streamAudio.src = "";
      this.streamAudio = null;
      this.currentStreamUrl = "";
    }
  }
}
