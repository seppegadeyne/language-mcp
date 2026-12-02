/**
 * Synonym suggestions for rare words (Dutch and French).
 *
 * Data (see assets/synonyms/README.md):
 * - nl-synonyms.tsv: 31,199 lemmas, CC BY-SA 4.0, derived from Open Dutch
 *   WordNet 1.4 (cite Postma et al. 2016).
 * - fr-synonyms.tsv: LGPL-2.1-or-later, derived from the Dicollecte/LibreOffice
 *   French thesaurus thes_fr.dat 2.3 (first four synonyms per sense, single
 *   words, only pairs that the thesaurus also lists in the other direction).
 * Combined with the Zipf frequency table: a synonym is only suggested when it
 * is meaningfully more frequent than the flagged word, so we never propose one
 * rare word in place of another.
 *
 * Each table is parsed once per process. Suggestions are review hints, never
 * automatic replacements: synonyms are sense-based and the tool does not
 * resolve which sense a text intends.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getZipf, type FrequencyLang } from './frequency.js';

const tables = new Map<FrequencyLang, Map<string, string[]>>();

function loadTable(lang: FrequencyLang): Map<string, string[]> {
  const cached = tables.get(lang);
  if (cached) return cached;
  const candidates = [
    join(__dirname, '..', 'assets', 'synonyms', `${lang}-synonyms.tsv`),
    join(process.cwd(), 'assets', 'synonyms', `${lang}-synonyms.tsv`),
  ];
  const map = new Map<string, string[]>();
  for (const file of candidates) {
    let raw: string;
    try {
      raw = readFileSync(file, 'utf8');
    } catch {
      continue; // try next; a missing table only means no suggestions
    }
    for (const line of raw.split('\n')) {
      const tab = line.indexOf('\t');
      if (tab <= 0) continue;
      map.set(line.slice(0, tab), line.slice(tab + 1).split(','));
    }
    break;
  }
  tables.set(lang, map);
  return map;
}

/** True when a synonym table for the language was found and is not empty. */
export function synonymTableAvailable(lang: FrequencyLang): boolean {
  return loadTable(lang).size > 0;
}

export interface SynonymSuggestion {
  word: string;
  zipf: number;
  suggestions: string[]; // max 3, each strictly more frequent than `word`
}

/** Get frequent-enough synonyms for a word, or null when none qualify. */
export function suggestSynonyms(word: string, max = 3, minZipfGain = 0.5, lang: FrequencyLang = 'nl'): SynonymSuggestion | null {
  const key = word.toLowerCase();
  const raw = loadTable(lang).get(key);
  if (!raw || raw.length === 0) return null;
  const wordZipf = getZipf(key, lang);
  if (wordZipf === null) return null; // unknown frequency: no safe comparison
  const out: string[] = [];
  for (const syn of raw) {
    if (out.length >= max) break;
    if (syn === key || syn.includes(' ') || syn.includes('-')) continue;
    const synZipf = getZipf(syn, lang);
    if (synZipf === null) continue; // not a known common form
    if (synZipf - wordZipf < minZipfGain) continue; // not clearly simpler
    out.push(syn);
  }
  if (out.length === 0) return null;
  return { word: key, zipf: wordZipf, suggestions: out };
}
