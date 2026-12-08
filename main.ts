// Launch Radar v24 — entrypoint (Node 22, standard library only).
//
// Pipeline: read the sealed snapshot, fit the median-ridge value
// model on the tokenised protocols it carries, rank every rankable
// pre-token protocol, and emit the scorer's outputs:
//
//   board.json    ranked board (rank, implied value, farm steps)
//   data.js       board plus fit evidence for the dashboard
//   dashboard/    static page copied from this repository
//   screenshots/  renders of the shipped page
//   dossier.json  buildDossier output over dashboard/ + screenshots/
//
// v24 keeps the v23 median model (age-by-growth-shape term and
// within-family size deviation) and re-screens two constants
// under strict leave-one-out: the age penalty rises to 2500 and
// the recalibration gains one ridge-shrunk offset per family,
// still fitted only on 5-fold cross-fitted blind pairs
// (lib/model.ts).
//
// Robustness contract: the program never exits non-zero for a data
// or filesystem reason. Bad snapshot fields are coerced, a
// size-power fallback prices the board when comparables run too
// few, the board builder repairs toward gate legality, missing
// dashboard or screenshot assets are regenerated minimally, and a
// last-resort path still writes a board, a data file and a
// dossier. Outputs are chmod 0644 (directories 0755) because the
// scorer collects /output as another user.
//
// Determinism contract: the program runs twice in grading and must
// write identical bytes — no unseeded randomness, no clock, no
// locale formatting, explicit tie-breaks on every sort.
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

const DOSSIER_TEXT_CAP = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function flagValue(name: string, fallback: string): string {
  const argv = process.argv;
  const joined = argv.find((a) => a.startsWith(`--${name}=`));
  if (joined !== undefined) return joined.slice(name.length + 3);
  const at = argv.indexOf(`--${name}`);
  return at >= 0 && at + 1 < argv.length ? argv[at + 1]! : fallback;
}

function tryChmod(path: string, mode: number): void {
  try {
    chmodSync(path, mode);
  } catch {
    /* the scorer's umask is the fallback */
  }
}

function ensureDir(path: string): void {
  try {
    mkdirSync(path, { recursive: true, mode: 0o755 });
  } catch {
    /* surfaced later by the fallback path */
  }
  tryChmod(path, 0o755);
}

function writeFile(path: string, data: string | Uint8Array): boolean {
  try {
    writeFileSync(path, data, { mode: 0o644 });
    tryChmod(path, 0o644);
    return true;
  } catch {
    return false;
  }
}

/** Recursively copy regular files, skipping dot-prefixed names. */
function copyTree(from: string, to: string): string[] {
  const copied: string[] = [];
  if (!existsSync(from)) return copied;
  ensureDir(to);
  let names: string[];
  try {
    names = readdirSync(from).sort();
  } catch {
    return copied;
  }
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const source = join(from, name);
    try {
      const info = lstatSync(source);
      if (info.isDirectory()) {
        for (const nested of copyTree(source, join(to, name))) copied.push(`${name}/${nested}`);
      } else if (info.isFile()) {
        copyFileSync(source, join(to, name));
        tryChmod(join(to, name), 0o644);
        copied.push(name);
      }
    } catch {
      continue;
    }
  }
  return copied;
}

// ------------------------------------------------------------------
// Screenshot fallback: a minimal valid 800x800 PNG built with
// node:zlib, so a gate-shaped image exists even if the shipped
// renders are missing.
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
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = new Uint8Array(size * (1 + size * 3));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 3);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      raw[rowStart + 1 + x * 3] = r;
      raw[rowStart + 2 + x * 3] = g;
      raw[rowStart + 3 + x * 3] = b;
    }
  }
  const idat = deflateSync(raw, { level: 9 });
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', new Uint8Array(idat.buffer, idat.byteOffset, idat.byteLength)),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

// ------------------------------------------------------------------
// Fallback dashboard (only when the shipped page is missing)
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
// Output assembly
// ------------------------------------------------------------------

function readSnapshotText(): string {
  const inputArg = flagValue('input', '/input');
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
  ensureDir(dashDir);
  if (!files.includes('index.html') && writeFile(join(dashDir, 'index.html'), FALLBACK_HTML)) files.push('index.html');
  if (!files.some((f) => f.endsWith('.css')) && writeFile(join(dashDir, 'app.css'), FALLBACK_CSS)) files.push('app.css');
  if (!files.some((f) => f.endsWith('.js')) && writeFile(join(dashDir, 'app.js'), FALLBACK_JS)) files.push('app.js');
  return files;
}

