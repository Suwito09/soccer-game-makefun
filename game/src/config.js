// Liga Kampung — config.js
// Semua konstanta tuning & layout dalam satu tempat. Angka-angka fisika/rules
// di bawah ini adalah hasil tuning dan tidak boleh diubah sembarangan.

export const CFG = {
  // Kanvas & lapangan (piksel, koordinat kanvas)
  W: 1280,
  H: 720,
  STAND_TOP: 78, // tribun atas: y 0..78
  STAND_BOTTOM: 642, // tribun bawah: y 642..720
  PITCH: { x0: 70, y0: 92, x1: 1210, y1: 628 },
  CX: 640,
  CY: 360,
  GOAL_MOUTH_TOP: 285,
  GOAL_MOUTH_BOTTOM: 435,
  GOAL_DEPTH: 24,
  GOAL_LINE_LEFT: 70,
  GOAL_LINE_RIGHT: 1210,

  // Waktu
  MATCH_LEN: 120, // pertandingan 2:00
  GOAL_CELEBRATE: 2, // selebrasi gol 2 detik
  DT: 1 / 60, // fixed timestep

  // Pemain
  PLAYER_R: 16,
  PLAYER_SPEED: 210, // px/detik
  SPRINT_MUL: 1.45,
  STAMINA_MAX: 100,
  SPRINT_DRAIN: 30, // per detik
  STAMINA_REGEN: 12, // per detik saat tidak sprint
  LOW_STAMINA: 25,
  LOW_STAMINA_SPEED: 0.8,

  // Bola
  BALL_R: 10,
  BALL_FRICTION: 0.55, // kecepatan *= exp(-0.55*dt) saat bola lepas
  DRIBBLE_OFFSET: 20, // bola menempel 20px di depan pembawa
  PASS_SPEED: 470,
  PASS_GATE: 0.2, // tidak boleh operan langsung setelah menerima bola
  PASS_LOCKOUT: 0.15, // lockout trap untuk non-target setelah operan
  CLOSE_PASS_DIST: 90, // operan terlalu dekat -> pelan
  CLOSE_PASS_SPEED: 200,
  TRAP_SPEED: 300, // bola hanya bisa ditangkap bila < 300 px/s
  TRAP_DIST: 20,
  TACKLE_DIST: 22,
  TACKLE_TIME: 0.6, // lawan menempel 0,6 dtk -> rebut bola

  // Tembakan
  SHOT_MIN_SPEED: 480,
  SHOT_MAX_SPEED: 900, // speed = MIN + (MAX-MIN) * power
  SHOT_VZ_MAX: 260, // vz awal tembakan melambung
  SHOT_GRAVITY: 900, // px/detik^2
  SHOT_AIM_SPREAD: 50, // sebaran titik bidik di garis gawang (dari tengah)
  SHOOT_RANGE: 260, // jarak tembak carrier
  MID_EXTRA_RANGE: 80, // gelandang/bek boleh tembak dari +80px
  MID_SHOOT_CHANCE: 0.6, // peluang per evaluasi (tiap 0,25 dtk)
  CLOSE_SHOT_DIST: 120, // tembakan <120px dari gawang selalu diizinkan
  DECIDE_INTERVAL: 0.25, // carrier mengevaluasi tiap 0,25 dtk

  // Kiper
  KEEPER_DIVE_SPEED: 470,
  KEEPER_DIVE_ERROR: 110, // error penilaian titik potong (+/- px)
  KEEPER_THREAT_DIST: 420, // tembakan mengancam bila jarak < 420px
  KEEPER_THREAT_SPEED: 300,
  PARRY_DIST: 30, // bola dalam 30px dari kiper saat tembakan -> tepis

  // AI posisi
  PRESS_COUNT: 2, // 2 pemain terdekat pressing pembawa bola
  TEAM_SHIFT_X: 0.25, // rekan: home digeser ke arah bola
  TEAM_SHIFT_Y: 0.15, // shift-Y kecil supaya tim menjaga lebar
  OVERLAP: 60, // gelandang/penyerang overlap ke depan saat tim menguasai bola

  // Efek
  TRAIL_MAX: 24, // panjang trail operan (titik)
  TRAIL_TIME: 0.5, // durasi trail (detik)
  TRAIL_SPEED: 200, // trail muncul bila bola lepas > 200 px/s
  SPEED_LINES: 480, // garis kecepatan bila tembakan > 480 px/s
};

// Tim: MERAH menyerang kanan (x=1210), BIRU menyerang kiri (x=70).
export const TEAMS = {
  red: {
    key: 'red',
    name: 'MERAH',
    color: '#DD2222',
    light: '#FF5555',
    attackX: 1210,
    defendX: 70,
    dir: 1,
  },
  blue: {
    key: 'blue',
    name: 'BIRU',
    color: '#2277DD',
    light: '#5599FF',
    attackX: 70,
    defendX: 1210,
    dir: -1,
  },
};

// Formasi 5v5. fx/fy = fraksi lapangan dari kiri/atas lapangan (MERAH).
// BIRU = cermin horizontal (1 - fx).
export const FORMATION = [
  { num: 1, role: 'GK', fx: 0.05, fy: 0.5 },
  { num: 2, role: 'DF', fx: 0.2, fy: 0.28 },
  { num: 5, role: 'MF', fx: 0.38, fy: 0.62 },
  { num: 8, role: 'MF', fx: 0.42, fy: 0.3 },
  { num: 9, role: 'FW', fx: 0.55, fy: 0.5 },
];

// Posisi home (piksel) untuk satu slot formasi dan satu tim.
export function homePos(teamKey, slot) {
  const fx = teamKey === 'red' ? slot.fx : 1 - slot.fx;
  return {
    x: CFG.PITCH.x0 + fx * (CFG.PITCH.x1 - CFG.PITCH.x0),
    y: CFG.PITCH.y0 + slot.fy * (CFG.PITCH.y1 - CFG.PITCH.y0),
  };
}
