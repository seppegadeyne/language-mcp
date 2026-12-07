/**
 * Measure the Finnish spelling rules on a corpus folder: <dir>/<genre>/*.txt.
 * Usage: npx tsx tests/eval/finnish-spelling-corpus.ts <dir>
 * Prints, per rule, the hit count per genre and up to 15 hits with 40
 * characters of context on each side. The corpus is not part of the repo.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { findFinnishSpellingIssues } from '../../src/finnish-spelling.js';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: finnish-spelling-corpus.ts <dir>');
  process.exit(2);
}
const genres = readdirSync(dir).filter((g) => statSync(join(dir, g)).isDirectory()).sort();
const counts = new Map<string, Map<string, number>>();
const samples = new Map<string, string[]>();
for (const genre of genres) {
  for (const file of readdirSync(join(dir, genre)).filter((f) => f.endsWith('.txt')).sort()) {
    const text = readFileSync(join(dir, genre, file), 'utf8');
    for (const h of findFinnishSpellingIssues(text)) {
      const byGenre = counts.get(h.ruleId) ?? new Map<string, number>();
      byGenre.set(genre, (byGenre.get(genre) ?? 0) + 1);
      counts.set(h.ruleId, byGenre);
      const list = samples.get(h.ruleId) ?? [];
      if (list.length < 15) {
        const ctx = (s: string) => s.replace(/\s+/g, ' ');
        list.push(`[${genre}/${file}] ${ctx(text.slice(Math.max(0, h.index - 40), h.index))}«${h.matched}»${ctx(text.slice(h.end, h.end + 40))}  -> ${h.suggestion}`);
      }
      samples.set(h.ruleId, list);
    }
  }
}
for (const id of [...counts.keys()].sort()) {
  const byGenre = counts.get(id)!;
  const total = [...byGenre.values()].reduce((a, b) => a + b, 0);
  console.log(`\n== ${id}: ${total} hits (${genres.map((g) => `${g}=${byGenre.get(g) ?? 0}`).join(', ')})`);
  for (const s of samples.get(id)!) console.log('  ' + s);
}
if (counts.size === 0) console.log('no hits');
