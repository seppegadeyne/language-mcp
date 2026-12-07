// Opt-in: replays every recorded item through the REAL Voikko tools and prints differences.
// Usage: npx tsx tests/eval/voikko-live.ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareAnalyses, voikkoStatus, voikkoWords, voikkoHyphenate, voikkoGrammar } from '../../src/voikko.js';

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
    const wantA = r.c ? r.a.map((kvs) => Object.fromEntries(kvs.map((kv) => [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)]))).sort(compareAnalyses) : []; // the wrapper sorts live output the same way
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

  // Large input: one call over every unique eval-corpus word (the pipe defect corrupted ~26 per 12,000).
  const corpus = path.join(os.homedir(), '.local', 'share', 'language-mcp-eval', 'fi');
  if (fs.existsSync(corpus)) {
    const uniq = new Set<string>();
    for (const genre of fs.readdirSync(corpus)) {
      const dir = path.join(corpus, genre);
      if (!fs.statSync(dir).isDirectory()) continue;
      for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.txt'))) {
        for (const w of fs.readFileSync(path.join(dir, f), 'utf8').match(/[\p{L}\p{N}-]+/gu) ?? []) uniq.add(w);
      }
    }
    const all = [...uniq].filter((w) => w.length <= 255);
    const t1 = Date.now();
    const big = await voikkoWords(all, { morphology: true });
    console.log(`checked ${all.length} unique corpus words in one call in ${Date.now() - t1} ms`);
    if (big.size !== all.length) differ('corpus result count', all.length, big.size);
    const step = Math.max(1, Math.floor(all.length / 500));
    let compared = 0;
    for (let i = 0; i < all.length && compared < 500; i += step, compared++) {
      const one = (await voikkoWords([all[i]], { morphology: true })).get(all[i]);
      const b = big.get(all[i]);
      if (one?.correct !== b?.correct) differ(`${all[i]} correct (single vs batch)`, one?.correct, b?.correct);
      if (JSON.stringify(one?.analyses) !== JSON.stringify(b?.analyses)) differ(`${all[i]} analyses (single vs batch)`, one?.analyses, b?.analyses);
    }
    console.log(`compared ${compared} words against single-word calls`);
  } else {
    console.log(`eval corpus missing (${corpus}); large-input check skipped`);
  }

  // Long paragraphs: the real grammar checker drops them silently above ~200 sentences / ~250 words.
  const longCases: Array<[string, string]> = [
    ['250 short sentences', 'Kissa istuu. '.repeat(249) + 'Minä olen olen kotona.'],
    ['400-word sentence without a period', 'kissa istuu '.repeat(199) + 'olen olen'],
  ];
  for (const [name, text] of longCases) {
    const [r] = await voikkoGrammar([text]);
    const dup = (r ?? []).filter((f) => f.code === 8);
    const ok = dup.length === 1 && dup[0].start === text.lastIndexOf('olen olen') && text.slice(dup[0].start, dup[0].end) === 'olen olen';
    console.log(`${name}: ${ok ? 'duplicate found at the exact offset' : 'MISSED'}`);
    if (!ok) differ(`${name} duplicate finding`, 'one code-8 finding at the end', dup);
  }

  console.log(diffs === 0 ? 'no differences' : `${diffs} differences`);
  process.exit(diffs === 0 ? 0 : 1);
}
void main();
