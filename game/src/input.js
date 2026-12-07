// Liga Kampung — input.js
// Keyboard + mouse. Arah dibaca sebagai state (tombol ditahan), aksi satu-kali
// (operan/tembakan/jeda/mute/mulai/restart) dikonsumsi per frame.
// Tembakan: tahan K/X untuk mengisi power (0..1, maks 0,8 detik tahan),
// lepas tombol untuk menembak.

const MOVE_KEYS = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

export class Input {
  constructor() {
    this.keys = new Set(); // kode tombol yang sedang ditahan
    this.pressed = new Set(); // aksi satu-kali yang menunggu dikonsumsi
    this.clicks = []; // antrean klik mouse {x, y} (koordinat kanvas)
    this.shootCharging = false;
    this.shootHeld = 0; // detik K/X ditahan
    this.pendingShootPower = null; // power tembakan saat tombol dilepas
    this._onKeyDown = (e) => this._keyDown(e);
    this._onKeyUp = (e) => this._keyUp(e);
    this._onMouseDown = (e) => this._mouseDown(e);
    // Bila jendela kehilangan fokus (Alt-Tab), lepas semua tombol supaya
    // pemain tidak "nyangkut" bergerak sendiri saat kembali.
    this._onBlur = () => {
      this.keys.clear();
      this.shootCharging = false;
      this.shootHeld = 0;
    };
    this._canvas = null;
  }

  attach(canvas) {
    this._canvas = canvas;
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    canvas.addEventListener('mousedown', this._onMouseDown);
  }

  detach() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    if (this._canvas) this._canvas.removeEventListener('mousedown', this._onMouseDown);
  }

  _keyDown(e) {
    if (MOVE_KEYS[e.code] || e.code === 'Space') e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'KeyJ' || e.code === 'Space') this.pressed.add('pass');
    if (e.code === 'KeyK' || e.code === 'KeyX') {
      this.shootCharging = true;
      this.shootHeld = 0;
    }
    if (e.code === 'KeyP') this.pressed.add('pause');
    if (e.code === 'KeyM') this.pressed.add('mute');
    if (e.code === 'Enter') this.pressed.add('start');
    if (e.code === 'KeyR') this.pressed.add('restart');
  }

  _keyUp(e) {
    this.keys.delete(e.code);
    if (e.code === 'KeyK' || e.code === 'KeyX') {
      if (this.shootCharging) {
        // Lepas tombol = tembak dengan power dari lama tahan (maks 0,8 dtk).
        this.pendingShootPower = Math.min(1, this.shootHeld / 0.8);
      }
      this.shootCharging = false;
      this.shootHeld = 0;
    }
  }

  _mouseDown(e) {
    if (!this._canvas) return;
    const r = this._canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 1280;
    const y = ((e.clientY - r.top) / r.height) * 720;
    this.clicks.push({ x, y });
  }

  // Arah gerak ternormalisasi dari WASD / panah.
  moveDir() {
    let x = 0;
    let y = 0;
    for (const code of this.keys) {
      const d = MOVE_KEYS[code];
      if (d) {
        x += d[0];
        y += d[1];
      }
    }
    if (x === 0 && y === 0) return { x: 0, y: 0 };
    const len = Math.hypot(x, y);
    return { x: x / len, y: y / len };
  }

  // Konsumsi satu aksi satu-kali; true bila aksi itu ditekan sejak frame lalu.
  consume(name) {
    if (this.pressed.has(name)) {
      this.pressed.delete(name);
      return true;
    }
    return false;
  }

  // Apakah L / Shift (sprint) sedang ditahan.
  sprintHeld() {
    return this.keys.has('KeyL') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  // Dipanggil sekali per frame render dengan dt frame (detik): mengisi
  // power tembakan selama K/X ditahan, lalu merakit input satu frame untuk
  // langkah simulasi. Aksi satu-kali dikonsumsi di sini.
  pollFrame(dt) {
    if (this.shootCharging) this.shootHeld += dt;
    const dir = this.moveDir();
    const out = {
      mx: dir.x,
      my: dir.y,
      sprint: this.sprintHeld(),
      pass: this.consume('pass'),
      shoot: false,
      shootPower: 0,
      clicks: this.clicks.splice(0, this.clicks.length),
    };
    if (this.pendingShootPower !== null) {
      out.shoot = true;
      out.shootPower = this.pendingShootPower;
      this.pendingShootPower = null;
    }
    return out;
  }

  // Dipanggil di akhir tiap frame render: membersihkan aksi yang tidak
  // terpakai supaya tidak bocor ke frame berikutnya.
  endFrame() {
    this.pressed.clear();
  }
}
