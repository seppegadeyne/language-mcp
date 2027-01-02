/**
 * Prose structure extraction: paragraphs, sentences, and word tokens with
 * offsets into the ORIGINAL text.
 *
 * Design rules (mirroring the iPengAI protected-node pattern):
 * - code blocks, inline code, URLs, and emails are stripped before analysis
 *   (same protections as src/tokenize.ts, but offset-preserving where
 *   possible: strippables are replaced by spaces of equal length so that
 *   sentence and word offsets stay valid against the source text);
 * - abbreviation protection replaces dots inside known Dutch or English
 *   abbreviations with a placeholder byte before splitting, then restores them;
 * - every sentence/word reports start/end offsets in the original input so
 *   findings can be traced back exactly (never guess positions).
 */

import { nfc } from './nfc.js';
import { EMAIL_RE, maskDomains } from './tokenize.js';

export interface Sentence {
  text: string;
  start: number; // offset in original text
  end: number;
  words: WordToken[];
}

export interface WordToken {
  raw: string;
  clean: string; // lowercase, punctuation stripped
  start: number;
  end: number;
}

export interface Paragraph {
  start: number;
  end: number;
  text: string;
}

export type ProseLang = 'nl' | 'en' | 'fr' | 'fi';

// Letters only: the Latin-1 block also holds the signs × (U+00D7) and ÷ (U+00F7).
// Combining marks (U+0300-U+036F) continue a word, never start one.
const L = 'A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F';
// A dotted abbreviation (o.a., i.v.m., e.g., U.S.) is one word, not one per letter.
const WORD_RE = new RegExp(`(?<![${L}])[A-Za-z](?:\\.[A-Za-z])+(?![${L}])|[${L}][${L}'’\\u00AD\\u0300-\\u036F-]*`, 'g');
// Finnish: a word token also takes ":" plus 1-4 lowercase letters when the
// character before the colon is an uppercase letter or a digit and no letter
// follows (EU:ssa, YK:n, A:n, 5:een). Everything else matches like WORD_RE.
const FI_COLON_ENDING = '(?::\\p{Ll}{1,4}(?!\\p{L}))';
const FI_WORD_RE = new RegExp(
  `(?<![${L}])[A-Za-z](?:\\.[A-Za-z])+(?![${L}])|[${L}][${L}'’\\u00AD\\u0300-\\u036F-]*(?:(?<=\\p{Lu})${FI_COLON_ENDING})?|(?<![\\p{L}\\p{N}_.,:])\\d+${FI_COLON_ENDING}`,
  'gu'
);

