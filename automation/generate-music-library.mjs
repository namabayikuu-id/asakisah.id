#!/usr/bin/env node
/**
 * Generates 6 pleasant, loopable, royalty-free ambient WAV tracks
 * inside frontend/assets/music/ for the built-in Backsound Library.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_DIR = path.resolve(__dirname, '../frontend/assets/music');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SAMPLE_RATE = 11025; // compact (~250KB per 12s seamless loop), warm mellow tone
const DURATION_SEC = 12;

function midiToFreq(m) {
  return 440 * (2 ** ((m - 69) / 12));
}

function writeWav(filePath, samples, sampleRate) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buf);
}

function renderTrack({ padNotes, melody, tempoSteps, timbre }) {
  const totalSamples = SAMPLE_RATE * DURATION_SEC;
  const out = new Float32Array(totalSamples);
  const stepDur = DURATION_SEC / tempoSteps;

  // Warm lush pad bed (seamless periodic frequencies quantized to 1/DURATION_SEC)
  const quantize = (freq) => Math.round(freq * DURATION_SEC) / DURATION_SEC;
  const padFreqs = padNotes.map((m) => quantize(midiToFreq(m)));

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / SAMPLE_RATE;
    const breath = 0.78 + 0.22 * Math.sin(2 * Math.PI * (2 / DURATION_SEC) * t);
    let pad = 0;
    for (let p = 0; p < padFreqs.length; p += 1) {
      const f = padFreqs[p];
      pad += Math.sin(2 * Math.PI * f * t) * 0.12;
      pad += Math.sin(2 * Math.PI * f * 2 * t) * 0.03;
    }
    out[i] += pad * breath;
  }

  // Plucked / bell / piano melody notes
  for (let s = 0; s < melody.length; s += 1) {
    const midi = melody[s];
    if (!midi) continue;
    const startSec = s * stepDur;
    const startIdx = Math.floor(startSec * SAMPLE_RATE);
    const noteLen = Math.floor(Math.min(2.4, stepDur * 2.8) * SAMPLE_RATE);
    const freq = midiToFreq(midi);

    for (let k = 0; k < noteLen; k += 1) {
      const idx = (startIdx + k) % totalSamples; // wraps seamlessly for clean loop!
      const lt = k / SAMPLE_RATE;
      const attack = Math.min(1, lt / 0.025);
      const decay = Math.exp(-lt * (timbre === 'bell' ? 2.4 : timbre === 'pluck' ? 3.2 : 2.0));
      const env = attack * decay;

      let wave = Math.sin(2 * Math.PI * freq * lt);
      if (timbre === 'bell') {
        wave += 0.35 * Math.sin(2 * Math.PI * freq * 2.0 * lt) * Math.exp(-lt * 3.5);
        wave += 0.16 * Math.sin(2 * Math.PI * freq * 3.01 * lt) * Math.exp(-lt * 5.0);
      } else if (timbre === 'pluck') {
        wave += 0.42 * Math.sin(2 * Math.PI * freq * 2 * lt) * Math.exp(-lt * 4.5);
        wave += 0.18 * Math.sin(2 * Math.PI * freq * 3 * lt) * Math.exp(-lt * 6.5);
      } else {
        wave += 0.25 * Math.sin(2 * Math.PI * freq * 2 * lt) * Math.exp(-lt * 2.8);
      }
      out[idx] += wave * env * 0.22;
    }
  }

  // Soft simple echo delay (350ms) for spacious wedding hall feel
  const delaySamples = Math.floor(0.35 * SAMPLE_RATE);
  for (let i = 0; i < totalSamples; i += 1) {
    const prev = out[(i - delaySamples + totalSamples) % totalSamples];
    out[i] = out[i] * 0.78 + prev * 0.22;
  }

  // Normalize gently to -3 dB
  let peak = 0;
  for (let i = 0; i < totalSamples; i += 1) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  const gain = peak > 0 ? 0.72 / peak : 1;
  for (let i = 0; i < totalSamples; i += 1) out[i] *= gain;
  return out;
}

const TRACKS = [
  {
    file: 'gamelan-jawa.wav',
    padNotes: [50, 57, 62], // D3, A3, D4
    melody: [62, 64, 67, 69, 72, 69, 67, 64, 62, 67, 69, 74, 72, 69, 67, 64],
    tempoSteps: 16,
    timbre: 'bell'
  },
  {
    file: 'bali-saron.wav',
    padNotes: [52, 59, 64], // E3, B3, E4
    melody: [64, 65, 71, 72, 76, 72, 71, 65, 64, 71, 72, 76, 77, 76, 71, 65],
    tempoSteps: 16,
    timbre: 'bell'
  },
  {
    file: 'mandarin-guzheng.wav',
    padNotes: [48, 55, 60], // C3, G3, C4
    melody: [60, 62, 64, 67, 69, 72, 69, 67, 64, 67, 72, 74, 76, 72, 69, 67],
    tempoSteps: 16,
    timbre: 'pluck'
  },
  {
    file: 'islami-oud.wav',
    padNotes: [50, 57, 62], // D Hijaz feel
    melody: [62, 63, 66, 67, 69, 67, 66, 63, 62, 66, 69, 70, 69, 67, 66, 62],
    tempoSteps: 16,
    timbre: 'pluck'
  },
  {
    file: 'romantis-piano.wav',
    padNotes: [53, 60, 65], // Fmaj7 feel
    melody: [65, 69, 72, 76, 74, 72, 69, 67, 65, 69, 72, 77, 76, 72, 69, 65],
    tempoSteps: 16,
    timbre: 'piano'
  },
  {
    file: 'minang-seruling.wav',
    padNotes: [55, 62, 67], // G Nusantara pentatonic
    melody: [67, 69, 71, 74, 76, 74, 71, 69, 67, 71, 74, 79, 76, 74, 71, 67],
    tempoSteps: 16,
    timbre: 'piano'
  }
];

for (const track of TRACKS) {
  const samples = renderTrack(track);
  const outPath = path.join(OUT_DIR, track.file);
  writeWav(outPath, samples, SAMPLE_RATE);
  const kb = Math.round(fs.statSync(outPath).size / 1024);
  console.log(`[OK] ${track.file} (${kb} KB)`);
}
