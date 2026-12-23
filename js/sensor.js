// Cadence from a standard Bluetooth cycling sensor (such as the BK9C), or from a simulator.
const SERVICE = 0x1816, MEASURE = 0x2A5B;

// Turns the sensor's "total turns + time of last turn" messages into rpm.
export class CrankDecoder {
  constructor() { this.last = null; this.rpm = 0; this.at = 0; this.lead = 0; }
  push(view, now) {
    const flags = view.getUint8(0); if (!(flags & 2)) return null; // no crank data: sensor is in speed mode
    const o = 1 + (flags & 1 ? 6 : 0), revs = view.getUint16(o, true), time = view.getUint16(o + 2, true), p = this.last;
    if (!p) { this.last = { revs, time }; this.at = now; return 0; }
    const dr = (revs - p.revs) & 0xFFFF, dt = (time - p.time) & 0xFFFF;
    if (dr > 100) { this.last = { revs, time }; return this.rpm; } // sensor restarted
    if (dr && dt) {
      const rpm = dr * 60 * 1024 / dt; this.last = { revs, time };
      // after a long stop the 64-second clock may have wrapped, so ignore that first reading
      if (rpm < 200 && now - this.at < 30000) {
        // each reading is an average of the last second or so, so lean the way the cadence is already moving
        const d = rpm - this.rpm; this.lead = this.rpm > 0 && Math.abs(d) > 2.5 ? Math.max(-10, Math.min(10, d * .7)) : 0; this.rpm = rpm;
      }
      this.at = now;
    }
    return this.rpm;
  }
  read(now) { // sensors go quiet when you stop, so let the number fall
    const s = (now - this.at) / 1000; if (s >= 4) { this.lead = 0; return this.rpm = 0; }
    const v = Math.max(0, this.rpm + this.lead * Math.max(0, 1 - Math.max(0, s - 1) / 1.5));
    return s > 1.1 ? Math.min(v, 60 / (s - 1.1)) : v;
  }
}

export class Sensor extends EventTarget {
  constructor() { super(); this.mode = 'sim'; this.sim = 0; this.state = 'off'; this.dec = new CrankDecoder(); this.name = ''; }
  get supported() { return !!navigator.bluetooth; }
  get connected() { return this.state === 'on'; }
  set(state, msg = '') { this.state = state; this.msg = msg; this.dispatchEvent(new Event('change')); }
  cadence(now = performance.now()) { return this.mode === 'sim' ? this.sim : this.dec.read(now); }
  async connect(showAll = false) {
    if (!this.supported) throw new Error('This browser can’t use Bluetooth sensors. Open the game in Bluefy.');
    const dev = await navigator.bluetooth.requestDevice(showAll ? { acceptAllDevices: true, optionalServices: [SERVICE] } : { filters: [{ services: [SERVICE] }] });
    if (this.dev && this.dev !== dev) { this.dev.removeEventListener('gattserverdisconnected', this.drop); this.dev.gatt?.disconnect(); }
    this.dev = dev; this.name = dev.name || 'Cadence sensor';
    this.drop ??= () => this.retry();
    dev.removeEventListener('gattserverdisconnected', this.drop); dev.addEventListener('gattserverdisconnected', this.drop);
    this.set('connecting');
    try { await this.open(); } catch (e) { this.set('off'); throw e; }
  }
  async open() {
    const g = await this.dev.gatt.connect(), s = await g.getPrimaryService(SERVICE), c = await s.getCharacteristic(MEASURE);
    this.dec = new CrankDecoder(); const dec = this.dec;
    this.onData ??= e => { if (this.dec.push(e.target.value, performance.now()) === null && !this.wrongMode) { this.wrongMode = true; this.set('on', 'Connected, but it isn’t sending cadence.'); } };
    c.removeEventListener('characteristicvaluechanged', this.onData); c.addEventListener('characteristicvaluechanged', this.onData);
    await c.startNotifications(); this.wrongMode = false; this.mode = 'ble'; this.set('on');
  }
  async retry() {
    if (this.retrying || this.mode !== 'ble') return; this.retrying = true; this.set('lost');
    for (let i = 0; this.mode === 'ble' && i < 60; i++) {
      try { await this.open(); this.retrying = false; return; } catch { await new Promise(r => setTimeout(r, Math.min(5000, 1000 + i * 500))); }
    }
    this.retrying = false; if (this.mode === 'ble') this.set('off');
  }
  useSim() { this.mode = 'sim'; this.dev?.gatt?.disconnect(); this.set('off'); }
}
