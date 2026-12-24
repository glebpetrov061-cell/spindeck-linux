// Built-in demo records: audio is synthesised locally (no copyrighted material, no network).
// They exist so the player is usable out of the box; they can be deleted at any time.

export interface DemoDef {
  title: string;
  artist: string;
  album: string;
  hue: number;
  bpm: number;
  root: number; // MIDI note
  chords: number[][]; // semitone offsets
}

export const DEMOS: DemoDef[] = [
  {
    title: 'Тёплый винил',
    artist: 'VINYL PLAYER Demo',
    album: 'Синтезировано в браузере',
    hue: 28,
    bpm: 72,
    root: 57,
    chords: [[0, 4, 7, 11], [5, 9, 12, 16], [2, 5, 9, 12], [7, 11, 14, 17]],
  },
  {
    title: 'Ночная трасса',
    artist: 'VINYL PLAYER Demo',
    album: 'Синтезировано в браузере',
    hue: 255,
    bpm: 96,
    root: 52,
    chords: [[0, 3, 7, 10], [8, 12, 15, 19], [3, 7, 10, 14], [10, 14, 17, 21]],
  },
  {
    title: 'Утренний кофе',
    artist: 'VINYL PLAYER Demo',
    album: 'Синтезировано в браузере',
    hue: 160,
    bpm: 84,
    root: 60,
    chords: [[0, 4, 7, 9], [2, 5, 9, 12], [4, 7, 11, 14], [5, 9, 12, 16]],
  },
];

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function renderWav(d: DemoDef): Blob {
  const sr = 22050;
  const beat = 60 / d.bpm;
  const bars = 16;
  const total = Math.ceil(bars * 4 * beat * sr) + sr * 2;
  const buf = new Float32Array(total);

  const note = (start: number, dur: number, f: number, amp: number, tri = false) => {
    const s0 = Math.floor(start * sr);
    const n = Math.floor(dur * sr);
    for (let i = 0; i < n && s0 + i < total; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.02) * Math.exp(-t * (3.2 / dur));
      const ph = 2 * Math.PI * f * t;
      const v = tri
        ? (2 / Math.PI) * Math.asin(Math.sin(ph))
        : Math.sin(ph) + 0.35 * Math.sin(ph * 2) + 0.12 * Math.sin(ph * 3);
      buf[s0 + i] += v * env * amp;
    }
  };

  for (let bar = 0; bar < bars; bar++) {
    const chord = d.chords[bar % d.chords.length];
    const t0 = bar * 4 * beat;
    note(t0, 4 * beat, midi(d.root - 24 + chord[0]), 0.22, true);
    for (let b = 0; b < 8; b++) {
      const n = chord[(b * 3 + (bar % 2)) % chord.length];
      note(t0 + b * beat * 0.5, beat * 1.6, midi(d.root + 12 + n), 0.11);
    }
    for (const n of chord) note(t0, beat * 3.6, midi(d.root + n), 0.07);
  }

  // gentle vinyl crackle
  let seed = d.bpm * 7919;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < total; i++) {
    if (rnd() < 0.00035) buf[i] += (rnd() - 0.5) * 0.18;
    buf[i] += (rnd() - 0.5) * 0.004;
  }

  const fade = sr * 1.5;
  const pcm = new Int16Array(total);
  for (let i = 0; i < total; i++) {
    let v = Math.tanh(buf[i] * 1.3);
    if (i > total - fade) v *= (total - i) / fade;
    pcm[i] = Math.max(-1, Math.min(1, v)) * 32767;
  }
  const out = new ArrayBuffer(44 + pcm.length * 2);
  const dv = new DataView(out);
  const w = (o: number, s: string) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  dv.setUint32(4, 36 + pcm.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true);
  dv.setUint32(28, sr * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  w(36, 'data');
  dv.setUint32(40, pcm.length * 2, true);
  new Int16Array(out, 44).set(pcm);
  return new Blob([out], { type: 'audio/wav' });
}

const urls = new Map<number, string>();
export function demoAudioUrl(i: number): string {
  let u = urls.get(i);
  if (!u) {
    u = URL.createObjectURL(renderWav(DEMOS[i]));
    urls.set(i, u);
  }
  return u;
}

export function demoDuration(i: number): number {
  const d = DEMOS[i];
  return 16 * 4 * (60 / d.bpm) + 2;
}

export function demoCoverBlob(i: number): Promise<Blob | null> {
  const d = DEMOS[i];
  const c = document.createElement('canvas');
  c.width = c.height = 480;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 480, 480);
  bg.addColorStop(0, `hsl(${d.hue} 70% 58%)`);
  bg.addColorStop(0.55, `hsl(${(d.hue + 30) % 360} 60% 30%)`);
  bg.addColorStop(1, `hsl(${(d.hue + 60) % 360} 55% 10%)`);
  g.fillStyle = bg;
  g.fillRect(0, 0, 480, 480);
  g.globalCompositeOperation = 'overlay';
  for (let k = 0; k < 6; k++) {
    g.beginPath();
    g.arc(240, 560 - k * 12, 130 + k * 46, Math.PI, 0);
    g.fillStyle = `hsla(${d.hue + k * 14} 90% 70% / 0.16)`;
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = `hsl(${d.hue} 95% 78% / 0.95)`;
  g.beginPath();
  g.arc(340, 150, 54, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.font = '700 38px system-ui, sans-serif';
  g.fillText(d.title, 32, 410);
  g.fillStyle = 'rgba(255,255,255,0.6)';
  g.font = '400 20px system-ui, sans-serif';
  g.fillText('DEMO · generated', 32, 442);
  return new Promise((r) => c.toBlob((b) => r(b), 'image/jpeg', 0.9));
}
