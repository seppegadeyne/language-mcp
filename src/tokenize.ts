/**
 * Tokenize Dutch, English, or French text into checkable words.
 * Keeps words with hyphens (koel-vries), apostrophes ('s morgens, geëind),
 * and strips surrounding punctuation. Skips numbers, URLs, emails, code.
 *
 * All strips are length-preserving (replaced by spaces of equal length), so
 * every token carries its exact offset in the ORIGINAL text. Looking up
 * positions with text.indexOf(word) would return the first substring match,
 * which can sit inside another word.
 */
import { nfc } from './nfc.js';

export interface Token {
  word: string; // as written in text
  clean: string; // word without trailing punctuation like 's- or sentence dot
  index: number; // offset of `word` in the original text
}

const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
// Lookbehinds anchor each match at the start of its run: with a bare \b the
// engine retried from every position of a long "a.a.a." or "a-a-a-" run
// (quadratic; seconds on 80 KB).
export const EMAIL_RE = /(?<![\w.+-])[\w.+-]+@[\w-]+\.[\w.-]+\b/gi;
// Bare domain names without a protocol (Voorbeeldwinkel.nl, example.com/beamers)
// so their TLD is not flagged as an unknown word. The \b after the TLD keeps
// "this.common" from matching as "this.com". Shared with src/prose.ts.
// A Finnish domain is stripped everywhere, but wi.fi, hi.fi and sci.fi
// (any case) are technical jargon, not domains: they stay prose. Use it through maskDomains.
const BARE_DOMAIN_RE =
  /(?<![\w-])[\w-]+\.(?:nl|com|be|eu|org|net|info|biz|io|ai|dev|app|co|uk|de|fr|edu|gov)\b(?:\/\S*)?|(?<![\w-])(?!(?:wi|hi|sci)\.)[\w-]+\.fi\b(?:\/\S*)?/gi;

/** Mask bare domain names. In "fout.De rest" only the space after the period is missing: that is prose. */
export const maskDomains = (text: string, mask: (m: string) => string): string =>
  text.replace(BARE_DOMAIN_RE, (m) => (/^[^.A-Z]+\.[A-Z]/.test(m) ? m : mask(m)));

const blanks = (m: string) => ' '.repeat(m.length);

/** Spell checks stop after this many words and say so (see spellLimitNote). */
export const MAX_SPELL_WORDS = 20000;

export interface WordScan {
  tokens: Token[];
  /** Offset of the first word that was NOT included, or null when nothing was cut. */
  truncatedAt: number | null;
}

/** Like extractWords, but reports where a word cap cut the scan off. */
export function scanWords(text: string, maxWords = MAX_SPELL_WORDS): WordScan {
  const all = extractWords(text, maxWords + 1);
  if (all.length <= maxWords) return { tokens: all, truncatedAt: null };
  return { tokens: all.slice(0, maxWords), truncatedAt: all[maxWords].index };
}

/** The text that the word check reads: URLs, e-mail addresses, domains, and code are spaces of the same length. */
export function spellText(text: string): string {
  const t = maskDomains(text.replace(URL_RE, blanks).replace(EMAIL_RE, blanks), blanks);
  return t.replace(/```[\s\S]*?```/g, blanks).replace(/`[^`\r\n]*`/g, blanks);
}

export function extractWords(text: string, maxWords = 2000): Token[] {
  const t = spellText(text);

  const tokens: Token[] = [];
  // Letters (plus combining marks, which continue a word, never start one):
  // × (U+00D7) and ÷ (U+00F7) sit inside the Latin-1 letter block. Soft hyphens
  // (\u00AD) also continue a word: they are invisible in print and must not
  // split it. The first character of a token stays a letter, so no token
  // starts with a soft hyphen or a combining mark.
  for (const m of t.matchAll(/[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F][A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F'’\u00AD\u0300-\u036F-]*/g)) {
    const w = m[0];
    let clean = w.replace(/\u00AD/g, ''); // soft hyphens are not part of the word
    clean = clean.replace(/(?<!['’-])['’-]+$/, ''); // trailing apostrophe/hyphen noise
    clean = clean.replace(/^['’]+/, '');
    clean = nfc(clean); // decomposed (NFD) text: compare in a normalized form
    if (clean.length < 2) continue;
    if (/^\d+$/.test(clean)) continue;
    // Skip ALL-CAPS acronyms of <=5 chars (HTML, KMO, VOF) and single letters+dot patterns
    if (/^[A-Z]{2,5}$/.test(clean)) continue;
    tokens.push({ word: w, clean, index: m.index ?? 0 });
    if (tokens.length >= maxWords) break;
  }
  return tokens;
}
