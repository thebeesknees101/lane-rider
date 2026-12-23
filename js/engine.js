// Scoring. No drawing or sound here: update() takes the song clock and cadence, and returns what happened.
import { PTS } from './workout.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// Cadence lanes. The top lane asks for 100+, and 90 to 100 is the crossover: below 95 counts as lane 4, above as lane 5.
export const BANDS = [[30, 45], [45, 60], [60, 75], [75, 90], [100, 120]];
const FROM = [27, 42, 57, 72, 95], TO = [48, 63, 78, 95, 999]; // what counts as "in the lane"
const CURVE = [[0, -.6], [30, 0], [45, 1], [60, 2], [75, 3], [90, 3.85], [100, 4.15], [120, 5], [140, 5.6]];
export const SPRINT_FROM = 90;
const LATE = 1.5; // seconds a beat waits for a late sensor reading before it counts as missed

export class Engine {
  constructor(ride, profile) {
    this.ride = ride; this.sprint = profile.sprint; this.delay = profile.delay ?? 3.5; // seconds from "change now" to the sensor showing it
    this.score = 0; this.base = 0; this.combo = 0; this.bestCombo = 0; this.hit = 0; this.missed = 0;
    this.si = -1; this.t = 0; this.sec = null; this.fill = 0; this.sprints = 0; this.sprintsWon = 0; this.stood = 0;
    this.cadSum = 0; this.cadTime = 0; this.cadMax = 0; this.timeline = []; this.streamHit = 0; this.streamAll = 0; this.view = 0; this.past = []; this.late = []; this.seg = null; this.help = 0;
  }
  pos(cad) { // 0..5 across the road
    const i = Math.max(1, CURVE.findIndex(p => p[0] >= cad)); if (cad >= 140) return 5.6;
    const [a, x] = CURVE[i - 1], [b, y] = CURVE[i]; return x + (cad - a) / (b - a) * (y - x);
  }
  inLane(cad, l) { return cad >= FROM[l] && cad <= TO[l]; }
  get mult() { return Math.min(4, 1 + Math.floor(this.combo / 12)); }
  get rideTime() { return this.song ? this.song.start + this.t : 0; }
  get accuracy() { return this.ride.maxBase ? clamp(this.base / this.ride.maxBase, 0, 1) : 0; }
  get stars() { return [.25, .45, .62, .78, .9].filter(x => this.accuracy >= x).length; }
  startSong(i) { this.missed += this.late.length; this.late = []; this.past = []; this.seg = null; this.si = i; this.song = this.ride.songs[i]; this.t = 0; this.ni = 0; this.xi = -1; this.sec = null; }
  // What the rider should be doing right now. New targets come early by the sensor's delay, so the reading arrives on time.
  aim() {
    const s = this.sec, c = this.coming(this.delay); if (c) return c; if (!s) return null;
    if (s.sprint && this.t >= s.sprint.t0 - this.delay && this.t < s.sprint.t1) return { sprint: true };
    const L = s.lanes.find(l => this.t < l.t1); return L ? { lane: L.lane } : null;
  }
  // What to aim for next, if it changes within `secs`: used to warn riders early.
  coming(secs) {
    const S = this.song, now = this.sec?.lanes?.find(l => this.t < l.t1)?.lane; let list = S.sections.slice(Math.max(0, this.xi), this.xi + 2), off = 0;
    if (this.xi >= S.sections.length - 1 && this.ride.songs[this.si + 1]) { list = [...list, { ...this.ride.songs[this.si + 1].sections[0], next: true }]; off = S.duration; }
    for (const s of list) { const o = s.next ? off : 0; if (s.sprint) { const at = o + s.sprint.t0; if (at > this.t && at - this.t <= secs) return { sprint: true, at }; continue; } for (const l of s.lanes) if (o + l.t0 > this.t) return o + l.t0 - this.t <= secs && l.lane !== now ? { lane: l.lane, at: o + l.t0, up: now == null ? BANDS[l.lane][0] + 7 > this.view : l.lane > now, hold: now == null && this.inLane(this.view, l.lane), soon: true } : null; }
    return null;
  }
  // The sensor runs a second or two behind your legs. As soon as the readings move towards a new lane,
  // the bike goes there straight away; if your cadence doesn't follow through, it drops back.
  steer(t, cad) {
    const p = this.past; p.push([t, cad]); while (p.length && p[0][0] < t - this.delay - 2) p.shift();
    const L = this.sec?.lanes?.find(l => t >= l.t0 && t < l.t1) ?? null;
    if (L !== this.seg) { this.seg = L; this.help = 0; this.used = this.arrived = false; }
    this.view = cad; if (!L) return; if (this.inLane(cad, L.lane)) { this.used = true; if (!this.arrived) { this.arrived = true; this.help = Math.max(this.help, t + 3); } this.view = Math.max(BANDS[L.lane][0] + 1, Math.min(BANDS[L.lane][1] - 1, cad)); return; } // arrived: ignore a brief overshoot
    // told to change and already on the way: stay in this lane until the road itself changes
    const c = this.coming(this.delay); if (this.arrived && c?.lane != null && (c.up ? cad > TO[L.lane] : cad < FROM[L.lane] && cad >= FROM[c.lane])) { this.view = c.up ? BANDS[L.lane][1] - 1 : BANDS[L.lane][0] + 1; return; }
    const mid = BANDS[L.lane][0] + 7, up = mid > cad;
    if (!this.used && cad > 20) { let ref = cad; for (const [, c] of p) ref = up ? Math.min(ref, c) : Math.max(ref, c); if (Math.abs(cad - ref) >= 3.5) { this.used = true; this.help = t + this.delay + 1; } }
    if (t < this.help) this.view = mid;
  }
  score1(n, cad, S, ev) {
    const onBeat = [S.bpm / 2, S.bpm].some(b => Math.abs(cad - b) <= 2), m = this.mult;
    n.hit = true; this.hit++; this.combo++; this.bestCombo = Math.max(this.bestCombo, this.combo); this.add(PTS.note, onBeat ? 25 : 0);
    ev.push({ type: 'hit', note: n, onBeat, up: this.mult > m });
  }
  add(base, bonus = 0) { this.base += base; this.score += base * this.mult + bonus; }

