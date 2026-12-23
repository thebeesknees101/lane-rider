// Draws the neon road. Everything is placed by "seconds from now", so it stays locked to the music.
import { LANES } from './workout.js';
export const COLORS = ['#1fe0cf', '#3f8dff', '#a266ff', '#ff45a6', '#ff9440'];
const AHEAD = 8, K = .95;
const still = matchMedia('(prefers-reduced-motion: reduce)');

export class Renderer {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.parts = []; this.x = 2.5; this.spin = 0; this.flash = 0; this.stand = this.crouch = this.lean = 0; this.jersey = COLORS[0];
    this.stars = Array.from({ length: 60 }, (_, i) => [Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1, Math.abs(Math.sin(i * 78.233) * 12543.123) % 1, .4 + (i % 5) / 5]);
    this.glow = COLORS.concat('#ffffff', '#ffe14d').map(col => { const s = document.createElement('canvas'); s.width = s.height = 64; const g = s.getContext('2d'), r = g.createRadialGradient(32, 32, 2, 32, 32, 32); r.addColorStop(0, col); r.addColorStop(.35, col + '88'); r.addColorStop(1, col + '00'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return s; });
    this.resize(); new ResizeObserver(() => this.resize()).observe(canvas);
  }
  resize() {
    const d = Math.min(2, devicePixelRatio || 1), w = this.c.clientWidth, h = this.c.clientHeight; if (!w) return;
    this.c.width = w * d; this.c.height = h * d; this.g.setTransform(d, 0, 0, d, 0, 0); this.w = w; this.h = h;
    // the bike rides just above the RPM number
    this.hy = h * .33; const rpm = document.querySelector('#cad')?.getBoundingClientRect(); this.by = (rpm?.height ? rpm.top : h * .83) - h * .025; this.half = Math.min(w * .46, h * .36);
    const g = this.g.createLinearGradient(0, 0, 0, this.hy); g.addColorStop(0, '#080616'); g.addColorStop(1, '#2a0f4d'); this.sky = g;
    const z = this.g.createLinearGradient(0, this.hy, 0, this.hy + (this.by - this.hy) * .3); z.addColorStop(0, '#5a1d78'); z.addColorStop(1, '#5a1d7800'); this.haze = z;
    const s = this.g.createLinearGradient(0, this.hy - 90, 0, this.hy); s.addColorStop(0, '#ffc94d'); s.addColorStop(1, '#ff3f8f'); this.sun = s;
  }
  p(dt) { return 1 / (1 + Math.max(-.45, dt) * K); }
  y(p) { return this.hy + (this.by - this.hy) * p; }
  px(l, p) { return this.w / 2 + (l / LANES - .5) * 2 * this.half * p; }
  quad(l0, l1, a, b, fill, alpha = 1) {
    const pa = this.p(Math.max(a, -.45)), pb = this.p(Math.min(b, AHEAD)); if (b < -.45 || a > AHEAD) return; const g = this.g;
    g.globalAlpha = alpha; g.fillStyle = fill; g.beginPath(); g.moveTo(this.px(l0, pa), this.y(pa)); g.lineTo(this.px(l1, pa), this.y(pa)); g.lineTo(this.px(l1, pb), this.y(pb)); g.lineTo(this.px(l0, pb), this.y(pb)); g.fill(); g.globalAlpha = 1;
  }
  burst(lane, big) { if (still.matches) return; for (let i = 0; i < (big ? 40 : 7); i++) this.parts.push({ x: this.px(lane + .5, 1), y: this.by, vx: (Math.random() - .5) * (big ? 700 : 260), vy: -Math.random() * (big ? 700 : 300) - 60, l: 1, c: big ? i % 5 : lane }); if (big) this.flash = 1; }

