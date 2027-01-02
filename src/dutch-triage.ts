/**
 * Sort the unknown words of a Dutch spell check: likely errors first, the rest
 * in compact groups. Sorting only: every word comes back exactly once, and a
 * word the limits leave unjudged lands in "other". Real errors occur in every
 * group. Signals and limits: docs/dutch-spelling.md.
 */
import { getZipf } from './frequency.js';
import { reviewDutchWords } from './dutch-accept.js';
import { hunspellRejected, hunspellSuggestions } from './hunspell.js';
import { extractWords, type Token } from './tokenize.js';

export interface UnknownWord {
  word: string;
  suggestions: string[];
  count: number;
  first_index: number;
}

export type Group = 'likely' | 'names' | 'compounds' | 'english' | 'other';
export type Triage<T> = Record<Group, T[]>;

/** Above this many distinct unknown words nothing is judged. */
const MAX_WORDS = 3000;
/** Longest word that gets candidate forms. */
const MAX_LENGTH = 40;
/** Candidate forms per request; words past it stay in "other". */
const MAX_CANDIDATES = 20_000;
/** Long unknown compounds cost hunspell about 1 ms each, so big sets run in parallel. */
const PROCESSES = 6;

const LINKS = ['', 's', 'e', 'en', 'n'];
const ACCENTS = [['ie', 'ië'], ['ei', 'eï'], ['ee', 'eë'], ['oe', 'oë'], ['ui', 'uï'], ['ai', 'aï'], ['ee', 'ée'], ['oi', 'oï'], ['eu', 'eü']];
const PREFIX_RE = /^(anti|semi|bi|uni|mini|super|ultra|pre|eco|agro|mede|privé|multi)-(\p{Ll}.*)$/iu;
// Vowel pairs that need the hyphen (auto-ongeluk, zee-eend).
const CLASH = /^(?:aa|ae|ai|au|ee|ei|eu|ie|ii|ij|oe|oi|oo|ou|ui|uu)$/;

const plain = (s: string) => s.normalize('NFD').replace(/[\p{M}'’]/gu, '').toLowerCase();
const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const clashes = (a: string, b: string) => CLASH.test(plain(a.slice(-1)) + plain(b.charAt(0)));
const zipf = (s: string) => getZipf(s, 'nl') ?? 0;

/** Damerau-Levenshtein distance (a swap of neighbors counts as 1); 9 when the lengths differ by more than 2. */
export function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
      next.push(d);
    }
    before = row;
    row = next;
  }
  return row[b.length];
}

/** Every way to cut a word in two parts of at least three letters, with or without a linking s, e, en, or n. */
function splits(word: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (let i = 3; i <= word.length - 3; i++) {
    const head = word.slice(0, i);
    for (const link of LINKS) {
      if (head.endsWith(link) && i - link.length >= 3) out.push([head.slice(0, i - link.length), word.slice(i)]);
    }
  }
  return out;
}

const accentForms = (word: string): string[] => ACCENTS.flatMap(([from, to]) =>
  [...word.matchAll(new RegExp(from, 'g'))].flatMap((m) => {
    const form = word.slice(0, m.index) + to + word.slice(m.index + from.length);
    return [form, capitalized(form)];
  }));

/** The same word with one linking s or n added or dropped. */
function linkForms(word: string): string[] {
  const out: string[] = [];
  for (let i = 3; i <= word.length - 3; i++) {
    out.push(`${word.slice(0, i)}s${word.slice(i)}`, `${word.slice(0, i)}n${word.slice(i)}`);
    if (word[i] === 's' || word[i] === 'n') out.push(word.slice(0, i) + word.slice(i + 1));
  }
  return out;
}

function candidates(word: string): string[] {
  const lower = word.toLowerCase();
  const out = [lower, capitalized(word)];
  if (word.startsWith('Ij')) out.push(`IJ${word.slice(2)}`);
  if (word.includes('-')) {
    const parts = word.split('-').filter(Boolean);
    return out.concat(parts, parts.map((p) => p.toLowerCase()), parts.join('').toLowerCase());
  }
  return out.concat(accentForms(lower), linkForms(lower), splits(lower).flat());
}

