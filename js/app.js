import * as store from './store.js';
import { analyze, toMono } from './analysis.js';
import { TRACKS, render as renderDemo, wav, SR } from './demo.js';
import { buildRide, pickRandom, RES, DIFF } from './workout.js';
import { Engine, BANDS } from './engine.js';
import { Renderer, COLORS } from './render.js';
import { Sensor } from './sensor.js';
import { measureDelay } from './delay.js';

const $ = s => document.querySelector(s), Q = new URLSearchParams(location.search);
const AUTO = Q.has('auto'), SPEED = Math.min(8, +Q.get('speed') || 1); // test helpers: ?auto=1&speed=4
const el = (tag, props = {}, ...kids) => { const { style, ...rest } = props, n = Object.assign(document.createElement(tag), rest); if (style) n.style.cssText = style; n.append(...kids.filter(k => k != null)); return n; };
const mmss = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const stars = n => { const s = el('span', { className: 'stars', ariaLabel: `${n} of 5 stars` }, '★'.repeat(n)); s.setAttribute('role', 'img'); s.append(el('i', {}, '★'.repeat(5 - n))); return s; };
const txt = (s, v) => { const n = typeof s === 'string' ? $(s) : s; if (n.textContent !== String(v)) n.textContent = v; };

const sensor = new Sensor();
let songs = [], rides = [], state, picking = false, busy = false, wantRide = null;
const DEFAULT = { delay: 3.5, who: 0, minutes: 20, difficulty: 'medium', set: [], profiles: [{ id: 1, name: 'Rider 1', sprint: 110 }, { id: 2, name: 'Rider 2', sprint: 110 }] };
const save = () => store.put('kv', 'state', state).catch(() => {});
const me = () => state.profiles[state.who];
const byId = id => songs.find(s => s.id === id);

