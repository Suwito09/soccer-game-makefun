// Liga Kampung — make.fun "Best Soccer Game" entry program (Node 22, standard library only).
// Copies this repository's game/ and screenshots/ to the output directory and writes
// outputDir/dossier.json with the vendored make.fun library.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output.

import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Copy a directory tree to `dest`, entries in sorted path order; plain files and directories only. */
function copyTree(src: string, dest: string): void {
  const st = lstatSync(src);
  if (st.isSymbolicLink()) throw new Error(`${src}: a symbolic link (only plain files and directories are copied)`);
  if (!st.isDirectory()) throw new Error(`${src}: not a directory`);
  mkdirSync(dest, { recursive: true });
  const entries = readdirSync(src, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const from = join(src, entry.name);
    const to = join(dest, entry.name);
    const entryStat = lstatSync(from);
    if (entryStat.isSymbolicLink()) throw new Error(`${from}: a symbolic link (only plain files and directories are copied)`);
    if (entryStat.isDirectory()) copyTree(from, to);
    else if (entryStat.isFile()) copyFileSync(from, to);
    else throw new Error(`${from}: not a plain file or directory`);
  }
}

// The scorer's own caps: only text_max_bytes shapes the bytes; the others refuse an entry the
// scorer would refuse (more than 4 screenshots or one over 256 KiB; more than 993 files in game/
// or 48 MiB of game files in all).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
};

// Start from a clean hand-in: a previous run's game/, screenshots/, dossier.json or
// refusal-report.json must not leak into this one, so two runs write the same bytes.
mkdirSync(out, { recursive: true });
for (const name of ['game', 'screenshots', 'dossier.json', 'refusal-report.json']) {
  const target = join(out, name);
  if (existsSync(target)) rmSync(target, { recursive: true, force: true });
}

try {
  copyTree(join(here, 'game'), join(out, 'game'));
  copyTree(join(here, 'screenshots'), join(out, 'screenshots'));
} catch (err) {
  console.error(`main.ts: cannot copy the entry: ${(err as Error).message}`);
  process.exit(1);
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  const error = err as Error;
  const limit = (err as { limit?: unknown }).limit;
  const report: { ok: false; error: string; limit?: string } = { ok: false, error: error.message };
  if (typeof limit === 'string') report.limit = limit;
  try {
    writeFileSync(join(out, 'refusal-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  } catch {
    // The output directory itself is unusable; the message below still says why.
  }
  console.error(`main.ts: no dossier.json written: ${error.message}`);
  process.exit(1);
}

console.log('dossier.json written to ' + out);