  update(t, cad) {
    const ev = [], S = this.song, dt = clamp(t - this.t, 0, 1); if (t <= this.t && this.xi >= 0) return ev;
    const from = this.t; this.t = t;
    while (this.xi + 1 < S.sections.length && t >= S.sections[this.xi + 1].t0) {
      const was = this.sec; this.xi++; this.sec = S.sections[this.xi]; this.fill = 0;
      if (this.sec.sprint) this.sprints++;
      ev.push({ type: 'section', sec: this.sec, was });
    }
    const x = this.sec;
    this.steer(t, cad); if (x?.stand) this.stood += dt;
    if (cad > 0) { this.cadSum += cad * dt; this.cadTime += dt; this.cadMax = Math.max(this.cadMax, cad); }
    if (x?.stream) {
      const d = Math.max(0, Math.min(t, x.stream.t1) - Math.max(from, x.stream.t0));
      if (d) { this.streamAll += d; this.onStream = this.inLane(this.view, x.lanes[0].lane); if (this.onStream) { this.streamHit += d; this.add(d * PTS.stream); } }
    }
    if (x?.sprint) {
      const d = Math.max(0, Math.min(t, x.sprint.t1) - Math.max(from, x.sprint.t0)), lo = SPRINT_FROM, len = x.sprint.t1 - x.sprint.t0;
      if (d && this.fill < 1) {
        const add = Math.min(1 - this.fill, d * clamp((cad - lo) / Math.max(6, this.sprint - lo), 0, 1.2) / (len * .7));
        this.fill += add; this.add(add * PTS.breaker);
        if (this.fill >= .9999) { this.fill = 1; this.sprintsWon++; this.score += 1000 * this.mult; ev.push({ type: 'broken' }); }
      }
    }
    this.late = this.late.filter(n => {
      if (this.inLane(this.view, n.lane)) { this.score1(n, cad, S, ev); return false; }
      if (t < n.t + LATE && t < S.duration - .05) return true;
      n.hit = false; this.missed++; this.combo = Math.max(0, this.combo - 12); ev.push({ type: 'miss', note: n }); return false;
    });
    while (this.ni < S.notes.length && S.notes[this.ni].t <= t) { const n = S.notes[this.ni++]; if (this.inLane(this.view, n.lane)) this.score1(n, cad, S, ev); else this.late.push(n); }
    while (this.timeline.length * 5 <= this.rideTime) this.timeline.push(Math.round(this.score));
    return ev;
  }
  result() {
    return { score: Math.round(this.score), accuracy: this.accuracy, stars: this.stars, bestCombo: this.bestCombo, hit: this.hit, notes: this.hit + this.missed,
      sprints: this.sprints, sprintsWon: this.sprintsWon, stood: Math.round(this.stood), avg: Math.round(this.cadSum / (this.cadTime || 1)), max: Math.round(this.cadMax), time: Math.round(this.rideTime), timeline: this.timeline };
  }
}
