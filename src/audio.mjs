// Utilidades de audio: WAV, silencios, reparto por escenas y música de fondo propia.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { ROOT } from "./rutas.mjs";

export const ffmpegBin = () => join(ROOT, "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");

export function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegBin(), ["-hide_banner", "-nostats", "-y", ...args], { windowsHide: true });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(stderr) : reject(new Error(`ffmpeg falló: ${stderr.trim().split(/\r?\n/).slice(-4).join(" | ")}`))));
  });
}

/** Cabecera WAV para PCM 16-bit mono. */
export function pcmToWav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export function wavDuration(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF") throw new Error("no es un WAV");
  let off = 12;
  let byteRate = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") byteRate = buf.readUInt32LE(off + 16);
    if (id === "data") return byteRate ? Math.min(size, buf.length - off - 8) / byteRate : 0;
    off += 8 + size + (size % 2);
  }
  throw new Error("WAV sin datos");
}

export async function detectSilences(file, noiseDb, minSeconds) {
  const out = await ffmpeg(["-i", file, "-af", `silencedetect=noise=${noiseDb}dB:d=${minSeconds}`, "-f", "null", "-"]);
  const intervals = [];
  let start = null;
  for (const line of out.split(/\r?\n/)) {
    const s = line.match(/silence_start:\s*(-?[\d.]+)/);
    const e = line.match(/silence_end:\s*([\d.]+)/);
    if (s) start = Math.max(0, Number(s[1]));
    if (e && start !== null) {
      intervals.push({ start, end: Number(e[1]) });
      start = null;
    }
  }
  if (start !== null) intervals.push({ start, end: Number.POSITIVE_INFINITY });
  return intervals;
}

/** Gemini TTS mete a veces un chasquido corto tras el último silencio: dónde acaba de verdad la voz. */
export function speechEnd(pauses, total, maxBurst = 0.22) {
  const inner = pauses.filter((p) => p.end < total - 0.01).sort((a, b) => a.start - b.start);
  const last = inner.at(-1);
  const trailing = pauses.find((p) => p.end >= total - 0.01);
  const tailEnd = trailing ? trailing.start : total;
  if (last && tailEnd - last.end > 0 && tailEnd - last.end <= maxBurst) return Math.min(total, last.start + 0.12);
  return total;
}

/** Límites de cada escena: proporcional al texto, ajustado a la pausa real más cercana. */
export function splitAtPauses(weights, total, pauses, tolerance = 1.5) {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const mids = pauses.filter((p) => Number.isFinite(p.end) && p.start > 0.2 && p.end < total - 0.2).map((p) => (p.start + p.end) / 2);
  const bounds = [0];
  let acc = 0;
  for (let i = 0; i < weights.length - 1; i++) {
    acc += weights[i];
    const guess = (acc / sum) * total;
    const near = mids.reduce((best, m) => (Math.abs(m - guess) <= tolerance && (best === null || Math.abs(m - guess) < Math.abs(best - guess)) ? m : best), null);
    bounds.push(Math.min(total, Math.max(bounds.at(-1) + 0.3, near ?? guess)));
  }
  bounds.push(total);
  return bounds;
}

/**
 * Música de fondo generada aquí (cajita de música suave, 4 acordes en bucle): no tiene derechos de nadie,
 * así que se puede publicar. Quien quiera otra sube su MP3 en «Mi tienda».
 */
export function musicaSuave() {
  const rate = 32000;
  const beat = 60 / 96;
  const chords = [
    [261.63, 329.63, 392.0, 493.88], // Do maj7
    [220.0, 261.63, 329.63, 392.0], // La m7
    [174.61, 220.0, 261.63, 329.63], // Fa maj7
    [196.0, 246.94, 293.66, 349.23], // Sol 7
  ];
  const total = Math.round(rate * beat * 4 * chords.length);
  const mix = new Float64Array(total);
  const nota = (freq, at, len, vol) => {
    const from = Math.round(at * rate);
    for (let i = 0; i < len * rate; i++) {
      const t = i / rate;
      const env = Math.min(1, t / 0.01) * Math.exp(-t * 3.2);
      // Lo que sobra al final vuelve al principio para que el bucle no corte.
      mix[(from + i) % total] += vol * env * (Math.sin(2 * Math.PI * freq * t) + 0.25 * Math.sin(4 * Math.PI * freq * t) + 0.08 * Math.sin(6 * Math.PI * freq * t));
    }
  };
  const patron = [0, 1, 2, 3, 2, 1, 2, 1];
  chords.forEach((chord, c) => {
    const start = c * 4 * beat;
    nota(chord[0] / 2, start, beat * 4, 0.35);
    patron.forEach((n, k) => nota(chord[n] * 2, start + (k * beat) / 2, 1.2, 0.2));
  });
  const peak = mix.reduce((m, x) => Math.max(m, Math.abs(x)), 0) || 1;
  const pcm = Buffer.alloc(total * 2);
  for (let i = 0; i < total; i++) pcm.writeInt16LE(Math.round((mix[i] / peak) * 0.8 * 32767), i * 2);
  return pcmToWav(pcm, rate);
}
