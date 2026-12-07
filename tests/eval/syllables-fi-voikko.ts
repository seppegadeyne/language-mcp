// Evaluation harness: measure src/syllables-fi.ts against the compound-aware
// reference on the eval corpus — every token of every <genre>/*.txt under the
// corpus dir (default ~/.local/share/language-mcp-eval/fi).
//
// For each word we take the STRUCTURE of Voikko's first analysis (each '='
// starts a compound part, per src/voikko.ts) and count each part with the
// same syllable rules, then add up. The rule is countSyllablesFi(word) over
// the whole word. Per genre the share of tokens known to Voikko, the 4+
// syllable share by rule and by reference, and the share of known tokens
// where the 4+ answer differs are printed, then the 30 most frequent
// differing words over the whole corpus.
//
// Usage: npx tsx tests/eval/syllables-fi-voikko.ts [corpusDir]
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { countSyllablesFi } from '../../src/syllables-fi.js';
import { voikkoWords } from '../../src/voikko.js';

const corpusDir = process.argv[2] ?? join(homedir(), '.local/share/language-mcp-eval/fi');
const TOP_SHOWN = 30;
// Keep batches small: a single 1000-line batch fed to voikkospell produces
// misaligned blocks (observed with 4.3.3 on this corpus); ≤200 lines is clean.
const batchSize = 100;

// Word token: letters and hyphenated parts (Finnish compounds keep their joint).
const TOKEN_RE = /[\p{L}]+(?:-[\p{L}]+)*/gu;

/** Split a word at the compound joints of Voikko's STRUCTURE (each '=' starts a part). */
function partsFromStructure(word: string, st: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let wi = 0;
  for (const ch of st) {
    if (ch === '=') {
      if (cur) parts.push(cur);
      cur = '';
      continue;
    }
    if (wi < word.length) {
      if (word[wi] === '-') {
        if (cur) parts.push(cur);
        cur = '';
      } else {
        cur += word[wi];
      }
      wi++;
    }
  }
  cur += word.slice(wi);
  if (cur) parts.push(cur);
  return parts;
}

type Genre = { name: string; tokens: Map<string, number> };

async function main(): Promise<void> {
  const genres: Genre[] = [];
  for (const genre of readdirSync(corpusDir).sort()) {
    const dir = join(corpusDir, genre);
    let files: string[];
    try {
      files = readdirSync(dir).filter((f) => f.endsWith('.txt'));
    } catch {
      continue; // not a genre dir (manifests etc. live at the corpus root)
    }
    if (files.length === 0) continue;
    const tokens = new Map<string, number>();
    for (const f of files) {
      const text = readFileSync(join(dir, f), 'utf8');
      for (const m of text.matchAll(TOKEN_RE)) {
        tokens.set(m[0], (tokens.get(m[0]) ?? 0) + 1);
      }
    }
    genres.push({ name: genre, tokens });
  }

  const unique = [...new Set(genres.flatMap((g) => [...g.tokens.keys()]))];
  console.log(`corpus ${corpusDir}: ${genres.length} genres, ${unique.length} unique words`);

  // Voikko: morphology for every unique word, in batches.
  const known = new Map<string, { structure: string }>();
  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize);
    const words = await voikkoWords(batch, { morphology: true });
    for (const word of batch) {
      const w = words.get(word);
      if (!w || !w.correct) continue;
      const st = w.analyses[0]?.STRUCTURE;
      if (st) known.set(word, { structure: st });
    }
  }

  const rule = (word: string) => countSyllablesFi(word);
  const reference = (word: string): number | null => {
    const k = known.get(word);
    if (!k) return null;
    let n = 0;
    for (const part of partsFromStructure(word, k.structure)) n += countSyllablesFi(part);
    return n;
  };

  for (const g of genres) {
    const tokens = [...g.tokens.values()].reduce((a, b) => a + b, 0);
    let knownTokens = 0, rule4 = 0, ref4 = 0, diff = 0;
    for (const [word, count] of g.tokens) {
      const ref = reference(word);
      if (ref === null) continue;
      knownTokens += count;
      const r4 = rule(word) >= 4;
      const ref4b = ref >= 4;
      if (r4) rule4 += count;
      if (ref4b) ref4 += count;
      if (r4 !== ref4b) diff += count;
    }
    const pct = (n: number, d: number) => (100 * n / d).toFixed(2) + '%';
    console.log(
      `${g.name}: tokens ${tokens}, known ${pct(knownTokens, tokens)}, ` +
      `long share by rule ${pct(rule4, knownTokens || 1)} (${rule4}), ` +
      `by reference ${pct(ref4, knownTokens || 1)} (${ref4}), ` +
      `4+ mismatch ${pct(diff, knownTokens || 1)} (${diff})`
    );
  }

  // 30 most frequent words where the 4+ answer differs (all genres).
  const misses: Array<{ word: string; count: number; rule: number; ref: number }> = [];
  for (const g of genres) {
    for (const [word, count] of g.tokens) {
      const ref = reference(word);
      if (ref === null) continue;
      if ((rule(word) >= 4) !== (ref >= 4)) misses.push({ word, count, rule: rule(word), ref });
    }
  }
  // Sum the per-token counts per unique word across genres.
  const byWord = new Map<string, { count: number; rule: number; ref: number }>();
  for (const m of misses) {
    const cur = byWord.get(m.word);
    if (cur) cur.count += m.count;
    else byWord.set(m.word, { count: m.count, rule: m.rule, ref: m.ref });
  }
  const top = [...byWord.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, TOP_SHOWN);
  console.log(`Top ${TOP_SHOWN} differing words (total count, rule/reference):`);
  for (const [word, { count, rule: r, ref }] of top) {
    console.log(`- ${word} x${count}: rule ${r}, reference ${ref}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
