/**
 * Keyword-stuffed noun strings for check_finnish_text: two nouns side by side in
 * the nominative ("Pizzeria verkkotilaus"). Finnish joins them with a genitive
 * (Pizzerian verkkotilaus) or writes one compound (pizzeriaverkkotilaus).
 *
 * Pure and synchronous: no Voikko, no I/O. The caller sends the candidate words
 * to Voikko (morphology) and passes the analyses back in. Voikko returns every
 * reading of a word, so a word counts only when EVERY analysis agrees: a
 * nominative singular common noun and nothing else (tilanne, tehtävä, and tuli
 * have other readings and never qualify).
 *
 * Same contract as src/finnish-spelling.ts: stable rule ID, original UTF-16
 * offsets, a confidence, and the source. Code, markup, links, headings,
 * quotations, and protected terms are masked with the shared barriers, so a
 * pair never bridges hidden text.
 */
import { nfc } from './nfc.js';
import { protectText } from './dutch-spelling.js';
import type { FinnishSpellingIssue } from './finnish-spelling.js';
import { NAME_CLASSES, type VoikkoWord } from './voikko.js';

export interface NounStringOptions {
  protectedTerms?: string[];
  /** Verified genitive forms by the lowercase nominative (see verifiedGenitive). */
  genitives?: Map<string, string>;
}

export const NOUN_STRING_RULE: Pick<FinnishSpellingIssue, 'ruleId' | 'explanation' | 'confidence' | 'source'> = {
  ruleId: 'fi-noun-string',
  explanation: 'Two nouns side by side in the nominative read as a keyword string. Finnish joins them with a genitive (Pizzerian verkkotilaus) or writes one compound (pizzeriaverkkotilaus).',
  confidence: 'medium',
  source: {
    name: 'Kielitoimiston ohjepankki (Kotus); native Finnish review 2026-12-06',
    url: 'https://kielitoimistonohjepankki.fi/ohje/yhdyssana-vai-ei/',
    rule: 'Yhdyssana vai ei?',
    checked: '2026-12-07',
  },
};

export interface NounPair {
  first: string;
  second: string;
  /** UTF-16 offsets of both words in the original text. */
  firstIndex: number;
  secondIndex: number;
}