/** A known part that is common or long enough to carry a compound. */
const isPart = (part: string, known: (w: string) => boolean) => known(part) && (zipf(part) >= 2.8 || part.length >= 6);

function isCompound(word: string, known: (w: string) => boolean): boolean {
  return splits(word.toLowerCase()).some(([a, b]) => isPart(a, known)
    && (isPart(b, known) || (b.length >= 7 && splits(b).some(([c, d]) => isPart(c, known) && isPart(d, known)))));
}

/**
 * The group of one word; `rank` orders the likely errors, strongest signal
 * first, and the third value is the form that gave the signal. `lineStart`: every occurrence opens a sentence or a line, so the
 * capital says nothing.
 */
function judge(entry: UnknownWord, lineStart: boolean, known: (w: string) => boolean, english: (w: string) => boolean): [Group, number, string?] {
  const { word, suggestions } = entry;
  const lower = word.toLowerCase();
  const cap = /^\p{Lu}/u.test(word);
  const lone = !cap || lineStart;
  const code = /\p{Ll}\p{Lu}|[\p{N}_]/u.test(word) && !word.includes('-');
  const en = english(word) || english(lower);
  const single = suggestions.filter((s) => !s.includes(' ') && s.toLowerCase() !== lower);

  if (word.startsWith('Ij') && known(`IJ${word.slice(2)}`)) return ['likely', 1, `IJ${word.slice(2)}`];
  // The dictionary refuses this capital but knows the lowercase word (Oktober).
  if (cap && !code && !word.includes('-') && known(lower)) return ['likely', 3, lower];
  if (!code && word.length >= 4) {
    const accented = single.find((s) => plain(s) === plain(word) && (!en || zipf(s) >= 3))
      ?? (!en && !word.includes('-') ? accentForms(lower).find(known) : undefined);
    if (accented) return ['likely', 1, accented];
    if (word.length >= 5 && !cap && !en && suggestions.includes(capitalized(word)) && known(capitalized(word))) return ['likely', 3, capitalized(word)];
  }

  if (word.includes('-')) {
    const parts = word.split('-').filter(Boolean);
    const allKnown = parts.every((p) => known(p) || known(p.toLowerCase()));
    const prefix = PREFIX_RE.exec(word);
    if (prefix && !clashes(prefix[1], prefix[2]) && !(english(prefix[2]) && !known(prefix[2]))) return ['likely', 3, prefix[1] + prefix[2]];
    if (parts.length === 2 && allKnown && parts.every((p) => p.length >= 3) && /^\p{Ll}+$/u.test(parts[1])
      && !clashes(parts[0], parts[1]) && known(parts.join('').toLowerCase())) return ['likely', 3, parts.join('')];
    // A wrong part: a lowercase part that neither dictionary knows. Longer chains are mostly slugs and code.
    if (parts.length <= 2 && parts.some((p) => /^\p{Ll}{4,}$/u.test(p) && !known(p) && !english(p))) return ['likely', 3];
    if (parts.some((p) => /^\p{Lu}/u.test(p))) return ['names', 0];
    return [allKnown ? 'compounds' : en ? 'english' : 'other', 0];
  }

  if (code) return ['names', 0];
  const compound = isCompound(word, known);
  if (lone && word.length >= 5 && !en) {
    // Hunspell joins almost any two nouns: the other form must be a word people use, or one it suggests.
    const linked = word.length >= 8
      ? linkForms(lower).find((f) => known(f) && (zipf(f) > 0 || suggestions.some((s) => s.toLowerCase() === f)))
      : undefined;
    if (linked) return ['likely', 1, linked];
    const close = single.slice(0, 4).map((s) => [s, editDistance(lower, s.toLowerCase())] as const)
      .filter(([, d]) => d <= (word.length >= 8 ? 2 : 1));
    // A compound of known parts needs more than a neighbor of another length.
    const common = close.find(([s]) => zipf(s) >= (cap ? 3.5 : 3) && (!compound || s.length !== word.length));
    if (common) return ['likely', 2, common[0]];
    const near = compound ? undefined : close.find(([s, d]) => d === 1 && single.indexOf(s) < 3);
    if (near) return ['likely', 4, near[0]];
  }
  if (cap && !lineStart) return ['names', 0];
  if (compound) return ['compounds', 0];
  if (cap) return ['names', 0];
  return [en ? 'english' : 'other', 0];
}

