// Liga Kampung — world.js
// State pertandingan, fisika bola, rules (gol, kickoff, throw-in, corner,
// goal kick, tekel, trap, stamina) dan langkah simulasi fixed-timestep.
// world.js mengimpor ai.js; ai.js TIDAK boleh mengimpor world.js (hindari
// circular import): AI hanya mengembalikan rencana, world yang mengeksekusi.

import { CFG, TEAMS, FORMATION, homePos } from './config.js';
import { rngRange, mulberry32 } from './random.js';
import {
  autopilotControl,
  decideCarrier,
  teammateTarget,
  updateGoalkeeper,
  choosePassTarget,
  defendingTarget,
} from './ai.js';

export function fmtClock(secondsRemaining) {
  const s = Math.max(0, Math.ceil(secondsRemaining));
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return m + ':' + (ss < 10 ? '0' : '') + ss;
}

export function fmtTime(secondsElapsed) {
  const s = Math.max(0, Math.floor(secondsElapsed));
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return m + ':' + (ss < 10 ? '0' : '') + ss;
}

function makePlayer(teamKey, slot) {
  const home = homePos(teamKey, slot);
  return {
    team: teamKey,
    num: slot.num,
    role: slot.role,
    x: home.x,
    y: home.y,
    vx: 0,
    vy: 0,
    stamina: CFG.STAMINA_MAX,
    homeX: home.x,
    homeY: home.y,
    controlled: false,
    diveT: 0,
    diving: false,
    diveX: 0,
    diveY: 0,
    tackleT: 0,
    faceX: teamKey === 'red' ? 1 : -1,
    faceY: 0,
    ownedTime: 0,
    decideT: 0,
    plan: null,
    sprinting: false,
  };
}

export function createMatch(seed) {
  const state = {
    seed,
    rng: null, // diisi di bawah (butuh mulberry32)
    time: 0,
    elapsed: 0,
    clockLeft: CFG.MATCH_LEN,
    score: { red: 0, blue: 0 },
    phase: 'play', // 'play' | 'goal' | 'pause' | 'fulltime'
    screen: 'game', // 'title' | 'game' (overlay, diatur main.js)
    goalTimer: 0,
    nextKickoff: 'red',
    players: [],
    ball: {
      x: CFG.CX,
      y: CFG.CY,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      owner: null,
      lastShooter: null,
      lastTouchTeam: null,
      lastPasser: null,
      passTarget: null,
      passByRed: false,
      passLockT: 0,
      trail: [],
    },
    stats: { passes: 0, shots: 0, saves: 0 },
    scorers: [],
    confetti: [],
    shake: 0,
    crowdCheer: 0,
    controlled: null,
    lastCarrier: null,
    possessionTeam: null,
    sound: null,
  };
  // RNG deterministik: semua keacakan simulasi berasal dari stream ini.
  state.rng = mulberry32(seed);
  for (const slot of FORMATION) state.players.push(makePlayer('red', slot));
  for (const slot of FORMATION) state.players.push(makePlayer('blue', slot));
  resetKickoff(state, 'red');
  return state;
}

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function ballSpeed(ball) {
  return Math.hypot(ball.vx, ball.vy);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Kecepatan gerak satu pemain (px/detik) dengan stamina & sprint.
function playerSpeed(p, sprint) {
  let s = CFG.PLAYER_SPEED;
  if (sprint && p.stamina > 0) s *= CFG.SPRINT_MUL;
  if (p.stamina < CFG.LOW_STAMINA) s *= CFG.LOW_STAMINA_SPEED;
  return s;
}

// Set velocity pemain menuju titik target (dan arah hadap).
function moveToward(p, tx, ty, sprint) {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 2) {
    p.vx = 0;
    p.vy = 0;
    p.sprinting = false;
    return;
  }
  const s = playerSpeed(p, sprint);
  p.vx = (dx / d) * s;
  p.vy = (dy / d) * s;
  p.faceX = dx / d;
  p.faceY = dy / d;
  p.sprinting = !!sprint && p.stamina > 0;
}

// ---- Aksi bola -----------------------------------------------------------

