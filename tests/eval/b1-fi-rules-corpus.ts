// Evaluation harness (real Voikko, not part of npm test): measure the Finnish plain-language
// rules on a corpus. `npx tsx tests/eval/b1-fi-rules-corpus.ts [corpus_dir]`
//
// Prints per genre the hits per 1,000 words for each category, then the 30 rules with the
// most hits overall: hits per genre and three contexts each (40 characters on each side).
// Rules above 1 hit per 1,000 words in an easy genre are marked EASY>1.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyzeProse } from '../../src/prose.js';
import { voikkoWords, type VoikkoWord } from '../../src/voikko.js';
import { findB1RuleHitsFi } from '../../src/b1rules-fi.js';
import { B1_RULES_FI } from '../../src/b1rules-fi-data.js';

const dir = process.argv[2] ?? path.join(os.homedir(), '.local/share/language-mcp-eval/fi');
const EASY = ['easy-yle-selko', 'easy-selkosanomat', 'easy-infofinland'];
const CATEGORIES = ['jargon', 'wordy', 'hidden-verb', 'filler', 'idiom', 'reader-reference'];
const BATCH = 300; // the wrapper fails on larger batches; a failing batch is split in halves (duplicate-block defect, fixed elsewhere)

const ruleHits = new Map<string, { byGenre: Map<string, number>; contexts: string[] }>();
const genreWords = new Map<string, number>();
const genreCat = new Map<string, Map<string, number>>();

async function analyze(ws: string[]): Promise<Map<string, VoikkoWord>> {
  try {
    return await voikkoWords(ws, { morphology: true });
  } catch (e) {
    if (ws.length <= 1) throw e;
    const half = Math.ceil(ws.length / 2);
    return new Map([...(await analyze(ws.slice(0, half))), ...(await analyze(ws.slice(half)))]);
  }
}

async function load(): Promise<string[]> {
const genres = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  for (const genre of genres) {
    const texts = fs.readdirSync(path.join(dir, genre)).filter((f) => f.endsWith('.txt')).sort()
      .map((f) => fs.readFileSync(path.join(dir, genre, f), 'utf8'));
    const prose = texts.map((text) => ({ text, sentences: analyzeProse(text, 'fi').sentences }));
    const words = [...new Set(prose.flatMap((p) => p.sentences.flatMap((s) => s.words.map((w) => w.clean))))];
    const analyses = new Map<string, VoikkoWord>();
    for (let i = 0; i < words.length; i += BATCH) {
      for (const [k, v] of await analyze(words.slice(i, i + BATCH))) analyses.set(k, v);
    }
    const cat = new Map<string, number>();
    genreCat.set(genre, cat);
    for (const { text, sentences } of prose) {
      genreWords.set(genre, (genreWords.get(genre) ?? 0) + sentences.reduce((n, s) => n + s.words.length, 0));
      for (const h of findB1RuleHitsFi(text, sentences, analyses)) {
        cat.set(h.category, (cat.get(h.category) ?? 0) + 1);
        const r = ruleHits.get(h.ruleId) ?? { byGenre: new Map(), contexts: [] };
        r.byGenre.set(genre, (r.byGenre.get(genre) ?? 0) + 1);
        if (r.contexts.length < 3) {
          const ctx = text.slice(Math.max(0, h.index - 40), h.end + 40).replace(/\s+/g, ' ');
          r.contexts.push(`[${genre}] ${ctx}`);
        }
        ruleHits.set(h.ruleId, r);
      }
    }
  }
  return genres;
}

async function main(): Promise<void> {
  const genres = await load();
  const per1000 = (n: number, g: string) => ((n / (genreWords.get(g) || 1)) * 1000).toFixed(2);
  console.log('hits per 1,000 words');
  console.log(['genre'.padEnd(20), 'words'.padStart(8), ...CATEGORIES.map((c) => c.padStart(16))].join(' '));
  for (const g of genres) {
    console.log([g.padEnd(20), String(genreWords.get(g)).padStart(8), ...CATEGORIES.map((c) => per1000(genreCat.get(g)?.get(c) ?? 0, g).padStart(16))].join(' '));
  }

  const total = (id: string) => [...(ruleHits.get(id)?.byGenre.values() ?? [])].reduce((a, b) => a + b, 0);
  const top = B1_RULES_FI.map((r) => r.id).filter((id) => total(id) > 0).sort((a, b) => total(b) - total(a)).slice(0, 30);
  console.log('\ntop 30 rules (hits overall; per genre: hits, per 1,000 words)');
  for (const id of top) {
    const r = ruleHits.get(id)!;
    const noisy = EASY.some((g) => ((r.byGenre.get(g) ?? 0) / (genreWords.get(g) || 1)) * 1000 > 1);
    console.log(`\n${id}  total ${total(id)}${noisy ? '  EASY>1' : ''}`);
    console.log('  ' + genres.map((g) => `${g} ${r.byGenre.get(g) ?? 0} (${per1000(r.byGenre.get(g) ?? 0, g)})`).join('; '));
    for (const c of r.contexts) console.log(`  ${c}`);
  }
  const noisyAll = B1_RULES_FI.map((r) => r.id).filter((id) => EASY.some((g) => (((ruleHits.get(id)?.byGenre.get(g) ?? 0) / (genreWords.get(g) || 1)) * 1000) > 1));
  console.log(`\nrules above 1 hit per 1,000 words in an easy genre: ${noisyAll.join(', ') || '(none)'}`);

}
main().catch((e) => { console.error(e); process.exit(1); });