async function rejected(words: Set<string>, lang: 'nl' | 'en_US'): Promise<Set<string>> {
  const all = [...words];
  const size = Math.max(500, Math.ceil(all.length / PROCESSES));
  const chunks: string[][] = [];
  for (let i = 0; i < all.length; i += size) chunks.push(all.slice(i, i + size));
  const halt = new AbortController();
  try {
    return new Set((await Promise.all(chunks.map((c) => hunspellRejected(c, lang, halt.signal)))).flatMap((s) => [...s]));
  } finally {
    halt.abort(); // one failed run stops the others
  }
}

/**
 * Group the unknown words. At most two Dutch dictionary rounds and one English
 * one. `lineStarts` holds the words that only occur where a sentence or line
 * starts.
 */
export async function triageDutch<T extends UnknownWord>(words: T[], lineStarts: Set<string>): Promise<Triage<T>> {
  const out: Triage<T> = { likely: [], names: [], compounds: [], english: [], other: [] };
  const judged: T[] = [];
  const forms = new Set<string>();
  const englishForms = new Set<string>();
  for (const entry of words) {
    const { word } = entry;
    if (words.length > MAX_WORDS || word.length > MAX_LENGTH || forms.size >= MAX_CANDIDATES) {
      out.other.push(entry);
      continue;
    }
    judged.push(entry);
    for (const form of [...candidates(word), ...entry.suggestions]) forms.add(form);
    for (const form of [word, ...word.split('-')]) if (form) englishForms.add(form).add(form.toLowerCase());
  }

  const [bad, badEnglish] = await Promise.all([rejected(forms, 'nl'), rejected(englishForms, 'en_US')]);
  const known = (w: string) => forms.has(w) && !bad.has(w);
  const english = (w: string) => englishForms.has(w) && !badEnglish.has(w);

  // Three-part compounds: split the long tail after a known head once more.
  const tails = new Set<string>();
  for (const { word } of judged) {
    if (word.length < 13 || word.includes('-') || forms.size + tails.size >= MAX_CANDIDATES) continue;
    for (const [a, b] of splits(word.toLowerCase())) {
      if (b.length >= 7 && isPart(a, known) && !isPart(b, known)) for (const part of splits(b).flat()) if (!forms.has(part)) tails.add(part);
    }
  }
  const badTails = await rejected(tails, 'nl');
  for (const part of tails) {
    forms.add(part);
    if (badTails.has(part)) bad.add(part);
  }

  const rank = new Map<T, number>();
  for (const entry of judged) {
    const [group, r, form] = judge(entry, lineStarts.has(entry.word), known, english);
    // Lead with the form that gave the signal, so the report shows why the word is listed.
    const item = form ? { ...entry, suggestions: [form, ...entry.suggestions.filter((s) => s !== form)] } : entry;
    out[group].push(item);
    rank.set(item, r);
  }
  out.likely.sort((a, b) => rank.get(a)! - rank.get(b)! || a.first_index - b.first_index);
  for (const group of [out.names, out.compounds, out.english, out.other]) {
    group.sort((a, b) => b.count - a.count || a.first_index - b.first_index);
  }
  return out;
}

