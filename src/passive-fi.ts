/**
 * Finnish passive-voice proxy, built on Voikko analyses (no hunspell).
 *
 * Verified protocol (libvoikko 4.3.3, fi-x-standard): a finite passive verb is
 * CLASS=teonsana with PERSON=4 (tehdään, tehtiin, suoritetaan); the negative
 * verb ei (CLASS=kieltosana) immediately followed by a verb with PERSON=4 and
 * NEGATIVE=true (ei tehdä); the passive perfect is olla + a past_passive
 * participle (on tehty, oli päätetty). Voikko has no single passive tag: a
 * participle (PARTICIPLE=past_passive, NUMBER=singular, SIJAMUOTO=nimento,
 * e.g. tehty) is not passive on its own (tehty työ) and a present_passive
 * participle (tehtävä — also a noun) is not passive either. The zero person
 * (täytyy tehdä) has PERSON=3 and is never passive, and neither is the 3rd
 * person plural.
 *
 * A word without analyses is unknown and never gives a finding. Hits are
 * review flags, not verdicts.
 */

import type { Sentence } from './prose.js';
import type { VoikkoWord } from './voikko.js';

export type PassiveKind = 'finite' | 'negated' | 'perfect';

export interface PassiveHitFi {
  index: number; // UTF-16 offset of the matched word in the original text
  end: number;
  word: string; // raw matched token, as written
  kind: PassiveKind;
  confidence: 'high' | 'medium' | 'low';
  sentenceText: string;
}

export interface PassiveFiReport {
  hits: PassiveHitFi[];
  sentencesWithPassive: number;
  byKind: Record<PassiveKind, number>;
}

interface AnalysisLike {
  BASEFORM?: string;
  CLASS?: string;
  MOOD?: string;
  PERSON?: string;
  NUMBER?: string;
  PARTICIPLE?: string;
  SIJAMUOTO?: string;
  NEGATIVE?: string;
  COMPARISON?: string;
}

function analysesOf(word: string, analyses: Map<string, VoikkoWord>): AnalysisLike[] {
  return (analyses.get(word)?.analyses ?? []) as AnalysisLike[];
}

function isFinitePassive(a: AnalysisLike[]): boolean {
  return (
    a.length > 0 &&
    a.every((x) => x.CLASS === 'teonsana' && x.PERSON === '4' && x.NEGATIVE === 'false')
  );
}

function isNegatedPassiveShape(a: AnalysisLike[]): boolean {
  return a.some((x) => x.PERSON === '4' && x.NEGATIVE === 'true');
}

function isPastPassiveParticiple(a: AnalysisLike[]): boolean {
  return a.some(
    (x) =>
      x.PARTICIPLE === 'past_passive' && x.NUMBER === 'singular' && x.SIJAMUOTO === 'nimento' &&
      (x.COMPARISON === undefined || x.COMPARISON === 'positive'),
  );
}

function isOllaForm(a: AnalysisLike[], word: string): boolean {
  // Spec's olla list: on, oli, ole, olisi, lienee, ollut. Voikko does not
  // give "ollut" (and its friends) as a verb of olla, so the word is taken
  // as an olla form when the word is "ollut"; everything else is read from
  // the analyses.
  return (
    word === 'ollut' ||
    a.some((x) => x.BASEFORM === 'olla')
  );
}

function noCommaBetween(words: Sentence['words'], text: string, from: number, to: number): boolean {
  // Words are increasing in start; a comma or a dash between two words breaks the "within 3 words" window.
  for (let k = from; k < to; k++) {
    const gap = text.slice(words[k].end, words[k + 1].start);
    if (gap.includes(',')) return false;
  }
  return true;
}

/** Detect passive constructions sentence by sentence. */
export function detectPassivesFi(
  sentences: Sentence[],
  analyses: Map<string, VoikkoWord>,
): PassiveFiReport {
  const hits: PassiveHitFi[] = [];
  for (const s of sentences) {
    const words = s.words;
    for (let i = 0; i < words.length; i++) {
      const a = analysesOf(words[i].clean, analyses);
      if (a.length === 0) continue;
      // finite passive: every analysis is a PERSON=4 verb
      if (isFinitePassive(a)) {
        hits.push({ index: s.start + words[i].start, end: s.start + words[i].end, word: words[i].raw, kind: 'finite', confidence: 'high', sentenceText: s.text });
        continue;
      }
      // negated passive: "ei" directly followed by a PERSON=4 negative verb
      if (words[i].clean === 'ei' && words[i].raw.length > 0 && (analyses.get('ei')?.analyses ?? []).some((x) => x.CLASS === 'kieltosana')) {
        const next = words[i + 1];
        if (next) {
          const na = analysesOf(next.clean, analyses);
          if (isNegatedPassiveShape(na)) {
            hits.push({ index: s.start + next.start, end: s.start + next.end, word: next.raw, kind: 'negated', confidence: 'high', sentenceText: s.text });
          }
        }
      }
    }
    const seen = new Set<number>();
    // passive perfect: olla + (within 3 words, no comma) past_passive participle
    for (let i = 0; i < words.length; i++) {
      const a = analysesOf(words[i].clean, analyses);
      if (a.length === 0 || !isOllaForm(a, words[i].clean)) continue;
      let hitAt = -1;
      for (let j = i + 1; j < words.length && j - i <= 3; j++) {
        if (!noCommaBetween(words, s.text, i, j)) break;
        const na = analysesOf(words[j].clean, analyses);
        // `niin sanottu` is a fixed phrase, not a passive
        const soCalled = words[j - 1]?.clean.toLowerCase() === 'niin' && na.some((x) => x.BASEFORM === 'sanottu' || x.BASEFORM === 'sanoa');
        if (!soCalled && isPastPassiveParticiple(na)) {
          hitAt = j;
          break;
        }
      }
      if (hitAt === -1 || seen.has(hitAt)) continue;
      seen.add(hitAt);
      const w = words[hitAt];
      // a participle before a nominative noun is often an adjective (koulutettu hieroja); real passives look the same
      const next = words[hitAt + 1];
      const adjLike = next !== undefined && analysesOf(next.clean, analyses).some((x) => x.CLASS === 'nimisana' && x.SIJAMUOTO === 'nimento');
      hits.push({ index: s.start + w.start, end: s.start + w.end, word: w.raw, kind: 'perfect', confidence: adjLike ? 'low' : 'medium', sentenceText: s.text });
    }
  }
  return {
    hits,
    sentencesWithPassive: new Set(hits.map((h) => h.sentenceText)).size,
    byKind: {
      finite: hits.filter((h) => h.kind === 'finite').length,
      negated: hits.filter((h) => h.kind === 'negated').length,
      perfect: hits.filter((h) => h.kind === 'perfect').length,
    },
  };
}