export function doShoot(state, shooter, power) {
  const ball = state.ball;
  const team = TEAMS[shooter.team];
  let p = clamp(power === undefined ? 0.7 : power, 0.05, 1);
  if (shooter.stamina < CFG.LOW_STAMINA) {
    p *= 0.6 + 0.4 * (shooter.stamina / 100);
  }
  // Bidik satu titik di garis gawang lawan (selalu on-target).
  const aimY = clamp(
    CFG.CY + rngRange(state.rng, -CFG.SHOT_AIM_SPREAD, CFG.SHOT_AIM_SPREAD),
    CFG.GOAL_MOUTH_TOP + 7,
    CFG.GOAL_MOUTH_BOTTOM - 7,
  );
  const dx = team.attackX - shooter.x;
  const dy = aimY - shooter.y;
  const d = Math.hypot(dx, dy) || 1;
  const speed = CFG.SHOT_MIN_SPEED + (CFG.SHOT_MAX_SPEED - CFG.SHOT_MIN_SPEED) * p;
  ball.owner = null;
  ball.vx = (dx / d) * speed;
  ball.vy = (dy / d) * speed;
  ball.vz = CFG.SHOT_VZ_MAX * p;
  ball.lastShooter = shooter;
  ball.lastTouchTeam = shooter.team;
  ball.lastPasser = null;
  ball.passTarget = null;
  ball.passByRed = false;
  ball.passLockT = 0;
  ball.trail = [];
  shooter.ownedTime = 0;
  shooter.faceX = dx / d;
  shooter.faceY = dy / d;
  state.stats.shots++;
  if (state.sound) state.sound.kick(p);
}

export function doPass(state, passer, tx, ty, targetPlayer) {
  const ball = state.ball;
  let lx = tx;
  let ly = ty;
  if (targetPlayer) {
    // Lead: oper ke arah gerak target.
    const d0 = dist(passer.x, passer.y, targetPlayer.x, targetPlayer.y);
    const lead = d0 / CFG.PASS_SPEED;
    lx = targetPlayer.x + targetPlayer.vx * lead;
    ly = targetPlayer.y + targetPlayer.vy * lead;
  }
  const dx = lx - ball.x;
  const dy = ly - ball.y;
  const d = Math.hypot(dx, dy) || 1;
  // Operan terlalu dekat (<90px): tetap jalan tapi pelan, mudah direbut.
  const speed = d < CFG.CLOSE_PASS_DIST ? CFG.CLOSE_PASS_SPEED : CFG.PASS_SPEED;
  ball.owner = null;
  ball.vx = (dx / d) * speed;
  ball.vy = (dy / d) * speed;
  ball.vz = 0;
  ball.lastShooter = null;
  ball.lastTouchTeam = passer.team;
  ball.lastPasser = passer;
  ball.passTarget = targetPlayer || null;
  ball.passByRed = passer.team === 'red';
  ball.passLockT = CFG.PASS_LOCKOUT;
  ball.trail = [];
  passer.ownedTime = 0;
  passer.faceX = dx / d;
  passer.faceY = dy / d;
  state.stats.passes++;
  if (state.sound) state.sound.kick(0.25);
}

// Pemain menangkap bola lepas (hanya bila bola lambat & dekat).
export function tryTrap(state, p) {
  const ball = state.ball;
  if (ball.owner) return false;
  if (ballSpeed(ball) >= CFG.TRAP_SPEED) return false;
  if (dist(p.x, p.y, ball.x, ball.y) >= CFG.TRAP_DIST) return false;
  if (ball.passLockT > 0 && ball.passTarget !== p) return false;
  ball.owner = p;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.z = 0;
  ball.lastShooter = null;
  ball.lastTouchTeam = p.team;
  ball.passTarget = null;
  ball.passByRed = false;
  p.ownedTime = 0;
  return true;
}

