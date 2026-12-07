// Liga Kampung — audio.js
// Semua suara disintesis WebAudio, tanpa aset eksternal.
// Aman di headless (tanpa AudioContext): semua fungsi jadi no-op tanpa error.

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  // Buat/resume AudioContext bila tersedia. Dipanggil dari gestur pengguna
  // (Enter/klik) supaya autoplay policy browser terpenuhi.
  ensure() {
    try {
      if (typeof window === 'undefined') return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) this.ctx = new AC();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch (e) {
      this.ctx = null;
    }
  }

  setMuted(m) {
    this.muted = !!m;
  }

  _tone(freq, dur, type, vol, when = 0) {
    if (this.muted || !this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + when;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(vol || 0.15, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    } catch (e) {
      /* no-op */
    }
  }

  _noise(dur, vol, filterFreq, when = 0) {
    if (this.muted || !this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + when;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(filterFreq || 800, t0);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(vol || 0.2, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(t0);
      src.stop(t0 + dur + 0.05);
    } catch (e) {
      /* no-op */
    }
  }

  // Peluit: nada 2200Hz pendek x2.
  whistle() {
    this._tone(2200, 0.12, 'square', 0.08);
    this._tone(2200, 0.18, 'square', 0.08, 0.16);
  }

  // Peluit akhir pertandingan: tiga tiupan panjang.
  whistleFullTime() {
    this._tone(2200, 0.2, 'square', 0.08);
    this._tone(2200, 0.2, 'square', 0.08, 0.25);
    this._tone(2200, 0.45, 'square', 0.09, 0.5);
  }

  // Tendangan: thump low-pass noise, makin keras bila power besar.
  kick(power) {
    const p = power === undefined ? 0.6 : power;
    this._noise(0.12, 0.15 + 0.25 * p, 300 + 500 * p);
    this._tone(90, 0.1, 'sine', 0.2 + 0.15 * p);
  }

  // Sorakan crowd: noise swell 1,5 detik saat gol.
  cheer() {
    this._noise(1.5, 0.22, 1200);
    this._noise(1.5, 0.12, 2400, 0.05);
  }

  // Blip UI: sine 880Hz 0,05 detik.
  blip() {
    this._tone(880, 0.05, 'sine', 0.12);
  }
}
