// Liga Kampung — render.js
// Menggambar SEMUA ke canvas 1280x720: tribun+crowd, lapangan+garis,
// gawang+jaring, pemain+nomor+cincin emas+bar stamina, bola+trail+speed
// lines+bayangan, papan skor, hint bar, banner GOOOL!, confetti, dan
// overlay title/pause/full-time. Semua teks harus muat tanpa overlap.

import { CFG, TEAMS } from './config.js';
import { mulberry32, rngRange } from './random.js';
import { fmtClock, fmtTime } from './world.js';

// Crowd tribun: titik warna dengan posisi tetap (seed tetap, deterministik).
const CROWD_COLORS = ['#FFD23F', '#FF6B6B', '#6BCBFF', '#7CFC98', '#FF9F43', '#E0E0E0', '#C77DFF'];
function buildCrowd() {
  const rng = mulberry32(20261207);
  const dots = [];
  for (let i = 0; i < 520; i++) {
    dots.push({
      x: rngRange(rng, 8, 1272),
      y: rngRange(rng, 10, 68),
      c: CROWD_COLORS[Math.floor(rng() * CROWD_COLORS.length)],
      ph: rngRange(rng, 0, Math.PI * 2),
      s: rngRange(rng, 2, 4),
    });
  }
  for (let i = 0; i < 520; i++) {
    dots.push({
      x: rngRange(rng, 8, 1272),
      y: rngRange(rng, 652, 712),
      c: CROWD_COLORS[Math.floor(rng() * CROWD_COLORS.length)],
      ph: rngRange(rng, 0, Math.PI * 2),
      s: rngRange(rng, 2, 4),
    });
  }
  return dots;
}
const CROWD = buildCrowd();

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCrowd(ctx, state) {
  const cheer = state.crowdCheer;
  for (const d of CROWD) {
    let y = d.y;
    if (cheer > 0) {
      // Bersorak: melompat (offset y acak naik).
      y -= cheer * (4 + 6 * Math.abs(Math.sin(state.time * 9 + d.ph)));
    }
    ctx.fillStyle = d.c;
    ctx.fillRect(d.x, y, d.s, d.s);
  }
}

