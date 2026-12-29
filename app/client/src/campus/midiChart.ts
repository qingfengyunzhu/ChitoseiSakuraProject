import type {
  BandChartData,
  BandChartNote,
  BandChartTrack,
  InstrumentKind,
} from "../types";

function midiToFreq(midi: number): number {
  return Math.round(440 * Math.pow(2, (midi - 69) / 12) * 100) / 100;
}

/** Maps a MIDI note (0..127) cleanly into our 2-octave 25-key piano range C4(60)..C6(84) -> p0..p24 */
export function mapMidiToPianoKey(midi: number): { noteId: string; mappedMidi: number; freq: number } {
  let m = midi;
  while (m < 60) m += 12;
  while (m > 84) m -= 12;
  const idx = Math.max(0, Math.min(24, m - 60));
  return { noteId: `p${idx}`, mappedMidi: 60 + idx, freq: midiToFreq(60 + idx) };
}

/** Diatonic C-major offsets matching GUITAR_SINGLE_NOTES gn0..gn14 */
const GUITAR_SEMITONES = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24];

export function mapMidiToGuitarNote(midi: number): { noteId: string; mappedMidi: number; freq: number } {
  let m = midi;
  while (m < 60) m += 12;
  while (m > 84) m -= 12;
  const rel = m - 60;
  let bestIdx = 0;
  let bestDiff = 99;
  for (let i = 0; i < GUITAR_SEMITONES.length; i++) {
    const diff = Math.abs(GUITAR_SEMITONES[i] - rel);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  const snapped = 60 + GUITAR_SEMITONES[bestIdx];
  return { noteId: `gn${bestIdx}`, mappedMidi: snapped, freq: midiToFreq(snapped) };
}

export function mapMidiToBassNote(midi: number): { noteId: string; mappedMidi: number; freq: number } {
  let m = midi;
  while (m < 36) m += 12;
  while (m > 60) m -= 12;
  const rel = m - 36;
  let bestIdx = 0;
  let bestDiff = 99;
  for (let i = 0; i < GUITAR_SEMITONES.length; i++) {
    const diff = Math.abs(GUITAR_SEMITONES[i] - rel);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  const snapped = 36 + GUITAR_SEMITONES[bestIdx];
  return { noteId: `bn${bestIdx}`, mappedMidi: snapped, freq: midiToFreq(snapped) };
}

/** Maps General MIDI Channel 10 percussion notes to our 9 drum pads */
export function mapMidiToDrumPad(midi: number): string {
  if (midi === 35 || midi === 36) return "kick";
  if (midi === 38 || midi === 40 || midi === 37 || midi === 39) return "snare";
  if (midi === 42 || midi === 44) return "hihat_c";
  if (midi === 46) return "hihat_o";
  if (midi === 49 || midi === 52 || midi === 55 || midi === 57) return "crash";
  if (midi === 51 || midi === 53 || midi === 59) return "ride";
  if (midi === 48 || midi === 50) return "tom_hi";
  if (midi === 45 || midi === 47) return "tom_mid";
  if (midi === 41 || midi === 43) return "tom_fl";
  return midi < 42 ? "kick" : midi < 48 ? "snare" : "hihat_c";
}

function guessInstrumentFromGm(program: number, isDrumChannel: boolean): InstrumentKind {
  if (isDrumChannel) return "drum";
  if (program >= 32 && program <= 39) return "bass";
  if (program >= 24 && program <= 31) return "guitar";
  if (program >= 56 && program <= 63) return "trumpet";
  if (program >= 40 && program <= 51) return "violin";
  return "piano";
}

const INST_ZH_LABEL: Record<InstrumentKind, string> = {
  piano: "钢琴",
  guitar: "吉他",
  drum: "鼓组",
  bass: "贝斯",
  trumpet: "小号",
  violin: "小提琴",
};

interface RawNoteTick {
  startTick: number;
  endTick: number;
  midi: number;
  channel: number;
}

interface TempoEvent {
  tick: number;
  usPerQuarter: number;
}

/**
 * Pure TypeScript Standard MIDI File (SMF Type 0 / Type 1) binary parser.
 * Extracts tempo map, tracks, and auto-maps notes to Piano / Guitar / Drum lanes.
 */
export function parseMidiArrayBuffer(
  buffer: ArrayBuffer,
  fallbackTitle = "未命名 MIDI 曲谱",
): {
  title: string;
  bpm: number;
  durationMs: number;
  tracks: BandChartTrack[];
} {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let pos = 0;

  const readAscii = (len: number) => {
    let s = "";
    for (let i = 0; i < len && pos + i < bytes.length; i++) {
      s += String.fromCharCode(bytes[pos + i]);
    }
    pos += len;
    return s;
  };
  const readU16 = () => {
    const v = view.getUint16(pos, false);
    pos += 2;
    return v;
  };
  const readU32 = () => {
    const v = view.getUint32(pos, false);
    pos += 4;
    return v;
  };
  const readVlq = (end: number) => {
    let val = 0;
    while (pos < end) {
      const b = bytes[pos++];
      val = (val << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return val;
  };

  if (bytes.length < 14 || readAscii(4) !== "MThd") {
    throw new Error("不是有效的标准 MIDI (.mid) 文件");
  }
  const headerLen = readU32();
  const headerEnd = pos + headerLen;
  readU16(); // format
  const numTracks = readU16();
  const division = readU16();
  if (division & 0x8000) {
    throw new Error("暂不支持 SMPTE 时间码格式的 MIDI 文件");
  }
  const tpqn = Math.max(1, division);
  pos = headerEnd;

  const tempoEvents: TempoEvent[] = [{ tick: 0, usPerQuarter: 500_000 }];
  const rawTracks: Array<{
    name: string;
    program: number;
    hasDrumNotes: boolean;
    notes: RawNoteTick[];
  }> = [];

  for (let t = 0; t < numTracks && pos + 8 <= bytes.length; t++) {
    const tag = readAscii(4);
    const len = readU32();
    const trackEnd = Math.min(bytes.length, pos + len);
    if (tag !== "MTrk") {
      pos = trackEnd;
      continue;
    }

    let tick = 0;
    let runningStatus = 0;
    let trackName = "";
    let program = 0;
    let hasDrumNotes = false;
    const notes: RawNoteTick[] = [];
    const activeNotes = new Map<string, { startTick: number; midi: number; channel: number }>();

    while (pos < trackEnd) {
      const delta = readVlq(trackEnd);
      tick += delta;
      if (pos >= trackEnd) break;

      let status = bytes[pos];
      if (status < 0x80) {
        status = runningStatus;
      } else {
        pos += 1;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        if (pos >= trackEnd) break;
        const metaType = bytes[pos++];
        const metaLen = readVlq(trackEnd);
        const metaEnd = Math.min(trackEnd, pos + metaLen);
        if (metaType === 0x51 && metaLen === 3 && pos + 3 <= trackEnd) {
          const us = (bytes[pos] << 16) | (bytes[pos + 1] << 8) | bytes[pos + 2];
          if (us > 10_000) tempoEvents.push({ tick, usPerQuarter: us });
        } else if (metaType === 0x03 && metaLen > 0) {
          try {
            const dec = new TextDecoder("utf-8", { fatal: false });
            const decoded = dec.decode(bytes.subarray(pos, metaEnd)).replace(/\0/g, "").trim();
            if (decoded && !trackName) trackName = decoded;
          } catch {
            // ignore
          }
        }
        pos = metaEnd;
      } else if (status === 0xf0 || status === 0xf7) {
        const syxLen = readVlq(trackEnd);
        pos = Math.min(trackEnd, pos + syxLen);
      } else {
        const type = status & 0xf0;
        const ch = status & 0x0f;
        if (type === 0x90 || type === 0x80) {
          const midi = bytes[pos++] ?? 60;
          const vel = bytes[pos++] ?? 0;
          const key = `${ch}:${midi}`;
          if (type === 0x90 && vel > 0) {
            if (ch === 9) hasDrumNotes = true;
            if (!activeNotes.has(key)) {
              activeNotes.set(key, { startTick: tick, midi, channel: ch });
            }
          } else {
            const started = activeNotes.get(key);
            if (started) {
              activeNotes.delete(key);
              notes.push({
                startTick: started.startTick,
                endTick: Math.max(started.startTick + 1, tick),
                midi: started.midi,
                channel: started.channel,
              });
            }
          }
        } else if (type === 0xc0) {
          program = bytes[pos++] ?? 0;
        } else if (type === 0xd0) {
          pos += 1;
        } else if (type === 0xa0 || type === 0xb0 || type === 0xe0) {
          pos += 2;
        } else {
          break;
        }
      }
    }

    for (const leftover of activeNotes.values()) {
      notes.push({
        startTick: leftover.startTick,
        endTick: leftover.startTick + tpqn / 2,
        midi: leftover.midi,
        channel: leftover.channel,
      });
    }

    if (notes.length > 0) {
      rawTracks.push({ name: trackName, program, hasDrumNotes, notes });
    }
    pos = trackEnd;
  }

  if (rawTracks.length === 0) {
    throw new Error("MIDI 文件中没有可识别的音符轨道");
  }

  // Build piecewise tempo converter tick -> ms
  tempoEvents.sort((a, b) => a.tick - b.tick);
  const tempoSegs: Array<{ tick: number; ms: number; usPerQuarter: number }> = [];
  let accMs = 0;
  let prevTick = 0;
  let curUs = 500_000;
  for (const ev of tempoEvents) {
    if (ev.tick > prevTick) {
      accMs += ((ev.tick - prevTick) * curUs) / (tpqn * 1000);
    }
    curUs = ev.usPerQuarter;
    prevTick = ev.tick;
    if (tempoSegs.length > 0 && tempoSegs[tempoSegs.length - 1].tick === ev.tick) {
      tempoSegs[tempoSegs.length - 1] = { tick: ev.tick, ms: accMs, usPerQuarter: curUs };
    } else {
      tempoSegs.push({ tick: ev.tick, ms: accMs, usPerQuarter: curUs });
    }
  }

  const tickToMs = (tk: number): number => {
    let seg = tempoSegs[0];
    for (let i = 1; i < tempoSegs.length; i++) {
      if (tempoSegs[i].tick <= tk) seg = tempoSegs[i];
      else break;
    }
    return Math.round(seg.ms + ((tk - seg.tick) * seg.usPerQuarter) / (tpqn * 1000));
  };

  // Shift earliest note to start near 600ms so player has clean lead-in after countdown
  let minNoteMs = Infinity;
  for (const tr of rawTracks) {
    for (const n of tr.notes) {
      const ms = tickToMs(n.startTick);
      if (ms < minNoteMs) minNoteMs = ms;
    }
  }
  const shiftMs = Number.isFinite(minNoteMs) ? Math.max(0, minNoteMs - 500) : 0;

  const convertedTracks: BandChartTrack[] = [];
  let maxDurationMs = 0;

  // Keep up to 10 richest tracks for large ensemble support (1–10 players)
  const sortedRaw = [...rawTracks].sort((a, b) => b.notes.length - a.notes.length).slice(0, 10);
  sortedRaw.forEach((tr, idx) => {
    const inst = guessInstrumentFromGm(tr.program, tr.hasDrumNotes);
    const mappedNotes: BandChartNote[] = [];
    const sortedNotes = [...tr.notes].sort((a, b) => a.startTick - b.startTick || b.midi - a.midi);

    // Filter excessive chord density & micro-duplicates for comfortable keyboard playability
    const lastByLane = new Map<string, number>();
    let lastTimeBucket = -999;
    let bucketCount = 0;

    for (const rn of sortedNotes) {
      const tMs = Math.max(0, tickToMs(rn.startTick) - shiftMs);
      const endMs = Math.max(tMs + 120, tickToMs(rn.endTick) - shiftMs);
      if (tMs > 420_000) break; // cap at 7 minutes

      let noteId: string;
      let midi = rn.midi;
      let freq = 0;
      if (inst === "drum") {
        noteId = mapMidiToDrumPad(rn.midi);
      } else if (inst === "guitar") {
        const g = mapMidiToGuitarNote(rn.midi);
        noteId = g.noteId;
        midi = g.mappedMidi;
        freq = g.freq;
      } else if (inst === "bass") {
        const b = mapMidiToBassNote(rn.midi);
        noteId = b.noteId;
        midi = b.mappedMidi;
        freq = b.freq;
      } else {
        const p = mapMidiToPianoKey(rn.midi);
        noteId = p.noteId;
        midi = p.mappedMidi;
        freq = p.freq;
      }

      const prevLaneT = lastByLane.get(noteId) ?? -999;
      if (tMs - prevLaneT < 75) continue;

      if (Math.abs(tMs - lastTimeBucket) < 35) {
        if (bucketCount >= 2) continue;
        bucketCount += 1;
      } else {
        lastTimeBucket = tMs;
        bucketCount = 1;
      }

      lastByLane.set(noteId, tMs);
      mappedNotes.push({
        tMs,
        durMs: Math.min(2000, Math.max(120, endMs - tMs)),
        noteId,
        midi,
        freq,
      });
      if (endMs > maxDurationMs) maxDurationMs = endMs;
      if (mappedNotes.length >= 1600) break;
    }

    if (mappedNotes.length > 0) {
      const instLabel = INST_ZH_LABEL[inst];
      convertedTracks.push({
        trackIndex: idx,
        name: tr.name ? `${tr.name.slice(0, 24)} (${instLabel})` : `声部 ${idx + 1} · ${instLabel}`,
        instrument: inst,
        notes: mappedNotes,
      });
    }
  });

  if (convertedTracks.length === 0) {
    throw new Error("未能提取到有效可演奏音符");
  }

  const bpm = Math.max(40, Math.min(240, Math.round(60_000_000 / tempoSegs[0].usPerQuarter)));
  return {
    title: fallbackTitle.replace(/\.mid(i)?$/i, "").slice(0, 60) || "未命名 MIDI 曲谱",
    bpm,
    durationMs: Math.max(3000, maxDurationMs + 1200),
    tracks: convertedTracks,
  };
}

/** Re-maps a track's notes when the user manually changes its target instrument during upload */
export function remapChartTrackInstrument(
  track: BandChartTrack,
  nextInstrument: InstrumentKind,
): BandChartTrack {
  if (track.instrument === nextInstrument) return track;
  const nextNotes: BandChartNote[] = track.notes.map((n) => {
    if (nextInstrument === "drum") {
      return { ...n, noteId: mapMidiToDrumPad(n.midi), freq: 0 };
    }
    if (nextInstrument === "guitar") {
      const g = mapMidiToGuitarNote(n.midi);
      return { ...n, noteId: g.noteId, midi: g.mappedMidi, freq: g.freq };
    }
    if (nextInstrument === "bass") {
      const b = mapMidiToBassNote(n.midi);
      return { ...n, noteId: b.noteId, midi: b.mappedMidi, freq: b.freq };
    }
    const p = mapMidiToPianoKey(n.midi);
    return { ...n, noteId: p.noteId, midi: p.mappedMidi, freq: p.freq };
  });
  const baseName = track.name.replace(/\s*\((钢琴|吉他|鼓组|贝斯|小号|小提琴)\)\s*$/, "");
  const instLabel = INST_ZH_LABEL[nextInstrument];
  return {
    ...track,
    instrument: nextInstrument,
    name: `${baseName} (${instLabel})`,
    notes: nextNotes,
  };
}

/** Built-in starter demo chart (usable even before uploading custom .mid files) */
export function buildBuiltinStarterChart(): BandChartData {
  // Twinkle Twinkle Little Star (108 BPM) — Piano Melody + Guitar Arpeggio + Drum Beat
  const beatMs = Math.round(60000 / 108);
  const melodyMidis = [
    60, 60, 67, 67, 69, 69, 67, -1,
    65, 65, 64, 64, 62, 62, 60, -1,
    67, 67, 65, 65, 64, 64, 62, -1,
    67, 67, 65, 65, 64, 64, 62, -1,
    60, 60, 67, 67, 69, 69, 67, -1,
    65, 65, 64, 64, 62, 62, 60, -1,
  ];
  const pianoNotes: BandChartNote[] = [];
  const guitarNotes: BandChartNote[] = [];
  const drumNotes: BandChartNote[] = [];

  melodyMidis.forEach((m, i) => {
    const tMs = 800 + i * beatMs;
    if (m > 0) {
      const p = mapMidiToPianoKey(m);
      pianoNotes.push({ tMs, durMs: beatMs - 60, noteId: p.noteId, midi: p.mappedMidi, freq: p.freq });
    }
    if (i % 2 === 0) {
      const bassMidi = i < 8 || i >= 32 ? 60 : i < 16 || i >= 40 ? 65 : 67;
      const g = mapMidiToGuitarNote(bassMidi);
      guitarNotes.push({ tMs, durMs: beatMs * 1.5, noteId: g.noteId, midi: g.mappedMidi, freq: g.freq });
    }
    const pad = i % 4 === 0 ? "kick" : i % 4 === 2 ? "snare" : "hihat_c";
    drumNotes.push({ tMs, durMs: 180, noteId: pad, midi: 36, freq: 0 });
  });

  return {
    id: "builtin_twinkle_band",
    title: "小星星 · 轻音部入门合奏",
    bpm: 108,
    durationMs: 800 + melodyMidis.length * beatMs + 1200,
    uploaderQq: "system",
    uploaderNickname: "轻音部谱库",
    createdAt: 0,
    tracks: [
      { trackIndex: 0, name: "主旋律 · 钢琴", instrument: "piano", notes: pianoNotes },
      { trackIndex: 1, name: "伴奏 · 木吉他", instrument: "guitar", notes: guitarNotes },
      { trackIndex: 2, name: "节拍 · 架子鼓", instrument: "drum", notes: drumNotes },
    ],
  };
}
