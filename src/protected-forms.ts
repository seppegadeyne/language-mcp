/**
 * Where a protected term covers text for the spell checks: every occurrence,
 * widened to the forms a name takes in the tool's language (elision, possessive,
 * case ending, hyphenated compound). The rule layers do not use this.
 */
import { nfc } from './nfc.js';
import { hunspellRejected } from './hunspell.js';
import { scanTerms } from './terms.js';

export type SpellLang = 'nl' | 'en_US' | 'fr' | 'fi';
type Span = [number, number];

const END = '(?![\\p{L}\\p{M}\\p{N}])';
const FR_ELISION = /(?<![\p{L}\p{M}\p{N}])(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu)['’]$/iu;
// Genitive, partitive, inessive, elative, adessive, ablative, allative, essive, translative.
const FI_CASES = 'n|a|ä|ta|tä|ssa|ssä|sta|stä|lla|llä|lta|ltä|lle|na|nä|ksi';
const FI_CLITICS = '(?:kin|kaan|kään|ko|kö|han|hän|pa|pä)?';
const WORD_CHAR = /[\p{L}\p{M}\p{N}\u00AD'’-]/u;

/** The ending that may follow this occurrence, or null when the language has none. */
function suffixSource(term: string, lang: SpellLang): string | null {
  const last = term.slice(-1).toLowerCase();
  if (lang === 'nl') {
    // Nora's and Sony's need the apostrophe; Voltiqs and Sydneys do not take one; Bax' has no s.
    const bare = /[sxz]$/i.test(term) ? "|['’]" : /(?:[aiou]|[^aeiou]y)$/i.test(term) ? '' : '|s';
    return `(?:['’]s${bare})${END}`;
  }
  if (lang === 'en_US') return `(?:['’]s${last === 's' ? "|['’]" : ''})${END}`;
  if (lang !== 'fi') return null;
  // The illative lengthens the last vowel (Acmeen); a consonant takes a linking i (Voltiqin).
  const colon = `:(?:${FI_CASES})`;
  // Letter-by-letter acronyms need the colon (EU:n, not EUn); one read as a word may go without (IKEAn).
  const spelled = /^[\p{Lu}\p{N}]+$/u.test(term) && !(term.length >= 4 && /[AEIOUYÄÖ]/.test(term));
  const bare = /[aeiouyäöåé]/.test(last) ? `(?:${last}n|${FI_CASES})` : `i(?:in|${FI_CASES})`;
  return `(?:${colon}${spelled ? '' : `|${bare}`})${FI_CLITICS}${END}`;
}

/** Every occurrence of every term with its ending, in text order. */
export function occurrences(text: string, terms: string[], lang: SpellLang): Span[] {
  const spans: Span[] = [];
  const last: number[] = [];
  const suffixes: Array<RegExp | null> = [];
  // Many terms share an ending rule, and compiling one per term costs more than the scan.
  const compiled = new Map<string, RegExp>();
  const suffixOf = (term: string): RegExp | null => {
    const source = suffixSource(term, lang);
    if (source === null) return null;
    let re = compiled.get(source);
    if (!re) compiled.set(source, re = new RegExp(source, 'uy'));
    return re;
  };
  scanTerms(text, terms, ' \t\u00a0\u202f', (id, index, stop) => {
    if (index < (last[id] ?? 0)) return; // one term never overlaps itself
    last[id] = stop;
    let start = index;
    let end = stop;
    const suffix = suffixes[id] ??= suffixOf(terms[id].trim());
    if (suffix) {
      suffix.lastIndex = end;
      if (suffix.test(text)) end = suffix.lastIndex;
    }
    if (lang === 'fr') start -= FR_ELISION.exec(text.slice(Math.max(0, start - 9), start))?.[0].length ?? 0;
    // A name in single quotes: the tokenizer keeps the closing quote on the word.
    if (/(?<![\p{L}\p{N}])['‘]$/u.test(text.slice(Math.max(0, start - 2), start))
      && /^['’](?![\p{L}\p{N}])/u.test(text.slice(end, end + 2))) end++;
    spans.push([start, end]);
  });
  return spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/**
 * Dutch and English: name-rest and rest-name are covered when every rest is a
 * dictionary word or a code with a digit. One hunspell run for the whole text.
 */
async function hyphenated(text: string, spans: Span[], lang: 'nl' | 'en_US'): Promise<Span[]> {
  const found: Array<{ span: Span; rests: string[] }> = [];
  for (let i = 0; i < spans.length;) {
    let start = spans[i][0];
    while (start > 0 && WORD_CHAR.test(text[start - 1])) start--;
    let end = start;
    const names: Span[] = [];
    // One compound, walked once however many occurrences it holds.
    do {
      const [a, b] = spans[i++];
      if (b > end) {
        end = b;
        while (end < text.length && WORD_CHAR.test(text[end])) end++;
      }
      // Only a name that stands between hyphens or the edges of the compound.
      if (/^['’‘-]?$/.test(text.slice(Math.max(start, a - 1), a)) && /^['’-]?$/.test(text.slice(b, Math.min(end, b + 1)))) names.push([a, b]);
    } while (i < spans.length && spans[i][0] < end);
    if (names.length === 0 || !text.slice(start, end).includes('-')) continue;
    const rests: string[] = [];
    let pos = start;
    let joined = true;
    for (const [a, b] of [...names, [end, end] as Span]) {
      if (a > pos) {
        let gap = text.slice(pos, a).replace(/\u00AD/g, '');
        if (pos === start) gap = gap.replace(/^['’]+/, '');
        if (a === end) gap = gap.replace(/(?<!['’])['’]+$/, '');
        if (gap && ((pos > start && !gap.startsWith('-')) || (a < end && !gap.endsWith('-')))) joined = false;
        const rest = nfc(gap.replace(/^-+|(?<!-)-+$/g, ''));
        // A code has a digit and at most two letters (7B, X2, EN795); dakk7 is not one.
        const parts = rest.split('-').filter((p) => p && !(/\p{N}/u.test(p) && p.replace(/[^\p{L}]/gu, '').length <= 2));
        // A single letter is in the dictionary, but Voltiq-d is an unfinished word.
        if (parts.some((p) => p.length < 2 || /\p{N}/u.test(p))) joined = false;
        else if (parts.length) rests.push(parts.join('-'));
      }
      pos = Math.max(pos, b);
    }
    if (joined) found.push({ span: [start, end], rests });
  }
  const words = [...new Set(found.flatMap((f) => f.rests))];
  const unknown = words.length ? await hunspellRejected(words, lang) : new Set<string>();
  return found.filter((f) => !f.rests.some((r) => unknown.has(r))).map((f) => f.span);
}

export async function protectedForms(text: string, terms: string[], lang: SpellLang) {
  const names = occurrences(text, terms, lang);
  const spans = lang === 'nl' || lang === 'en_US'
    ? [...names, ...(await hyphenated(text, names, lang))].sort((a, b) => a[0] - b[0])
    : names;
  // isName leaves out the rest of a compound: in Voltiq-bespoke the British form stays reported.
  return { spans, isProtected: covers(spans), isName: covers(names) };
}

/** True when [start, end) lies fully inside one of the sorted spans. */
export function covers(spans: Span[]): (start: number, end: number) => boolean {
  // reach[i]: the furthest end among the spans that start at or before span i.
  const reach: number[] = [];
  for (const [, end] of spans) reach.push(Math.max(end, reach[reach.length - 1] ?? 0));
  return (start, end) => {
    let lo = 0;
    let hi = spans.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (spans[mid][0] <= start) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 && reach[lo - 1] >= end;
  };
}
