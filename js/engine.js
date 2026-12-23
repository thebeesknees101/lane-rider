// Scoring. No drawing or sound here: update() takes the song clock and cadence, and returns what happened.
import { PTS } from './workout.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// Cadence lanes. The top lane asks for 100+, and 90 to 100 is the crossover: below 95 counts as lane 4, above as lane 5.
export const BANDS = [[30, 45], [45, 60], [60, 75], [75, 90], [100, 120]];
const FROM = [27, 42, 57, 72, 95], TO = [48, 63, 78, 95, 999]; // what counts as "in the lane"
const CURVE = [[0, -.6], [30, 0], [45, 1], [60, 2], [75, 3], [90, 3.85], [100, 4.15], [120, 5], [140, 5.6]];
export const SPRINT_FROM = 90;

export class Engine {
  constructor(ride, profile) {
    this.ride = ride; this.sprint = profile.sprint;
    this.score = 0; this.base = 0; this.combo = 0; this.bestCombo = 0; this.hit = 0; this.missed = 0;
    this.si = -1; this.t = 0; this.sec = null; this.fill = 0; this.sprints = 0; this.sprintsWon = 0; this.stood = 0;
    this.cadSum = 0; this.cadTime = 0; this.cadMax = 0; this.timeline = []; this.streamHit = 0; this.streamAll = 0;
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
  startSong(i) { this.si = i; this.song = this.ride.songs[i]; this.t = 0; this.ni = 0; this.xi = -1; this.sec = null; }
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
    if (x?.stand) this.stood += dt;
    if (cad > 0) { this.cadSum += cad * dt; this.cadTime += dt; this.cadMax = Math.max(this.cadMax, cad); }
    if (x?.stream) {
      const d = Math.max(0, Math.min(t, x.stream.t1) - Math.max(from, x.stream.t0));
      if (d) { this.streamAll += d; this.onStream = this.inLane(cad, x.lanes[0].lane); if (this.onStream) { this.streamHit += d; this.add(d * PTS.stream); } }
    }
    if (x?.sprint) {
      const d = Math.max(0, Math.min(t, x.sprint.t1) - Math.max(from, x.sprint.t0)), lo = SPRINT_FROM, len = x.sprint.t1 - x.sprint.t0;
      if (d && this.fill < 1) {
        const add = Math.min(1 - this.fill, d * clamp((cad - lo) / Math.max(6, this.sprint - lo), 0, 1.2) / (len * .7));
        this.fill += add; this.add(add * PTS.breaker);
        if (this.fill >= .9999) { this.fill = 1; this.sprintsWon++; this.score += 1000 * this.mult; ev.push({ type: 'broken' }); }
      }
    }
    while (this.ni < S.notes.length && S.notes[this.ni].t <= t) {
      const n = S.notes[this.ni++];
      if (this.inLane(cad, n.lane)) {
        const onBeat = [S.bpm / 2, S.bpm].some(b => Math.abs(cad - b) <= 2), m = this.mult;
        n.hit = true; this.hit++; this.combo++; this.bestCombo = Math.max(this.bestCombo, this.combo); this.add(PTS.note, onBeat ? 25 : 0);
        ev.push({ type: 'hit', note: n, onBeat, up: this.mult > m });
      } else { n.hit = false; this.missed++; this.combo = Math.max(0, this.combo - 12); ev.push({ type: 'miss', note: n }); }
    }
    while (this.timeline.length * 5 <= this.rideTime) this.timeline.push(Math.round(this.score));
    return ev;
  }
  result() {
    return { score: Math.round(this.score), accuracy: this.accuracy, stars: this.stars, bestCombo: this.bestCombo, hit: this.hit, notes: this.hit + this.missed,
      sprints: this.sprints, sprintsWon: this.sprintsWon, stood: Math.round(this.stood), avg: Math.round(this.cadSum / (this.cadTime || 1)), max: Math.round(this.cadMax), time: Math.round(this.rideTime), timeline: this.timeline };
  }
}
