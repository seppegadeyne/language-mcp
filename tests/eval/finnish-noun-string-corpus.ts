/**
 * Measure fi-noun-string on a corpus folder: <dir>/<genre>/*.txt (real Voikko).
 * Usage: npx tsx tests/eval/finnish-noun-string-corpus.ts [dir]
 * Default dir: ~/.local/share/language-mcp-eval/fi. Prints the hit count per genre
 * and every hit with 30 characters of context on each side. The corpus is not in the repo.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { findNounStrings, nounStringPairs } from '../../src/noun-string-fi.js';
import { voikkoWords } from '../../src/voikko.js';

const dir = process.argv[2] ?? join(os.homedir(), '.local/share/language-mcp-eval/fi');
const ctx = (s: string) => s.replace(/\s+/g, ' ');
async function main(): Promise<void> {
let total = 0, words = 0;
const byGenre = new Map<string, number>();
const lines: string[] = [];
for (const genre of readdirSync(dir).filter((g) => statSync(join(dir, g)).isDirectory()).sort()) {
  for (const file of readdirSync(join(dir, genre)).filter((f) => f.endsWith('.txt')).sort()) {
    const text = readFileSync(join(dir, genre, file), 'utf8');
    words += (text.match(/\p{L}+/gu) ?? []).length;
    const pairs = nounStringPairs(text);
    const analyses = await voikkoWords([...new Set(pairs.flatMap((p) => [p.first, p.second]))], { morphology: true });
    for (const h of findNounStrings(text, analyses)) {
      total++;
      byGenre.set(genre, (byGenre.get(genre) ?? 0) + 1);
      lines.push(`[${genre}/${file}] ${ctx(text.slice(Math.max(0, h.index - 30), h.index))}«${h.matched}»${ctx(text.slice(h.end, h.end + 30))}`);
    }
  }
}
console.log(`${total} hits in ${words} words (${[...byGenre].map(([g, n]) => `${g}=${n}`).join(', ')})`);
for (const l of lines) console.log('  ' + l);
}
main().catch((e) => { console.error(e); process.exit(1); });