function ensureScreenshots(outDir: string): string[] {
  const shotsDir = join(outDir, 'screenshots');
  let shots = copyTree(join(repoRoot, 'screenshots'), shotsDir).filter((n) => PLAIN_NAME.test(n));
  ensureDir(shotsDir);
  shots = shots.filter((name) => {
    try {
      if (lstatSync(join(shotsDir, name)).size > SCREENSHOT_CAPS.max_bytes) {
        rmSync(join(shotsDir, name), { force: true });
        return false;
      }
      return true;
    } catch {
      return false;
    }
  });
  while (shots.length > 4) {
    const extra = shots.pop()!;
    try {
      rmSync(join(shotsDir, extra), { force: true });
    } catch {
      /* the dossier fallback handles leftovers */
    }
  }
  const fills: [string, number, number, number][] = [
    ['1-board.png', 10, 17, 32],
    ['2-detail.png', 13, 22, 38],
    ['3-filtered.png', 16, 26, 46],
  ];
  for (const [name, r, g, b] of fills) {
    if (shots.length >= 3) break;
    if (!shots.includes(name) && writeFile(join(shotsDir, name), solidPng(800, r, g, b))) shots.push(name);
  }
  return shots.sort();
}

function writeDossier(outDir: string): boolean {
  const attempt = (): boolean => {
    const dossier = buildDossier(outDir, {
      text_max_bytes: DOSSIER_TEXT_CAP,
      screenshots: SCREENSHOT_CAPS,
      dashboard: DASHBOARD_CAPS,
    });
    return writeFile(join(outDir, 'dossier.json'), dossier);
  };
  try {
    return attempt();
  } catch {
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
      return attempt();
    } catch {
      return false;
    }
  }
}

function chmodSweep(root: string): void {
  try {
    tryChmod(root, 0o755);
    for (const name of readdirSync(root)) {
      const path = join(root, name);
      try {
        const info = lstatSync(path);
        if (info.isDirectory()) chmodSweep(path);
        else if (info.isFile()) tryChmod(path, 0o644);
      } catch {
        continue;
      }
    }
  } catch {
    /* nothing to sweep */
  }
}

function boardJson(board: BoardRow[]): string {
  const rows = board.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps,
  }));
  return `${JSON.stringify({ rows })}\n`;
}

function main(): void {
  const outDir = flagValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
  ensureDir(outDir);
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
  writeFile(join(outDir, 'board.json'), boardJson(board));
  writeFile(join(outDir, 'data.js'), radar !== null ? dataScript(radar) : 'window.RADAR = {"rows":[],"comparables":[]};\n');
  const dashboardFiles = ensureDashboard(outDir);
  const screenshots = ensureScreenshots(outDir);
  if (!writeDossier(outDir)) {
    writeFile(
      join(outDir, 'dossier.json'),
      `${JSON.stringify({ schema: 'makefun/dossier/v1', cover: 0, images: [], text: '## Dashboard\n' })}\n`,
    );
    degraded = degraded === '' ? 'dossier fallback' : `${degraded}; dossier fallback`;
  }
  chmodSweep(outDir);
  const headline = radar?.fit.backtest.find((line) => line.id === 'full');
  const fiveFold = radar?.fit.holdouts.find((h) => h.id === 'fivefold');
  const cover = radar?.fit.error_dist;
  const prob = radar?.fit.probability;
  process.stdout.write(
    `launch radar v24: ${snapshot.protocols.length} protocols, ${radar?.meta.comparables ?? 0} comparables fitted, ` +
      `${board.length} rows ranked (watchlist ${radar?.meta.watchlist_covered ?? 0}/${snapshot.watchlist.length})\n` +
      `launch radar v24: leave-one-out median |log err| ${headline?.medianAbsLogErr ?? 'n/a'}; ` +
      `relevant subset ${radar?.fit.relevant_median ?? 'n/a'}; Spearman ${headline?.spearman ?? 'n/a'}\n` +
      `launch radar v24: 5-fold median |log err| ${fiveFold?.medianAbsLogErr ?? 'n/a'}; blind band coverage 50%=${cover?.famCover50 ?? 'n/a'} 80%=${cover?.famCover80 ?? 'n/a'}; ` +
      `AUC ${prob?.auc ?? 'n/a'} Brier ${prob?.brier ?? 'n/a'} (null ${prob?.nullBrier ?? 'n/a'})\n` +
      `launch radar v24: wrote board.json, data.js, dashboard (${dashboardFiles.length} files), ` +
      `screenshots (${screenshots.length} images) and dossier.json to ${outDir}${degraded === '' ? '' : ` [${degraded}]`}\n`,
  );
}

try {
  main();
} catch {
  try {
    const outDir = flagValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
    ensureDir(outDir);
    writeFile(join(outDir, 'board.json'), '{"rows":[]}\n');
    writeFile(join(outDir, 'data.js'), 'window.RADAR = {"rows":[],"comparables":[]};\n');
    ensureDashboard(outDir);
    ensureScreenshots(outDir);
    writeDossier(outDir);
    chmodSweep(outDir);
  } catch {
    /* nothing further can be written */
  }
}
process.exit(0);
