// Liga Kampung — ai.js
// Kecerdasan buatan: autopilot MERAH, keputusan carrier, posisi rekan,
// pressing/marking, dan kiper (tracking + diving + parry).
// HANYA mengimpor config/random — JANGAN impor world.js (circular import).
// Fungsi di sini hanya mengembalikan rencana/arah; world.js yang mengeksekusi.

import { CFG, TEAMS } from './config.js';
import { rngRange, rngBool } from './random.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function goalCenter(teamKey) {
  return { x: TEAMS[teamKey].attackX, y: CFG.CY };
}

// ---- Target rekan setim --------------------------------------------------
// target = home digeser ke arah bola: tx = hx + (bx-hx)*0,25,
// ty = hy + (by-hy)*0,15 (shift-Y kecil supaya tim menjaga lebar).
// Saat tim menguasai bola, gelandang/penyerang overlap ke depan (+60px).
export function teammateTarget(state, p) {
  const ball = state.ball;
  let tx = p.homeX + (ball.x - p.homeX) * CFG.TEAM_SHIFT_X;
  let ty = p.homeY + (ball.y - p.homeY) * CFG.TEAM_SHIFT_Y;
  if (ball.owner && ball.owner.team === p.team && (p.role === 'MF' || p.role === 'FW')) {
    tx += TEAMS[p.team].dir * CFG.OVERLAP;
  }
  return {
    x: clamp(tx, CFG.PITCH.x0 + 20, CFG.PITCH.x1 - 20),
    y: clamp(ty, CFG.PITCH.y0 + 20, CFG.PITCH.y1 - 20),
  };
}

// ---- Target bertahan -----------------------------------------------------
// 2 pemain terdekat lawan pressing pembawa bola (atau mengejar bola lepas);
// sisanya marking lawan terdekatnya / zonal kembali ke home yang digeser.
// Mengembalikan {x, y, press}: press=true berarti pemain ini pressing dan
// boleh sprint untuk menutup pembawa bola.
export function defendingTarget(state, p) {
  const ball = state.ball;
  const carrier = ball.owner;
  const mates = state.players.filter(
    (q) => q.team === p.team && q.role !== 'GK' && q !== state.controlled,
  );
  const targetPoint = carrier ? { x: carrier.x, y: carrier.y } : { x: ball.x, y: ball.y };
  const ranked = mates
    .slice()
    .sort((a, b) => dist(a.x, a.y, targetPoint.x, targetPoint.y) - dist(b.x, b.y, targetPoint.x, targetPoint.y));
  const pressers = ranked.slice(0, CFG.PRESS_COUNT);
  if (pressers.includes(p)) {
    // Pressing: kejar pembawa bola / bola lepas (dengan sedikit lead).
    // Sprint supaya bisa menutup pembawa bola yang menggiring.
    const lead = carrier ? 0.15 : 0.25;
    return {
      x: clamp(targetPoint.x + (carrier ? carrier.vx * lead : ball.vx * lead), CFG.PITCH.x0 + 16, CFG.PITCH.x1 - 16),
      y: clamp(targetPoint.y + (carrier ? carrier.vy * lead : ball.vy * lead), CFG.PITCH.y0 + 16, CFG.PITCH.y1 - 16),
      press: true,
    };
  }
  // Marking: dekati lawan terdekat bila cukup dekat, kalau tidak zonal.
  let nearestOpp = null;
  let bd = Infinity;
  for (const q of state.players) {
    if (q.team === p.team) continue;
    const d = dist(p.x, p.y, q.x, q.y);
    if (d < bd) {
      bd = d;
      nearestOpp = q;
    }
  }
  if (nearestOpp && bd < 120) {
    return { x: nearestOpp.x, y: nearestOpp.y, press: false };
  }
  const t = teammateTarget(state, p);
  return { x: t.x, y: t.y, press: false };
}

