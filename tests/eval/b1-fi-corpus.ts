// Evaluation harness: measure the Finnish B1 building blocks over a corpus of
// real documents and report how well each metric separates easy Finnish from
// standard Finnish. Runs against the real voikkospell binary (no mocks), so
// it needs Voikko installed. Not part of the npm test suite.
//
// Usage: npx tsx tests/eval/b1-fi-corpus.ts [dir]
// default dir: ~/.local/share/language-mcp-eval/fi
// Writes tests/eval/baseline-fi-v1.json (per-genre medians, AUCs, percentiles,
// corpus size, Voikko status, date). Numbers only, no corpus text.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyzeProse, wordTokens } from '../../src/prose.js';
import { computeReadability, wiioBand, type B1Band } from '../../src/readability.js';
import { voikkoWords, voikkoStatus, type VoikkoWord } from '../../src/voikko.js';
import { baseFormOf, baseFormsOf, writtenFormsWithoutAnalysis, findNominalizationsFi, findLongCompoundsFi } from '../../src/b1morph-fi.js';
import { detectPassivesFi } from '../../src/passive-fi.js';
import { findB1RuleHitsFi } from '../../src/b1rules-fi.js';
import { findPassiveTemporalFi, findPerFi, analyzePossessiveStackFi } from '../../src/b1wording-fi.js';
import { getZipf, RARE_ZIPF_DEFAULT_FI } from '../../src/frequency.js';

const DEFAULT_DIR = path.join(os.homedir(), '.local/share/language-mcp-eval/fi');
const BANDS: B1Band[] = ['easier than B1', 'B1', 'harder than B1', 'much harder than B1'];
const CATEGORIES = ['jargon', 'wordy', 'hidden-verb', 'filler', 'idiom', 'reader-reference'] as const;

interface DocMetrics {
  genre: string;
  file: string;
  words: number;
  sentences: number;
  wiio: number | null;
  wordsPerSentence: number | null;
  shareSent15: number;
  shareSent20: number;
  shareSentPassive: number;
  nomPer100: number;
  compPer100: number;
  rareShare: number | null;
  ruleRates: Record<string, number>;
  possStackPer1000: number;
  possRedundantPer1000: number;
}

// Debug: FI_RULE_COUNTS=1 prints hits per genre and rule; FI_RULE_COUNTS=<rule id> lists that rule's hits; FI_POSS=1 lists stacked sentences.
const ruleCounts = new Map<string, number>();

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * (sorted.length - 1)))];
}

function bandOf(wiio: number | null): string {
  if (wiio === null) return 'no Wiio';
  return wiioBand(wiio, 10);
}

