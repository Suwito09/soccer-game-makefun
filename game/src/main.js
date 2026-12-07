// Liga Kampung — main.js
// Wiring: loop requestAnimationFrame dengan fixed timestep dt=1/60
// (akumulator), layar title/play/pause/goal/full-time, mode shot & soak
// (?shot=<kind>&seed=N, ?soak=1&seed=N), expose window.__shotReady /
// window.__shotInfo / window.__soakResult untuk driver screenshot.

import { CFG } from './config.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { createMatch, stepMatch } from './world.js';
import { drawGame } from './render.js';
import { stageShot, runSoak } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(window.location.search);
const seed = parseInt(params.get('seed') || '7', 10) || 7;

if (params.has('shot')) {
  // Mode shot: staging sinkron (simulasikan match dengan autopilot
  // secepatnya, tanpa render per frame), render SATU frame hasil staging.
  const kind = params.get('shot') || 'cover';
  const staged = stageShot(kind, seed);
  staged.state.screen = 'game';
  drawGame(ctx, staged.state);
  window.__shotInfo = staged.info;
  window.__shotReady = true;
} else if (params.get('soak') === '1') {
  // Mode soak: simulasikan satu match penuh secepatnya.
  const result = runSoak(seed);
  window.__soakResult = result;
  window.__shotReady = true;
} else {
  // Mode live: game yang bisa dimainkan.
  const input = new Input();
  input.attach(canvas);
  const sound = new Sound();
  let matchNo = 0;
  let state = createMatch(seed);
  state.sound = sound;
  state.screen = 'title'; // demo autopilot berjalan di belakang overlay

  function newMatch() {
    matchNo++;
    state = createMatch(seed + matchNo * 101);
    state.sound = sound;
    state.screen = 'game';
  }

  let last = performance.now();
  let acc = 0;

  // Bila tab disembunyikan saat pertandingan berjalan, jeda otomatis supaya
  // pemain tidak kembali ke keadaan yang sudah berubah.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.screen === 'game' && state.phase === 'play') {
      state.phase = 'pause';
    }
  });

  function frame(now) {
    requestAnimationFrame(frame);
    let dtms = now - last;
    last = now;
    if (dtms > 250) dtms = 250;
    if (dtms < 0) dtms = 0;

    // Aksi global satu-kali (sekali per frame render).
    if (input.consume('mute')) {
      sound.setMuted(!sound.muted);
    }
    if (input.consume('restart')) {
      sound.ensure();
      newMatch();
      sound.blip();
    }
    if (state.screen === 'title' && input.consume('start')) {
      sound.ensure();
      newMatch();
      sound.whistle();
      sound.blip();
    } else if (state.screen === 'game' && input.consume('pause')) {
      if (state.phase === 'play') {
        state.phase = 'pause';
      } else if (state.phase === 'pause') {
        state.phase = 'play';
      }
      sound.blip();
    }
    // Full-time: R sudah ditangani di atas (restart); Enter juga restart.
    if (state.phase === 'fulltime' && input.consume('start')) {
      sound.ensure();
      newMatch();
    }

    // Fixed timestep: langkah simulasi 1/60 detik.
    const acts = input.pollFrame(dtms / 1000);
    acc += dtms / 1000;
    let first = true;
    while (acc >= CFG.DT) {
      if (state.screen === 'title') {
        // Demo di belakang overlay title: autopilot penuh.
        stepMatch(state, null, CFG.DT);
      } else if (first) {
        stepMatch(state, acts, CFG.DT);
        first = false;
      } else {
        // Langkah berikutnya di frame yang sama: hanya gerak yang ditahan.
        stepMatch(state, { mx: acts.mx, my: acts.my, sprint: acts.sprint, clicks: [] }, CFG.DT);
      }
      acc -= CFG.DT;
    }
    input.endFrame();

    drawGame(ctx, state);
  }

  requestAnimationFrame(frame);
}