// Abbreviations whose dot must not end a sentence (lowercase, no final dot).
const ABBREVIATIONS: Record<ProseLang, string[]> = {
  nl: [
    'bv', 'dr', 'mr', 'mw', 'prof', 'ir', 'ing', 'arts', 'jr', 'sr', 'st',
    'etc', 'z', 'nr', 'pag', 'afb', 'tel', 'evt', 'nl', 'bel', 'bijv', 'ca',
    'i.v.m', 'a.s', 'o.a', 'o.i.d', 'm.a.w', 'v.z.w', 'e.a', 'm.b.v', 'd.m.v',
    't.h.n', 'incl', 'excl', 'max', 'min', 'tgt', 'med', 'uk',
  ],
  en: [
    'mr', 'mrs', 'ms', 'dr', 'prof', 'jr', 'sr', 'st', 'mt', 'vs', 'etc',
    'e.g', 'i.e', 'a.m', 'p.m', 'u.s', 'u.s.a', 'u.k', 'inc', 'ltd', 'corp',
    'approx', 'dept', 'fig', 'jan', 'feb', 'apr', 'jul', 'aug', 'sep', 'sept',
    'oct', 'nov', 'dec', 'max', 'min', 'incl', 'excl', 'ca', 'ft', 'lb', 'oz',
    // Not listed on purpose: "no", "co", "est", "mar", "jun": those are also
    // ordinary words that can end a sentence ("The answer is no.").
  ],
  fr: [
    'mme', 'mlle', 'mm', 'dr', 'pr', 'mgr', 'st', 'ste', 'etc', 'cf', 'env',
    'tél', 'av', 'bd', 'fig', 'pp', 'vol', 'p.ex', 'c.-à-d', 'qqch', 'qqn',
    'max', 'min', 'réf', 'éd', 'cie', 'ets', 'sté', 'incl', 'excl', 'ca',
    'n.b', 'p.s', 'a.m', 'p.m', 'j.-c', 'e.g', 'i.e',
    // Legal and reference abbreviations: p. ex., art. 5, al. 2, chap. 3, apr. J.-C.
    'ex', 'chap', 'apr', 'boul', 's.a', 'bte', 'vs',
    // Not listed on purpose: "est" (ordinary verb) and single letters ("M."
    // is covered by the capital-initial rule below).
  ],
  fi: [
    // Verified "with period" abbreviations (Kielitoimiston ohjepankki,
    // Kotus: https://kielitoimistonohjepankki.fi/ohje/lyhenteet-pisteelliset/).
    // n/s/v are ordinary words or end sentences ("noin", "sivu",
    // "vuonna"), so they are protected only before a digit (see below).
    // Deliberately left out because the dot can't be made safe: p. (päivä),
    // ma. (määräaikainen), ap. (aamupäivä), ip. (iltapäivä).
    'esim', 'ao', 'jne', 'ks', 'vrt', 'ym', 'yms', 'tms', 'mm', 'ns', 'nk', 'huom',
    'os', 'puh', 'ts', 'eaa', 'em', 'ko', 'jr', 'sr', 'mt', 'mts', 'pvm', 'ark', 'vt',
  ],
};

// Finnish list abbreviations and the unit mm are protected by dedicated rules
// below; the generic loop must not protect them unconditionally.
const FI_LIST_ABBREVIATIONS = new Set(['jne', 'yms', 'ym', 'tms', 'mm']);