  // Small neon bike seen from behind. Measurements are in fractions of u, upwards from the road.
  bike(cur) {
    const g = this.g, u = this.half * 2 / LANES * .85, X = this.px(this.x, 1), Y = this.by + u * .06, col = COLORS[cur], own = this.jersey, { stand, crouch, spin } = this;
    if (crouch > .02) for (const [o, c, wd] of [[-.13, '#ffe14d', .03], [0, col, .06], [.13, '#ff45a6', .03]]) this.quad(this.x + o - wd, this.x + o + wd, -.45, .02, c, crouch * .75); // light trails
    g.globalCompositeOperation = 'lighter'; const r = u * .85; g.globalAlpha = .6; g.drawImage(this.glow[cur], X - r, Y - u * .4 - r, r * 2, r * 2); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.save(); g.translate(X, Y); g.scale(u, u); g.rotate(this.lean - Math.sin(spin) * stand * .13); g.lineCap = g.lineJoin = 'round'; // rocks side to side on standing climbs
    const line = (pts, w, c) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.stroke(); };
    // handlebars, then frame, then saddle
    line([[-.27, -.68], [-.27, -.8], [-.2, -.84], [.2, -.84], [.27, -.8], [.27, -.68]], .1, '#fff'); line([[-.27, -.68], [-.27, -.8], [-.2, -.84], [.2, -.84], [.27, -.8], [.27, -.68]], .055, '#140b2e'); line([[0, -.84], [0, -.3]], .06, own);
    line([[-.075, -.3], [0, -.62], [.075, -.3]], .035, own);
    // cranks and pedals turn at the real cadence, half a turn apart; the far one is drawn first
    const pedal = d => { const a = spin + (d > 0 ? Math.PI : 0), y = -.3 - Math.sin(a) * .17; line([[d * .07, -.3], [d * .13, y]], .05, '#fff'); line([[d * .13, y], [d * .27, y]], .085, '#ffe14d'); };
    pedal(-1); pedal(1);
    line([[-.09, -.66], [.09, -.66]], .085, '#fff');
    // rear wheel, nearest to us
    g.fillStyle = '#140b2e'; g.strokeStyle = '#fff'; g.lineWidth = .075; g.beginPath(); g.ellipse(0, -.27, .065, .26, 0, 0, 7); g.fill(); g.stroke(); g.strokeStyle = col; g.lineWidth = .035; g.stroke();
    g.fillStyle = '#ff3355'; g.beginPath(); g.arc(0, -.56, .04, 0, 7); g.fill();
    g.restore();
  }

  draw(E, cad, dt) {
    const g = this.g, { w, h, hy } = this, S = E.song; if (!S || !w) return; const t = E.t;
    // beat pulse
    this.bi ??= 0; if (this.bSong !== S) { this.bSong = S; this.bi = 0; } while (S.beats[this.bi + 1] <= t) this.bi++;
    const b0 = S.beats[this.bi], b1 = S.beats[this.bi + 1] ?? b0 + .5, pulse = still.matches ? 0 : Math.max(0, 1 - (t - b0) / (b1 - b0));
    g.fillStyle = this.sky; g.fillRect(0, 0, w, hy + 1); g.fillStyle = '#0a0719'; g.fillRect(0, hy, w, h - hy);
    g.fillStyle = '#fff'; for (const [sx, sy, a] of this.stars) { g.globalAlpha = a * .6; g.fillRect(sx * w, sy * hy * .8, 1.5, 1.5); } g.globalAlpha = 1;
    const R = Math.min(w * .2, hy * .36) * (1 + pulse * .03);
    g.save(); g.beginPath(); g.rect(0, 0, w, hy); g.clip(); g.fillStyle = this.sun; g.beginPath(); g.arc(w / 2, hy - R * .35, R, 0, 7); g.fill();
    g.fillStyle = '#2a0f4d'; for (let i = 0; i < 5; i++) g.fillRect(w / 2 - R, hy - R * (.12 + i * .2), R * 2, R * (.075 - i * .012)); g.restore();
    // skyline that bounces with the song
    const n = 26, bw = w / n; for (let i = 0; i < n; i++) { const off = Math.abs(i - n / 2 + .5) / (n / 2); if (off < .32) continue; const hh = (12 + ((i * 53) % 34)) * (.6 + off) * (1 + pulse * .35 * (E.sec?.energy ?? .5)); g.fillStyle = '#150a30'; g.fillRect(i * bw, hy - hh, bw - 2, hh); g.fillStyle = COLORS[i % 5]; g.globalAlpha = .8; g.fillRect(i * bw, hy - hh, bw - 2, 1.5); g.globalAlpha = 1; }
    // road
    const pn = this.p(-.45); g.fillStyle = '#130b2c'; g.beginPath(); g.moveTo(w / 2, hy); g.lineTo(this.px(0, pn), this.y(pn)); g.lineTo(this.px(LANES, pn), this.y(pn)); g.fill();
    const cur = Math.floor(Math.min(4.99, Math.max(0, this.x)));
    this.quad(cur, cur + 1, -.45, AHEAD, COLORS[cur], .13);
    // sections and lane targets
    for (const s of S.sections) {
      const a = s.t0 - t, b = s.t1 - t; if (b < -.45 || a > AHEAD) continue;
      if (s.stand) this.quad(0, LANES, a, b, '#ff9440', .07);
      for (const L of s.lanes) this.quad(L.lane, L.lane + 1, L.t0 - t, L.t1 - t, COLORS[L.lane], s.type === 'stream' ? .16 : .2);
      if (s.stream) { const c = COLORS[s.lanes[0].lane], l = s.lanes[0].lane, on = E.onStream && a < 0; this.quad(l + .18, l + .82, Math.max(-.02, s.stream.t0 - t), s.stream.t1 - t, c, on ? .95 : .6); this.quad(l + .4, l + .6, Math.max(-.02, s.stream.t0 - t), s.stream.t1 - t, '#fff', on ? .75 : .25); }
      if (s.sprint) { const n = 9, len = s.sprint.t1 - s.sprint.t0; for (let i = 0; i < n; i++) { const q = s.sprint.t0 + i / n * len - t; if (q > -.02) this.quad(0, LANES, q, q + len / n * .5, i % 2 ? '#ff45a6' : '#ffe14d', .5); } }
      if (a > 0 && s.t0 > 0) this.quad(0, LANES, a, a + .05, '#fff', .8);
    }
    // beat lines
    for (let i = this.bi; i < S.beats.length; i++) { const d = S.beats[i] - t; if (d > AHEAD) break; this.quad(0, LANES, d, d + .025, '#8a7bd6', .35); }
    g.lineWidth = 1.5; for (let l = 0; l <= LANES; l++) { const p0 = this.p(-.45), p1 = 0; g.strokeStyle = l % LANES ? '#4a3b86' : '#ff45a6'; g.beginPath(); g.moveTo(this.px(l, p0), this.y(p0)); g.lineTo(this.px(l, p1), this.y(p1)); g.stroke(); }
    // beats to collect, far to near
    g.globalCompositeOperation = 'lighter'; let j = E.ni; while (j < S.notes.length && S.notes[j].t - t < AHEAD) j++;
    for (j--; j >= E.ni; j--) { const nt = S.notes[j], p = this.p(nt.t - t), r = this.half / LANES * p * .95; g.drawImage(this.glow[nt.lane], this.px(nt.lane + .5, p) - r, this.y(p) - r * 1.1, r * 2, r * 2); }
    g.globalCompositeOperation = 'source-over';
    for (let k = E.ni; k < S.notes.length; k++) { const nt = S.notes[k]; if (nt.t - t > AHEAD) break; const p = this.p(nt.t - t), r = this.half / LANES * p * .3; g.fillStyle = '#fff'; g.beginPath(); g.ellipse(this.px(nt.lane + .5, p), this.y(p) - r * .4, r, r * .8, 0, 0, 7); g.fill(); }
    g.fillStyle = this.haze; g.fillRect(0, hy, w, (this.by - hy) * .3);
    const was = this.x; this.x += (Math.max(.45, Math.min(LANES - .5, E.pos(E.view))) - this.x) * Math.min(1, dt * 16); this.spin += cad / 60 * 2 * Math.PI * dt;
    const ease = (k, to, rate) => { this[k] += (to - this[k]) * Math.min(1, dt * rate); return this[k]; }, sp = E.sec?.sprint;
    ease('stand', E.sec?.stand ? 1 : 0, 5); ease('crouch', sp && t >= sp.t0 && t < sp.t1 ? 1 : 0, 6);
    if (dt > 0) ease('lean', Math.max(-.3, Math.min(.3, (this.x - was) / dt * .12)), 8);
    this.bike(cur);
    g.globalCompositeOperation = 'lighter'; this.parts = this.parts.filter(q => (q.l -= dt * 1.8) > 0);
    for (const q of this.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 900 * dt; g.globalAlpha = q.l; g.drawImage(this.glow[q.c], q.x - 9, q.y - 9, 18, 18); }
    if (this.flash > 0) { this.flash -= dt * 2.5; g.globalAlpha = Math.max(0, this.flash) * .3; g.fillStyle = '#ff45a6'; g.fillRect(0, 0, w, h); }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
}
