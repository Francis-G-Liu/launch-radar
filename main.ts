// Launch Radar v8 — entrypoint (Node 22, standard library only).
//
// Reads the sealed snapshot, fits the median-ridge value model on
// the tokenised protocols it carries, ranks every rankable
// pre-token protocol, and writes the outputs the scorer checks.
// v8 keeps the v5/v6 fit byte-for-byte and adds reader derivations
// (peer-median value, Bear/Bull scenario ranks, kill switches,
// dated farm checklists, Start-here evidence) plus a leaner dossier:
//
//   board.json    the ranked board (rank, implied value, farm steps)
//   data.js       the same board plus fit evidence, for the dashboard
//   dashboard/    the static page (copied from this repository)
//   screenshots/  three renders of the page (copied)
//   dossier.json  buildDossier output over dashboard/ + screenshots/
//
// The program runs twice in grading and must write identical bytes:
// the model has no randomness, no clock and no locale formatting,
// and every sort carries an explicit tie-break.
//
// Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|dir>

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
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

function fail(message: string): never {
  process.stderr.write(`launch radar v8: ${message}\n`);
  process.exit(1);
}

const inputArg = argValue('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  fail(`no snapshot at ${inputFile}; pass --input <snapshot.json|directory>`);
}
const outDir = argValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model produced a board the gate refuses: ${issue}`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

/** Copy a directory tree of regular files, skipping dot-prefixed names. */
function copyTree(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const source = join(from, name);
    const info = statSync(source);
    if (info.isDirectory()) {
      for (const nested of copyTree(source, join(to, name))) copied.push(`${name}/${nested}`);
    } else if (info.isFile()) {
      copyFileSync(source, join(to, name));
      copied.push(name);
    }
  }
  return copied;
}

const dashboardFiles = copyTree(join(repoRoot, 'dashboard'), join(outDir, 'dashboard'));
if (!dashboardFiles.includes('index.html')) fail('dashboard/ holds no index.html');
if (!dashboardFiles.some((f) => f.endsWith('.css'))) fail('dashboard/ holds no .css file');
if (!dashboardFiles.some((f) => f.endsWith('.js'))) fail('dashboard/ holds no .js file');

const screenshots = copyTree(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'));
if (screenshots.length < 3 || screenshots.length > 4) {
  fail(`screenshots/ holds ${screenshots.length} images; the gate wants 3 or 4`);
}
for (const name of screenshots) {
  if (!PLAIN_NAME.test(name)) fail(`screenshots/${name} is not a plain dossier file name`);
}

// Written last: the scorer rebuilds the dossier from /output and
// compares it byte for byte with this file.
writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }),
);

const headline = radar.fit.backtest.find((line) => line.id === 'v8-full');
const nested = radar.fit.backtest.find((line) => line.id === 'v8-nested');
const v4line = radar.fit.backtest.find((line) => line.id === 'v4-model');
process.stdout.write(
  `launch radar v8: ${snapshot.protocols.length} protocols, ${radar.meta.comparables} comparables fitted, ` +
    `${board.length} pre-token rows ranked (watchlist ${snapshot.watchlist.length}/${snapshot.watchlist.length})\n` +
    `launch radar v8: leave-one-out median |log err| ${headline?.medianAbsLogErr} (nested check ${nested?.medianAbsLogErr}; ` +
    `v4 model recomputed ${v4line?.medianAbsLogErr}); relevant subset ${radar.fit.relevant_median}\n` +
    `launch radar v8: wrote board.json, data.js, dashboard (${dashboardFiles.length} files), ` +
    `screenshots (${screenshots.length} images) and dossier.json to ${outDir}\n`,
);
