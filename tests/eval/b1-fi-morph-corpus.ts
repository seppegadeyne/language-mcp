// Evaluation harness: measure the Finnish plain-language detectors on a corpus
// of real documents. Runs against the real voikkospell binary (no mocks), so
// it needs Voikko installed: `npx tsx tests/eval/b1-fi-morph-corpus.ts <corpus_dir>`
//
// Per genre, prints: share of sentences with a passive (overall and per kind),
// nominalizations per 100 words (median, p75, p90 over documents), long
// compounds per 100 words (same), sinä/te marker counts, then 15 random hits
// per detector with 40 characters of context (fixed seed).
import fs from 'node:fs';
import path from 'node:path';
import { analyzeProse, type Sentence } from '../../src/prose.js';
import { voikkoWords, type VoikkoWord } from '../../src/voikko.js';
import { detectPassivesFi, type PassiveKind } from '../../src/passive-fi.js';
import { analyzeVoiceFi } from '../../src/voice-fi.js';
import { findNominalizationsFi, findLongCompoundsFi } from '../../src/b1morph-fi.js';

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: npx tsx tests/eval/b1-fi-morph-corpus.ts <corpus_dir>');
  process.exit(2);
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.floor((p / 100) * (sorted.length - 1)));
  return sorted[i];
}

function median(sorted: number[]): number {
  return percentile(sorted, 50);
}

function context(sentenceText: string, index: number, end: number, width = 40): string {
  const start = Math.max(0, index - Math.floor(width / 2));
  const stop = Math.min(sentenceText.length, end + Math.ceil(width / 2));
  let s = sentenceText.slice(start, stop).replace(/\s+/g, ' ');
  if (start > 0) s = '…' + s;
  if (stop < sentenceText.length) s = s + '…';
  return s;
}

interface Doc {
  genre: string;
  file: string;
  wordCount: number;
  sentenceCount: number;
  sentencesWithPassive: number;
  passiveKinds: Map<PassiveKind, number>; // sentences with at least one hit of this kind
  nomPer100: number;
  compPer100: number;
  voiceSingular: number;
  voicePlural: number;
  passives: Array<{ kind: PassiveKind; index: number; end: number; word: string; sentenceText: string }>;
  voice: Array<{ index: number; end: number; word: string; sentenceText: string }>;
  nom: Array<{ index: number; end: number; word: string; sentenceText: string }>;
  comp: Array<{ index: number; end: number; word: string; sentenceText: string }>;
}