function nearestAttacker(state, teamKey) {
  let best = null;
  let bd = Infinity;
  for (const p of state.players) {
    if (p.team !== teamKey || p.role === 'GK') continue;
    const d = dist(p.x, p.y, state.ball.x, state.ball.y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

export function scoreGoal(state, scoringTeam) {
  const ball = state.ball;
  // Kredit ke penembak sebenarnya; own goal -> penyerang terdekat lawan.
  let scorer = null;
  if (ball.lastShooter && ball.lastShooter.team === scoringTeam) {
    scorer = ball.lastShooter;
  } else {
    scorer = nearestAttacker(state, scoringTeam);
  }
  state.score[scoringTeam]++;
  state.scorers.push({
    team: scoringTeam,
    num: scorer ? scorer.num : 9,
    timeElapsed: state.elapsed,
  });
  state.phase = 'goal';
  state.goalTimer = CFG.GOAL_CELEBRATE;
  state.nextKickoff = scoringTeam === 'red' ? 'blue' : 'red';
  ball.z = 0; // bola terlihat di jaring, tidak melayang
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.lastShooter = null;
  ball.lastPasser = null;
  ball.passTarget = null;
  state.shake = 9;
  state.crowdCheer = 1;
  spawnConfetti(state);
  if (state.sound) {
    state.sound.whistle();
    state.sound.cheer();
  }
}

function spawnConfetti(state) {
  const colors = ['#FFD23F', '#FF5555', '#5599FF', '#3ECF6E', '#FF8C42', '#C77DFF'];
  for (let i = 0; i < 120; i++) {
    state.confetti.push({
      x: rngRange(state.rng, 80, 1200),
      y: rngRange(state.rng, -40, 120),
      vx: rngRange(state.rng, -40, 40),
      vy: rngRange(state.rng, 60, 190),
      size: rngRange(state.rng, 4, 9),
      color: colors[Math.floor(state.rng() * colors.length)],
      rot: rngRange(state.rng, 0, Math.PI * 2),
      vr: rngRange(state.rng, -6, 6),
    });
  }
}

export function resetKickoff(state, teamKey) {
  const ball = state.ball;
  for (const p of state.players) {
    p.x = p.homeX;
    p.y = p.homeY;
    p.vx = 0;
    p.vy = 0;
    p.stamina = CFG.STAMINA_MAX;
    p.diveT = 0;
    p.diving = false;
    p.tackleT = 0;
    p.ownedTime = 0;
    p.decideT = 0;
    p.plan = null;
    p.sprinting = false;
    p.faceX = p.team === 'red' ? 1 : -1;
    p.faceY = 0;
  }
  // FW tim kickoff di tengah, bola di tengah.
  let fw = null;
  for (const p of state.players) {
    if (p.team === teamKey && p.role === 'FW') fw = p;
  }
  if (fw) {
    fw.x = CFG.CX;
    fw.y = CFG.CY;
  }
  ball.x = CFG.CX;
  ball.y = CFG.CY;
  ball.z = 0;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.owner = fw;
  ball.lastShooter = null;
  ball.lastTouchTeam = teamKey;
  ball.lastPasser = null;
  ball.passTarget = null;
  ball.passByRed = false;
  ball.passLockT = 0;
  ball.trail = [];
  if (fw) fw.ownedTime = 0;
  state.phase = 'play';
  state.goalTimer = 0;
  state.lastCarrier = fw;
  state.possessionTeam = teamKey;
  updateControlled(state);
}

// Auto-switch: penguasaan berubah -> pemain MERAH yang dikontrol pindah.
// Saat MERAH menguasai bola, yang dikontrol = pembawa bola.
export function updateControlled(state) {
  const ball = state.ball;
  let target = null;
  if (ball.owner && ball.owner.team === 'red') {
    target = ball.owner;
  } else if (ball.owner && ball.owner.team === 'blue') {
    target = nearestRedToBall(state);
  } else if (!ball.owner) {
    // Bola lepas: yang terdekat mengejar.
    target = nearestRedToBall(state);
  }
  if (target) {
    state.controlled = target;
    for (const p of state.players) p.controlled = p === target;
  }
}

function nearestRedToBall(state) {
  let best = null;
  let bd = Infinity;
  for (const p of state.players) {
    if (p.team !== 'red') continue;
    const d = dist(p.x, p.y, state.ball.x, state.ball.y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

function goalkeeperOf(state, teamKey) {
  for (const p of state.players) {
    if (p.team === teamKey && p.role === 'GK') return p;
  }
  return null;
}

// ---- Restart bola mati ---------------------------------------------------

function handleOutOfBounds(state) {
  const ball = state.ball;
  const P = CFG.PITCH;
  if (ball.y < P.y0 || ball.y > P.y1) {
    // Throw-in untuk tim lawan dari tim lastTouch, bola ditaruh di tepi.
    const throwTeam = ball.lastTouchTeam === 'red' ? 'blue' : 'red';
    ball.x = clamp(ball.x, 90, 1190);
    ball.y = ball.y < P.y0 ? P.y0 + 1 : P.y1 - 1;
    ball.z = 0;
    ball.vx = 0;
    ball.vy = 0;
    ball.vz = 0;
    ball.owner = null;
    ball.lastShooter = null;
    ball.lastPasser = null;
    ball.passTarget = null;
    ball.passByRed = false;
    ball.passLockT = 0;
    ball.trail = [];
    state.possessionTeam = throwTeam;
    return;
  }
  if (ball.x < P.x0 || ball.x > P.x1) {
    // Di belakang garis gawang, di luar mulut.
    const leftSide = ball.x < P.x0;
    const defendingTeam = leftSide ? 'blue' : 'red';
    const attackingTeam = leftSide ? 'red' : 'blue';
    if (ball.lastTouchTeam === attackingTeam) {
      // Goal kick oleh kiper tim bertahan.
      const gk = goalkeeperOf(state, defendingTeam);
      ball.x = leftSide ? 110 : 1170;
      ball.y = CFG.CY;
      ball.z = 0;
      ball.vx = 0;
      ball.vy = 0;
      ball.vz = 0;
      ball.owner = gk;
      ball.lastShooter = null;
      ball.lastPasser = null;
      ball.passTarget = null;
      ball.passByRed = false;
      ball.passLockT = 0;
      ball.trail = [];
      if (gk) gk.ownedTime = 0;
      state.possessionTeam = defendingTeam;
    } else {
      // Corner dari sudut terdekat untuk tim menyerang.
      const top = ball.y < CFG.CY;
      ball.x = leftSide ? 88 : 1192;
      ball.y = top ? 110 : 610;
      ball.z = 0;
      ball.vx = 0;
      ball.vy = 0;
      ball.vz = 0;
      ball.owner = null;
      ball.lastShooter = null;
      ball.lastPasser = null;
      ball.passTarget = null;
      ball.passByRed = false;
      ball.passLockT = 0;
      ball.trail = [];
      state.possessionTeam = attackingTeam;
    }
  }
}

// Pantul tiang: bola dalam 8px dari titik tiang -> pantulkan velocity.
function bounceOffPosts(state) {
  const ball = state.ball;
  const posts = [
    [CFG.GOAL_LINE_LEFT, CFG.GOAL_MOUTH_TOP],
    [CFG.GOAL_LINE_LEFT, CFG.GOAL_MOUTH_BOTTOM],
    [CFG.GOAL_LINE_RIGHT, CFG.GOAL_MOUTH_TOP],
    [CFG.GOAL_LINE_RIGHT, CFG.GOAL_MOUTH_BOTTOM],
  ];
  for (const [px, py] of posts) {
    const dx = ball.x - px;
    const dy = ball.y - py;
    const d = Math.hypot(dx, dy);
    if (d < 8 && d > 0.01) {
      const nx = dx / d;
      const ny = dy / d;
      const dot = ball.vx * nx + ball.vy * ny;
      if (dot < 0) {
        ball.vx -= 2 * dot * nx;
        ball.vy -= 2 * dot * ny;
        ball.vx *= 0.85;
        ball.vy *= 0.85;
      }
      ball.x = px + nx * 8;
      ball.y = py + ny * 8;
    }
  }
}

// ---- Langkah simulasi ----------------------------------------------------

export function stepMatch(state, input, dt) {
  state.time += dt;

  // Confetti selalu jatuh; shake & sorakan meluruh.
  for (const c of state.confetti) {
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.rot += c.vr * dt;
  }
  state.confetti = state.confetti.filter((c) => c.y < CFG.H + 20);
  if (state.shake > 0) state.shake = Math.max(0, state.shake - 22 * dt);
  if (state.crowdCheer > 0) state.crowdCheer = Math.max(0, state.crowdCheer - 0.45 * dt);

  if (state.phase === 'pause' || state.phase === 'fulltime') return;

  if (state.phase === 'goal') {
    state.goalTimer -= dt;
    if (state.goalTimer <= 0) resetKickoff(state, state.nextKickoff);
    return;
  }

  // --- fase play ---
  state.clockLeft -= dt;
  state.elapsed += dt;
  if (state.clockLeft <= 0) {
    state.clockLeft = 0;
    state.phase = 'fulltime';
    if (state.sound) state.sound.whistleFullTime();
    return;
  }

  const ball = state.ball;
  if (ball.passLockT > 0) ball.passLockT -= dt;

  // Input frame untuk pemain yang dikontrol (manusia atau autopilot).
  let frame = input;
  if (!frame) frame = autopilotControl(state, dt);

  // 1) Pemain yang dikontrol (MERAH): gerak + aksi dari frame input.
  const me = state.controlled;
  if (me) {
    const sprint = !!(frame && frame.sprint);
    if (frame && (frame.mx !== 0 || frame.my !== 0)) {
      const s = playerSpeed(me, sprint);
      me.vx = frame.mx * s;
      me.vy = frame.my * s;
      me.faceX = frame.mx;
      me.faceY = frame.my;
      me.sprinting = sprint && me.stamina > 0;
    } else {
      me.vx = 0;
      me.vy = 0;
      me.sprinting = false;
    }
    if (frame && ball.owner === me) {
      // Gate operan 0,2 dtk setelah menerima bola (tembakan TIDAK di-gate).
      if (frame.shoot) {
        doShoot(state, me, frame.shootPower);
      } else if (frame.pass && me.ownedTime >= CFG.PASS_GATE) {
        const target = frame.passTarget || choosePassTarget(state, me);
        if (target) doPass(state, me, target.x, target.y, target);
      } else if (frame.clicks && frame.clicks.length > 0 && me.ownedTime >= CFG.PASS_GATE) {
        const c = frame.clicks[frame.clicks.length - 1];
        doPass(state, me, c.x, c.y, null);
      }
    }
  }

  // 2) AI untuk semua pemain lain.
  const carrier = ball.owner;
  for (const p of state.players) {
    if (p === me) continue;
    if (carrier === p) {
      // Carrier AI — dicek SEBELUM kiper: kiper yang menguasai bola
      // (mis. setelah goal kick) harus bisa mengoper, bukan diam di garis.
      // (BIRU, atau MERAH saat bukan yang dikontrol — tidak terjadi karena
      // carrier MERAH selalu jadi yang dikontrol.)
      p.decideT -= dt;
      if (p.decideT <= 0) {
        p.decideT = CFG.DECIDE_INTERVAL;
        p.plan = decideCarrier(state, p);
      }
      const plan = p.plan;
      if (plan && plan.action === 'shoot') {
        doShoot(state, p, plan.power);
        p.plan = null;
      } else if (plan && plan.action === 'pass' && plan.target) {
        if (p.ownedTime >= CFG.PASS_GATE) {
          doPass(state, p, plan.target.x, plan.target.y, plan.target);
          p.plan = null;
        }
      } else if (plan && plan.action === 'dribble') {
        moveToward(p, plan.tx, plan.ty, plan.sprint);
      } else {
        moveToward(p, TEAMS[p.team].attackX, CFG.CY, false);
      }
      continue;
    }
    if (p.role === 'GK') {
      updateGoalkeeper(state, p, dt);
      continue;
    }
    if (carrier && carrier.team === p.team) {
      // Rekan setim: jaga formasi digeser ke arah bola (+overlap).
      const t = teammateTarget(state, p);
      moveToward(p, t.x, t.y, false);
    } else {
      // Bertahan / bola lepas: pressing 2 terdekat (sprint), sisanya
      // marking/zonal (tanpa sprint).
      const t = defendingTarget(state, p);
      moveToward(p, t.x, t.y, !!t.press);
    }
  }

  // 3) Integrasi posisi pemain + stamina.
  const P = CFG.PITCH;
  for (const p of state.players) {
    p.x = clamp(p.x + p.vx * dt, P.x0 + CFG.PLAYER_R, P.x1 - CFG.PLAYER_R);
    p.y = clamp(p.y + p.vy * dt, P.y0 + CFG.PLAYER_R, P.y1 - CFG.PLAYER_R);
    if (p.sprinting && (p.vx !== 0 || p.vy !== 0)) {
      p.stamina = Math.max(0, p.stamina - CFG.SPRINT_DRAIN * dt);
    } else {
      p.stamina = Math.min(CFG.STAMINA_MAX, p.stamina + CFG.STAMINA_REGEN * dt);
    }
    if (p === carrier) p.ownedTime += dt;
  }

  // 4) Bola.
  if (ball.owner) {
    // Dribel: bola menempel 20px di depan pembawa sesuai arah hadap.
    const o = ball.owner;
    ball.x = o.x + o.faceX * CFG.DRIBBLE_OFFSET;
    ball.y = o.y + o.faceY * CFG.DRIBBLE_OFFSET;
    ball.z = 0;
    ball.vx = o.vx;
    ball.vy = o.vy;
    ball.vz = 0;
  } else {
    const spd = ballSpeed(ball);
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    // Fisika melambung: z naik dengan vz, jatuh oleh gravitasi.
    ball.z += ball.vz * dt;
    ball.vz -= CFG.SHOT_GRAVITY * dt;
    if (ball.z < 0) {
      ball.z = 0;
      ball.vz = 0;
    }
    // Friksi saat bola lepas.
    const f = Math.exp(-CFG.BALL_FRICTION * dt);
    ball.vx *= f;
    ball.vy *= f;
    // Trail operan/tembakan cepat.
    if (spd > CFG.TRAIL_SPEED) {
      ball.trail.push({ x: ball.x, y: ball.y });
      if (ball.trail.length > CFG.TRAIL_MAX) ball.trail.shift();
    } else if (ball.trail.length > 0) {
      ball.trail.shift();
    }

    // Parry kiper: dicek SEBELUM trap (bola cepat tidak bisa di-trap).
    for (const teamKey of ['red', 'blue']) {
      const gk = goalkeeperOf(state, teamKey);
      if (!gk) continue;
      const defendX = TEAMS[teamKey].defendX;
      const headingToGoal =
        (teamKey === 'red' && ball.vx < 0) || (teamKey === 'blue' && ball.vx > 0);
      if (
        spd > CFG.KEEPER_THREAT_SPEED &&
        headingToGoal &&
        dist(gk.x, gk.y, ball.x, ball.y) < CFG.PARRY_DIST
      ) {
        // Tepis menjauhi gawang + arah acak kecil.
        ball.vx = (defendX === 70 ? 1 : -1) * rngRange(state.rng, 250, 380);
        ball.vy = rngRange(state.rng, -220, 220);
        ball.vz = 120;
        ball.lastShooter = null;
        ball.lastTouchTeam = teamKey;
        ball.passTarget = null;
        state.stats.saves++;
        gk.diving = false;
        gk.diveT = 0;
        if (state.sound) state.sound.kick(0.5);
        break;
      }
    }

    // Gol: melewati garis gawang di dalam mulut, z < 40.
    if (ball.z < 40) {
      if (ball.x < CFG.GOAL_LINE_LEFT && ball.y > CFG.GOAL_MOUTH_TOP && ball.y < CFG.GOAL_MOUTH_BOTTOM) {
        scoreGoal(state, 'blue');
        return;
      }
      if (ball.x > CFG.GOAL_LINE_RIGHT && ball.y > CFG.GOAL_MOUTH_TOP && ball.y < CFG.GOAL_MOUTH_BOTTOM) {
        scoreGoal(state, 'red');
        return;
      }
    }

    // Pantul tiang.
    bounceOffPosts(state);

    // Bola keluar lapangan.
    if (ball.y < P.y0 || ball.y > P.y1 || ball.x < P.x0 || ball.x > P.x1) {
      handleOutOfBounds(state);
    }

    // Trap: siapa pun (termasuk kiper) bisa menangkap bola lambat.
    if (!ball.owner) {
      for (const p of state.players) {
        if (tryTrap(state, p)) break;
      }
    }
  }

  // 5) Tekel: lawan menempel pembawa bola 0,6 dtk -> rebut bola.
  if (ball.owner) {
    const owner = ball.owner;
    for (const p of state.players) {
      if (p.team === owner.team || p === owner) continue;
      if (dist(p.x, p.y, owner.x, owner.y) < CFG.TACKLE_DIST) {
        p.tackleT += dt;
        if (p.tackleT >= CFG.TACKLE_TIME) {
          p.tackleT = 0;
          ball.owner = p;
          ball.lastShooter = null;
          ball.lastTouchTeam = p.team;
          ball.passTarget = null;
          p.ownedTime = 0;
          owner.ownedTime = 0;
        }
      } else {
        p.tackleT = 0;
      }
    }
  } else {
    for (const p of state.players) p.tackleT = 0;
  }

  // 6) Auto-switch bila penguasaan berubah.
  const possTeam = ball.owner ? ball.owner.team : 'loose';
  if (possTeam !== state.possessionTeam || (ball.owner && ball.owner !== state.lastCarrier)) {
    state.possessionTeam = possTeam;
    state.lastCarrier = ball.owner;
    updateControlled(state);
  }
}
