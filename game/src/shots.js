// Liga Kampung — shots.js
// Staging screenshot deterministik + soak full match.
// Semua staging mensimulasikan match dengan autopilot (input null) langkah
// demi langkah sampai kondisi frame terpenuhi — tanpa render per frame.
// Deterministik per seed: semua acak dari RNG seed (mulberry32, satu stream).

import { CFG } from './config.js';
import { createMatch, stepMatch, fmtClock, fmtTime } from './world.js';
import { drawGame } from './render.js';

const DT = CFG.DT;

function ballSpeed(ball) {
  return Math.hypot(ball.vx, ball.vy);
}

function goalkeeperOf(state, teamKey) {
  for (const p of state.players) {
    if (p.team === teamKey && p.role === 'GK') return p;
  }
  return null;
}

function makeInfo(kind, seed, state) {
  return {
    kind,
    seed,
    score: { red: state.score.red, blue: state.score.blue },
    clock: state.phase === 'fulltime' ? 'FULL-TIME' : fmtClock(state.clockLeft),
    elapsed: Math.round(state.elapsed * 10) / 10,
    ball: {
      x: Math.round(state.ball.x),
      y: Math.round(state.ball.y),
      speed: Math.round(ballSpeed(state.ball)),
    },
    scorers: state.scorers.map((s) => ({
      team: s.team,
      num: s.num,
      time: fmtTime(s.timeElapsed),
    })),
    stats: { passes: state.stats.passes, shots: state.stats.shots, saves: state.stats.saves },
    phase: state.phase,
  };
}

// Simulasikan sampai kondisi terpenuhi (atau match selesai). Mengembalikan
// jumlah langkah yang dijalankan.
function simulateUntil(state, cond, maxSteps) {
  let steps = 0;
  const limit = maxSteps || 60 * 60 * 5; // maks 5 menit sim
  while (steps < limit && state.phase !== 'fulltime' && !cond(state)) {
    stepMatch(state, null, DT);
    steps++;
  }
  return steps;
}

function simulateFullMatch(state) {
  let steps = 0;
  while (state.phase !== 'fulltime' && steps < 60 * 60 * 5) {
    stepMatch(state, null, DT);
    steps++;
  }
  return steps;
}

// ---- Cover: tembakan ke gawang dengan kiper diving -----------------------
// Frame saat bola LEPAS, >480 px/s, <420px dari garis gawang, kiper tim
// bertahan sedang diving (diveT>0), elapsed >= 40 dtk. Fallback: tembakan
// pertama (bola lepas >480 px/s menuju gawang).
function stageCover(seed) {
  let state = createMatch(seed);
  // Cover = tembakan MERAH ke gawang kanan dengan kiper BIRU diving:
  // bola LEPAS, >480 px/s, menuju kanan, <420px dari garis gawang kanan,
  // kiper BIRU sedang diving (diveT>0), elapsed >= 40 dtk.
  const cond = (s) => {
    const ball = s.ball;
    if (ball.owner) return false;
    if (ball.vx <= 0) return false;
    if (ballSpeed(ball) <= 480) return false;
    if (s.elapsed < 40) return false;
    const distLine = CFG.GOAL_LINE_RIGHT - ball.x;
    if (distLine >= 420 || distLine < 0) return false;
    const gk = goalkeeperOf(s, 'blue');
    return !!(gk && gk.diveT > 0);
  };
  simulateUntil(state, cond);
  if (state.phase === 'fulltime' || !cond(state)) {
    // Fallback: tembakan MERAH pertama (bola lepas >480 px/s ke kanan).
    state = createMatch(seed);
    simulateUntil(state, (s) => {
      const ball = s.ball;
      if (ball.owner) return false;
      if (ballSpeed(ball) <= 480) return false;
      return ball.vx > 0;
    });
  }
  return { state, info: makeInfo('cover', seed, state) };
}

// ---- Pass: operan MERAH melayang di sayap kanan bawah --------------------
// Bola lepas setelah operan MERAH, >200 px/s, x>800, y>430, elapsed >=10.
function stagePass(seed) {
  let state = createMatch(seed);
  const cond = (s) => {
    const ball = s.ball;
    return (
      !ball.owner &&
      ball.passByRed &&
      ballSpeed(ball) > 200 &&
      ball.x > 800 &&
      ball.y > 430 &&
      s.elapsed >= 10
    );
  };
  simulateUntil(state, cond);
  if (state.phase === 'fulltime' || !cond(state)) {
    // Fallback: operan MERAH mana pun yang melayang di sayap kanan.
    state = createMatch(seed);
    simulateUntil(state, (s) => {
      const ball = s.ball;
      return (
        !ball.owner && ball.passByRed && ballSpeed(ball) > 200 && ball.x > 700 && s.elapsed >= 5
      );
    });
  }
  return { state, info: makeInfo('pass', seed, state) };
}

