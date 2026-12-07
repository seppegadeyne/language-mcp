/**
 * Finnish "plain language" morphology: action nouns, long compounds, base forms.
 *
 * Built on Voikko analyses (no hunspell). Verified against libvoikko 4.3.3:
 * an action noun either is a MINEN-infinitive verb (kehittäminen, parantaminen)
 * or is a non-compound noun whose WORDBASES ends in `+suffix(+suffix)` with an
 * action derivation suffix in the whitelist (tarkastus, käyttö, toteutus,
 * valinta, myynti, suunnittelu, valvonta, hankinta, käsittely, selvitys,
 * arviointi, ohjaus, verotus). Ordinary nouns have no such tail (talo, ihminen,
 * kaupunki, vuosi, raha, auto, opettaja — the last ends in `+ja(+ja)`, not an
 * action suffix; puhelu ends in `+u(+u)` and is a known false positive).
 *
 * The suffix test does not look at the base: property nouns from adjectives
 * (mahdollisuus, kokonaisuus, rakkaus) count too, as -heid and -ité do in the
 * Dutch and French tools.
 *
 * A compound (STRUCTURE with `=` signs) never counts as an action noun:
 * compounds are reported separately by findLongCompoundsFi.
 *
 * A word without analyses is unknown and never gives a finding.
 */

import type { Sentence } from './prose.js';
import type { VoikkoWord } from './voikko.js';

export type NominalizationKind = 'minen' | 'derivational';

export interface NominalizationHitFi {
  index: number;
  end: number;
  word: string;
  kind: NominalizationKind;
  sentenceText: string;
}

export interface NominalizationsFiReport {
  hits: NominalizationHitFi[];
  /** Hits per 100 words in the checked sentences. */
  per100: number;
}

export interface CompoundHitFi {
  index: number;
  end: number;
  word: string;
  parts: number;
  sentenceText: string;
}

export interface CompoundsFiReport {
  hits: CompoundHitFi[];
}

interface AnalysisLike {
  CLASS?: string;
  MOOD?: string;
  STRUCTURE?: string;
  WORDBASES?: string;
  BASEFORM?: string;
}

function analysesOf(word: string, analyses: Map<string, VoikkoWord>): AnalysisLike[] {
  return (analyses.get(word)?.analyses ?? []) as AnalysisLike[];
}

const NAME_CLASSES = new Set(['etunimi', 'sukunimi', 'nimi', 'paikannimi']);
const ACTION_SUFFIXES = new Set(['us', 'ys', 'ti', 'u', 'y', 'ta', 'tö', 'to']);

/** Number of parts in a Voikko STRUCTURE string: each "=" starts a part. */
function structureParts(structure: string): number {
  return (structure.match(/=/g) ?? []).length;
}

function isNominalizationAnalysis(a: AnalysisLike): NominalizationKind | null {
  // MINEN-infinitive: teonsana with MOOD=MINEN-infinitive (kehittäminen).
  if (a.MOOD === 'MINEN-infinitive') return 'minen';
  if (a.CLASS !== 'nimisana') return null;
  // compound nouns are reported by findLongCompoundsFi, not as action nouns
  if (a.STRUCTURE && structureParts(a.STRUCTURE) > 1) return null;
  const wb = a.WORDBASES ?? '';
  const m = /\+([^+(]+)\((\+?[a-zåäö]+)\)$/.exec(wb);
  if (!m) return null;
  if (!ACTION_SUFFIXES.has(m[2].replace(/^\+/, ''))) return null;
  return 'derivational';
}

export function findNominalizationsFi(
  sentences: Sentence[],
  analyses: Map<string, VoikkoWord>,
): NominalizationsFiReport {
  const hits: NominalizationHitFi[] = [];
  let wordCount = 0;
  for (const s of sentences) {
    wordCount += s.words.length;
    for (const w of s.words) {
      const a = analysesOf(w.clean, analyses);
      if (a.length === 0) continue;
      let kind: NominalizationKind | null = null;
      for (const x of a) {
        kind = isNominalizationAnalysis(x);
        if (kind) break;
      }
      if (!kind) continue;
      hits.push({ index: s.start + w.start, end: s.start + w.end, word: w.raw, kind, sentenceText: s.text });
    }
  }
  return { hits, per100: wordCount === 0 ? 0 : (hits.length / wordCount) * 100 };
}

export function findLongCompoundsFi(
  sentences: Sentence[],
  analyses: Map<string, VoikkoWord>,
  minParts = 3,
): CompoundsFiReport {
  const hits: CompoundHitFi[] = [];
  for (const s of sentences) {
    for (const w of s.words) {
      const a = analysesOf(w.clean, analyses);
      if (a.length === 0) continue;
      // Smallest count over the non-name readings (all readings when every one is a name): a word is
      // a long compound only when every reading says so.
      const real = a.filter((x) => !NAME_CLASSES.has(x.CLASS ?? ''));
      const parts = Math.min(...(real.length > 0 ? real : a).map((x) => structureParts(x.STRUCTURE ?? '')));
      if (parts < minParts) continue;
      hits.push({ index: s.start + w.start, end: s.start + w.end, word: w.raw, parts, sentenceText: s.text });
    }
  }
  return { hits };
}

/** Distinct lowercase base forms of the non-name readings in canonical order (names only when there is no other reading). */
export function baseFormsOf(word: string, analyses: Map<string, VoikkoWord>): string[] {
  const a = analysesOf(word, analyses);
  const real = a.filter((x) => !NAME_CLASSES.has(x.CLASS ?? ''));
  return [...new Set((real.length > 0 ? real : a).flatMap((x) => (x.BASEFORM ? [x.BASEFORM.toLowerCase()] : [])))];
}

/** The most basic lemma: the readings are sorted by the wrapper, so this does not depend on the dictionary build. */
export function baseFormOf(word: string, analyses: Map<string, VoikkoWord>): string | undefined {
  return analysesOf(word, analyses)[0]?.BASEFORM?.toLowerCase();
}

/**
 * Words whose lowercase form has no analysis but whose written form differs (`helsingissä` -> `Helsingissä`):
 * Voikko knows proper names only as written. Maps the lowercase form to the first written form seen.
 */
export function writtenFormsWithoutAnalysis(sentences: Sentence[], analyses: Map<string, VoikkoWord>): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of sentences) {
    for (const w of s.words) {
      if (out.has(w.clean) || analysesOf(w.clean, analyses).length > 0) continue;
      const written = w.raw.normalize('NFC').replace(/\u00AD/g, '');
      if (written !== w.clean) out.set(w.clean, written);
    }
  }
  return out;
}
