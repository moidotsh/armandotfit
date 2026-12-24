// scripts/gen-progression-bands.ts
// Prints the progression-band table with the per-band count over the whole
// catalog (shared/exercises/progressionBands.ts). `--write` splices the table
// into docs/progression-ladder.md; `--check` fails when the doc has drifted
// (`bun run bands:check`). No committed table exists for the client bundle:
// the classifier is pure and builds its map from the catalog at load.

import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import {
  BAND_TABLE,
  PROGRESSION_BAND_COUNTS,
  UNBANDED_COUNT,
  type BandName,
} from '../shared/exercises/progressionBands';

const DOC = join(__dirname, '..', 'docs', 'progression-ladder.md');
const START = '<!-- bands:start -->';
const END = '<!-- bands:end -->';
const BANDS = Object.keys(BAND_TABLE) as BandName[];

const rung = (r: readonly [number, number]) => `${r[0]}–${r[1]}`;

export function bandsMarkdown(): string {
  const rows = BANDS.map(
    (band) => `| ${band} | ${rung(BAND_TABLE[band].origin)} | ${rung(BAND_TABLE[band].cap)} | ${PROGRESSION_BAND_COUNTS[band]} | ${BAND_TABLE[band].reason} |`,
  );
  rows.push(`| _cardio_ | — | — | ${UNBANDED_COUNT} | Duration-first work; no rep ladder. |`);
  return ['| Band | Origin | Cap | Lifts | Why |', '|---|---|---|---|---|', ...rows].join('\n');
}

const mode = process.argv[2];
const table = bandsMarkdown();
console.log(table);

if (mode === '--write' || mode === '--check') {
  const doc = readFileSync(DOC, 'utf8');
  const pattern = new RegExp(`${START}\\n[\\s\\S]*?${END}`);
  if (!pattern.test(doc)) {
    console.error(`[bands] ${DOC} has no ${START} … ${END} block`);
    process.exit(1);
  }
  const next = doc.replace(pattern, `${START}\n${table}\n${END}`);
  if (next === doc) {
    console.log(`[bands] ${DOC} is up to date`);
  } else if (mode === '--check') {
    console.error('[bands] DRIFT: docs/progression-ladder.md does not match the catalog — run `bun run bands:gen`');
    process.exit(1);
  } else {
    writeFileSync(DOC, next);
    console.log(`[bands] wrote ${DOC}`);
  }
}