const DOT = '\x00'; // placeholder, same length as '.', offsets preserved

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Replace code/URL/email spans with spaces of equal length. */
export function stripNonProse(text: string): string {
  let t = text;
  const blanks = (m: string) => ' '.repeat(m.length);
  t = t.replace(/```[\s\S]*?```/g, blanks);
  t = t.replace(/`[^`\r\n]*`/g, blanks);
  t = t.replace(/\b(?:https?:\/\/|www\.)\S+/gi, blanks);
  t = t.replace(new RegExp(EMAIL_RE.source, 'gi'), blanks);
  // Bare domain names without a protocol (Voorbeeldwinkel.nl), optionally with
  // a path; length-preserving like the other strips. Same pattern as the
  // spelling tokenizer, so both layers agree on what is prose.
  return maskDomains(t, blanks);
}

// " etc." / "(o.a." — abbreviation followed by a dot, not at a real end.
// Escape inner dots: unescaped, "i.v.m" would also match "ixvym".
// jne/yms/ym/tms/mm are protected by the dedicated Finnish rules below.
// Built once: a translation check calls this for every block.
const ABBREVIATION_RES = Object.fromEntries(Object.entries(ABBREVIATIONS).map(([lang, list]) => [lang,
  list.filter((ab) => lang !== 'fi' || !FI_LIST_ABBREVIATIONS.has(ab)).map((ab) => new RegExp(`(^|[\\s(\u00a0[])(${escapeRe(ab)})\\.`, 'gi')),
])) as Record<ProseLang, RegExp[]>;

/** Protect dots that belong to abbreviations, so they do not split sentences. */
export function protectAbbreviations(text: string, lang: ProseLang = 'nl'): string {
  let t = text;
  for (const re of ABBREVIATION_RES[lang]) {
    t = t.replace(re, (_m, p1: string, p2: string) => `${p1}${p2.replace(/\./g, DOT)}${DOT}`);
  }
  // Finnish list abbreviations (jne, yms, ym, tms) close a list: protect the
  // dot only when a lowercase letter or a digit follows (after whitespace).
  if (lang === 'fi') t = t.replace(/(^|[\s(\u00a0[])(jne|yms|ym|tms)\.(?=[\s\u00a0]+[\p{Ll}\d])/gu, (_m, p1: string, p2: string) => `${p1}${p2}${DOT}`);
  // Finnish mm (millimeter) right after a digit is a unit, not an abbreviation.
  if (lang === 'fi') t = t.replace(/(^|[\s(\u00a0[])((?<!\d\s)mm)\./gu, (_m, p1: string, p2: string) => `${p1}${p2}${DOT}`);
  // French "l'art. 5": after an elision only when a number follows ("l'art." can end a sentence).
  // p., art., al., no. are also words ("le pop art."): only before a number.
  if (lang === 'fr') t = t.replace(/(^|[\s(\u00a0['’])(art|al|chap|ex|p|no)\.(?=[\s\u00a0]+(?:\d|ex[.\x00]))/gi, (_m, p1: string, p2: string) => `${p1}${p2}${DOT}`);
  // Dutch "art. 5" (artikel); "art" is also a word, so only before a number.
  if (lang === 'nl') t = t.replace(/(^|[\s(\u00a0[])(art)\.(?=[\s\u00a0]+\d)/gi, (_m, p1: string, p2: string) => `${p1}${p2}${DOT}`);
  // Finnish n. (noin), s. (sivu), v. (vuonna): all ordinary words that can
  // end a sentence; protect them only before a digit, like the French p./art.
  if (lang === 'fi') t = t.replace(/(^|[\s(\u00a0[])(n|s|v)\.(?=[\s\u00a0]+\d)/gi, (_m, p1: string, p2: string) => `${p1}${p2}${DOT}`);
  // Finnish ordinals and dates: a number + period + space + lowercase letter or
  // digit is an ordinal/date, not a sentence end (3. kerros, 7. joulukuuta 2026,
  // 24.12. klo 18). A capital letter after the dot still ends the sentence.
  if (lang === 'fi') t = t.replace(/(\d)\.(?=\s+[\p{Ll}\d])/gu, (_m, d: string) => `${d}${DOT}`);
  // Finnish date ranges: "2.–7. marraskuuta" — the dot before the en dash.
  if (lang === 'fi') t = t.replace(/(\d)\.(?=[–—-]\d)/g, (_m, d: string) => `${d}${DOT}`);
  // Single capital initials: "J. Jansen" — letter + dot + space + capital.
  t = t.replace(/(^|[\s(\u00a0[])([A-Z])\.(?=\s+[A-Z])/g, (_m, p1: string, p2: string) => `${p1}${p2}${DOT}`);
  // Decimals ("3.5"):
  // Lookahead, not a consumed digit: "0.5.0" has two dots between digits.
  t = t.replace(/(\d)\.(?=\d)/g, `$1${DOT}`);
  return t;
}

export function splitParagraphs(text: string): Paragraph[] {
  const paras: Paragraph[] = [];
  const re = /[^\n]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].trim().length > 0) {
      paras.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
    }
  }
  return paras;
}

/**
 * Split into sentences on ., !, ?, … followed by a boundary. Runs on
 * abbreviation-protected text; returned offsets map back to the original
 * input because every transformation so far is length-preserving.
 */
export function splitSentences(protectedText: string): Array<{ text: string; start: number; end: number }> {
  const out: Array<{ text: string; start: number; end: number }> = [];
  // Closing quotes/brackets may follow the terminator: straight, curly
  // (US style: “Stop.” Then...), and guillemets.
  // A dot directly followed by a letter or digit (S.N.C.F., Node.js, "€.Livraison")
  // stays inside the sentence; without that branch the text before it was skipped.
  const BODY = '(?:[^.!?…\\n]|\\.(?=[\\p{L}\\d]))+';
  const CLOSE = '(?:["\'»”’)\\]*_~|]|</[A-Za-z][A-Za-z0-9]*>|\\[\\^?\\d{1,3}\\])*';
  const re = new RegExp(`(${BODY}(?:[.!?…]+${CLOSE}(?=\\s|$|<[A-Za-z])|(?=\\n)|$))|${BODY}`, 'gu');
  let held: number | undefined; // start of a stretch whose mark is no boundary: it joins the next one
  let m: RegExpExecArray | null;
  while ((m = re.exec(protectedText)) !== null) {
    if (m[1] === undefined) {
      held ??= m.index;
      continue;
    }
    const from = held ?? m.index;
    held = undefined;
    const raw = protectedText.slice(from, m.index + m[0].length);
    if (raw.trim().length === 0) {
      if (re.lastIndex === m.index) re.lastIndex++;
      continue;
    }
    const start = from + raw.length - raw.trimStart().length;
    out.push({ text: raw.trim(), start, end: from + raw.length });
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return out;
}

/** Word tokens with offsets inside a sentence (or any text snippet). */
export function wordTokens(text: string, lang: ProseLang = 'nl'): WordToken[] {
  const tokens: WordToken[] = [];
  let m: RegExpExecArray | null;
  const re = lang === 'fi' ? FI_WORD_RE : WORD_RE;
  re.lastIndex = 0;
  while ((m = re.exec(text)) !== null) {
    let clean = m[0].replace(/\u00AD/g, ''); // soft hyphens: invisible, not part of the word
    clean = clean.replace(/(?<!['’-])['’-]+$/, '');
    clean = clean.replace(/^['’]+/, '');
    // One-letter words count: "a", "I", "u", "à", "y" are frequent, and the
    // French passive needs "a" as an auxiliary ("a été envoyé").
    if (clean.length < 1) continue;
    tokens.push({ raw: m[0], clean: nfc(clean).toLowerCase(), start: m.index, end: m.index + m[0].length });
  }
  return tokens;
}

/**
 * Join soft line wraps: a newline inside a sentence (hard-wrapped Markdown,
 * copy from a PDF) is not a sentence or paragraph boundary. A newline counts
 * as soft when the line before it does not end in sentence punctuation or a
 * colon and the next line continues in lowercase. Headings, list items, and
 * blank-line paragraph breaks keep their newline. Length-preserving
 * (newline becomes a space), so offsets stay valid.
 */
export function joinSoftWraps(text: string): string {
  return text.replace(/([^\s.!?…:;])([ \t]*)\n(?=[ \t]*[a-z\u00DF-\u00FF])/g, (_m, p1: string, sp: string) => `${p1}${sp} `);
}

/** Full pipeline: paragraphs + sentences (with words) on stripped text. */
export function analyzeProse(
  text: string,
  lang: ProseLang = 'nl'
): { sentences: Sentence[]; paragraphs: Paragraph[] } {
  const stripped = joinSoftWraps(stripNonProse(text));
  const protectedText = protectAbbreviations(stripped, lang);
  const sentences: Sentence[] = splitSentences(protectedText).map((s) => {
    const sentText = s.text.replace(new RegExp(DOT, 'g'), '.');
    // Offsets: DOT has the same length as '.', so s.start/s.end are valid
    // for both protected and original text; slice from the stripped text to
    // keep the visible wording (restore dots for reporting).
    return {
      text: sentText,
      start: s.start,
      end: s.end,
      words: wordTokens(stripped.slice(s.start, s.end).replace(new RegExp(DOT, 'g'), '.'), lang),
    };
  });
  // A leftover "sentence" without words (a stray abbreviation dot) would lower
  // the average sentence length; French and Finnish drop them (Dutch and
  // English keep the calibrated behavior).
  return { sentences: lang === 'fr' || lang === 'fi' ? sentences.filter((s) => s.words.length > 0) : sentences, paragraphs: splitParagraphs(stripped) };
}
