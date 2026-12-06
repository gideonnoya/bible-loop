import { readAudioBytes } from "./client-api";

export type PcmBuffer = {
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  getChannelData: (channel: number) => Float32Array;
};

const chapters = new Map<string, Promise<AudioBuffer>>();
const clips = new Map<string, string>();

export function encodeWavClip(pcm: PcmBuffer, start: number, end: number) {
  const sampleRate = pcm.sampleRate || 44100;
  const startSample = Math.max(0, Math.min(pcm.length, Math.floor(start * sampleRate)));
  let endSample = Math.max(startSample, Math.min(pcm.length, Math.floor(end * sampleRate)));
  if (endSample <= startSample) endSample = Math.min(pcm.length, startSample + Math.ceil(sampleRate * 0.05));
  const frames = Math.max(1, endSample - startSample);
  const channels = Array.from({ length: Math.max(1, pcm.numberOfChannels) }, (_, index) => pcm.getChannelData(index));
  const bytes = new Uint8Array(44 + frames * 2);
  const view = new DataView(bytes.buffer);
  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + frames * 2, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, frames * 2, true);
  for (let frame = 0; frame < frames; frame += 1) {
    let sample = 0;
    for (const channel of channels) sample += channel[startSample + frame] ?? 0;
    sample /= channels.length;
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + frame * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return new Blob([bytes], { type: "audio/wav" });
}

function writeString(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
}

async function chapterBuffer(fileset: string, file: string) {
  const key = `${fileset}/${file}`;
  const cached = chapters.get(key);
  if (cached) return cached;
  const pending = (async () => {
    const bytes = await readAudioBytes(fileset, file);
    if (!bytes) throw new Error("missing");
    const context = new AudioContext();
    try {
      return await context.decodeAudioData(bytes.slice(0));
    } finally {
      await context.close();
    }
  })().catch((error: unknown) => {
    chapters.delete(key);
    throw error;
  });
  chapters.set(key, pending);
  return pending;
}

export async function verseClipUrl(fileset: string, file: string, start: number, end: number) {
  const key = `${fileset}/${file}/${start.toFixed(3)}/${end.toFixed(3)}`;
  const existing = clips.get(key);
  if (existing) return existing;
  const buffer = await chapterBuffer(fileset, file);
  const url = URL.createObjectURL(encodeWavClip(buffer, start, end));
  clips.set(key, url);
  return url;
}