// ---- Pilihan target operan -----------------------------------------------
// Rekan yang paling terbuka di depan: maju ke arah gawang lawan + jauh dari
// lawan terdekatnya. Mengembalikan pemain target atau null.
export function choosePassTarget(state, carrier) {
  const team = TEAMS[carrier.team];
  let best = null;
  let bestScore = -Infinity;
  for (const q of state.players) {
    if (q.team !== carrier.team || q === carrier) continue;
    const d = dist(carrier.x, carrier.y, q.x, q.y);
    if (d < 30 || d > 520) continue;
    // Seberapa maju rekan ini ke arah gawang lawan (relatif terhadap carrier).
    const forward = (q.x - carrier.x) * team.dir;
    // Keterbukaan: jarak ke lawan terdekat dari rekan.
    let nearestOpp = Infinity;
    for (const o of state.players) {
      if (o.team === carrier.team) continue;
      nearestOpp = Math.min(nearestOpp, dist(q.x, q.y, o.x, o.y));
    }
    const openness = Math.min(nearestOpp, 200);
    // Keterbukaan lebih berat daripada posisi maju: operan ke rekan yang
    // bebas (walau sedikit di belakang) tetap lebih baik daripada menggiring
    // ke tengah kerumunan. Rekan yang jauh di depan tetap dihargai.
    const score = forward * 1.0 + openness * 0.9 - Math.abs(q.y - carrier.y) * 0.1;
    if (score > bestScore) {
      bestScore = score;
      best = q;
    }
  }
  // Oper bila targetnya cukup bagus (bebas dan/atau maju); kalau tidak,
  // carrier lebih baik menggiring sendiri.
  if (best && bestScore > 20) return best;
  return null;
}

// ---- Keputusan carrier ---------------------------------------------------
// Dievaluasi tiap 0,25 dtk. Tembak bila dekat gawang (atau gelandang/bek
// dari jarak menengah dengan peluang 0,6) dan sudut ke gawang cukup; oper
// bila ada rekan lebih terbuka di depan; kalau tidak, giring ke gawang.
// Tembakan jarak <120px dari gawang SELALU diizinkan (gate ownedTime hanya
// untuk operan, bukan tembakan — first-time finish diizinkan).
export function decideCarrier(state, player) {
  const rng = state.rng;
  const team = TEAMS[player.team];
  const gx = team.attackX;
  const gy = CFG.CY;
  const dGoal = dist(player.x, player.y, gx, gy);
  const isMid = player.role === 'MF' || player.role === 'DF';
  const range = CFG.SHOOT_RANGE + (isMid ? CFG.MID_EXTRA_RANGE : 0);

  // Sudut mulut gawang dari posisi pemain: makin dekat, makin lebar.
  const a1 = Math.atan2(CFG.GOAL_MOUTH_TOP - player.y, gx - player.x);
  const a2 = Math.atan2(CFG.GOAL_MOUTH_BOTTOM - player.y, gx - player.x);
  const mouthAngle = Math.abs(a2 - a1);
  const angleOk = mouthAngle > 0.3;

  // Power tembakan: makin jauh, makin keras.
  const power = clamp(0.45 + (dGoal / 600) * 0.45, 0.35, 1);

  if (dGoal < CFG.CLOSE_SHOT_DIST) {
    return { action: 'shoot', power: Math.max(power, 0.6) };
  }
  if (dGoal < range && angleOk) {
    if (!isMid || rngBool(rng, CFG.MID_SHOOT_CHANCE)) {
      return { action: 'shoot', power };
    }
  }
  // Operan: bila ada rekan yang terbuka, oper dengan peluang 0,35 per
  // evaluasi — cukup sering untuk mengalirkan bola, cukup jarang supaya
  // carrier kadang tetap menggiring menembus pertahanan.
  const pass = choosePassTarget(state, player);
  if (pass && rngBool(rng, 0.35)) {
    return { action: 'pass', target: pass };
  }
  return {
    action: 'dribble',
    tx: gx,
    ty: gy + (player.y - gy) * 0.15,
    // Menggiring TANPA sprint: sprint membuat pembawa bola mustahil dikejar
    // presser (yang berlari sama cepatnya dari belakang) sehingga serangan
    // selalu berakhir tembakan. Tanpa sprint, pressing bisa merebut bola.
    sprint: false,
  };
}

