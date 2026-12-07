// Liga Kampung — random.js
// RNG deterministik mulberry32: SEMUA keacakan simulasi berasal dari sini.
// Jangan pernah pakai Date.now / Math.random di simulasi — staging screenshot
// dan soak harus menghasilkan match yang sama untuk seed yang sama.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Bilangan acak dalam [min, max).
export function rngRange(rng, min, max) {
  return min + rng() * (max - min);
}

// Satu elemen acak dari array.
export function rngPick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

// Bilangan bulat acak dalam [min, max].
export function rngInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

// Boolean acak: true dengan peluang p (0..1). Satu tarikan RNG, sama
// seperti rng() < p, tapi terbaca sebagai "peluang" di call-site.
export function rngBool(rng, p) {
  return rng() < p;
}