/* ---------- menus ---------- */
function tab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + name));
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === name));
  if (name !== 'songs') picking = false; draw(); scrollTo(0, 0);
}
const DICE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3 3.5a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zm8 0a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zm-4 3.8a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zm-4 3.8a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zm8 0a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z"/></svg>';
function draw() {
  state.set = state.set.filter(byId);
  $('#profiles').replaceChildren(...state.profiles.map((p, i) => {
    const e = el('button', { className: 'edit', ariaLabel: `Edit ${p.name}`, onclick: () => editProfile(p) }); e.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 17.2V20h2.8L17.6 9.2l-2.8-2.8zM19.7 7.1a1 1 0 0 0 0-1.4l-1.4-1.4a1 1 0 0 0-1.4 0l-1.1 1.1 2.8 2.8z"/></svg>';
    return el('div', { className: 'profile' + (i === state.who ? ' on' : ''), style: `--c:${i ? COLORS[3] : COLORS[0]}` },
      el('button', { onclick: () => { state.who = i; save(); draw(); }, ariaPressed: i === state.who }, el('b', {}, p.name), el('span', {}, `Sprints at ${p.sprint} rpm`)), e);
  }));
  $('#lengths').replaceChildren(...[20, 30, 45].map(m => el('button', { ariaPressed: m === state.minutes, onclick: () => { state.minutes = m; save(); draw(); } }, `${m} min`)));
  $('#diffs').replaceChildren(...Object.entries(DIFF).map(([k, d]) => el('button', { ariaPressed: k === state.difficulty, onclick: () => { state.difficulty = k; save(); draw(); } }, d.label)));
  const set = state.set.map(byId), total = set.reduce((a, s) => a + s.duration, 0), goal = state.minutes * 60;
  $('#random').innerHTML = DICE; $('#random').append('Random'); $('#random').disabled = $('#choose').disabled = !songs.length;
  txt('#setTotal', set.length ? `${mmss(total)} of ${state.minutes}:00` : '');
  $('#setlist').replaceChildren(...set.map((s, i) => el('li', {}, el('div', { className: 'grow' }, el('b', {}, s.name), el('span', { className: 'meta' }, `${mmss(s.duration)}, ${Math.round(s.bpm)} BPM`)), el('button', { className: 'x', ariaLabel: `Remove ${s.name}`, onclick: () => { state.set.splice(i, 1); save(); draw(); } }, '✕'))));
  const lib = songs.reduce((a, s) => a + s.duration, 0);
  txt('#setNote', !songs.length ? 'Add audio files or practice tracks in the Songs tab first.' : !set.length ? 'Random fills the ride length for you.' :
    total < goal - 60 ? (lib < goal - 60 ? `Your library only has ${mmss(lib)} of music. Add more songs for a full ${state.minutes} minutes.` : `This ride will be ${mmss(goal - total)} short of ${state.minutes} minutes.`) :
    total > goal + 60 ? `This ride will run ${mmss(total - goal)} over ${state.minutes} minutes.` : '');
  $('#start').disabled = !set.length; txt('#start', songs.length ? 'Start ride' : 'Add songs to start');
  // songs tab
  txt('#songCount', songs.length ? `${songs.length} song${songs.length > 1 ? 's' : ''}, ${mmss(lib)}` : 'No songs yet');
  txt('#pickTotal', picking ? `${mmss(total)} picked of ${state.minutes}:00` : ''); $('#pickDock').classList.toggle('hide', !picking); $('#donePicking').disabled = !set.length;
  const demos = songs.filter(s => s.demo).length; txt('#demo', demos ? 'Remove practice tracks' : 'Add practice tracks'); $('#demo').disabled = $('#files').disabled = busy;
  $('#songs').replaceChildren(...songs.map(s => {
    const n = state.set.indexOf(s.id), info = el('span', { className: 'meta' }, `${mmss(s.duration)}, ${Math.round(s.bpm)} BPM${s.demo ? ', practice track' : ''}`);
    if (picking) return el('li', {}, el('button', { className: 'grow', ariaPressed: n >= 0, onclick: () => { n >= 0 ? state.set.splice(n, 1) : state.set.push(s.id); save(); draw(); } }, el('b', {}, s.name), info), el('span', { className: 'tick' + (n >= 0 ? ' on' : '') }, n >= 0 ? n + 1 : ''));
    return el('li', {}, el('div', { className: 'grow' }, el('b', {}, s.name), info), el('button', { className: 'x', ariaLabel: `Delete ${s.name}`, onclick: () => ask(`Remove ${s.name}?`, 'It will be removed from the game. Your original file isn’t touched.', 'Remove song', async () => { await drop(s); draw(); }) }, '✕'));
  }));
  drawScores(); drawSensor();
}
async function drop(s) { await store.del('songs', s.id); await store.del('audio', s.id); songs = songs.filter(x => x !== s); }
function drawSensor() {
  const b = $('#sensorBtn'); b.className = 'chip' + (sensor.connected ? ' on' : /connecting|lost/.test(sensor.state) ? ' wait' : '');
  txt(b, sensor.connected ? sensor.name : sensor.state === 'connecting' ? 'Connecting…' : sensor.state === 'lost' ? 'Reconnecting…' : 'Connect sensor');
}
function dialog(...kids) { const d = $('#dlg'); d.replaceChildren(...kids.filter(k => k != null)); if (!d.open) d.showModal(); return d; }
const ask = (title, body, yes, fn) => dialog(el('h2', {}, title), el('p', { className: 'note' }, body), el('div', { className: 'stack' }, el('button', { className: 'btn accent', onclick: () => { $('#dlg').close(); fn(); } }, yes), el('button', { className: 'btn', onclick: () => $('#dlg').close() }, 'Cancel')));
function editProfile(p) {
  const name = el('input', { type: 'text', value: p.name, maxLength: 18 });
  const slider = (label, key, min, max) => { const out = el('b', { className: 'num' }, `${p[key]} rpm`), i = el('input', { type: 'range', min, max, value: p[key], oninput: () => txt(out, `${i.value} rpm`) }); return [el('label', {}, `${label} `, out, i), i]; };
  const [b, sprint] = slider('Sprint cadence', 'sprint', 95, 125);
  dialog(el('h2', {}, 'Edit rider'), el('label', {}, 'Name', name), b,
    el('div', { className: 'stack' }, el('button', { className: 'btn accent', onclick: () => { p.name = name.value.trim() || p.name; p.sprint = +sprint.value; save(); $('#dlg').close(); draw(); } }, 'Save rider'), el('button', { className: 'btn', onclick: () => $('#dlg').close() }, 'Cancel')));
}
function sensorDialog(err = '') {
  const live = el('b', { className: 'num', style: 'font-size:64px;line-height:1.1;display:block' }, '0'), go = all => async () => { try { await sensor.connect(all); sensorDialog(); } catch (e) { sensorDialog(e.name === 'NotFoundError' ? 'No sensor chosen. Spin the pedals to wake it, then try again.' : e.message); } };
  const rate = el('p', { className: 'note num' }), btns = el('div', { className: 'stack' });
  if (sensor.connected) btns.append(el('button', { className: 'btn', onclick: () => { sensor.useSim(); sensorDialog(); } }, 'Disconnect'));
  else if (sensor.supported) btns.append(el('button', { className: 'btn accent', onclick: go(false) }, 'Find my sensor'), el('button', { className: 'btn', onclick: go(true) }, 'Show all Bluetooth devices'));
  if (sensor.connected) btns.prepend(el('button', { className: 'btn accent', onclick: delayTest }, 'Test the delay'));
  btns.append(el('button', { className: 'btn', onclick: () => $('#dlg').close() }, 'Done'));
  dialog(el('h2', {}, 'Cadence sensor'), sensor.connected ? el('div', {}, live, el('p', { className: 'note' }, sensor.msg || `rpm from ${sensor.name}. Pedal to check it.`), rate, el('p', { className: 'note' }, `The game allows for a ${state.delay.toFixed(1)} second delay.`)) :
    el('p', { className: 'note' }, sensor.supported ? 'Spin the pedals to wake the sensor. Close any other app that is using it. Until it’s connected, rides use a practice slider.' : 'This browser can’t use Bluetooth sensors. Open this page in Bluefy to connect. You can still ride with the practice slider.'),
    err ? el('p', { className: 'note bad' }, err) : null, btns);
  const loop = () => { if (!live.isConnected || !$('#dlg').open) return; txt(live, Math.round(sensor.cadence())); txt(rate, sensor.dec.rpm > 0 ? `New reading about every ${sensor.dec.every.toFixed(1)} seconds` : ''); setTimeout(loop, 200); }; loop();
}

