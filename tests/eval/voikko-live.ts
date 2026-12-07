// Opt-in: replays every recorded item through the REAL Voikko tools and prints differences.
// Usage: npx tsx tests/eval/voikko-live.ts
import fs from 'node:fs';
import path from 'node:path';
import { voikkoStatus, voikkoWords, voikkoHyphenate, voikkoGrammar } from '../../src/voikko.js';

interface Recorded {
  spell: Record<string, { c: boolean; s: string[]; a: string[][] }>;
  hyphenate: Record<string, string>;
  grammar: Record<string, string[]>;
}

async function main(): Promise<void> {
  delete process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR;
  const status = await voikkoStatus();
  console.log(JSON.stringify(status));
  if (!status.available) {
    console.log(`Voikko is missing: ${status.reason}`);
    process.exit(1);
  }
  const rec = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'voikko', 'recorded.json'), 'utf8')) as Recorded;
  let diffs = 0;
  const differ = (what: string, was: unknown, now: unknown): void => {
    diffs++;
    console.log(`DIFF ${what}: recorded ${JSON.stringify(was)}, live ${JSON.stringify(now)}`);
  };

  const words = Object.keys(rec.spell);
  const t0 = Date.now();
  const live = await voikkoWords(words, { suggestions: true, morphology: true });
  console.log(`checked ${words.length} words with suggestions and morphology in ${Date.now() - t0} ms`);
  for (const w of words) {
    const r = rec.spell[w];
    const l = live.get(w);
    if (l?.correct !== r.c) differ(`${w} correct`, r.c, l?.correct);
    // The wrapper caps suggestions at eight and drops duplicates; the recording keeps raw output.
    const wantS = r.c ? [] : [...new Set(r.s)].slice(0, 8);
    if (JSON.stringify(l?.suggestions) !== JSON.stringify(wantS)) differ(`${w} suggestions`, wantS, l?.suggestions);
    const wantA = r.c ? r.a.map((kvs) => Object.fromEntries(kvs.map((kv) => [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)]))) : [];
    if (JSON.stringify(l?.analyses) !== JSON.stringify(wantA)) differ(`${w} analyses`, wantA, l?.analyses);
  }

  const hy = await voikkoHyphenate(Object.keys(rec.hyphenate));
  for (const [w, line] of Object.entries(rec.hyphenate)) {
    const want = w.includes('.') ? [w] : line.split('.');
    if (JSON.stringify(hy.get(w)) !== JSON.stringify(want)) differ(`${w} hyphenation`, want, hy.get(w));
  }

  const paras = Object.keys(rec.grammar);
  const gr = await voikkoGrammar(paras);
  paras.forEach((p, i) => {
    const got = (gr[i] ?? []).length;
    if (got !== rec.grammar[p].length) differ(`${p} grammar findings`, rec.grammar[p].length, got);
  });

  console.log(diffs === 0 ? 'no differences' : `${diffs} differences`);
  process.exit(diffs === 0 ? 0 : 1);
}
void main();