async function docMetrics(genre: string, file: string, text: string): Promise<DocMetrics> {
  const { sentences, paragraphs } = analyzeProse(text, 'fi');
  const unique = [...new Set(sentences.flatMap((s) => s.words.map((w) => w.clean)))];
  const analyses = await voikkoWords(unique, { morphology: true });
  const wordCount = sentences.reduce((n, s) => n + s.words.length, 0);
  const sentenceCount = sentences.length;
  const paraWordCounts = paragraphs.map((p) => wordTokens(p.text, 'fi').length);
  // Only the Wiio lookup falls back on the written form of a name (Voikko knows names as written).
  const written = writtenFormsWithoutAnalysis(sentences, analyses);
  const writtenAnalyses = written.size > 0 ? await voikkoWords([...written.values()], { morphology: true }) : new Map<string, VoikkoWord>();
  const stats = computeReadability(sentences, paraWordCounts, {}, 'fi', (word) => baseFormOf(word, analyses) ?? baseFormOf(written.get(word) ?? '', writtenAnalyses));

  const passives = detectPassivesFi(sentences, analyses);
  const nom = findNominalizationsFi(sentences, analyses);
  const comp = findLongCompoundsFi(sentences, analyses);
  const hits = [...findB1RuleHitsFi(text, sentences, analyses), ...findPassiveTemporalFi(sentences, analyses), ...findPerFi(sentences)];
  const poss = analyzePossessiveStackFi(sentences, analyses);
  if (process.env.FI_RULE_COUNTS) for (const h of hits) { const k = `${genre}\t${h.ruleId}`; ruleCounts.set(k, (ruleCounts.get(k) ?? 0) + 1); if (process.env.FI_RULE_COUNTS === h.ruleId) console.log(`HIT ${genre}/${file}: ${text.slice(Math.max(0, h.index - 40), h.end + 30).replace(/\s+/g, ' ')}`); }
  if (process.env.FI_POSS) for (const st of poss.stacks) console.log(`STACK ${genre}/${file}: ${st.sentenceText.replace(/\s+/g, ' ').slice(0, 200)}`);
  const ruleRates: Record<string, number> = {};
  for (const cat of CATEGORIES) ruleRates[cat] = 0;
  for (const h of hits) if (h.category in ruleRates) ruleRates[h.category] += 1;
  for (const cat of CATEGORIES) ruleRates[cat] = wordCount === 0 ? 0 : (ruleRates[cat] / wordCount) * 1000;

  let known = 0, rare = 0;
  for (const s of sentences) {
    for (const w of s.words) {
      const formZipf = getZipf(w.clean, 'fi');
      const vals = [formZipf, ...baseFormsOf(w.clean, analyses).map((b) => getZipf(b, 'fi'))].filter((v): v is number => v !== null);
      if (vals.length === 0) continue;
      known++;
      if (Math.max(...vals) < RARE_ZIPF_DEFAULT_FI) rare++;
    }
  }

  return {
    genre,
    file,
    words: wordCount,
    sentences: sentenceCount,
    wiio: stats.wiio,
    wordsPerSentence: sentenceCount > 0 ? wordCount / sentenceCount : null,
    shareSent15: sentenceCount === 0 ? 0 : sentences.filter((s) => s.words.length > 15).length / sentenceCount,
    shareSent20: sentenceCount === 0 ? 0 : sentences.filter((s) => s.words.length > 20).length / sentenceCount,
    shareSentPassive: sentenceCount === 0 ? 0 : passives.sentencesWithPassive / sentenceCount,
    nomPer100: nom.per100,
    compPer100: wordCount === 0 ? 0 : (comp.hits.length / wordCount) * 100,
    rareShare: known === 0 ? null : rare / known,
    ruleRates,
    possStackPer1000: wordCount === 0 ? 0 : (poss.stacks.length / sentenceCount) * 1000,
    possRedundantPer1000: wordCount === 0 ? 0 : (poss.redundant.length / wordCount) * 1000,
  };
}

function metricValue(d: DocMetrics, metric: string): number | null {
  if (metric.startsWith('rule:')) return d.ruleRates[metric.slice(5)];
  switch (metric) {
    case 'poss_stack': return d.possStackPer1000;
    case 'poss_redundant': return d.possRedundantPer1000;
    case 'wiio': return d.wiio;
    case 'words_per_sentence': return d.wordsPerSentence;
    case 'share_sent_15': return d.shareSent15;
    case 'share_sent_20': return d.shareSent20;
    case 'share_sent_passive': return d.shareSentPassive;
    case 'nom_per_100': return d.nomPer100;
    case 'comp_per_100': return d.compPer100;
    case 'rare_share': return d.rareShare;
  }
  return null;
}

function auc(easy: DocMetrics[], standard: DocMetrics[], metric: string): number | null {
  const e = easy.map((d) => metricValue(d, metric)).filter((v): v is number => v !== null);
  const s = standard.map((d) => metricValue(d, metric)).filter((v): v is number => v !== null);
  if (e.length === 0 || s.length === 0) return null;
  let sum = 0;
  for (const sv of s) for (const ev of e) sum += sv > ev ? 1 : sv === ev ? 0.5 : 0;
  return sum / (s.length * e.length);
}

function fmt(v: number | null, digits = 2): string {
  if (v === null) return '-';
  return v.toFixed(digits);
}