async function delayTest() {
  const big = el('b', { style: 'font-size:52px;line-height:1.05;display:block;margin-top:14px' }), num = el('p', { className: 'note num' }), say = (t, n) => { txt(big, t); txt(num, n); };
  const d = dialog(el('h2', {}, 'Test the delay'), el('p', { className: 'note' }, 'Pedal steadily at an easy pace. When it says GO, speed up a lot and hold it.'), big, num, el('div', { className: 'stack' }, el('button', { className: 'btn', onclick: () => sensorDialog() }, 'Cancel')));
  const W = ms => new Promise(r => setTimeout(r, ms)), live = () => d.open && big.isConnected && sensor.connected;
  try { ac ??= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch { }
  let last = []; say('Steady…', '');
  while (live()) { last.push(sensor.dec.rpm); last = last.slice(-40); const lo = Math.min(...last), hi = Math.max(...last); say('Steady…', `${Math.round(sensor.cadence())} rpm${sensor.cadence() > 90 ? '. Slow down a little first' : ''}`); if (last.length === 40 && lo > 35 && hi < 90 && hi - lo < 8) break; await W(100); }
  await W(800 + Math.random() * 1800); if (!live()) return;
  const base = last.reduce((a, b) => a + b) / last.length, t0 = performance.now(), log = []; beep([784, 1047], 'square', .16);
  while (live()) { const s = (performance.now() - t0) / 1000; if (s > 9) break; log.push([s, sensor.cadence()]); say('GO! Faster', `${Math.round(sensor.cadence())} rpm. Hold it for ${Math.ceil(9 - s)}`); await W(50); }
  if (!live()) return; const got = measureDelay(base, log), again = el('button', { className: 'btn', onclick: delayTest }, 'Test again'), done = el('button', { className: 'btn accent', onclick: () => sensorDialog() }, 'Done');
  if (got) { state.delay = got; save(); }
  dialog(el('h2', {}, got ? `${got.toFixed(1)} second delay` : 'That didn’t work'), el('p', { className: 'note' }, got ? 'Saved. The game will now tell you to change pace that much earlier.' : 'Your cadence needs to go up by about 20 rpm or more and stay there. The old setting is unchanged.'), el('p', { className: 'note num' }, `New reading about every ${sensor.dec.every.toFixed(1)} seconds`), el('div', { className: 'stack' }, got ? done : again, got ? again : done));
}

/* ---------- songs ---------- */
const note = (t, bad) => { txt('#importNote', t); $('#importNote').classList.toggle('bad', !!bad); };
const keep = async (id, name, an, buf, type, demo) => { const s = { id, name, duration: an.duration, bpm: an.bpm, loudness: an.loudness, analysis: an, type, demo }; await store.put('audio', id, buf); await store.put('songs', id, s); songs.push(s); songs.sort((a, b) => a.name.localeCompare(b.name)); };
async function decode(buf) {
  let ctx; try { ctx = new OfflineAudioContext(1, 1, 22050); } catch { ctx = new OfflineAudioContext(1, 1, 44100); }
  return new Promise((ok, no) => { const p = ctx.decodeAudioData(buf, ok, no); p?.catch?.(no); });
}
async function importFiles(files) {
  busy = true; draw(); const bad = []; let added = 0, dup = 0;
  for (const [i, f] of [...files].entries()) {
    const name = f.name.replace(/\.[^.]+$/, '').replace(/^\d{1,2}[\s._-]+/, '').replace(/_/g, ' '), id = `${f.name}:${f.size}`; if (byId(id)) { dup++; continue; }
    const label = `Finding the beat in ${name} (${i + 1} of ${files.length})`; note(label);
    try {
      let a; const buf = await f.arrayBuffer(); try { a = await decode(buf.slice(0)); } catch { throw new Error('This file can’t be played. It may be copy-protected.'); }
      const m = toMono(Array.from({ length: a.numberOfChannels }, (_, c) => a.getChannelData(c)), a.sampleRate); const an = await analyze(m.mono, m.sr, p => note(`${label}, ${Math.round(p * 100)}%`));
      await keep(id, name, an, buf, f.type || 'audio/mpeg'); added++;
    } catch (e) { bad.push(`${name}: ${e?.name === 'QuotaExceededError' ? 'There’s no storage space left on this device.' : e?.message || 'Couldn’t save it.'}`); }
  }
  busy = false; note([added && `Added ${added} song${added > 1 ? 's' : ''}.`, dup && `${dup} already in your library.`, ...bad].filter(Boolean).join(' '), bad.length); draw();
}
async function demos() {
  if (songs.some(s => s.demo)) return ask('Remove the practice tracks?', 'You can add them again at any time.', 'Remove tracks', async () => { for (const s of songs.filter(s => s.demo)) await drop(s); note(''); draw(); });
  busy = true; draw();
  try { for (const [i, t] of TRACKS.entries()) { note(`Making ${t.name} (${i + 1} of ${TRACKS.length})`); const x = await renderDemo(t); await keep('demo:' + t.name, t.name, await analyze(x, SR), wav(x), 'audio/wav', true); } note(`Added ${TRACKS.length} practice tracks.`); }
  catch (e) { note(e.message || 'Couldn’t save the practice tracks.', true); }
  busy = false; draw();
}

/* ---------- scores ---------- */
const boardFor = key => { const best = new Map(); for (const r of rides) if (r.key === key && !r.practice && r.done) { const b = best.get(r.who); if (!b || r.score > b.score) best.set(r.who, r); } return [...best.values()].sort((a, b) => b.score - a.score); };
const nameOf = r => state.profiles.find(p => p.id === r.who)?.name ?? r.name;
function drawScores() {
  const box = $('#scores'); if (!rides.length) return box.replaceChildren(el('p', { className: 'note' }, 'Finished rides show up here. Ride the same one as your partner to go head to head.'));
  const keys = [...new Set([...rides].sort((a, b) => b.at - a.at).map(r => r.key))].slice(0, 40);
  box.replaceChildren(...keys.map(k => {
    const list = rides.filter(r => r.key === k).sort((a, b) => b.at - a.at), r = list[0], b = boardFor(k), have = r.songs.every(byId);
    const row = (x, extra) => el('li', {}, el('div', { className: 'grow' }, el('b', {}, nameOf(x)), el('span', { className: 'meta' }, extra)), stars(x.stars), el('b', { className: 'num' }, x.score.toLocaleString()));
    return el('div', { className: 'board' }, el('h2', {}, `${Math.round(r.total / 60)} min, ${DIFF[r.difficulty].label}`), el('p', { className: 'note' }, r.names.join(', ')),
      el('ol', {}, ...(b.length ? b.map((x, i) => row(x, i ? `${(b[0].score - x.score).toLocaleString()} behind` : 'Best score')) : [row(r, r.done ? 'Practice, not ranked' : `Stopped at ${mmss(r.time)}`)])),
      el('button', { className: 'btn', disabled: !have, onclick: () => { state.set = [...r.songs]; state.difficulty = r.difficulty; wantRide = { seed: r.seed, sig: r.songs.join('|') + r.difficulty }; save(); tab('ride'); } }, have ? 'Ride this again' : 'Songs no longer in library'));
  }));
}

/* ---------- the ride ---------- */
const audio = new Audio(); audio.preload = 'auto'; audio.playsInline = true;
let ac, G = null, R = null, lock = null;
function beep(freqs, type = 'triangle', vol = .16, step = .09) { // short sounds over the music
  if (!ac || ac.state !== 'running') return;
  freqs.forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * step; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(.001, t + .22); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .25); });
}
async function wake() { try { lock = await navigator.wakeLock?.request('screen'); } catch { } }
async function loadSong(i) { const s = G.ride.songs[i], buf = await store.get('audio', s.id); if (!buf) throw new Error(`${s.name} is missing from this device. Add it again in Songs.`); return URL.createObjectURL(new Blob([buf], { type: byId(s.id)?.type || 'audio/mpeg' })); }

