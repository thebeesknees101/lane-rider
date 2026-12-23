// Original synthwave practice tracks, generated on the device so the game works before any music is added.
export const SR = 22050;
export const TRACKS = [
  { name: 'Night Shift', bpm: 104, root: 45, prog: [0, -4, 3, -2] },
  { name: 'Chrome Horizon', bpm: 118, root: 43, prog: [0, 3, -4, -2] },
  { name: 'Laser Commute', bpm: 124, root: 40, prog: [0, 0, 5, 3] },
  { name: 'Magenta Mile', bpm: 128, root: 45, prog: [0, -4, -7, -2] },
  { name: 'Voltage Drop', bpm: 132, root: 42, prog: [0, 3, 5, -2] },
  { name: 'Arcade Heart', bpm: 140, root: 41, prog: [0, -4, 3, -5] },
  { name: 'Redline Runner', bpm: 164, root: 40, prog: [0, 3, -2, -4] },
  { name: 'Afterglow', bpm: 92, root: 43, prog: [0, -4, 3, -2] },
  { name: 'Grid Runner', bpm: 136, root: 38, prog: [0, 5, 3, -2] },
];
const FORM = [['intro', 8], ['verse', 16], ['build', 8], ['chorus', 16], ['break', 8], ['verse', 8], ['build', 8], ['chorus', 16], ['outro', 8]];
const hz = m => 440 * Math.pow(2, (m - 69) / 12);

export async function render(track, seconds = 185) {
  const spb = 60 / track.bpm, bar = 4 * spb, formBars = FORM.reduce((a, f) => a + f[1], 0);
  const scale = Math.max(.25, seconds / (formBars * bar));
  const form = FORM.map(([n, b]) => [n, Math.max(2, Math.round(b * scale / 2) * 2)]);
  const total = form.reduce((a, f) => a + f[1], 0) * bar + 1, out = new Float32Array(Math.ceil(total * SR));
  let seed = track.bpm * 7919; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1;
  const shot = (len, fn) => { const a = new Float32Array(Math.floor(len * SR)); for (let i = 0; i < a.length; i++) a[i] = fn(i / SR); return a; };
  const add = (buf, t, g) => { const s = Math.round(t * SR); for (let i = 0; i < buf.length && s + i < out.length; i++) out[s + i] += buf[i] * g; };
  let ph = 0; const kick = shot(.28, t => { ph += 2 * Math.PI * (48 + 130 * Math.exp(-t * 32)) / SR; return Math.sin(ph) * Math.exp(-t * 11); });
  const snare = shot(.2, t => (rnd() * .7 + Math.sin(2 * Math.PI * 190 * t) * .4) * Math.exp(-t * 18));
  let hp = 0; const hat = shot(.05, t => { const n = rnd(), v = n - hp; hp = n; return v * .5 * Math.exp(-t * 70); });
  const cache = new Map();
  const tone = (kind, midi) => {
    const k = kind + midi; if (cache.has(k)) return cache.get(k);
    const f = hz(midi), len = kind === 'bass' ? spb * .48 : kind === 'arp' ? .3 : bar; let lp = 0, lp2 = 0;
    const b = shot(len, t => {
      const saw = d => { const p = (t * f * d) % 1; return 2 * p - 1; };
      const x = kind === 'arp' ? ((t * f) % 1 < .35 ? .7 : -.4) : kind === 'pad' ? (saw(.996) + saw(1.004)) / 2 : saw(1);
      const c = kind === 'bass' ? .06 + .16 * Math.exp(-t * 14) : kind === 'arp' ? .32 : .07;
      lp += c * (x - lp); lp2 += c * (lp - lp2);
      const env = kind === 'pad' ? Math.min(1, t * 4, (len - t) * 6) : Math.min(1, t * 300, (len - t) * 60) * Math.exp(-t * (kind === 'arp' ? 9 : 3));
      return lp2 * env;
    });
    cache.set(k, b); return b;
  };
  const arp = [0, 7, 12, 15, 19, 15, 12, 7]; let bi = 0;
  for (const [name, bars] of form) {
    for (let b = 0; b < bars; b++, bi++) {
      const t = bi * bar, r = track.root + track.prog[Math.floor(b / 2) % 4], ch = name === 'chorus', drums = ch || name === 'verse' || name === 'build';
      for (const n of [12, 15, 19]) add(tone('pad', r + n), t, ch ? .34 : name === 'break' || name === 'intro' ? .3 : .18);
      for (let q = 0; q < 4; q++) {
        if (drums || (name === 'outro' && q % 2 === 0)) add(kick, t + q * spb, ch ? .75 : .6);
        if ((ch || name === 'verse') && q % 2) add(snare, t + q * spb, .4);
        if (name === 'build') { const d = b >= bars - 2 ? 4 : b >= bars / 2 ? 2 : 1; for (let k = 0; k < d; k++) add(snare, t + (q + k / d) * spb, .14 + .2 * b / bars); }
        if (drums) add(hat, t + (q + .5) * spb, .3);
        if (ch) { add(hat, t + (q + .25) * spb, .15); add(hat, t + (q + .75) * spb, .15); }
        if (drums) for (let k = 0; k < 2; k++) add(tone('bass', r - (k && q === 3 ? 0 : 12) + 12), t + (q + k / 2) * spb, ch ? .8 : .6);
      }
      if (name !== 'outro') for (let k = 0; k < 8; k++) add(tone('arp', r + 24 + arp[(k + b) % 8]), t + k * spb / 2, ch ? .32 : name === 'verse' ? .1 : .2);
    }
    await new Promise(r => setTimeout(r));
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * .8);
  return out;
}

export function wav(samples, sr = SR) {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2)), s = (o, x) => [...x].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return v.buffer;
}