// ---- Kiper ---------------------------------------------------------------
// Berdiri di garis gawang (18px ke dalam lapangan), y mengikuti bola
// (clamp dalam mulut +/-40). Saat tembakan datang (bola lepas, >300 px/s,
// menuju gawangnya, jarak <420px): diving ke titik potong di garis gawang
// dengan error penilaian +/-110px, kecepatan 470 px/dtk, BERHENTI di titik
// potong (jangan overshoot). Parry sendiri dicek di world.js SEBELUM trap.
export function updateGoalkeeper(state, gk, dt) {
  const team = TEAMS[gk.team];
  const defendX = team.defendX;
  const inward = gk.team === 'red' ? 1 : -1; // ke dalam lapangan
  const lineX = defendX + inward * 18;
  const ball = state.ball;

  const ballSpd = Math.hypot(ball.vx, ball.vy);
  const headingToGoal =
    (gk.team === 'red' && ball.vx < 0) || (gk.team === 'blue' && ball.vx > 0);
  const distToLine = Math.abs(ball.x - defendX);

  // Prediksi titik potong bola di garis gawang (lintasan lurus).
  let threat = false;
  let crossY = CFG.CY;
  if (!ball.owner && ballSpd > CFG.KEEPER_THREAT_SPEED && headingToGoal && distToLine < CFG.KEEPER_THREAT_DIST) {
    if (Math.abs(ball.vx) > 1) {
      const t = (defendX - ball.x) / ball.vx;
      if (t > 0 && t < 2) {
        crossY = ball.y + ball.vy * t;
        if (crossY > CFG.GOAL_MOUTH_TOP - 80 && crossY < CFG.GOAL_MOUTH_BOTTOM + 80) {
          threat = true;
        }
      }
    }
  }

  if (threat) {
    // Bila titik potong sudah dekat dengan posisi kiper (<=35px), kiper
    // TIDAK perlu diving: ia cukup mengikuti bola (y mengikuti bola yang
    // sedang melayang ke arah gawang) dan menepis saat bola tiba. Diving
    // hanya untuk titik potong yang jauh — di sanalah error penilaian
    // +/-110px membuat tembakan bagus tetap bisa gol.
    if (Math.abs(crossY - gk.y) > 35) {
      if (!gk.diving) {
        // Mulai diving: titik potong + error penilaian acak.
        const err = rngRange(state.rng, -CFG.KEEPER_DIVE_ERROR, CFG.KEEPER_DIVE_ERROR);
        gk.diveX = lineX;
        gk.diveY = clamp(crossY + err, CFG.GOAL_MOUTH_TOP - 40, CFG.GOAL_MOUTH_BOTTOM + 40);
        gk.diving = true;
      }
      gk.diveT = 0.5; // tetap >0 selama ancaman masih ada
      // Terbang ke titik potong dengan 470 px/dtk, berhenti tepat di sana.
      const dx = gk.diveX - gk.x;
      const dy = gk.diveY - gk.y;
      const d = Math.hypot(dx, dy);
      const step = CFG.KEEPER_DIVE_SPEED * dt;
      if (d <= step + 1) {
        gk.x = gk.diveX;
        gk.y = gk.diveY;
        gk.vx = 0;
        gk.vy = 0;
      } else {
        gk.vx = (dx / d) * CFG.KEEPER_DIVE_SPEED;
        gk.vy = (dy / d) * CFG.KEEPER_DIVE_SPEED;
        gk.x += gk.vx * dt;
        gk.y += gk.vy * dt;
      }
      gk.sprinting = false;
      return;
    }
    // Ancaman dekat: ikuti bola (tanpa diving).
    if (gk.diving) {
      gk.diving = false;
      gk.diveT = 0;
    }
    const homeY = clamp(ball.y, CFG.GOAL_MOUTH_TOP - 40, CFG.GOAL_MOUTH_BOTTOM + 40);
    const dx = lineX - gk.x;
    const dy = homeY - gk.y;
    const d = Math.hypot(dx, dy);
    if (d < 2) {
      gk.vx = 0;
      gk.vy = 0;
    } else {
      const s = CFG.PLAYER_SPEED;
      gk.vx = (dx / d) * s;
      gk.vy = (dy / d) * s;
    }
    gk.sprinting = false;
    return;
  }

  // Tidak ada ancaman: kembali ke posisi dasar.
  if (gk.diving) {
    gk.diving = false;
    gk.diveT = 0;
  }
  if (gk.diveT > 0) gk.diveT -= dt;
  const homeY = clamp(ball.y, CFG.GOAL_MOUTH_TOP - 40, CFG.GOAL_MOUTH_BOTTOM + 40);
  const dx = lineX - gk.x;
  const dy = homeY - gk.y;
  const d = Math.hypot(dx, dy);
  if (d < 2) {
    gk.vx = 0;
    gk.vy = 0;
  } else {
    const s = CFG.PLAYER_SPEED;
    gk.vx = (dx / d) * s;
    gk.vy = (dy / d) * s;
  }
  gk.sprinting = false;
}