async function loadDocuments(corpusDir: string): Promise<Doc[]> {
  const genres = fs.readdirSync(corpusDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const docs: Doc[] = [];
  for (const genre of genres) {
    const files = fs.readdirSync(path.join(corpusDir, genre)).filter((f) => f.endsWith('.txt')).sort();
    const texts = files.map((file) => ({ file, text: fs.readFileSync(path.join(corpusDir, genre, file), 'utf8') }));
    // one batched analysis pass per genre keeps voikkospell starts off the hot path
    const wordSet = new Set<string>();
    for (const { text } of texts) {
      for (const s of analyzeProse(text, 'fi').sentences) for (const w of s.words) wordSet.add(w.clean);
    }
    const analyses = new Map<string, VoikkoWord>();
    const words = [...wordSet];
    for (let i = 0; i < words.length; i += 250) {
      // 4.3.3's duplicate-block artifact is bigger at the head of a huge list;
      // keep the batch small.
      for (const [k, v] of await voikkoWords(words.slice(i, i + 250), { morphology: true })) analyses.set(k, v);
    }
    for (const { file, text } of texts) {
      const { sentences } = analyzeProse(text, 'fi');
      const passives = detectPassivesFi(sentences, analyses);
      const voice = analyzeVoiceFi(sentences, analyses);
      const nom = findNominalizationsFi(sentences, analyses);
      const comp = findLongCompoundsFi(sentences, analyses);
      const passiveKinds = new Map<PassiveKind, number>([['finite', 0], ['negated', 0], ['perfect', 0]]);
      const perKind = { finite: 0, negated: 0, perfect: 0 } as Record<PassiveKind, Set<string>>;
      perKind.finite = new Set(); perKind.negated = new Set(); perKind.perfect = new Set();
      for (const h of passives.hits) perKind[h.kind].add(h.sentenceText);
      for (const k of ['finite', 'negated', 'perfect'] as PassiveKind[]) passiveKinds.set(k, perKind[k].size);
      const sentPassives = new Set(passives.hits.map((h) => h.sentenceText));
      const wordCount = sentences.reduce((n, s) => n + s.words.length, 0);
      docs.push({
        genre,
        file,
        wordCount,
        sentenceCount: sentences.length,
        sentencesWithPassive: sentPassives.size,
        passiveKinds,
        nomPer100: wordCount === 0 ? 0 : (nom.hits.length / wordCount) * 100,
        compPer100: wordCount === 0 ? 0 : (comp.hits.length / wordCount) * 100,
        voiceSingular: voice.singularCount,
        voicePlural: voice.pluralCount,
        passives: passives.hits,
        voice: voice.hits,
        nom: nom.hits,
        comp: comp.hits,
      });
    }
  }
  return docs;
}

function pct(n: number, total: number): string {
  return total === 0 ? '0.0%' : `${((n / total) * 100).toFixed(1)}%`;
}

async function main() {
  const docs = await loadDocuments(dir);
  const genres = [...new Set(docs.map((d) => d.genre))].sort();

  console.log(`corpus: ${docs.length} documents, ${docs.reduce((n, d) => n + d.wordCount, 0)} words, ${docs.reduce((n, d) => n + d.sentenceCount, 0)} sentences\n`);

  for (const genre of genres) {
    const gd = docs.filter((d) => d.genre === genre);
    const sentences = gd.reduce((n, d) => n + d.sentenceCount, 0);
    const perKind = { finite: 0, negated: 0, perfect: 0 } as Record<PassiveKind, number>;
    for (const d of gd) for (const [k, v] of d.passiveKinds) perKind[k] += v;
    const nomPer100 = gd.map((d) => d.nomPer100).sort((a, b) => a - b);
    const compPer100 = gd.map((d) => d.compPer100).sort((a, b) => a - b);
    const voiceSingular = gd.reduce((n, d) => n + d.voiceSingular, 0);
    const voicePlural = gd.reduce((n, d) => n + d.voicePlural, 0);
    console.log(`genre ${genre} (${gd.length} docs, ${gd.reduce((n, d) => n + d.wordCount, 0)} words, ${sentences} sentences)`);
    console.log(`  sentences with any passive: ${pct(gd.reduce((n, d) => n + d.sentencesWithPassive, 0), sentences)} (${gd.reduce((n, d) => n + d.sentencesWithPassive, 0)})`);
    console.log(`    finite ${pct(perKind.finite, sentences)}  negated ${pct(perKind.negated, sentences)}  perfect ${pct(perKind.perfect, sentences)}`);
    console.log(`  nominalizations per 100 words: median ${median(nomPer100).toFixed(2)}  p75 ${percentile(nomPer100, 75).toFixed(2)}  p90 ${percentile(nomPer100, 90).toFixed(2)}`);
    console.log(`  long compounds per 100 words: median ${median(compPer100).toFixed(2)}  p75 ${percentile(compPer100, 75).toFixed(2)}  p90 ${percentile(compPer100, 90).toFixed(2)}`);
    console.log(`  sinä/te markers: sinä ${voiceSingular}  te ${voicePlural}`);
    console.log('');
  }

  // 15 random hits per detector with context
  const rnd = mulberry32(0x2f4e2f7a);
  const pools = {
    passive: docs.flatMap((d) => d.passives.map((h) => ({ ...h, genre: d.genre, doc: d.file }))),
    voice: docs.flatMap((d) => d.voice.map((h) => ({ ...h, genre: d.genre, doc: d.file }))),
    nominalization: docs.flatMap((d) => d.nom.map((h) => ({ ...h, genre: d.genre, doc: d.file }))),
    compound: docs.flatMap((d) => d.comp.map((h) => ({ ...h, genre: d.genre, doc: d.file }))),
  };
  for (const [kind, pool] of Object.entries(pools)) {
    const n = Math.min(15, pool.length);
    const picked = new Set<number>();
    while (picked.size < n) picked.add(Math.floor(rnd() * pool.length));
    console.log(`random ${kind} hits (${picked.size}, fixed seed)`);
    for (const i of picked) {
      const h = pool[i];
      console.log(`  [${h.genre}/${h.doc}] ${context(h.sentenceText, h.index, h.end)}`);
    }
    console.log('');
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