// ---- Goal: selebrasi gol MERAH yang membuat skor 2-1, pencetak #9 -------
// Simulasikan match (seed lalu seed+1, ...) sampai gol MERAH yang memenuhi;
// render di tengah selebrasi (goalTimer ~1 dtk).
function stageGoal(seed) {
  for (let s = seed; s < seed + 200; s++) {
    const state = createMatch(s);
    let found = false;
    let steps = 0;
    while (state.phase !== 'fulltime' && steps < 60 * 60 * 5) {
      const prevScorers = state.scorers.length;
      stepMatch(state, null, DT);
      steps++;
      if (state.phase === 'goal' && state.scorers.length > prevScorers) {
        const last = state.scorers[state.scorers.length - 1];
        if (
          last.team === 'red' &&
          last.num === 9 &&
          state.score.red === 2 &&
          state.score.blue === 1
        ) {
          found = true;
          break;
        }
      }
    }
    if (found) {
      // Maju ke tengah selebrasi (goalTimer ~1 dtk dari 2 dtk).
      while (state.phase === 'goal' && state.goalTimer > 1.0) {
        stepMatch(state, null, DT);
      }
      return { state, info: makeInfo('goal', s, state) };
    }
  }
  // Fallback: gol MERAH #9 pertama di seed awal.
  const state = createMatch(seed);
  let steps = 0;
  while (state.phase !== 'fulltime' && steps < 60 * 60 * 5) {
    const prevScorers = state.scorers.length;
    stepMatch(state, null, DT);
    steps++;
    if (state.phase === 'goal' && state.scorers.length > prevScorers) {
      const last = state.scorers[state.scorers.length - 1];
      if (last.team === 'red' && last.num === 9) break;
    }
  }
  while (state.phase === 'goal' && state.goalTimer > 1.0) {
    stepMatch(state, null, DT);
  }
  return { state, info: makeInfo('goal', seed, state) };
}

// ---- Full-time: match penuh yang lolos filter ----------------------------
// Filter: total gol >=4, pencetak berbeda >=3, ada gol di kedua paruh match
// (elapsed <60 dan >=60), selisih skor <=3. Coba seed, seed+1, ... maks 200.
function stageFulltime(seed) {
  for (let s = seed; s < seed + 200; s++) {
    const state = createMatch(s);
    simulateFullMatch(state);
    const total = state.score.red + state.score.blue;
    const distinct = new Set(state.scorers.map((g) => g.team + '#' + g.num)).size;
    const early = state.scorers.some((g) => g.timeElapsed < 60);
    const late = state.scorers.some((g) => g.timeElapsed >= 60);
    const diff = Math.abs(state.score.red - state.score.blue);
    if (total >= 4 && distinct >= 3 && early && late && diff <= 3) {
      return { state, info: makeInfo('fulltime', s, state) };
    }
  }
  // Fallback: match seed awal apa pun hasilnya.
  const state = createMatch(seed);
  simulateFullMatch(state);
  return { state, info: makeInfo('fulltime', seed, state) };
}

export function stageShot(kind, seed) {
  if (kind === 'cover') return stageCover(seed);
  if (kind === 'pass') return stagePass(seed);
  if (kind === 'goal') return stageGoal(seed);
  if (kind === 'fulltime') return stageFulltime(seed);
  // Default: cover.
  return stageCover(seed);
}

// ---- Soak: satu match penuh secepatnya ----------------------------------
export function runSoak(seed) {
  const state = createMatch(seed);
  const steps = simulateFullMatch(state);
  return {
    finished: state.phase === 'fulltime',
    score: { red: state.score.red, blue: state.score.blue },
    passes: state.stats.passes,
    shots: state.stats.shots,
    saves: state.stats.saves,
    steps,
  };
}

// Helper render satu frame hasil staging (dipakai main.js mode shot).
export function renderStagedShot(ctx, staged) {
  drawGame(ctx, staged.state);
  return staged.info;
}
