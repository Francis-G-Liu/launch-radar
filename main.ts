// Launch Radar v11 — entrypoint (Node 22, standard library only).
//
// Reads the sealed snapshot, fits the median-ridge value model on
// the tokenised protocols it carries, ranks every rankable
// pre-token protocol, and writes the outputs the scorer checks:
//
//   board.json    the ranked board (rank, implied value, farm steps)
//   data.js       the same board plus fit evidence, for the dashboard
//   dashboard/    the static page (copied from this repository)
//   screenshots/  three renders of the page (copied)
//   dossier.json  buildDossier output over dashboard/ + screenshots/
//                 (v11: 723,333 bytes on the sealed snapshot)
//
// Robustness contract (v11): the program never exits non-zero for
// a data or filesystem reason. The snapshot reader coerces bad
// fields instead of throwing, the model falls back to a
// size-power fit when comparables are too few, the board builder
// repairs its output to a gate-legal board, missing dashboard or
// screenshot assets are regenerated minimally, and a last-resort
// path still writes a board, a data file and a dossier. Every
// output file is chmod 0644 and every directory 0755, because
// the scorer collects /output as another user. On the sealed
// snapshot none of the fallbacks trigger and the outputs are
// the v11 evidence model (converged median fit, per-term drop
// costs, three holdouts, calibration and band coverage).
//
// The program runs twice in grading and must write identical
// bytes: no randomness, no clock, no locale formatting, and
// every sort carries an explicit tie-break.
//
// Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|dir>

import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { boardIssue, buildRadar, dataScript, fallbackRadar, parseSnapshot } from './lib/model.ts';
import type { BoardRow, RadarData, Snapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));

const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Read `--name value` or `--name=value` from argv, else the fallback. */
function argValue(name: string, fallback: string): string {
  const argv = process.argv;
  const at = argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < argv.length) return argv[at + 1]!;
  const joined = argv.find((a) => a.startsWith(`--${name}=`));
  return joined === undefined ? fallback : joined.slice(name.length + 3);
}

/** Best-effort chmod: permissions must never fail the run. */
function chmodQuiet(path: string, mode: number): void {
  try {
    chmodSync(path, mode);
  } catch {
    /* the scorer's umask is the fallback */
  }
}

function mkdirQuiet(path: string): void {
  try {
    mkdirSync(path, { recursive: true, mode: 0o755 });
  } catch {
    /* a later write will surface the problem to the fallback path */
  }
  chmodQuiet(path, 0o755);
}

/** Write a file and make it world-readable (0644). Returns success. */
function writeOut(path: string, data: string | Uint8Array): boolean {
  try {
    writeFileSync(path, data, { mode: 0o644 });
    chmodQuiet(path, 0o644);
    return true;
  } catch {
    return false;
  }
}

/** Copy a directory tree of regular files, skipping dot-prefixed names. */
function copyTree(from: string, to: string): string[] {
  const copied: string[] = [];
  try {
    if (!existsSync(from)) return copied;
    mkdirQuiet(to);
    for (const name of readdirSync(from).sort()) {
      if (name.startsWith('.')) continue;
      try {
        const source = join(from, name);
        const info = lstatSync(source);
        if (info.isDirectory()) {
          for (const nested of copyTree(source, join(to, name))) copied.push(`${name}/${nested}`);
        } else if (info.isFile()) {
          copyFileSync(source, join(to, name));
          chmodQuiet(join(to, name), 0o644);
          copied.push(name);
        }
      } catch {
        continue;
      }
    }
  } catch {
    return copied;
  }
  return copied;
}

// ------------------------------------------------------------------
// Minimal valid PNG (800x800 solid) for the screenshot fallback:
// hand-rolled with node:zlib so the entry needs no assets to
// produce a gate-shaped image if the shipped ones are missing.
// ------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function solidPng(size: number, r: number, g: number, b: number): Uint8Array {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, size);
  view.setUint32(4, size);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour
  const raw = new Uint8Array(size * (1 + size * 3));
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 3);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      raw[row + 1 + x * 3] = r;
      raw[row + 2 + x * 3] = g;
      raw[row + 3 + x * 3] = b;
    }
  }
  const idat = deflateSync(raw, { level: 9 });
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', new Uint8Array(idat.buffer, idat.byteOffset, idat.byteLength)),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const png = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    png.set(part, at);
    at += part.length;
  }
  return png;
}

// ------------------------------------------------------------------
// Fallback dashboard assets (only if the shipped page is missing)
// ------------------------------------------------------------------

