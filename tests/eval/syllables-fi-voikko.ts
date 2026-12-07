// Evaluation harness: measure src/syllables-fi.ts against the syllable counts
// of voikkohyphenate (Voikko 4.3.3, Finnish dictionary).
//
// voikkohyphenate and voikkospell are system binaries (not Node dependencies).
// Usage: npx tsx tests/eval/syllables-fi-voikko.ts <fi_50k.txt> [topN=10000] [misses=40]
//
// The frequency file has "word count" per line (space-separated). Only words
// made of Finnish letters (a-z, å, ä, ö) with an optional inner hyphen and at
// least 2 letters are kept; the top N by frequency are taken. Voikko reports
// the reference syllable count (number of dot-separated parts) only for words
// it spell-checks as known. Reported: exact agreement over word types, exact
// agreement weighted by frequency, the syllable bias (predicted / reference,
// weighted), the share of words with 4+ syllables by rule and by reference
// (what the readability formula uses), the agreement on the 4+ boolean, and
// the most frequent remaining misses.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { countSyllablesFi } from '../../src/syllables-fi.js';

const [file, topArg = '10000', missArg = '40'] = process.argv.slice(2);
if (!file) {
  console.error('Usage: npx tsx tests/eval/syllables-fi-voikko.ts <fi_50k.txt> [topN] [misses]');
  process.exit(2);
}

const HELP = 'voikkohyphenate not found on PATH';
const hyph = spawnSync('voikkohyphenate', ['-s.', 'no_ugly_hyphenation=0'], { input: 'korkea\n', env: { ...process.env, LC_ALL: 'C.UTF-8' } });
if (hyph.error || (hyph.status !== 0 && !hyph.stdout)) {
  console.error(HELP);
  process.exit(2);
}

const lines = readFileSync(file, 'utf8').split(/\r?\n/);
const entries: Array<{ word: string; freq: number }> = [];
for (const line of lines) {
  const m = line.trim().match(/^([^\s]+)\s+(\d+(?:\.\d+)?)$/);
  if (!m) continue;
  const [, word, count] = m;
  if (!/^[a-zäöå]+(-[a-zäöå]+)?$/.test(word)) continue;
  const letters = word.replace(/-/g, '');
  if (letters.length < 2) continue;
  entries.push({ word, freq: parseFloat(count) });
}
entries.sort((a, b) => b.freq - a.freq);
const top = entries.slice(0, Number(topArg));

const words = top.map((e) => e.word);

const spell = spawnSync('voikkospell', ['-t'], {
  input: words.join('\n') + '\nja\n',
  env: { ...process.env, LC_ALL: 'C.UTF-8' },
  encoding: 'utf8',
});
const spellLines = (spell.stdout ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l);
// With 2+ input lines, voikkospell prints the last line's result twice;
// the first words.length lines are the answers for the frequency-words.
const known = words.filter((_, i) => spellLines[i] === 'C');

const hyphOut = spawnSync('voikkohyphenate', ['-s.', 'no_ugly_hyphenation=0'], {
  input: known.join('\n'),
  env: { ...process.env, LC_ALL: 'C.UTF-8' },
  encoding: 'utf8',
});
const hyphLines = (hyphOut.stdout ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l);
const reference = new Map<string, number>();
for (let i = 0; i < known.length; i++) {
  const ref = (hyphLines[i] ?? '').split('.').filter((p) => p.length > 0).length;
  reference.set(known[i], ref);
}

let exact = 0, weight = 0, weightExact = 0, predicted = 0, actual = 0;
let rule4 = 0, ref4 = 0, boolExact = 0;
const misses: Array<{ word: string; predicted: number; reference: number; freq: number; hyph: string }> = [];
for (const word of known) {
  const freq = top.find((e) => e.word === word)?.freq ?? 0;
  const got = countSyllablesFi(word);
  const ref = reference.get(word) ?? 0;
  const got4 = got >= 4, ref4w = ref >= 4;
  if (got === ref) { exact++; weightExact += freq; }
  if (got4 === ref4w) boolExact++;
  if (got4) rule4++;
  if (ref4w) ref4++;
  weight += freq;
  predicted += got * freq;
  actual += ref * freq;
  if (got !== ref) {
    const hyph = (hyphLines[known.indexOf(word)] ?? '');
    misses.push({ word, predicted: got, reference: ref, freq, hyph });
  }
}

const pct = (n: number, d = 1) => `${(100 * n).toFixed(d)}%`;
const total = known.length;
console.log(`Voikko knows ${total} of ${top.length} frequency words: `
  + `exact ${pct(exact / total, 2)} of types, ${pct(weightExact / weight, 2)} weighted by frequency, `
  + `bias ${pct(predicted / actual - 1, 2)} (predicted/reference)`);
console.log(`4+ syllables: rule ${pct(rule4 / total)}, reference ${pct(ref4 / total)}, `
  + `boolean agreement ${pct(boolExact / total, 2)}`);
if (Number(missArg) > 0) {
  console.log(`Most frequent misses (word predicted reference hyphenation):`);
  for (const m of misses.sort((a, b) => b.freq - a.freq).slice(0, Number(missArg))) {
    console.log(`- ${m.word} ${m.predicted} ${m.reference} ${m.hyph}`);
  }
}
