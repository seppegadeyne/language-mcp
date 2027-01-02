/**
 * Finnish B1 wording proxies that the token-pattern rules of src/b1rules-fi-data.ts cannot
 * express (pure: the caller supplies the Voikko analyses). Added after a native review of
 * website copy (2026-12-07). Every hit is a review hint, not a verdict.
 *
 *  - Passive temporal (`noudettaessa`, `käytettäessä`): the passive of the E-infinitive. Voikko
 *    tags it only as MOOD=E-infinitive, with no passive flag, so the form is told from the
 *    active one (`ottaessa`, `noutaessa`) by comparing the surface with the active form built
 *    from the base verb. Every analysis must be an E-infinitive.
 *  - `per` after an amount (`2 % per tilaus`, `59 € per henkilö`): Voikko does not know it (unknown
 *    word), so it is matched on the surface only. Units (millimoolia per litra) and Latin set
 *    phrases (per se) are skipped: precision first; `kulut per tilaus` without an amount is missed.
 *  - Possessive stacking: second-person possessive suffixes (-si, `asiakkaasi`) piled up in one
 *    sentence, and `sinun` before a word that already carries the suffix. An ambiguous reading
 *    (`nimesi` = your name or "he/she named") counts only right after `sinun`.
 */
import type { Sentence, WordToken } from './prose.js';
import type { VoikkoWord } from './voikko.js';
import type { B1HitFi } from './b1rules-fi.js';

type Analysis = Record<string, string>;
const analysesOf = (w: WordToken, analyses: Map<string, VoikkoWord>): Analysis[] => (analyses.get(w.clean)?.analyses ?? []) as Analysis[];

// --- passive temporal ---------------------------------------------------------------------

/** A fixed phrase that reads as ordinary Finnish: not reported. */
const TEMPORAL_FIXED = new Set(['tarvittaessa']);
const PASSIVE_TEMPORAL = /tt[aä]ess[aä]$/u;

export const PASSIVE_TEMPORAL_RULE = {
  ruleId: 'fi-wordy-passive-temporal',
  category: 'wordy' as const,
  plain: 'kun + verb (kun noudat) / -n yhteydessä (noudon yhteydessä)',
  note: 'The passive -ttaessa/-ttäessä form is bookish; a kun clause or an "yhteydessä" phrase is easier. Keep it in legal or technical text.',
  basis: 'editorial' as const,
};

export function findPassiveTemporalFi(sentences: Sentence[], analyses: Map<string, VoikkoWord>): B1HitFi[] {
  const hits: B1HitFi[] = [];
  for (const s of sentences) {
    for (const w of s.words) {
      const surface = w.clean.toLowerCase();
      if (!PASSIVE_TEMPORAL.test(surface) || TEMPORAL_FIXED.has(surface)) continue;
      const a = analysesOf(w, analyses);
      if (a.length === 0 || !a.every((x) => x.CLASS === 'teonsana' && x.MOOD === 'E-infinitive' && x.BASEFORM)) continue;
      // The active form of every reading: base verb without its last vowel + essa/essä.
      const end = surface.endsWith('ä') ? 'essä' : 'essa';
      if (a.some((x) => x.BASEFORM!.toLowerCase().replace(/[aä]$/u, '') + end === surface)) continue;
      hits.push({ ...PASSIVE_TEMPORAL_RULE, index: s.start + w.start, end: s.start + w.end, matched: w.raw });
    }
  }
  return hits;
}

// --- per ----------------------------------------------------------------------------------

const PER_LATIN = new Set(['se', 'capita', 'cent', 'mille', 'annum', 'diem', 'pedes']);

export const PER_RULE = {
  ruleId: 'fi-wordy-per',
  category: 'wordy' as const,
  plain: 'elative/ablative (2 % tilauksesta, 5 € hengeltä) / kohden (tilausta kohden)',
  note: '"per" is a loan preposition that Voikko does not accept as Finnish. In a fee, it can also read as ambiguous ("per verkkotilaus": any order placed online).',
  basis: 'editorial' as const,
};

/** An amount right before `per`: a number, %, €, euro(a), prosentti(a). Units (millimoolia per litra) are not reported. */
const AMOUNT_BEFORE = /(?:€|%|\d|\beuroa?|\beuron|\bprosenttia?|\bsenttiä?)\s*$/iu;

/** Lowercase `per` after an amount and before another word of the same sentence (not a Latin set phrase). */
export function findPerFi(sentences: Sentence[]): B1HitFi[] {
  const hits: B1HitFi[] = [];
  for (const s of sentences) {
    s.words.forEach((w, i) => {
      const next = s.words[i + 1];
      if (w.raw !== 'per' || !next || PER_LATIN.has(next.clean.toLowerCase()) || !AMOUNT_BEFORE.test(s.text.slice(Math.max(0, w.start - 40), w.start))) return;
      hits.push({ ...PER_RULE, index: s.start + w.start, end: s.start + next.end, matched: s.text.slice(w.start, next.end) });
    });
  }
  return hits;
}

// --- possessive stacking ------------------------------------------------------------------

export const POSSESSIVE_STACK_DEFAULT = 3;

export interface PossessiveStackHit { index: number; end: number; count: number; words: string[]; sentenceText: string }
export interface RedundantSinunHit { index: number; end: number; matched: string }
export interface PossessiveReport {
  min: number;
  /** Sentences with at least `min` words with a -si suffix. */
  stacks: PossessiveStackHit[];
  /** `sinun` directly before a word with a -si suffix. */
  redundant: RedundantSinunHit[];
  /** All words counted as carrying -si. */
  total: number;
}

const isNoun2s = (x: Analysis) => x.CLASS === 'nimisana' && x.POSSESSIVE === '2s';
/** Every reading is a noun with the 2s suffix. */
const surePossessive = (a: Analysis[]) => a.length > 0 && a.every(isNoun2s);
/** A noun reading with 2s next to verb readings only (nimesi, kuvasi, lasi-like). */
const ambiguousPossessive = (a: Analysis[]) => a.some(isNoun2s) && a.every((x) => isNoun2s(x) || x.CLASS === 'teonsana');
/** `sinun`: every reading is the genitive of the pronoun sinä. */
const isSinun = (a: Analysis[]) => a.length > 0 && a.every((x) => x.CLASS === 'asemosana' && x.BASEFORM === 'sinä' && x.SIJAMUOTO === 'omanto');

export function analyzePossessiveStackFi(sentences: Sentence[], analyses: Map<string, VoikkoWord>, min = POSSESSIVE_STACK_DEFAULT): PossessiveReport {
  const stacks: PossessiveStackHit[] = [];
  const redundant: RedundantSinunHit[] = [];
  let total = 0;
  for (const s of sentences) {
    const counted: WordToken[] = [];
    s.words.forEach((w, i) => {
      const a = analysesOf(w, analyses);
      const prev = i > 0 ? analysesOf(s.words[i - 1], analyses) : [];
      const afterSinun = isSinun(prev);
      if (surePossessive(a) || (afterSinun && ambiguousPossessive(a))) {
        counted.push(w);
        if (afterSinun) redundant.push({ index: s.start + s.words[i - 1].start, end: s.start + w.end, matched: s.text.slice(s.words[i - 1].start, w.end) });
      }
    });
    total += counted.length;
    if (counted.length >= min) {
      stacks.push({ index: s.start + counted[0].start, end: s.start + counted[counted.length - 1].end, count: counted.length, words: counted.map((w) => w.raw), sentenceText: s.text });
    }
  }
  return { min, stacks, redundant, total };
}
