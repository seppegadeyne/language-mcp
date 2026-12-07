/**
 * Finnish address-form (sinä / te) detector, built on Voikko analyses.
 *
 * `te` is plural "you" or formal "you": the tool cannot tell which, so both
 * are counted as the same "te" group. The value of `expected` is matched
 * against the group counts, not against the semantics.
 *
 * Singular markers: a pronoun with BASEFORM=sinä in any analysis (the form
 * `sinä` also has a reading as `se`); POSSESSIVE=2s on a noun; a verb analysis
 * with PERSON=2, NUMBER=singular in a mood other than imperative (voit, saat:
 * `voit` also has a noun reading, a verb reading is enough); an imperative
 * singular only when EVERY analysis of the word is an imperative 2nd person
 * singular verb (valitse; not tee, tilaa, anna, varaa, which are also nouns or
 * names).
 *
 * Plural or formal markers: a pronoun with BASEFORM=te; POSSESSIVE=2p on a
 * noun; a verb analysis with PERSON=2, NUMBER=plural (voitte, saatte, tehkää).
 *
 * The opposite forms are counted separately, not merged. A word with only
 * unknown/missing analyses never gives a hit.
 */

import type { Sentence } from './prose.js';
import type { VoikkoWord } from './voikko.js';

export type VoiceFi = 'sinä' | 'te';

export interface VoiceHitFi {
  index: number;
  end: number;
  word: string; // raw matched token, as written
  form: VoiceFi;
  sentenceText: string;
}

export interface VoiceFiReport {
  expected: VoiceFi;
  singularCount: number;
  pluralCount: number;
  dominant: VoiceFi | null;
  /** Positions of forms that differ from `expected`, sorted by position. */
  hits: VoiceHitFi[];
}

interface AnalysisLike {
  BASEFORM?: string;
  CLASS?: string;
  MOOD?: string;
  PERSON?: string;
  NUMBER?: string;
  POSSESSIVE?: string;
}

function analysesOf(word: string, analyses: Map<string, VoikkoWord>): AnalysisLike[] {
  return (analyses.get(word)?.analyses ?? []) as AnalysisLike[];
}

function singularMark(a: AnalysisLike[]): boolean {
  if (a.length === 0) return false;
  if (a.some((x) => x.CLASS === 'asemosana' && x.BASEFORM === 'sinä')) return true;
  if (a.some((x) => x.CLASS === 'nimisana' && x.POSSESSIVE === '2s')) return true;
  if (a.some((x) => x.CLASS === 'teonsana' && x.PERSON === '2' && x.NUMBER === 'singular' && x.MOOD !== 'imperative')) return true;
  return a.every(
    (x) => x.CLASS === 'teonsana' && x.MOOD === 'imperative' && x.PERSON === '2' && x.NUMBER === 'singular',
  );
}

function pluralMark(a: AnalysisLike[]): boolean {
  if (a.length === 0) return false;
  if (a.some((x) => x.CLASS === 'asemosana' && x.BASEFORM === 'te')) return true;
  if (a.some((x) => x.CLASS === 'nimisana' && x.POSSESSIVE === '2p')) return true;
  return a.some((x) => x.CLASS === 'teonsana' && x.PERSON === '2' && x.NUMBER === 'plural');
}

export function analyzeVoiceFi(
  sentences: Sentence[],
  analyses: Map<string, VoikkoWord>,
  expected: VoiceFi = 'sinä',
): VoiceFiReport {
  const hits: VoiceHitFi[] = [];
  let singularCount = 0;
  let pluralCount = 0;
  for (const s of sentences) {
    for (const w of s.words) {
      const a = analysesOf(w.clean, analyses);
      if (a.length === 0) continue;
      // A word is classified into one group: singular if any singular mark is
      // present, else plural. (A word that is both is counted once.)
      const form: VoiceFi | null = singularMark(a) ? 'sinä' : pluralMark(a) ? 'te' : null;
      if (form === null) continue;
      if (form === 'sinä') singularCount++;
      else pluralCount++;
      hits.push({ index: s.start + w.start, end: s.start + w.end, word: w.raw, form, sentenceText: s.text });
    }
  }
  const dominant: VoiceFi | null =
    singularCount === pluralCount ? null : singularCount > pluralCount ? 'sinä' : 'te';
  return {
    expected,
    singularCount,
    pluralCount,
    dominant,
    hits: hits.filter((h) => h.form !== expected),
  };
}
