/**
 * The matching of protected terms as it was up to v0.19.2, one regular expression
 * per term. Kept as the reference for the combined scan (tests/terms.test.ts).
 */
import { bounded, escapeRe, protectText, SPACE } from '../../src/dutch-spelling';
import { isCamelName, looksInflected, type NameCandidate } from '../../src/name-compound-fi';
import type { SpellLang } from '../../src/protected-forms';

export function maskTerms(text: string, terms: string[]): string {
  let t = protectText(text, []);
  for (const term of terms) {
    const words = term.trim().split(/[ \t\u00a0]+/);
    if (words[0]) t = t.replace(bounded(words.map(escapeRe).join(SPACE)), (m) => m.replace(/[^\r\n]/g, '\0'));
  }
  return t;
}

type Span = [number, number];

const END = '(?![\\p{L}\\p{M}\\p{N}])';
const FR_ELISION = /(?<![\p{L}\p{M}\p{N}])(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu)['’]$/iu;
// Genitive, partitive, inessive, elative, adessive, ablative, allative, essive, translative.
const FI_CASES = 'n|a|ä|ta|tä|ssa|ssä|sta|stä|lla|llä|lta|ltä|lle|na|nä|ksi';
const FI_CLITICS = '(?:kin|kaan|kään|ko|kö|han|hän|pa|pä)?';

/** The ending that may follow this occurrence, or null when the language has none. */
function suffixRe(term: string, lang: SpellLang): RegExp | null {
  const last = term.slice(-1).toLowerCase();
  if (lang === 'nl') {
    // Nora's and Sony's need the apostrophe; Voltiqs and Sydneys do not take one; Bax' has no s.
    const bare = /[sxz]$/i.test(term) ? "|['’]" : /(?:[aiou]|[^aeiou]y)$/i.test(term) ? '' : '|s';
    return new RegExp(`(?:['’]s${bare})${END}`, 'uy');
  }
  if (lang === 'en_US') return new RegExp(`(?:['’]s${last === 's' ? "|['’]" : ''})${END}`, 'uy');
  if (lang !== 'fi') return null;
  // The illative lengthens the last vowel (Acmeen); a consonant takes a linking i (Voltiqin).
  const colon = `:(?:${FI_CASES})`;
  // Letter-by-letter acronyms need the colon (EU:n, not EUn); one read as a word may go without (IKEAn).
  const spelled = /^[\p{Lu}\p{N}]+$/u.test(term) && !(term.length >= 4 && /[AEIOUYÄÖ]/.test(term));
  const bare = /[aeiouyäöåé]/.test(last) ? `(?:${last}n|${FI_CASES})` : `i(?:in|${FI_CASES})`;
  return new RegExp(`(?:${colon}${spelled ? '' : `|${bare}`})${FI_CLITICS}${END}`, 'uy');
}

export function occurrences(text: string, terms: string[], lang: SpellLang): Span[] {
  const spans: Span[] = [];
  for (const term of terms) {
    const source = term.trim().split(/[ \t\u00a0\u202f]+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[ \\t\\u00a0\\u202f]+');
    if (!source) continue;
    const suffix = suffixRe(term.trim(), lang);
    for (const m of text.matchAll(new RegExp(source, 'g'))) {
      let start = m.index ?? 0;
      let end = start + m[0].length;
      if (suffix) {
        suffix.lastIndex = end;
        if (suffix.test(text)) end = suffix.lastIndex;
      }
      if (lang === 'fr') start -= FR_ELISION.exec(text.slice(Math.max(0, start - 9), start))?.[0].length ?? 0;
      // A name in single quotes: the tokenizer keeps the closing quote on the word.
      if (/(?<![\p{L}\p{N}])['‘]$/u.test(text.slice(Math.max(0, start - 2), start))
        && /^['’](?![\p{L}\p{N}])/u.test(text.slice(end, end + 2))) end++;
      spans.push([start, end]);
    }
  }
  return spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

const RUN = /[\p{L}\p{M}\p{N}\u00AD'’_-]+/gu;
const LETTERS = /^\p{L}+$/u;
const GAP = /^[ \t\u00a0]+$/;

/** The word at `index` begins the text, a line, or a sentence (after . ! ? or :). */
function sentenceStart(t: string, index: number): boolean {
  const from = Math.max(0, index - 12);
  const before = t.slice(from, index);
  const tail = /[ \t\u00a0"'”’»)\]*_#>-]*$/u.exec(before)!;
  if (tail.index === 0) return from === 0;
  return /[.!?:\n]/u.test(before[tail.index - 1]);
}

function inflectedTerm(word: string): string | undefined {
  return looksInflected(word) && !/ia$/u.test(word) ? word.normalize('NFC') : undefined;
}

/** Every pair of a possible name and the lowercase letter-only word right after it. */
export function nameCandidates(text: string, protectedTerms: string[] = []): NameCandidate[] {
  const t = protectText(text, []);
  const runs: Array<{ word: string; index: number; end: number }> = [];
  for (const m of t.matchAll(RUN)) runs.push({ word: m[0].replace(/\u00AD/g, ''), index: m.index, end: m.index + m[0].length });
  const byIndex = new Map(runs.map((r, i) => [r.index, i]));
  const out: NameCandidate[] = [];
  const taken = new Set<number>();
  const follow = (i: number) => {
    const b = runs[i + 1];
    if (!b || !GAP.test(t.slice(runs[i].end, b.index))) return undefined;
    if (!LETTERS.test(b.word) || b.word.length < 2 || !/^\p{Ll}/u.test(b.word)) return undefined;
    const c = runs[i + 2];
    const next = c && GAP.test(t.slice(b.end, c.index)) && LETTERS.test(c.word) ? c.word.normalize('NFC') : undefined;
    return { noun: b.word.normalize('NFC'), nounIndex: b.index, next };
  };
  // Protected terms first: a multi-word term is one name (Fetch Menu avain).
  for (const term of protectedTerms) {
    const words = term.trim().split(/[ \t\u00a0]+/);
    if (!words[0] || !/^\p{Lu}/u.test(words[0])) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}_-])${words.map(escapeRe).join(SPACE)}(?![\\p{L}\\p{N}_-])`, 'gu');
    for (const m of t.matchAll(re)) {
      const startRun = byIndex.get(m.index);
      if (startRun === undefined) continue;
      const lastRun = startRun + words.length - 1;
      if (runs[lastRun]?.end !== m.index + m[0].length) continue;
      for (let k = startRun; k <= lastRun; k++) taken.add(k);
      const f = follow(lastRun);
      if (f) out.push({ name: text.slice(m.index, m.index + m[0].length), nameIndex: m.index, protectedTerm: true, inflectedTerm: inflectedTerm(words[words.length - 1]), ...f });
    }
  }
  for (let i = 0; i < runs.length; i++) {
    if (taken.has(i) || taken.has(i + 1)) continue;
    const a = runs[i];
    if (!LETTERS.test(a.word) || a.word.length < 2 || !/^\p{Lu}\p{Ll}/u.test(a.word)) continue;
    // The word before is capitalized too: part of a longer name (Pizzeria Napoli tilaukset).
    const prev = runs[i - 1];
    // A capital that only starts a sentence (Lataa GloriaFood asiakaslista) does not count.
    if (prev && GAP.test(t.slice(prev.end, a.index)) && /^\p{Lu}/u.test(prev.word) && !sentenceStart(t, prev.index)) continue;
    // An inflected form of a protected term (GloriaFoodin) or of a camel-case name.
    if (protectedTerms.some((term) => a.word.length > term.length && a.word.startsWith(term))) continue;
    if (isCamelName(a.word) && looksInflected(a.word)) continue;
    const f = follow(i);
    if (f) out.push({ name: a.word.normalize('NFC'), nameIndex: a.index, protectedTerm: false, ...f });
  }
  return out.sort((x, y) => x.nameIndex - y.nameIndex);
}
