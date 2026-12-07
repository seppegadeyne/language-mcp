/**
 * Zipf word-frequency lookups for the B1 layers (Dutch, French and Finnish).
 *
 * Data: assets/frequency/<lang>-zipf.tsv — top 50k word forms with Zipf
 * frequencies derived from hermitdave/FrequencyWords <lang>_50k.txt
 * (OpenSubtitles2018; content CC BY-SA 4.0). See that directory's README for
 * provenance, license, and the spoken-language bias caveat. Finnish lookups
 * NFC-normalize before lowercasing; Finnish needs no elision handling.
 *
 * Each table is parsed once per process (lazy singleton). Lookup candidates
 * mirror src/hunspell.ts: the install-relative path first, then the current
 * working directory (so a checkout can be run via dist/ from anywhere).
 *
 * A missing file degrades gracefully: the table stays empty, lookups return
 * null, and `frequencyTableAvailable()` lets the server report that the
 * rare-word layer was skipped instead of failing the whole B1 check
 * (regression: a missing nl-zipf.tsv used to fail check_dutch_b1_text with
 * ENOENT — see straffesites-moonshot #183).
 *
 * Unknown words return null and are never treated as rare: compounds and
 * proper names dominate the unknown set, so flagging them would destroy
 * precision.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type FrequencyLang = 'nl' | 'fr' | 'fi';

const tables = new Map<FrequencyLang, { map: Map<string, number>; available: boolean }>();

function loadTable(lang: FrequencyLang): Map<string, number> {
  const cached = tables.get(lang);
  if (cached) return cached.map;
  const candidates = [
    join(__dirname, '..', 'assets', 'frequency', `${lang}-zipf.tsv`),
    join(process.cwd(), 'assets', 'frequency', `${lang}-zipf.tsv`),
  ];
  const map = new Map<string, number>();
  let available = false;
  for (const file of candidates) {
    try {
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        const tab = line.indexOf('\t');
        if (tab <= 0) continue;
        const zipf = Number.parseFloat(line.slice(tab + 1));
        if (Number.isFinite(zipf)) map.set(line.slice(0, tab), zipf);
      }
      available = true;
      break;
    } catch {
      // try the next candidate; a missing table degrades the rare-word
      // layer but must never fail the whole B1 check
    }
  }
  tables.set(lang, { map, available });
  return map;
}

/** True when the frequency table for a language was found and parsed. */
export function frequencyTableAvailable(lang: FrequencyLang = 'nl'): boolean {
  loadTable(lang);
  return tables.get(lang)?.available ?? false;
}

/**
 * Zipf frequency of a word form, or null when not in the top-50k table.
 * French: the source list keeps an elided clitic (l', d', qu') as its own
 * token, so it is stripped before the lookup. Finnish: normalized NFC first.
 */
export function getZipf(word: string, lang: FrequencyLang): number | null {
  // The French table uses straight apostrophes (aujourd'hui, quelqu'un).
  const w = (lang === 'fr' ? stripFrenchElision(word.normalize('NFC')).replace(/’/g, "'") : lang === 'fi' ? word.normalize('NFC') : word).toLowerCase();
  const v = loadTable(lang).get(w);
  return v === undefined ? null : v;
}

/** The word without a leading elided clitic: l'ancrage -> ancrage, aujourd'hui stays. */
export function stripFrenchElision(word: string): string {
  return word.replace(/^(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu)['’](?=\p{L})/iu, '');
}

/**
 * Finnish default for rare_word_zipf_max. The lowest value in the Finnish table is
 * 3.05 (top 50k forms of 119 million tokens), so the default 3 of the other
 * languages flags nothing. 3.25 flags about 3% of the known words in every genre
 * of the evaluation corpus (215 texts, 2026-12-07; tests/eval/b1-fi-corpus.ts).
 */
export const RARE_ZIPF_DEFAULT_FI = 3.25;

/** Zipf frequency of a Dutch word form, or null when not in the top-50k table. */
export function getDutchZipf(word: string): number | null {
  return getZipf(word, 'nl');
}

/** True when the Dutch table knows the word at all (used by tests). */
export function knowsDutchWord(word: string): boolean {
  return loadTable('nl').has(word.toLowerCase());
}