// Start of the text, a line, a sentence, a quotation, a cell, or a list item.
const LINE_START_RE = /(?:[\n.!?:|»«”"“‘•]|[-–*#>]\s|\d\.\s)[\s*_#>|"“‘'«([-]*$/u;
const TEXT_START_RE = /^[\s*_#>|"“‘'«([•–-]*$/u;

/** The words whose every occurrence opens a sentence or a line. */
export function lineStartWords(text: string, tokens: Array<{ clean: string; index: number }>): Set<string> {
  const starts = new Set<string>();
  const inside = new Set<string>();
  for (const { clean, index } of tokens) {
    const before = text.slice(Math.max(0, index - 40), index);
    if (LINE_START_RE.test(before) || (index <= 40 && TEXT_START_RE.test(before))) starts.add(clean);
    else inside.add(clean);
  }
  for (const word of inside) starts.delete(word);
  return starts;
}

const count = (e: UnknownWord) => (e.count > 1 ? ` [${e.count}x]` : '');

/** The report section: one line per likely error, one line per other group. */
export function triageLines(groups: Triage<UnknownWord>): string[] {
  const lines: string[] = [];
  if (groups.likely.length > 0) {
    lines.push(`Check first (${groups.likely.length} possible errors):`);
    for (const e of groups.likely) {
      lines.push(`- ${e.word}${count(e)} → ${e.suggestions.slice(0, 3).join(', ') || '(none)'} (position ${e.first_index})`);
    }
  }
  const rest = (['names', 'compounds', 'english', 'other'] as const).filter((g) => groups[g].length > 0);
  if (rest.length === 0) return lines;
  const total = rest.reduce((n, g) => n + groups[g].length, 0);
  lines.push(`Other unknown words (${total}, mostly correct; check quickly, do not rewrite a correct word; @ = position, (…) = closest known word):`);
  for (const group of rest) {
    const items = groups[group].map((e) => {
      const hint = group === 'other'
        ? e.suggestions.find((s) => !s.includes(' ') && editDistance(e.word.toLowerCase(), s.toLowerCase()) <= 2)
        : undefined;
      return `${e.word}${count(e)} @${e.first_index}${hint ? ` (${hint})` : ''}`;
    });
    lines.push(`- ${group}: ${items.join(', ')}`);
  }
  return lines;
}

// A made-up word costs hunspell up to 70 ms of suggestions, so a list gets few of them, in parallel.
const TERM_SUGGESTIONS = 48;
const TERM_CHUNK = 6;

/**
 * One line that names the terms of a word list that look like errors, or null.
 * Only terms that are one plain word are judged, so nothing else from the file
 * is shown. Never rejects: a warning must not cost the report.
 */
export async function termWarning(terms: string[]): Promise<string | null> {
  try {
    // Each term after a filler letter: a capital at the start of a line says nothing.
    const tokens: Token[] = [];
    let text = '';
    for (const term of terms) {
      const [word, more] = extractWords(term, 2);
      if (!word || more || word.word !== term) continue;
      tokens.push({ ...word, index: text.length + 2 });
      text += `x ${term}\n`;
    }
    const { unknown } = await reviewDutchWords(text, tokens);
    // Suggestions only decide about lowercase words: a term with a capital reads as a name.
    const lowercase = unknown.map((t) => t.clean).filter((w) => /^\p{Ll}/u.test(w));
    const compared = [...new Set(lowercase.slice(0, TERM_SUGGESTIONS))];
    const found = await hunspellSuggestions(compared, 'nl', TERM_CHUNK, TERM_SUGGESTIONS / TERM_CHUNK);
    if (found.includes(undefined)) throw new Error('hunspell needed too much time for suggestions, or failed');
    const suggestions = new Map(compared.map((w, i) => [w, found[i]]));
    const words = unknown.map((t) => ({ word: t.clean, suggestions: suggestions.get(t.clean)?.suggestions ?? [], count: 1, first_index: t.index }));
    const { likely } = await triageDutch(words, new Set());
    const limit = lowercase.length > TERM_SUGGESTIONS
      ? `Only the first ${TERM_SUGGESTIONS} of ${lowercase.length} unknown lowercase terms in the file were compared with similar words.` : null;
    if (likely.length === 0) return limit;
    const shown = likely.slice(0, 10).map((e) => `${e.word} → ${e.suggestions[0] ?? '(none)'}`);
    return `Check these terms in the file: ${shown.join(', ')}${likely.length > 10 ? `, and ${likely.length - 10} more` : ''}.${limit ? ` ${limit}` : ''}`;
  } catch (e) {
    return `The terms in the file were not checked for errors (${e instanceof Error ? e.message : String(e)}).`;
  }
}
