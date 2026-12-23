// Finds the beat, tempo and energy sections of a song. Input is mono samples.
const FFT = 1024;
const tick = () => new Promise(r => setTimeout(r));

function makeFFT(n) {
  const rev = new Uint16Array(n), cos = new Float32Array(n / 2), sin = new Float32Array(n / 2);
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r; }
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  return (re, im) => {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size *= 2) {
      const h = size / 2, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < h; j++, k += step) {
        const a = i + j, b = a + h;
        const tr = re[b] * cos[k] + im[b] * sin[k], ti = im[b] * cos[k] - re[b] * sin[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  };
}

export function toMono(channels, sr) {
  const f = Math.max(1, Math.floor(sr / 22050)), n = Math.floor(channels[0].length / f), out = new Float32Array(n);
  for (const c of channels) for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < f; k++) s += c[i * f + k]; out[i] += s / f / channels.length; }
  return { mono: out, sr: sr / f };
}

const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);

export async function analyze(mono, sr, onProgress = () => {}) {
  const hop = Math.round(sr / 86), fps = sr / hop, frames = Math.floor((mono.length - FFT) / hop);
  const duration = mono.length / sr;
  if (duration < 30) throw new Error('This song is under 30 seconds, which is too short to ride to.');
  const fft = makeFFT(FFT), win = new Float32Array(FFT).map((_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / FFT));
  // log-spaced bands
  const NB = 24, edges = [];
  for (let b = 0; b <= NB; b++) edges.push(Math.max(b + 1, Math.round(40 * Math.pow(Math.min(9000, sr / 2.2) / 40, b / NB) * FFT / sr)));
  const lowBands = edges.filter(e => e * sr / FFT < 180).length;
  const flux = new Float32Array(frames), low = new Float32Array(frames), rms = new Float32Array(frames);
  const re = new Float32Array(FFT), im = new Float32Array(FFT); let prev = new Float32Array(NB), cur = new Float32Array(NB);
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = 0; i < FFT; i++) { const s = mono[f * hop + i]; e += s * s; re[i] = s * win[i]; im[i] = 0; }
    rms[f] = Math.sqrt(e / FFT);
    fft(re, im);
    let sum = 0, lo = 0;
    for (let b = 0; b < NB; b++) {
      let m = 0; const hi = Math.max(edges[b] + 1, edges[b + 1]);
      for (let k = edges[b]; k < hi; k++) m += Math.hypot(re[k], im[k]);
      cur[b] = Math.log(1 + 10 * m / (hi - edges[b]));
      const d = cur[b] - prev[b]; if (d > 0 && f) { sum += d; if (b < lowBands) lo += d; }
    }
    flux[f] = sum; low[f] = lo; [prev, cur] = [cur, prev];
    if (f % 1500 === 0) { onProgress(f / frames * .9); await tick(); }
  }
  // remove the slow-moving average, keep peaks
  const onset = new Float32Array(frames), R = Math.round(fps * .4); let run = 0, cnt = 0;
  for (let i = 0; i < Math.min(R, frames); i++) { run += flux[i]; cnt++; }
  for (let i = 0; i < frames; i++) {
    if (i + R < frames) { run += flux[i + R]; cnt++; } if (i - R - 1 >= 0) { run -= flux[i - R - 1]; cnt--; }
    onset[i] = Math.max(0, flux[i] - run / cnt);
  }
  let sd = Math.sqrt(mean(onset.map(x => x * x))) || 1;
  for (let i = 0; i < frames; i++) onset[i] /= sd;

  // tempo: autocorrelation with a gentle preference for ~120 BPM
  const maxLag = Math.ceil(fps * 60 / 60 * 4) + 2, ac = new Float32Array(maxLag + 1);
  for (let l = 1; l <= maxLag; l++) { let s = 0; for (let i = l; i < frames; i++) s += onset[i] * onset[i - l]; ac[l] = s / (frames - l); }
  const at = l => { const i = Math.floor(l); return i + 1 > maxLag ? 0 : ac[i] + (ac[i + 1] - ac[i]) * (l - i); };
  let best = 120, bs = -1;
  for (let bpm = 62; bpm <= 200; bpm += .25) {
    const l = 60 * fps / bpm, prior = Math.exp(-.5 * Math.pow(Math.log2(bpm / 120) / .8, 2));
    const s = (at(l) + .5 * at(2 * l) + .25 * at(4 * l)) * prior;
    if (s > bs) { bs = s; best = bpm; }
  }
  // beat tracking (dynamic programming), so slightly drifting songs still line up
  const P = 60 * fps / best, score = new Float32Array(frames), back = new Int32Array(frames).fill(-1);
  const d0 = Math.round(P * .6), d1 = Math.round(P * 1.6), cost = [];
  for (let d = d0; d <= d1; d++) cost.push(-60 * Math.pow(Math.log(d / P), 2));
  for (let i = 0; i < frames; i++) {
    let m = 0, arg = -1;
    for (let d = d0; d <= d1 && i - d >= 0; d++) { const v = score[i - d] + cost[d - d0]; if (arg < 0 || v > m) { m = v; arg = i - d; } }
    score[i] = onset[i] + (arg >= 0 ? m : 0); back[i] = arg;
  }
  let end = frames - 1; for (let i = Math.max(0, Math.floor(frames - P * 1.5)); i < frames; i++) if (score[i] > score[end]) end = i;
  const idx = []; for (let i = end; i >= 0; i = back[i]) idx.push(i);
  idx.reverse();
  const lag = FFT * .5 / sr; // an attack registers about half a window early
  let beats = idx.map(i => i * hop / sr + lag), beatF = idx;
  const gaps = beats.slice(1).map((b, i) => b - beats[i]), med = pct(gaps, .5);
  const good = gaps.filter(g => Math.abs(g - med) < med * .1), period = mean(good);
  const bpm = Math.round(600 / period) / 10;
  let phase = 0, pb = -1;
  for (let p = 0; p < 4; p++) { let s = 0; for (let i = p; i < beatF.length; i += 4) for (let k = -2; k <= 2; k++) s += low[beatF[i] + k] || 0; s /= Math.ceil((beatF.length - p) / 4); if (s > pb) { pb = s; phase = p; } }
  while (beats[0] - period > 0) { beats.unshift(beats[0] - period); phase = (phase + 1) % 4; }
  while (beats[beats.length - 1] + period < duration) beats.push(beats[beats.length - 1] + period);

  // energy per bar
  const bars = []; for (let i = phase; i < beats.length; i += 4) bars.push(beats[i]);
  if (bars[0] > period * 1.5) bars.unshift(0); else bars[0] = 0;
  if (duration - bars[bars.length - 1] < period * 2) bars.pop();
  const db = [], den = [];
  for (let b = 0; b < bars.length; b++) {
    const a = Math.floor(bars[b] * fps), z = Math.min(frames, Math.max(a + 1, Math.floor((bars[b + 1] ?? duration) * fps)));
    let s = 0, o = 0; for (let i = a; i < z; i++) { s += rms[i] * rms[i]; o += flux[i]; }
    const n = Math.max(1, z - a); db.push(10 * Math.log10(s / n + 1e-7)); den.push(o / n);
  }
  const norm = (a, minRange) => { let lo = pct(a, .1), hi = pct(a, .9); const pad = Math.max(0, minRange - (hi - lo)) / 2; lo -= pad; hi += pad; return a.map(x => clamp((x - lo) / (hi - lo || 1), 0, 1)); };
  const nd = norm(db, 3), nf = norm(den, pct(den, .5) * .3), energy = nd.map((x, i) => .65 * x + .35 * nf[i]);

  // cut into phrases where the energy changes most
  const barLen = period * 4, minB = Math.max(2, Math.ceil(15 / barLen)), maxB = Math.max(minB + 1, Math.floor(34 / barLen));
  const nov = energy.map((_, i) => i ? Math.abs(mean(energy.slice(i, i + 4)) - mean(energy.slice(Math.max(0, i - 4), i))) : 0);
  const cuts = [0];
  while (bars.length - cuts[cuts.length - 1] > maxB) {
    const c = cuts[cuts.length - 1]; let bi = c + minB, bv = -1;
    for (let i = c + minB; i <= c + maxB && bars.length - i >= minB; i++) { const v = nov[i] + ((i - c) % 4 === 0 ? .04 : 0); if (v > bv) { bv = v; bi = i; } }
    if (bv < 0) break; cuts.push(bi);
  }
  const sections = cuts.map((c, i) => ({ t0: bars[c], t1: cuts[i + 1] ? bars[cuts[i + 1]] : duration, energy: +mean(energy.slice(c, cuts[i + 1] ?? bars.length)).toFixed(3) }));
  onProgress(1);
  const r3 = x => Math.round(x * 1000) / 1000;
  return { duration, bpm, beats: beats.map(r3), bars: bars.map(r3), sections, loudness: +mean(db).toFixed(1) };
}
