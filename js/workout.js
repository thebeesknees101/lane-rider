// Song picking and ride planning. Pure functions, so the same seed always gives the same ride.
export const RES = ['Easy', 'Medium', 'Heavy', 'Max'];
export const GRACE = 5;          // seconds to turn the knob / settle before anything is scored
export const LANES = 5;
export const SHIFT = 4.5;        // seconds to reach a new lane before its beats count
export const DIFF = {
  easy:   { label: 'Easy',   hardAt: .72, gap: 130, budget: 40, seg: 26, top: 3, sprint: 12, maxEvery: 4 },
  medium: { label: 'Medium', hardAt: .56, gap: 95,  budget: 65, seg: 20, top: 4, sprint: 16, maxEvery: 3 },
  hard:   { label: 'Hard',   hardAt: .42, gap: 65,  budget: 95, seg: 14, top: 4, sprint: 20, maxEvery: 2 },
};
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Random songs whose total lands as close as possible to the target. Returns song ids.
export function pickRandom(library, target, rand = Math.random, tolerance = 45) {
  let best = [], bestOff = Infinity; const fits = [];
  for (let n = 0; n < 1500 && fits.length < 25; n++) {
    const s = [...library]; for (let i = s.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [s[i], s[j]] = [s[j], s[i]]; }
    let sum = 0; const set = [];
    for (const x of s) { // take a song only if it brings the total closer
      if (Math.abs(sum + x.duration - target) < Math.abs(sum - target)) { set.push(x); sum += x.duration; }
    }
    const off = Math.abs(sum - target);
    if (off <= tolerance) fits.push(set);
    if (off < bestOff) { bestOff = off; best = set; }
  }
  const pick = fits.length ? fits[Math.floor(rand() * fits.length)] : best;
  // calmest songs open and close the ride
  if (pick.length > 2) {
    const calm = [...pick].sort((a, b) => a.bpm - b.bpm || a.loudness - b.loudness), last = calm[0], first = calm[1];
    return [first, ...pick.filter(x => x !== first && x !== last), last].map(x => x.id);
  }
  return pick.map(x => x.id);
}

export function buildRide(songs, difficulty, seed) {
  const D = DIFF[difficulty], r = rng(seed), total = songs.reduce((a, s) => a + s.duration, 0);
  const warm = Math.min(300, Math.max(75, total * .13)), cool = Math.min(240, Math.max(45, total * .1));
  let start = 0, lane = 2, hardRun = 0, sinceHard = 0, climbs = 0, hards = 0, flip = 0, first = true;
  const out = [];
  for (const song of songs) {
    const an = song.analysis, sections = [];
    for (const s of an.sections) {
      const at = start + s.t0, len = s.t1 - s.t0, mid = at + len / 2; let type, res = 1;
      if (first) { type = 'settle'; res = 0; first = false; }
      else if (at < warm) { type = flip++ % 2 ? 'stream' : 'beats'; res = at < warm / 2 ? 0 : 1; }
      else if (mid > total - cool) { type = flip++ % 2 ? 'stream' : 'beats'; res = 0; }
      else {
        const wantsHard = s.energy >= D.hardAt || sinceHard > D.gap * (s.energy < .25 ? 1.5 : 1);
        if (hardRun > 0 && hardRun + len > D.budget) type = 'recover';
        else if (wantsHard && len >= GRACE + 8) type = hards++ % 2 ? 'breaker' : 'climb';
        else if (hardRun > 0) type = 'recover';
        else type = flip++ % 2 ? 'stream' : 'beats';
        if (type === 'recover') res = 0;
        if (type === 'climb') res = ++climbs % D.maxEvery === 0 ? 3 : 2;
      }
      const hard = type === 'climb' || type === 'breaker';
      hardRun = hard ? hardRun + len : 0; sinceHard = hard ? 0 : sinceHard + len;
      sections.push({ type, res, stand: res >= 2, t0: s.t0, t1: s.t1, energy: s.energy });
    }
    // a sprint is short, so give the rest of its phrase back as recovery
    for (let i = 0; i < sections.length; i++) {
      const s = sections[i]; if (s.type !== 'breaker') continue;
      const end = an.beats.find(b => b >= s.t0 + GRACE + D.sprint) ?? s.t1;
      if (s.t1 - end > 9) { sections.splice(i + 1, 0, { type: 'recover', res: 0, stand: false, t0: end, t1: s.t1, energy: s.energy }); s.t1 = end; }
      s.sprint = { t0: s.t0 + GRACE, t1: Math.min(s.t1 - .5, s.t0 + GRACE + D.sprint) };
    }
    const notes = [], stride = an.bpm > 135 ? 2 : 1;
    sections.forEach((s, si) => {
      s.lanes = [];
      if (s.type === 'settle' || s.type === 'breaker') return;
      const late = start + s.t0 > total - cool;
      // 100+ is only for beats, never on Easy, and never held for long
      const range = s.res === 3 ? [0, 0] : s.res === 2 ? [1, 2] : s.type === 'recover' ? [1, 2] : late || start + s.t0 < warm ? [1, 3] : s.type === 'beats' ? [2, D.top] : [1, 3];
      let t = s.t0; const kept = Math.min(range[1], Math.max(range[0], lane));
      // each section picks its own lane, sometimes carrying the last one on, and never jumps more than two
      const from0 = []; for (let l = range[0]; l <= range[1]; l++) if (l !== lane && Math.abs(l - lane) <= 2) from0.push(l);
      lane = kept === lane && r() < .3 || !from0.length ? kept : from0[Math.floor(r() * from0.length)];
      while (t < s.t1 - .01) {
        let e = s.type === 'stream' ? s.t1 : an.beats.find(b => b >= t + (lane === 4 ? 14 : D.seg)) ?? s.t1; if (s.t1 - e < (lane === 4 ? 6 : D.seg * .6)) e = s.t1;
        s.lanes.push({ t0: t, t1: e, lane });
        const from = t + (t === s.t0 ? GRACE : SHIFT), to = Math.min(e - 1.5, an.duration - 1); // clear road just before a change, so you can start early
        if (s.type === 'stream') s.stream = { t0: from, t1: to };
        else an.beats.forEach((b, i) => { if (b >= from && b < to && i % stride === 0) notes.push({ t: b, lane, s: si }); });
        t = e; if (t >= s.t1 - .01) break;
        const opts = []; for (let l = range[0]; l <= range[1]; l++) if (l !== lane && Math.abs(l - lane) <= 1) opts.push(l);
        if (opts.length) lane = opts[Math.floor(r() * opts.length)];
      }
    });
    out.push({ id: song.id, name: song.name, start, duration: song.duration, bpm: an.bpm, beats: an.beats, sections, notes });
    start += song.duration;
  }
  let maxBase = 0;
  for (const s of out) { maxBase += s.notes.length * PTS.note; for (const x of s.sections) { if (x.stream) maxBase += (x.stream.t1 - x.stream.t0) * PTS.stream; if (x.sprint) maxBase += PTS.breaker; } }
  return { songs: out, total, difficulty, seed, maxBase, key: ['v3', difficulty, seed, ...songs.map(s => s.id)].join('|') };
}
export const PTS = { note: 100, stream: 200, breaker: 3000 };
