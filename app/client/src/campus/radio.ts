import type { RadioState, RadioTrackInfo } from "../types";

/**
 * Cloudflare R2 Campus Radio Player (2F 放送室).
 * - Streams real album tracks hosted on Cloudflare R2 (`audioUrl`) synced across all online players via `startedAt`
 * - Supports live dynamic tracklist updates when admins add/remove/sync R2 tracks
 */
export class CampusRadioEngine {
  private streamAudio: HTMLAudioElement | null = null;
  private currentStreamUrl = "";
  private tracks: RadioTrackInfo[] = [];
  private state: RadioState = {
    trackId: "",
    playing: false,
    startedAt: Date.now(),
    djNickname: "2F 放送室",
  };
  private volume = 0.45;
  private muted = false;
  private onTrackListChange?: () => void;

  setOnTrackListChange(cb?: () => void): void {
    this.onTrackListChange = cb;
  }

  setCustomTracks(tracks: RadioTrackInfo[]): void {
    this.tracks = Array.isArray(tracks)
      ? tracks
          .filter((t) => Boolean(t?.audioUrl))
          .map((t) => ({ ...t, source: "r2" as const }))
      : [];
    this.onTrackListChange?.();
    if (this.state.playing) {
      const active = this.getTrackInfo(this.state.trackId);
      if (active?.audioUrl && this.currentStreamUrl !== active.audioUrl) {
        this.startR2Stream(active.audioUrl);
      } else if (!active) {
        this.stopR2Stream();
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
    if (this.tracks.length === 0) return null;
    return this.tracks.find((t) => t.id === trackId) || this.tracks[0];
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.streamAudio) {
      this.streamAudio.volume = this.muted ? 0 : this.volume;
      this.streamAudio.muted = this.muted;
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
    const track = this.getTrackInfo(next.trackId);
    if (next.playing && track?.audioUrl) {
      this.startR2Stream(track.audioUrl);
    } else {
      this.stopR2Stream();
    }
  }

  /** Call inside a user click gesture if browser autoplay blocked HTMLAudio initially. */
  unlockAudio(): void {
    if (!this.state.playing) return;
    const track = this.getTrackInfo(this.state.trackId);
    if (!track?.audioUrl) return;
    if (this.streamAudio && this.streamAudio.paused) {
      this.streamAudio.play().catch(() => {});
    } else if (!this.streamAudio) {
      this.startR2Stream(track.audioUrl);
    }
  }

  private startR2Stream(url: string): void {
    if (!this.streamAudio) {
      const el = new Audio();
      el.crossOrigin = "anonymous";
      el.loop = true;
      el.preload = "auto";
      this.streamAudio = el;
    }
    const audio = this.streamAudio;
    audio.volume = this.muted ? 0 : this.volume;
    audio.muted = this.muted;

    const syncSeek = () => {
      if (!audio.duration || !Number.isFinite(audio.duration) || audio.duration <= 1) return;
      const elapsedSec = Math.max(0, (Date.now() - this.state.startedAt) / 1000);
      const target = elapsedSec % audio.duration;
      if (Math.abs(audio.currentTime - target) > 1.8) {
        try {
          audio.currentTime = target;
        } catch {
          // ignore seek errors before buffered
        }
      }
    };

    if (this.currentStreamUrl !== url) {
      this.currentStreamUrl = url;
      audio.src = url;
      audio.onloadedmetadata = () => {
        syncSeek();
        if (this.state.playing) {
          audio.play().catch(() => {});
        }
      };
      audio.load();
    } else {
      syncSeek();
    }
    audio.play().catch(() => {});
  }

  private stopR2Stream(): void {
    if (this.streamAudio) {
      this.streamAudio.pause();
    }
  }

  dispose(): void {
    this.stopR2Stream();
    if (this.streamAudio) {
      this.streamAudio.src = "";
      this.streamAudio = null;
      this.currentStreamUrl = "";
    }
  }
}