// ---- Autopilot MERAH -----------------------------------------------------
// Pemain MERAH yang dikontrol digerakkan seolah pemain manusia yang agresif:
// giring/oper/tembak seperti AI carrier bila membawa bola, kejar bola bila
// tidak. Mengembalikan frame input yang sama bentuknya dengan Input.pollFrame.
export function autopilotControl(state, dt) {
  const me = state.controlled;
  if (!me) return { mx: 0, my: 0, sprint: false, pass: false, shoot: false, shootPower: 0, clicks: [] };
  const ball = state.ball;
  const out = { mx: 0, my: 0, sprint: false, pass: false, shoot: false, shootPower: 0.7, clicks: [] };

  const moveTo = (tx, ty, sprint) => {
    const dx = tx - me.x;
    const dy = ty - me.y;
    const d = Math.hypot(dx, dy);
    if (d < 3) return;
    out.mx = dx / d;
    out.my = dy / d;
    out.sprint = !!sprint;
  };

  if (ball.owner === me) {
    // Carrier: evaluasi keputusan tiap 0,25 dtk (gate operan 0,2 dtk).
    me.decideT -= dt;
    if (me.decideT <= 0) {
      me.decideT = CFG.DECIDE_INTERVAL;
      me.plan = decideCarrier(state, me);
    }
    const plan = me.plan;
    if (plan && plan.action === 'shoot') {
      out.shoot = true;
      out.shootPower = plan.power;
      me.plan = null;
    } else if (plan && plan.action === 'pass' && plan.target) {
      if (me.ownedTime >= CFG.PASS_GATE) {
        out.pass = true;
        out.passTarget = plan.target;
        me.plan = null;
      } else {
        moveTo(plan.target.x, plan.target.y, false);
      }
    } else if (plan && plan.action === 'dribble') {
      moveTo(plan.tx, plan.ty, plan.sprint);
    }
    return out;
  }

  if (ball.owner && ball.owner.team === 'red') {
    // Rekan membawa bola: dukung dari posisi formasi.
    const t = teammateTarget(state, me);
    moveTo(t.x, t.y, false);
    return out;
  }

  // Bola lepas atau dikuasai BIRU: kejar bola / pressing pembawa bola.
  const target = ball.owner ? ball.owner : ball;
  const lead = ball.owner ? 0.15 : 0.25;
  const tx = target.x + (ball.owner ? ball.owner.vx * lead : ball.vx * lead);
  const ty = target.y + (ball.owner ? ball.owner.vy * lead : ball.vy * lead);
  const dBall = dist(me.x, me.y, ball.x, ball.y);
  moveTo(tx, ty, dBall > 150);
  return out;
}