function drawPitch(ctx) {
  const P = CFG.PITCH;
  // Rumput hijau + garis-garis vertikal belang.
  ctx.fillStyle = '#2E8B47';
  ctx.fillRect(P.x0, P.y0, P.x1 - P.x0, P.y1 - P.y0);
  const stripeW = (P.x1 - P.x0) / 10;
  for (let i = 0; i < 10; i += 2) {
    ctx.fillStyle = '#2A7F41';
    ctx.fillRect(P.x0 + i * stripeW, P.y0, stripeW, P.y1 - P.y0);
  }
  // Garis lapangan putih.
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 3;
  ctx.strokeRect(P.x0, P.y0, P.x1 - P.x0, P.y1 - P.y0);
  // Garis tengah + lingkaran tengah.
  ctx.beginPath();
  ctx.moveTo(CFG.CX, P.y0);
  ctx.lineTo(CFG.CX, P.y1);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(CFG.CX, CFG.CY, 80, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(CFG.CX, CFG.CY, 4, 0, Math.PI * 2);
  ctx.fill();
  // Kotak penalti (kedalaman 130, tinggi 300) + kotak gawang (55 x 180).
  ctx.strokeRect(P.x0, 210, 130, 300);
  ctx.strokeRect(P.x1 - 130, 210, 130, 300);
  ctx.strokeRect(P.x0, 270, 55, 180);
  ctx.strokeRect(P.x1 - 55, 270, 55, 180);
  // Titik penalti.
  ctx.beginPath();
  ctx.arc(165, CFG.CY, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(1115, CFG.CY, 4, 0, Math.PI * 2);
  ctx.fill();
  // Busur sudut r=12.
  ctx.beginPath();
  ctx.arc(P.x0, P.y0, 12, 0, Math.PI / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(P.x1, P.y0, 12, Math.PI / 2, Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(P.x0, P.y1, 12, -Math.PI / 2, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(P.x1, P.y1, 12, Math.PI, Math.PI * 1.5);
  ctx.stroke();
}

function drawGoal(ctx, left) {
  const x0 = left ? 46 : 1210;
  const y0 = CFG.GOAL_MOUTH_TOP;
  const y1 = CFG.GOAL_MOUTH_BOTTOM;
  // Jaring: garis-garis tipis.
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1;
  for (let x = x0; x <= x0 + 24; x += 6) {
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y1);
    ctx.stroke();
  }
  for (let y = y0; y <= y1; y += 10) {
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + 24, y);
    ctx.stroke();
  }
  // Rangka gawang putih.
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.strokeRect(x0, y0, 24, y1 - y0);
  // Tiang.
  ctx.fillStyle = '#FFFFFF';
  const postX = left ? 70 : 1210;
  ctx.beginPath();
  ctx.arc(postX, y0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(postX, y1, 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawBall(ctx, state) {
  const ball = state.ball;
  const spd = Math.hypot(ball.vx, ball.vy);
  // Trail operan: garis tebal, alpha maks 0,85.
  if (!ball.owner && ball.trail.length > 1 && spd > CFG.TRAIL_SPEED) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < ball.trail.length; i++) {
      const a = (i / ball.trail.length) * 0.85;
      ctx.strokeStyle = 'rgba(255,255,255,' + a.toFixed(2) + ')';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(ball.trail[i - 1].x, ball.trail[i - 1].y);
      ctx.lineTo(ball.trail[i].x, ball.trail[i].y);
      ctx.stroke();
    }
  }
  // Bayangan elips di bawah bola: bergeser + mengecil saat melambung.
  const z = ball.z;
  const shScale = Math.max(0.35, 1 - z / 450);
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  ctx.ellipse(ball.x, ball.y + 4 + z * 0.12, 11 * shScale, 4.5 * shScale, 0, 0, Math.PI * 2);
  ctx.fill();
  // Garis kecepatan saat tembakan keras.
  if (!ball.owner && spd > CFG.SPEED_LINES) {
    const ux = ball.vx / spd;
    const uy = ball.vy / spd;
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const off = (i - 2) * 9;
      const px = -ux * (26 + i * 7) - uy * off;
      const py = -uy * (26 + i * 7) + ux * off;
      ctx.beginPath();
      ctx.moveTo(ball.x + px, ball.y - z + py);
      ctx.lineTo(ball.x + px - ux * 16, ball.y - z + py - uy * 16);
      ctx.stroke();
    }
  }
  // Bola: putih, outline gelap, titik hitam di tengah (supaya terbaca).
  const by = ball.y - z;
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#222222';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(ball.x, by, CFG.BALL_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#222222';
  ctx.beginPath();
  ctx.arc(ball.x, by, 2.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawPlayer(ctx, p) {
  const team = TEAMS[p.team];
  // Cincin emas + bar stamina untuk pemain yang dikontrol.
  if (p.controlled) {
    ctx.strokeStyle = '#FFD23F';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 20, 0, Math.PI * 2);
    ctx.stroke();
    const bw = 36;
    const bh = 5;
    const bx = p.x - bw / 2;
    const by = p.y - 30;
    const frac = p.stamina / 100;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.fillStyle = frac > 0.5 ? '#3ECF6E' : frac >= 0.25 ? '#FFD23F' : '#FF4444';
    ctx.fillRect(bx, by, bw * frac, bh);
  }
  // Jersey lingkaran + outline gelap + nomor.
  ctx.fillStyle = team.color;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(p.x, p.y, CFG.PLAYER_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(p.num), p.x, p.y + 0.5);
}

function drawScoreBug(ctx, state) {
  const x = 490;
  const y = 8;
  const w = 300;
  const h = 60;
  ctx.fillStyle = 'rgba(8,10,18,0.88)';
  roundRect(ctx, x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  roundRect(ctx, x, y, w, h, 14);
  ctx.stroke();
  // Baris 1: MERAH <skor> BIRU.
  ctx.font = 'bold 22px sans-serif';
  ctx.textBaseline = 'middle';
  const redName = 'MERAH';
  const blueName = 'BIRU';
  const mid = '  ' + state.score.red + ' - ' + state.score.blue + '  ';
  const wRed = ctx.measureText(redName).width;
  const wMid = ctx.measureText(mid).width;
  const wBlue = ctx.measureText(blueName).width;
  let cx = 640 - (wRed + wMid + wBlue) / 2;
  ctx.textAlign = 'left';
  ctx.fillStyle = TEAMS.red.light;
  ctx.fillText(redName, cx, 36);
  cx += wRed;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(mid, cx, 36);
  cx += wMid;
  ctx.fillStyle = TEAMS.blue.light;
  ctx.fillText(blueName, cx, 36);
  // Baris 2: jam / FULL-TIME (tanpa label BABAK).
  ctx.font = '18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(state.phase === 'fulltime' ? 'FULL-TIME' : fmtClock(state.clockLeft), 640, 58);
}

function drawHintBar(ctx) {
  const text = 'WASD/Panah Gerak  •  J Oper  •  K Tembak (tahan = power)  •  L Sprint  •  P Jeda  •  M Suara  •  R Ulang';
  ctx.font = '14px sans-serif';
  const w = ctx.measureText(text).width + 36;
  const x = 640 - w / 2;
  const y = 682;
  ctx.fillStyle = 'rgba(8,10,18,0.6)';
  roundRect(ctx, x, y, w, 30, 15);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 640, y + 15.5);
}

function drawConfetti(ctx, state) {
  for (const c of state.confetti) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.size / 2, -c.size / 3, c.size, c.size * 0.66);
    ctx.restore();
  }
}

function drawGoalBanner(ctx, state) {
  const pop = 1 + 0.25 * Math.max(0, Math.sin((CFG.GOAL_CELEBRATE - state.goalTimer) * 6));
  ctx.save();
  ctx.translate(640, 300);
  ctx.scale(pop, pop);
  ctx.font = 'bold 92px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.strokeText('GOOOL!', 0, 0);
  ctx.fillStyle = '#FFD23F';
  ctx.fillText('GOOOL!', 0, 0);
  ctx.restore();
  const last = state.scorers[state.scorers.length - 1];
  if (last) {
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    const label = TEAMS[last.team].name + ' #' + last.num + '  •  ' + fmtTime(last.timeElapsed);
    ctx.strokeText(label, 640, 372);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(label, 640, 372);
  }
}

function drawTitleOverlay(ctx, state) {
  ctx.fillStyle = 'rgba(4,8,6,0.62)';
  ctx.fillRect(0, 0, CFG.W, CFG.H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFD23F';
  ctx.font = 'bold 76px sans-serif';
  ctx.fillText('LIGA KAMPUNG', 640, 218);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '24px sans-serif';
  ctx.fillText('Street Soccer 5 lawan 5  •  2 menit  •  Siapa paling kampung, dia menang', 640, 272);
  ctx.font = '19px sans-serif';
  const lines = [
    'WASD / Panah — Gerak      J / Spasi — Operan      Klik mouse — Oper ke titik itu',
    'K / X — Tembakan (tahan = power)      L / Shift — Sprint (kuras stamina)',
    'P — Jeda      M — Suara      R — Ulang',
  ];
  lines.forEach((ln, i) => ctx.fillText(ln, 640, 336 + i * 30));
  const blink = Math.sin(state.time * 4) > -0.2;
  if (blink) {
    ctx.font = 'bold 26px sans-serif';
    ctx.fillStyle = '#FFD23F';
    ctx.fillText('TEKAN ENTER UNTUK MULAI', 640, 470);
  }
  ctx.font = '16px sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText('Di belakang layar ini, pertandingan demo sedang berjalan.', 640, 520);
}

function drawPauseOverlay(ctx) {
  ctx.fillStyle = 'rgba(4,8,6,0.6)';
  ctx.fillRect(0, 0, CFG.W, CFG.H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 64px sans-serif';
  ctx.fillText('JEDA', 640, 330);
  ctx.font = '22px sans-serif';
  ctx.fillText('Tekan P untuk lanjut main', 640, 392);
}

function drawFulltimeOverlay(ctx, state) {
  ctx.fillStyle = 'rgba(4,8,6,0.72)';
  ctx.fillRect(0, 0, CFG.W, CFG.H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFD23F';
  ctx.font = 'bold 58px sans-serif';
  ctx.fillText('FULL-TIME', 640, 148);
  ctx.font = 'bold 42px sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(
    'MERAH ' + state.score.red + ' - ' + state.score.blue + ' BIRU',
    640,
    212,
  );
  // Daftar pencetak gol di atas pil gelap supaya tidak bentrok dengan
  // pemain di belakang overlay.
  ctx.font = '21px sans-serif';
  const startY = 268;
  const listH = state.scorers.length * 28 + 18;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  roundRect(ctx, 640 - 190, startY - 24, 380, listH, 12);
  ctx.fill();
  state.scorers.forEach((s, i) => {
    ctx.fillStyle = TEAMS[s.team].light;
    ctx.fillText(
      TEAMS[s.team].name + ' #' + s.num + '  •  ' + fmtTime(s.timeElapsed),
      640,
      startY + i * 28,
    );
  });
  const statsY = startY + state.scorers.length * 28 + 18;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '20px sans-serif';
  ctx.fillText(
    'Operan ' + state.stats.passes + '   •   Tembakan ' + state.stats.shots + '   •   Penyelamatan ' + state.stats.saves,
    640,
    statsY,
  );
  const blink = Math.sin(state.time * 4) > -0.2;
  if (blink) {
    ctx.font = 'bold 24px sans-serif';
    ctx.fillStyle = '#FFD23F';
    ctx.fillText('TEKAN R UNTUK MAIN LAGI', 640, statsY + 52);
  }
}

export function drawGame(ctx, state) {
  ctx.save();
  // Screen shake (deterministik dari state.time).
  if (state.shake > 0.2) {
    const s = state.shake;
    ctx.translate(
      Math.sin(state.time * 47) * s * 0.5,
      Math.cos(state.time * 39) * s * 0.5,
    );
  }
  // Tribun + crowd.
  ctx.fillStyle = '#18251C';
  ctx.fillRect(0, 0, CFG.W, CFG.STAND_TOP);
  ctx.fillRect(0, CFG.STAND_BOTTOM, CFG.W, CFG.H - CFG.STAND_BOTTOM);
  drawCrowd(ctx, state);
  // Lapangan.
  drawPitch(ctx);
  drawGoal(ctx, true);
  drawGoal(ctx, false);
  // Pemain (kiper terakhir supaya tidak tertutup? urutan biasa saja).
  for (const p of state.players) drawPlayer(ctx, p);
  drawBall(ctx, state);
  drawConfetti(ctx, state);
  ctx.restore();

  // HUD di atas segalanya (tidak ikut shake).
  drawScoreBug(ctx, state);
  if (state.screen !== 'title') drawHintBar(ctx);
  if (state.phase === 'goal') drawGoalBanner(ctx, state);
  if (state.screen === 'title') drawTitleOverlay(ctx, state);
  if (state.phase === 'pause') drawPauseOverlay(ctx);
  if (state.phase === 'fulltime') drawFulltimeOverlay(ctx, state);
}