// A run of word characters; only a pure-letter run can be a candidate, any other
// run (hyphenated, digits, apostrophe) still ends a pair.
const RUN = /[\p{L}\p{M}\p{N}\u00AD'’_-]+/gu;
const LETTERS = /^\p{L}+$/u;
const GAP = /^[ \t\u00a0]+$/;

/** Adjacent letter-only words with only horizontal whitespace between them. */
export function nounStringPairs(text: string, protectedTerms: string[] = []): NounPair[] {
  const t = protectText(text, protectedTerms);
  const runs: Array<{ word: string; index: number; end: number }> = [];
  for (const m of t.matchAll(RUN)) runs.push({ word: m[0], index: m.index, end: m.index + m[0].length });
  const pairs: NounPair[] = [];
  for (let i = 0; i + 1 < runs.length; i++) {
    const a = runs[i], b = runs[i + 1];
    if (!GAP.test(t.slice(a.end, b.index))) continue;
    const wa = a.word.replace(/\u00AD/g, ''), wb = b.word.replace(/\u00AD/g, '');
    if (!LETTERS.test(wa) || !LETTERS.test(wb) || wa.length < 2 || wb.length < 2) continue;
    // A capitalized second word in the middle of a sentence is a name or a title
    // (Pizzeria Napoli, toimitusjohtaja Virtanen); an all-caps word is an acronym.
    if (/^\p{Lu}/u.test(wb) || /^\p{Lu}{2,}$/u.test(wa)) continue;
    // The same word twice is a duplicate-word error (kirja kirja), reported by the grammar lane.
    if (wa.toLowerCase() === wb.toLowerCase()) continue;
    // The second word is a title or label of a capitalized name that follows
    // (esikuntapäällikkö eversti Buschenhagen).
    if (/^[ \t\u00a0]+\p{Lu}/u.test(t.slice(b.end, b.end + 8))) continue;
    pairs.push({ first: nfc(a.word), second: nfc(b.word), firstIndex: a.index, secondIndex: b.index });
  }
  return pairs;
}

// Readings that are not a bare noun: a possessive suffix (yrityksesi, hierojamme), a
// participle (aiheuttama), a comparative, or a clitic. Measured on the corpus: these made
// most of the first 160 hits (hakemuksesi käsittely, Kelan maksama eläke).
const NOT_BARE = ['POSSESSIVE', 'PARTICIPLE', 'COMPARISON', 'FOCUS_PARTICLE', 'KYSYMYSLIITE', 'MOOD', 'TENSE', 'PERSON', 'NEGATIVE'];

// Determiners, quantifiers, and pronoun-like words that Voikko tags as nouns. They
// stand before a noun in ordinary prose (koko ravintola, moni asiakas, sama laatu).
const DETERMINERS = new Set([
  'koko', 'sama', 'kaikki', 'moni', 'muutama', 'itse', 'aika', 'jokainen', 'jokin', 'joka', 'kukin', 'muu', 'toinen', 'eri',
  'läpi', 'yksi', 'molemmat', 'harva', 'useampi', 'usea', 'monta', 'paljon', 'jompikumpi', 'kumpikin', 'oma', 'tämä', 'tuo', 'se',
]);

// -nen words are adjectives or nouns that mostly stand before a noun (monitekijäinen ilmiö), and
// -ttu/-tty/-nut/-nyt words are past participles (yhteenlaskettu kesto): precision over recall.
const ADJECTIVE_OR_PARTICIPLE = /(?:nen|ttu|tty|nut|nyt)$/iu;

/** True when every reading is a common noun in the nominative singular. */
export function isPlainNominativeNoun(word: VoikkoWord | undefined): boolean {
  const a = word?.analyses ?? [];
  const w = (word?.word ?? '').toLowerCase();
  if (DETERMINERS.has(w) || ADJECTIVE_OR_PARTICIPLE.test(w)) return false;
  return a.length > 0 && a.every((x) => x.CLASS === 'nimisana' && !NAME_CLASSES.has(x.CLASS ?? '') && x.SIJAMUOTO === 'nimento' && x.NUMBER === 'singular' && NOT_BARE.every((k) => !(k in x)));
}

/** The regular genitive candidate (word + n) for a word ending in a vowel; Voikko must verify it (kauppa gives the unknown kauppan, so no suggestion). */
export function genitiveCandidate(word: string): string | undefined {
  return /[aäoöuy]$/iu.test(word) ? `${word}n` : undefined;
}

/** The candidate when every Voikko reading is the singular genitive of the same base word. */
export function verifiedGenitive(word: string, candidate: VoikkoWord | undefined): string | undefined {
  const a = candidate?.analyses ?? [];
  const ok = a.length > 0 && a.every((x) => x.CLASS === 'nimisana' && x.SIJAMUOTO === 'omanto' && x.NUMBER === 'singular' && (x.BASEFORM ?? '').toLowerCase() === word.toLowerCase());
  return ok ? candidate!.word : undefined;
}

/** Return review findings without modifying the caller's source text. */
export function findNounStrings(text: string, analyses: Map<string, VoikkoWord>, options: NounStringOptions = {}): FinnishSpellingIssue[] {
  const hits: FinnishSpellingIssue[] = [];
  for (const p of nounStringPairs(text, options.protectedTerms ?? [])) {
    if (!isPlainNominativeNoun(analyses.get(p.first)) || !isPlainNominativeNoun(analyses.get(p.second))) continue;
    const end = p.secondIndex + p.second.length;
    const gen = options.genitives?.get(p.first.toLowerCase());
    // The genitive keeps the capital letter of the written word.
    const suggestion = gen ? `${p.first[0]}${gen.slice(1)} ${p.second}` : '(no automatic suggestion)';
    hits.push({ ...NOUN_STRING_RULE, matched: text.slice(p.firstIndex, end), suggestion, index: p.firstIndex, end });
  }
  return hits;
}