async function start() {
  const sig = state.set.join('|') + state.difficulty, seed = wantRide?.sig === sig ? wantRide.seed : Math.floor(Math.random() * 1e9);
  const ride = buildRide(state.set.map(byId), state.difficulty, seed);
  // unlock sound inside the tap, which iPhone and iPad require
  try { ac ??= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch { }
  const g = G = { ride, E: new Engine(ride, { ...me(), delay: sensor.mode === 'sim' ? 1.5 : state.delay }), profile: me(), mode: 'load', url: null, next: null, last: performance.now(), zero: 0, practice: sensor.mode === 'sim', cueUntil: 0, moved: false };
  g.rival = boardFor(ride.key)[0]; if (sensor.mode === 'sim') sensor.sim = +$('#sim').value;
  audio.src = URL.createObjectURL(new Blob([wav(new Float32Array(800))], { type: 'audio/wav' })); audio.play().catch(() => { });
  $('#menu').classList.add('hide'); $('#results').classList.add('hide'); $('#game').classList.remove('hide'); $('#over').classList.add('hide'); $('#simBox').classList.toggle('hide', !g.practice);
  $('#cue').classList.remove('on'); R ??= new Renderer($('#road')); R.resize(); R.jersey = state.who ? COLORS[3] : COLORS[0]; wake(); requestAnimationFrame(frame);
  await playSong(0);
}
async function playSong(i) {
  const g = G; g.mode = 'load';
  try {
    const url = g.next?.i === i ? await g.next.url : await loadSong(i); if (G !== g) return URL.revokeObjectURL(url);
    if (g.url) URL.revokeObjectURL(g.url); g.url = url; g.next = null; g.E.startSong(i); audio.src = url; audio.playbackRate = SPEED; g.clock = 0; g.warned = -1; g.told = null;
    if (g.hold) { g.hold = false; g.mode = 'play'; return pause('Paused', 'Take your time.'); }
    g.mode = 'play'; await resume();
  } catch (e) { if (G === g) { pause('Can’t play this song', e.message); } }
}
async function resume() {
  const g = G; if (!g) return; $('#over').classList.add('hide'); ac?.resume?.();
  try { await audio.play(); if (G !== g) return audio.pause(); g.mode = 'play'; g.zero = 0; g.moved = false; audio.playbackRate = SPEED; if (!lock || lock.released) wake(); }
  catch (e) { if (G === g && e.name !== 'AbortError') pause('Ready?', 'Tap Resume to start the music.'); }
}
function pause(title = 'Paused', body = '', auto = false) {
  const g = G; if (!g) return; if (g.mode === 'load' && title === 'Paused') { g.hold = true; return; } if (g.mode === 'pause') return;
  g.mode = 'pause'; g.auto = auto; g.pausedAt = performance.now(); audio.pause(); overlay(title, body, [['Resume', 'go', resume], ['End ride', '', () => finish(false)]]);
}
function overlay(title, body, btns) { const c = $('#over .card'); txt(c.querySelector('h2'), title); txt(c.querySelector('p'), body); c.querySelector('.stack').replaceChildren(...btns.map(([l, k, f]) => el('button', { className: 'btn ' + k, onclick: f }, l))); $('#over').classList.remove('hide'); }
function cue(title, sub, color = '#fff', ms = 3000) { const c = $('#cue'); txt(c.children[0], title); txt(c.children[1], sub); c.style.setProperty('--c', color); c.classList.add('on'); G.cueUntil = performance.now() + ms / SPEED; }
const rpmOf = l => l === 4 ? '100+' : BANDS[l].join('–');
const NAMES = { settle: ['Find your rhythm', 'Pedal at a pace you could hold all day'], beats: ['Beats', 'Match the glowing lane'], stream: ['Stream', 'Hold one steady pace'], breaker: ['Breaker', 'Get ready to sprint'], climb: ['Climb', 'Slow and strong'], recover: ['Recover', 'Ease off and breathe'] };

function announce(s, was) {
  const c = COLORS[s.lanes[0]?.lane ?? 2], down = was && s.res < was.res, up = was && s.res > was.res;
  if (s.stand) { beep([392, 523, 659, 784], 'square', .11); cue(s.res === 3 ? 'Max climb' : 'Heavy climb', `${RES[s.res]} resistance. Stand up and pedal`, COLORS[4], 4000); return; }
  if (was?.stand) { beep([659, 440]); cue('Sit back down', `Ease off to ${RES[s.res].toLowerCase()} resistance`, COLORS[0], 3500); return; }
  if (s.type === 'breaker') beep([523, 523, 784], 'square', .1);
  cue(NAMES[s.type][0], down ? `Ease off to ${RES[s.res].toLowerCase()} resistance` : up ? `Set ${RES[s.res].toLowerCase()} resistance` : NAMES[s.type][1], c, 3000);
}
function autopilot(E, dt) { // a pretend rider, for testing only
  const s = E.sec, t = E.t; let want = 70; if (s?.sprint && t < s.sprint.t1) want = E.sprint + 3; else if (s?.lanes.length) { const l = (s.lanes.find(l => t + .8 < l.t1) ?? s.lanes.at(-1)).lane; want = BANDS[l][0] + 7; }
  sensor.sim += Math.max(-12 * dt, Math.min(12 * dt, want - sensor.sim)); $('#sim').value = sensor.sim;
}
function frame(now) {
  const g = G; if (!g) return; requestAnimationFrame(frame);
  const dt = Math.min(.1, (now - g.last) / 1000), E = g.E; g.last = now; const cad = sensor.cadence(now); if (!E.song) return;
  if (g.mode === 'play') {
    // audio.currentTime moves in steps, so glide between them
    const at = audio.currentTime; g.clock += dt * SPEED; if (Math.abs(g.clock - at) > .12 * SPEED) g.clock = at; else g.clock += (at - g.clock) * .08; if (audio.paused || audio.readyState < 3) g.clock = Math.min(g.clock, at);
    const t = Math.max(E.t, g.clock);
    if (AUTO && g.practice) autopilot(E, dt * SPEED);
    for (const e of E.update(t, cad)) {
      if (e.type === 'hit') { R.burst(e.note.lane); if (e.up) beep([880, 1175], 'triangle', .12, .06); }
      if (e.type === 'broken') { R.burst(2, true); beep([523, 659, 784, 1047], 'square', .12, .07); cue('Smashed it!', '+1,000 bonus', '#ffe14d', 2000); }
      if (e.type === 'section') announce(e.sec, e.was);
    }
    // resistance warning before a change
    const own = E.song.sections[E.xi + 1], n = own ?? g.ride.songs[E.si + 1]?.sections[0], until = (own ? own.t0 : E.song.duration) - t; if (n && until < Math.max(6, E.delay + 3) && g.warned !== E.xi && E.xi >= 0) { g.warned = E.xi; if (n.res > E.sec.res) { beep([440, 440]); cue('Add resistance', `${RES[n.res]} in a few seconds${n.stand ? '. Get ready to stand' : ''}`, '#ffe14d', 3500); } }
    // the banner means "change now": it comes early by the sensor's delay
    const c = E.aim(), key = c?.soon ? Math.round(c.at) : c?.sprint ? 'sprint' + E.xi : null;
    if (key != null && key !== g.told) { g.told = key; if (c.sprint) { beep([523, 784], 'square', .1); cue('Sprint now', `${E.sprint}+ rpm`, '#ffe14d', 2200); } else { beep(c.up ? [440, 587] : [587, 440], 'triangle', .14); cue(c.hold ? 'Hold steady' : c.up ? 'Speed up' : 'Slow down', `${rpmOf(c.lane)} rpm`, COLORS[c.lane], 2600); } }
    const left = E.song.duration - t; if (left < 20 && !g.next && E.si + 1 < g.ride.songs.length) { g.next = { i: E.si + 1, url: loadSong(E.si + 1) }; g.next.url.catch(() => { }); }
    if (audio.ended || left < .03) { E.update(E.song.duration, cad); if (E.si + 1 < g.ride.songs.length) playSong(E.si + 1); else return finish(true); }
    // stop when the pedals stop
    if (cad > 20) g.moved = true; g.zero = cad < 5 && g.moved ? g.zero + dt : 0;
    if (sensor.mode === 'ble' && sensor.state === 'lost') pause('Sensor lost', 'Trying to reconnect. Keep pedalling to wake it.', true);
    else if (g.zero > 4) pause('Paused', 'Start pedalling to carry on.', true);
  } else if (g.mode === 'pause' && g.auto && cad > 20 && now - g.pausedAt > 800 && !(sensor.mode === 'ble' && !sensor.connected)) { g.auto = false; resume(); }
  if (now > g.cueUntil) $('#cue').classList.remove('on');
  R.draw(E, cad, dt); hud(g, cad);
}
function hud(g, cad) {
  const { E, ride } = g, s = E.sec, t = E.t; if (!s) return;
  $('#prog').style.transform = `scaleX(${E.rideTime / ride.total})`; txt('#left', mmss(ride.total - E.rideTime)); txt('#track', E.song.name); txt('#score', Math.round(E.score).toLocaleString()); txt('#mult', `${E.mult}×`); txt('#combo', E.combo ? `${E.combo} in a row` : '');
  const rv = g.rival && g.rival.timeline[Math.floor(E.rideTime / 5)]; if (rv != null) { const d = Math.round(E.score) - rv; txt('#ghost', `${d >= 0 ? '+' : '−'}${Math.abs(d).toLocaleString()} vs ${nameOf(g.rival)}`); } else txt('#ghost', '');
  txt('#cad', Math.round(cad));
  let label = 'Target', range = ''; const L = s.lanes.find(l => t < l.t1) ?? s.lanes.at(-1);
  if (s.sprint && t < s.sprint.t1) { label = t < s.sprint.t0 ? `Sprint in ${Math.max(1, Math.ceil(s.sprint.t0 - E.delay - t))}` : 'Sprint'; range = `${E.sprint}+`; } else if (L) range = rpmOf(L.lane); else range = s.type === 'settle' ? 'Your pace' : 'Easy spin';
  const a = E.aim(); let tone = L ? COLORS[L.lane] : '#fff'; if (a?.sprint) { label = 'Sprint now'; range = `${E.sprint}+`; } else if (a?.soon) { label = a.hold ? 'Hold at' : a.up ? 'Speed up to' : 'Slow down to'; range = rpmOf(a.lane); tone = COLORS[a.lane]; }
  txt('#tLabel', label); txt('#tRange', range); $('#tRange').style.color = tone;
  txt('#resName', RES[s.res]); $('#pips').style.setProperty('--c', COLORS[[0, 1, 3, 4][s.res]]); [...$('#pips').children].forEach((p, i) => p.classList.toggle('on', i <= s.res));
  $('#stand').classList.toggle('on', s.stand && performance.now() > g.cueUntil); if (s.stand) txt('#stand span', `${Math.ceil(s.t1 - t)}s`);
  const m = s.sprint && t >= s.sprint.t0 && t < s.sprint.t1; $('#meter').classList.toggle('on', !!m && performance.now() > g.cueUntil); if (m) { $('#meter i').style.transform = `scaleX(${E.fill})`; txt('#meter b', E.fill >= 1 ? 'Broken!' : `Sprint! ${Math.round(E.fill * 100)}%`); }
}
async function finish(done) {
  const g = G; if (!g) return; G = null; audio.pause(); audio.removeAttribute('src'); audio.load(); if (g.url) URL.revokeObjectURL(g.url); g.next?.url.then(u => URL.revokeObjectURL(u), () => { }); lock?.release?.().catch(() => { }); lock = null;
  const r = g.E.song ? g.E.result() : null, ride = g.ride; $('#game').classList.add('hide');
  if (!r || (!done && r.time < 60)) { $('#menu').classList.remove('hide'); return draw(); }
  const rec = { ...r, id: Date.now(), at: Date.now(), who: g.profile.id, name: g.profile.name, key: ride.key, seed: ride.seed, songs: ride.songs.map(s => s.id), names: ride.songs.map(s => s.name), total: ride.total, difficulty: ride.difficulty, done, practice: g.practice || AUTO || SPEED !== 1 };
  const before = boardFor(ride.key)[0]; rides.push(rec); store.put('rides', rec.id, rec).catch(() => { });
  const line = rec.practice ? 'Practice ride. Connect the sensor to rank your scores.' : !done ? 'Ride stopped early, so it isn’t ranked.' : !before ? 'First score on this ride. Hand it over and see if they can beat it.' : rec.score > before.score ? `New best, ${(rec.score - before.score).toLocaleString()} ahead of ${nameOf(before)}.` : `${(before.score - rec.score).toLocaleString()} behind ${nameOf(before)}.`;
  const stat = (k, v) => el('div', {}, el('dt', {}, k), el('dd', { className: 'num' }, v));
  $('#results').replaceChildren(el('h1', {}, done ? 'Ride complete' : 'Ride ended'), stars(r.stars), el('p', { className: 'total num' }, r.score.toLocaleString()), el('p', { className: 'note' }, line),
    el('dl', {}, stat('Time', mmss(r.time)), stat('Points available', `${Math.round(r.accuracy * 100)}%`), stat('Average cadence', `${r.avg} rpm`), stat('Top cadence', `${r.max} rpm`), stat('Beats hit', `${r.hit} of ${r.notes}`), stat('Best streak', r.bestCombo), stat('Sprints broken', `${r.sprintsWon} of ${r.sprints}`), stat('Standing', mmss(r.stood))),
    el('div', { className: 'stack' }, el('button', { className: 'btn go', onclick: () => leave('ride') }, 'Done'), el('button', { className: 'btn', onclick: () => leave('scores') }, 'See scores')));
  $('#results').classList.remove('hide'); scrollTo(0, 0);
}
function leave(t) { $('#results').classList.add('hide'); $('#menu').classList.remove('hide'); tab(t); }

/* ---------- wiring ---------- */
document.querySelectorAll('nav button').forEach(b => b.onclick = () => tab(b.dataset.tab));
$('#random').onclick = () => { state.set = pickRandom(songs, state.minutes * 60); wantRide = null; save(); draw(); };
$('#choose').onclick = () => { tab('songs'); picking = true; draw(); }; $('#donePicking').onclick = () => tab('ride');
$('#files').onchange = async e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) await importFiles(f); }; $('#demo').onclick = demos;
$('#start').onclick = start; $('#pause').onclick = () => pause(); $('#sensorBtn').onclick = () => sensorDialog(); $('#sim').oninput = e => { sensor.sim = +e.target.value; };
sensor.addEventListener('change', drawSensor);
document.addEventListener('visibilitychange', () => { if (document.hidden && G) pause('Paused', 'The ride stops when the game isn’t on screen.'); });
addEventListener('keydown', e => { if (!G) return; if (e.key === ' ') { e.preventDefault(); G.mode === 'pause' ? resume() : pause(); } const d = { ArrowRight: 2, ArrowUp: 2, ArrowLeft: -2, ArrowDown: -2 }[e.key]; if (d && sensor.mode === 'sim') { e.preventDefault(); sensor.sim = Math.max(0, Math.min(130, sensor.sim + d)); $('#sim').value = sensor.sim; } });
const persisted = await store.open(); state = { ...structuredClone(DEFAULT), ...(await store.get('kv', 'state')) }; songs = (await store.all('songs')).sort((a, b) => a.name.localeCompare(b.name)); rides = await store.all('rides');
tab('ride'); if (!persisted) note('This browser isn’t letting the game save. Songs and scores will be lost when you close it.', true);
if (Q.has('debug')) window.dbg = { get G() { return G; }, sensor, audio, get songs() { return songs; }, get rides() { return rides; }, state };