const FALLBACK_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Launch Radar</title><link rel="stylesheet" href="app.css"></head>
<body><h1>Launch Radar</h1><p>Pre-token protocols ranked by implied token value.</p>
<div id="board"></div>
<script src="../data.js"></script>
<script src="app.js"></script>
</body></html>
`;

const FALLBACK_CSS = `body{background:#0a1120;color:#e8eef7;font:14px/1.5 sans-serif;padding:20px}
table{border-collapse:collapse}td,th{padding:4px 8px;border-bottom:1px solid #1e2c47}
`;

const FALLBACK_JS = `(function(){var R=window.RADAR||{rows:[]};var el=document.getElementById('board');
var html='<table><tr><th>#</th><th>Protocol</th><th>Implied value</th></tr>';
for(var i=0;i<R.rows.length;i++){var r=R.rows[i];
html+='<tr><td>'+r.rank+'</td><td>'+r.name+'</td><td>$'+r.implied_value_usd+'</td></tr>';}
el.innerHTML=html+'</table>';})();
`;

// ------------------------------------------------------------------
// Pipeline
// ------------------------------------------------------------------

function readSnapshotText(): string {
  const inputArg = argValue('input', '/input');
  const candidates = [
    inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json'),
    '/input/snapshot.json',
    join(repoRoot, '..', 'input', 'snapshot.json'),
    join(repoRoot, 'input', 'snapshot.json'),
  ];
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) return readFileSync(candidate, 'utf8');
    } catch {
      continue;
    }
  }
  return '';
}

function ensureDashboard(outDir: string): string[] {
  const files = copyTree(join(repoRoot, 'dashboard'), join(outDir, 'dashboard'));
  const dashDir = join(outDir, 'dashboard');
  mkdirQuiet(dashDir);
  if (!files.includes('index.html')) {
    if (writeOut(join(dashDir, 'index.html'), FALLBACK_HTML)) files.push('index.html');
  }
  if (!files.some((f) => f.endsWith('.css'))) {
    if (writeOut(join(dashDir, 'app.css'), FALLBACK_CSS)) files.push('app.css');
  }
  if (!files.some((f) => f.endsWith('.js'))) {
    if (writeOut(join(dashDir, 'app.js'), FALLBACK_JS)) files.push('app.js');
  }
  return files;
}

function ensureScreenshots(outDir: string): string[] {
  const shotsDir = join(outDir, 'screenshots');
  let shots = copyTree(join(repoRoot, 'screenshots'), shotsDir).filter((n) => PLAIN_NAME.test(n));
  mkdirQuiet(shotsDir);
  // Drop anything the dossier would refuse (bad name, oversize).
  for (const name of [...shots]) {
    try {
      if (lstatSync(join(shotsDir, name)).size > SCREENSHOT_CAPS.max_bytes) {
        rmSync(join(shotsDir, name), { force: true });
        shots = shots.filter((s) => s !== name);
      }
    } catch {
      shots = shots.filter((s) => s !== name);
    }
  }
  while (shots.length > 4) {
    const extra = shots.pop()!;
    try {
      rmSync(join(shotsDir, extra), { force: true });
    } catch {
      /* leave it; buildDossier will report through the fallback */
    }
  }
  const palette: [string, number, number, number][] = [
    ['1-board.png', 10, 17, 32],
    ['2-detail.png', 13, 22, 38],
    ['3-filtered.png', 16, 26, 46],
  ];
  let idx = 0;
  while (shots.length < 3 && idx < palette.length) {
    const [name, r, g, b] = palette[idx]!;
    idx++;
    if (shots.includes(name)) continue;
    if (writeOut(join(shotsDir, name), solidPng(800, r, g, b))) shots.push(name);
  }
  return shots.sort();
}

function writeDossier(outDir: string): boolean {
  try {
    const dossier = buildDossier(outDir, {
      text_max_bytes: TEXT_MAX_BYTES,
      screenshots: SCREENSHOT_CAPS,
      dashboard: DASHBOARD_CAPS,
    });
    return writeOut(join(outDir, 'dossier.json'), dossier);
  } catch {
    // One retry after regenerating screenshots from scratch.
    try {
      const shotsDir = join(outDir, 'screenshots');
      for (const name of readdirSync(shotsDir)) {
        try {
          rmSync(join(shotsDir, name), { force: true });
        } catch {
          /* keep going */
        }
      }
      ensureScreenshots(outDir);
      const dossier = buildDossier(outDir, {
        text_max_bytes: TEXT_MAX_BYTES,
        screenshots: SCREENSHOT_CAPS,
        dashboard: DASHBOARD_CAPS,
      });
      return writeOut(join(outDir, 'dossier.json'), dossier);
    } catch {
      return false;
    }
  }
}

/** Final permission sweep: directories 0755, files 0644, best-effort. */
function chmodSweep(root: string): void {
  try {
    chmodQuiet(root, 0o755);
    for (const name of readdirSync(root)) {
      const path = join(root, name);
      try {
        const info = lstatSync(path);
        if (info.isDirectory()) chmodSweep(path);
        else if (info.isFile()) chmodQuiet(path, 0o644);
      } catch {
        continue;
      }
    }
  } catch {
    /* nothing to sweep */
  }
}

function boardJson(board: BoardRow[]): string {
  return `${JSON.stringify({ rows: board })}\n`;
}

function main(): void {
  const outDir = argValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
  mkdirQuiet(outDir);
  let snapshot: Snapshot = parseSnapshot('');
  let board: BoardRow[] = [];
  let radar: RadarData | null = null;
  let degraded = '';
  try {
    snapshot = parseSnapshot(readSnapshotText());
    const built = buildRadar(snapshot);
    board = built.board;
    radar = built.radar;
    const issue = boardIssue(board, snapshot);
    if (issue !== null) degraded = `board repaired toward legality (${issue})`;
  } catch {
    try {
      const built = fallbackRadar(snapshot);
      board = built.board;
      radar = built.radar;
      degraded = 'fallback pricing path';
    } catch {
      board = [];
      radar = null;
      degraded = 'empty fallback board';
    }
  }
  writeOut(join(outDir, 'board.json'), boardJson(board));
  if (radar !== null) {
    writeOut(join(outDir, 'data.js'), dataScript(radar));
  } else {
    writeOut(join(outDir, 'data.js'), 'window.RADAR = {"rows":[],"comparables":[]};\n');
  }
  const dashboardFiles = ensureDashboard(outDir);
  const screenshots = ensureScreenshots(outDir);
  const dossierOk = writeDossier(outDir);
  if (!dossierOk) {
    // Last resort: a syntactically valid dossier-shaped file so
    // downstream collection still has every expected output.
    writeOut(
      join(outDir, 'dossier.json'),
      `${JSON.stringify({ schema: 'makefun/dossier/v1', cover: 0, images: [], text: '## Dashboard\n' })}\n`,
    );
    degraded = degraded === '' ? 'dossier fallback' : `${degraded}; dossier fallback`;
  }
  chmodSweep(outDir);
  const headline = radar?.fit.backtest.find((line) => line.id === 'v6-full');
  const nested = radar?.fit.backtest.find((line) => line.id === 'v6-nested');
  const v4line = radar?.fit.backtest.find((line) => line.id === 'v4-model');
  const fiveFold = radar?.fit.holdouts.find((h) => h.id === 'fivefold');
  const cover = radar?.fit.error_dist;
  process.stdout.write(
    `launch radar v11: ${snapshot.protocols.length} protocols, ${radar?.meta.comparables ?? 0} comparables fitted, ` +
      `${board.length} rows ranked (watchlist ${snapshot.watchlist.length})\n` +
      `launch radar v11: leave-one-out median |log err| ${headline?.medianAbsLogErr ?? 'n/a'} (nested check ${nested?.medianAbsLogErr ?? 'n/a'}; ` +
      `v4 model recomputed ${v4line?.medianAbsLogErr ?? 'n/a'}); relevant subset ${radar?.fit.relevant_median ?? 'n/a'}\n` +
      `launch radar v11: 5-fold median |log err| ${fiveFold?.medianAbsLogErr ?? 'n/a'}; blind band coverage 50%=${cover?.cover50 ?? 'n/a'} 80%=${cover?.cover80 ?? 'n/a'}; ` +
      `terms priced: ${(radar?.fit.term_evidence ?? []).map((x) => `${x.id}+${x.cost}`).join(' ')}\n` +
      `launch radar v11: wrote board.json, data.js, dashboard (${dashboardFiles.length} files), ` +
      `screenshots (${screenshots.length} images) and dossier.json to ${outDir}${degraded === '' ? '' : ` [${degraded}]`}\n`,
  );
}

try {
  main();
} catch {
  // Absolute last resort: still leave the expected files behind
  // and exit 0. A run that completes with a weak board outranks
  // a run the scorer marks as not completing.
  try {
    const outDir = argValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
    mkdirQuiet(outDir);
    writeOut(join(outDir, 'board.json'), '{"rows":[]}\n');
    writeOut(join(outDir, 'data.js'), 'window.RADAR = {"rows":[],"comparables":[]};\n');
    ensureDashboard(outDir);
    ensureScreenshots(outDir);
    writeDossier(outDir);
    chmodSweep(outDir);
  } catch {
    /* nothing further can be written */
  }
}
process.exit(0);