async function main() {
  const dir = process.argv[2] ?? DEFAULT_DIR;
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    console.log(`corpus not found: ${dir}`);
    return;
  }
  const status = await voikkoStatus();
  if (!status.available) {
    console.error(`Voikko not available: ${status.reason}`);
    process.exit(1);
  }

  const genres = fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const docs: DocMetrics[] = [];
  for (const genre of genres) {
    const genreDir = path.join(dir, genre);
    const files = fs.readdirSync(genreDir).filter((f) => f.endsWith('.txt')).sort();
    for (const file of files) {
      const text = fs.readFileSync(path.join(genreDir, file), 'utf8');
      docs.push(await docMetrics(genre, file, text));
    }
  }

  const totalWords = docs.reduce((n, d) => n + d.words, 0);
  const totalSentences = docs.reduce((n, d) => n + d.sentences, 0);
  console.log(`corpus: ${docs.length} documents, ${totalWords} words, ${totalSentences} sentences`);
  console.log(`voikko: ${status.version ?? 'unknown'} (${status.dictionary ?? 'no dictionary'})`);

  const easyGenres = genres.filter((g) => g.startsWith('easy-'));
  const standardGenres = genres.filter((g) => g.startsWith('standard-') || g === 'official');
  const webcopyGenres = genres.filter((g) => !easyGenres.includes(g) && !standardGenres.includes(g));
  const easy = docs.filter((d) => easyGenres.includes(d.genre));
  const standard = docs.filter((d) => standardGenres.includes(d.genre));

  const metrics: Array<{ id: string; label: string; digits: number }> = [
    { id: 'wiio', label: 'Wiio index', digits: 2 },
    { id: 'words_per_sentence', label: 'Words per sentence', digits: 2 },
    { id: 'share_sent_15', label: 'Sentences over 15 words', digits: 3 },
    { id: 'share_sent_20', label: 'Sentences over 20 words', digits: 3 },
    { id: 'share_sent_passive', label: 'Sentences with passive', digits: 3 },
    { id: 'nom_per_100', label: 'Nominalizations per 100 words', digits: 2 },
    { id: 'comp_per_100', label: 'Long compounds per 100 words', digits: 2 },
    { id: 'rare_share', label: `Rare-word share (Zipf < ${RARE_ZIPF_DEFAULT_FI})`, digits: 3 },
    { id: 'poss_stack', label: 'Sentences with stacked -si per 1,000 sentences', digits: 2 },
    { id: 'poss_redundant', label: 'sinun + possessive per 1,000 words', digits: 2 },
    ...CATEGORIES.map((c) => ({ id: `rule:${c}`, label: `Rule hits / 1,000 words: ${c}`, digits: 2 })),
  ];

  for (const { id, label, digits } of metrics) {
    console.log(`\n${label}`);
    console.log(`  ${'genre'.padEnd(24)} ${'n'.padStart(4)} ${'median'.padStart(8)} ${'p25'.padStart(8)} ${'p75'.padStart(8)}`);
    for (const genre of [...genres].sort()) {
      const vals = docs.filter((d) => d.genre === genre).map((d) => metricValue(d, id)).filter((v): v is number => v !== null).sort((a, b) => a - b);
      console.log(`  ${genre.padEnd(24)} ${String(vals.length).padStart(4)} ${fmt(percentile(vals, 50), digits).padStart(8)} ${fmt(percentile(vals, 25), digits).padStart(8)} ${fmt(percentile(vals, 75), digits).padStart(8)}`);
    }
    const all = docs.map((d) => metricValue(d, id)).filter((v): v is number => v !== null).sort((a, b) => a - b);
    console.log(`  ${'ALL'.padEnd(24)} ${String(all.length).padStart(4)} ${fmt(percentile(all, 50), digits).padStart(8)} ${fmt(percentile(all, 25), digits).padStart(8)} ${fmt(percentile(all, 75), digits).padStart(8)}`);
  }

  console.log('\nAUC per metric (easy vs standard; higher = better separation)');
  console.log(`  ${'metric'.padEnd(52)} ${'AUC'.padStart(6)}`);
  const aucs: Record<string, number | null> = {};
  for (const { id, label } of metrics) {
    const u = auc(easy, standard, id);
    aucs[id] = u;
    console.log(`  ${label.padEnd(52)} ${fmt(u, 3).padStart(6)}`);
  }

  console.log(`\nWiio band shares (default max 10)`);
  console.log(`  ${'genre'.padEnd(24)} ${'easier'.padStart(8)} ${'B1'.padStart(8)} ${'harder'.padStart(8)} ${'much harder'.padStart(11)} ${'no Wiio'.padStart(7)}`);
  const bandSummary: Record<string, Record<string, number>> = {};
  for (const genre of [...genres].sort()) {
    const gd = docs.filter((d) => d.genre === genre);
    const counts: Record<string, number> = { 'easier than B1': 0, 'B1': 0, 'harder than B1': 0, 'much harder than B1': 0, 'no Wiio': 0 };
    for (const d of gd) counts[bandOf(d.wiio)]++;
    bandSummary[genre] = counts;
    const n = gd.length;
    console.log(`  ${genre.padEnd(24)} ${((counts['easier than B1'] / n) * 100).toFixed(1).padStart(7)}% ${((counts['B1'] / n) * 100).toFixed(1).padStart(7)}% ${((counts['harder than B1'] / n) * 100).toFixed(1).padStart(7)}% ${((counts['much harder than B1'] / n) * 100).toFixed(1).padStart(10)}% ${String(counts['no Wiio']).padStart(7)}`);
  }

  if (process.env.FI_RULE_COUNTS) for (const [k, v] of [...ruleCounts.entries()].sort()) console.log(`COUNT ${k}\t${v}`);
  const nomAll = docs.map((d) => d.nomPer100).sort((a, b) => a - b);
  const compAll = docs.map((d) => d.compPer100).sort((a, b) => a - b);
  const nomP90 = percentile(nomAll, 90);
  const compP90 = percentile(compAll, 90);
  console.log(`\np90 nominalizations per 100 words (all documents): ${nomP90.toFixed(2)}`);
  console.log(`p90 long compounds per 100 words (all documents): ${compP90.toFixed(2)}`);

  const baseline = {
    generated_at: new Date().toISOString(),
    corpus_dir: dir.replace(os.homedir(), '~'),
    documents: docs.length,
    words: totalWords,
    sentences: totalSentences,
    genres: Object.fromEntries(genres.map((g) => {
      const gd = docs.filter((d) => d.genre === g);
      return [g, { documents: gd.length, words: gd.reduce((n, d) => n + d.words, 0) }];
    })),
    voikko: { version: status.version ?? null, dictionary: status.dictionary ?? null },
    medians: Object.fromEntries(genres.map((g) => [g, Object.fromEntries(metrics.map(({ id }) => {
      const vals = docs.filter((d) => d.genre === g).map((d) => metricValue(d, id)).filter((v): v is number => v !== null).sort((a, b) => a - b);
      return [id, vals.length === 0 ? null : percentile(vals, 50)];
    }))])),
    all_medians: Object.fromEntries(metrics.map(({ id }) => {
      const vals = docs.map((d) => metricValue(d, id)).filter((v): v is number => v !== null).sort((a, b) => a - b);
      return [id, vals.length === 0 ? null : percentile(vals, 50)];
    })),
    auc: aucs,
    percentiles: { nom_per_100_p90: nomP90, comp_per_100_p90: compP90 },
    bands: bandSummary,
  };
  const outPath = path.join(__dirname, 'baseline-fi-v1.json');
  fs.writeFileSync(outPath, JSON.stringify(baseline, null, 2) + '\n');
  console.log(`\nwrote ${outPath}`);
}

void main().catch((e) => { console.error(e); process.exit(1); });
