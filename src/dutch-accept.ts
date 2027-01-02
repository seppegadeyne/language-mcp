/**
 * Second opinion on the words the Dutch dictionary rejects. The shared
 * tokenizer drops digits, dots, and hyphens around a word, so this module looks
 * at the original text around each rejected token and asks the dictionary about
 * the form the writer meant. Two hunspell rounds at most: one to find the
 * rejected words, one for all candidate forms together. Sources and limits:
 * docs/dutch-spelling.md.
 */
import { nfc } from './nfc.js';
import { readFileSync } from 'node:fs';
import { isSuggestedForm } from './dutch-spelling.js';
import { hunspellRejected, resolveDict } from './hunspell.js';
import { joinSoftWraps, protectAbbreviations, splitSentences, stripNonProse } from './prose.js';
import type { Token } from './tokenize.js';

// Candidate forms per request: keeps the second hunspell round far below its timeout.
// shortcut: hyphen constructions past this many candidates stay reported; batch per sentence if real texts reach it.
const MAX_CANDIDATES = 10_000;
/** Longest word or digit run that is looked at around a token. */
const MAX_WORD = 64;

const WORD_CHAR = /[\p{L}\p{M}\p{N}\u00AD'’-]/u;
const NEIGHBOR_RE = /[\p{L}\p{N}][\p{L}\p{M}\p{N}\u00AD'’-]*/gu;
// A run starts where the lookbehind says, so a long "a.a.a." run is scanned once.
const FILE_RE = /(?<![\p{L}\p{M}\p{N}_./\\~-])[\p{L}\p{M}\p{N}_./\\~-]*[\p{L}\p{M}\p{N}_-]\.(?:jpe?g|png|webp|svg|gif|pdf|docx|xlsx|csv|txt|json|xml|html|css|js|ts|md|mdx|php|zip|mp4|mp3|JPE?G|PNG|WEBP|SVG|GIF|PDF|DOCX|XLSX|CSV|TXT|JSON|XML|HTML|CSS|JS|TS|MD|MDX|PHP|ZIP|MP4|MP3)(?![\p{L}\p{M}\p{N}_-])/gu;
/** What may stand between the start of a sentence and its first word: quotes, brackets, tags, emoji, list and heading marks. */
const OPENING_RE = /^(?:[\s"'“”„‘’«»()[\]{}*_~>#|•‣◦▪+–—\uFE0F\p{Extended_Pictographic}-]|<[a-z][^<>]{0,60}>|(?:\d{1,3}|[a-z])[.)](?=\s))*$/u;
// Two to six capitals and digits, at least two of them capitals (AI, CO2), optionally with a plural s.
const INITIALISM_RE = /^(?=(?:\d*\p{Lu}){2})[\p{Lu}\d]{2,6}s?$/u;

const clean = (s: string) => nfc(s.replace(/\u00AD/g, '').replace(/^['’-]+|['’-]+$/g, ''));
// Dutch capitalizes both letters of ij: Ijzer is wrong everywhere, so it gets no lowercase form.
const lowerFirst = (s: string) => (s.startsWith('Ij') ? s : s.charAt(0).toLowerCase() + s.slice(1));

/** Forms of one word that prove it correct; each form is a list of words that must all be known. */
function wordForms(word: string): string[][] {
  // A spelling rule suggests it, so no dictionary word is needed.
  const forms: string[][] = isSuggestedForm(word) ? [[]] : [];
  // Eén: the accent belongs on the whole vowel, but a capital may go without it.
  const vowels = /^[AEIOU][aeiouáéíóú]*/.exec(word)?.[0];
  if (vowels && /[áéíóú]/.test(vowels)) {
    const accented = vowels.toLowerCase().replace(/[aeiou]/g, (v) => 'áéíóú'['aeiou'.indexOf(v)]);
    forms.push([accented + word.slice(vowels.length)]);
  }
  const parts = word.split('-');
  if (parts.length < 2) return forms;
  // AI-agent: the initialism plus one known lowercase word.
  const rest = parts.filter((p) => !INITIALISM_RE.test(p));
  if (rest.length < parts.length && rest.length > 0 && rest.every((p) => p.length > 1 && p === p.toLowerCase())) {
    forms.push([rest.join('-')]);
  }
  // 3D-illustratie: a code with a digit and at most two letters plus known words.
  if (parts.some((p) => /\p{N}/u.test(p))) {
    const words = parts.filter((p) => !/\p{N}/u.test(p));
    const codes = parts.every((p) => !/\p{N}/u.test(p) || p.replace(/[^\p{L}]/gu, '').length <= 2);
    if (codes && words.length > 0 && words.every((p) => p.length > 1)) forms.push([words.join('-')]);
    // 2-persoons, 24-uurs: a tail that only exists after a number; the dictionary has it spelled out.
    if (parts.length === 2 && /^\d+$/.test(parts[0]) && /^\p{Ll}{4,}$/u.test(parts[1])) {
      forms.push([`twee${parts[1]}`], [`vierentwintig${parts[1]}`]);
    }
  }
  return forms;
}

/** The word around a token when digits stand right before it (3D-illustratie, 24-uurs). */
function digitWord(text: string, token: Token): Token | null {
  if (!/\p{N}-?$/u.test(text.slice(Math.max(0, token.index - 2), token.index))) return null;
  let start = token.index;
  let end = token.index + token.word.length;
  while (start > 0 && end - start <= MAX_WORD && WORD_CHAR.test(text[start - 1])) start--;
  while (end < text.length && end - start <= MAX_WORD && WORD_CHAR.test(text[end])) end++;
  if (end - start > MAX_WORD) return null;
  const word = text.slice(start, end).replace(/^['’-]+|['’-]+$/g, '');
  start = text.indexOf(word, start);
  return { word, clean: clean(word), index: start };
}

// Words the dictionary lists as wrong (flag Fw). Inside a compound hunspell
// accepts them, so a suspended part must not be one of them.
let forbidden: Set<string> | undefined;
function isForbidden(word: string): boolean {
  forbidden ??= new Set([...readFileSync(`${resolveDict('nl')}.dic`, 'utf8').matchAll(/^([^/\n]+)\/(?:..)*?Fw/gm)].map((m) => m[1]));
  return forbidden.has(word);
}

/** annulerings- en reisverzekering: the part plus the end of a neighbor, when that end is a word itself. */
function compounds(part: string, neighbors: string[]): string[][] {
  const forms: string[][] = [];
  for (const neighbor of neighbors) {
    const other = clean(neighbor);
    if (other.length > MAX_WORD) continue;
    for (let cut = 4; cut <= other.length; cut++) {
      const tail = other.slice(other.length - cut);
      forms.push([part + tail, tail]);
      // zonne- en windenergie: colliding vowels keep the hyphen.
      if (/[aeiou]$/i.test(part) && /^[aeiou]/i.test(tail)) forms.push([`${part}-${tail}`, tail]);
    }
  }
  return forms;
}

/**
 * The same tokens, with digits taken back into the rejected ones, and the set
 * of tokens that are still unknown.
 */
export async function reviewDutchWords(text: string, tokens: Token[]): Promise<{ tokens: Token[]; unknown: Token[] }> {
  const rejected = await hunspellRejected([...new Set(tokens.map((t) => t.clean))], 'nl');
  if (rejected.size === 0) return { tokens, unknown: [] };

  const files = [...text.matchAll(FILE_RE)].map((m) => [m.index, m.index + m[0].length]);
  const inFile = (i: number) => {
    let lo = 0;
    let hi = files.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (files[mid][0] <= i) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 && i < files[lo - 1][1];
  };
  // Sentences of the prose module: "ca. Oktober" does not end at the dot.
  const sentences = splitSentences(protectAbbreviations(joinSoftWraps(stripNonProse(text)), 'nl'));
  const sentenceAt = (i: number) => {
    let lo = 0;
    let hi = sentences.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sentences[mid].start <= i) lo = mid + 1;
      else hi = mid;
    }
    return sentences[lo - 1] ?? { start: 0, end: text.length };
  };

  const candidates = new Set<string>();
  const joined = new Map<string, string[][]>();
  const pending: Array<{ token: Token; forms: string[][]; joins?: string[][] }> = [];
  const out = tokens.map((original) => {
    if (!rejected.has(original.clean)) return original;
    const token = digitWord(text, original) ?? original;
    if (inFile(token.index)) return token;
    const forms = wordForms(token.clean);
    // The whole word with its digits, as written (10-jarig, 11e-eeuwse). Not with a letter code:
    // hunspell takes 3D-klassefoto as a compound although klassefoto is wrong.
    if (token !== original && /^\d+(?:e|de|ste)?-?\p{Ll}/u.test(token.clean)) forms.push([token.clean]);
    const after = token.index + token.word.length;
    const { start, end } = sentenceAt(token.index);
    // excl. and bijv. are dictionary words with their dot.
    const dotted = text[after] === '.' && token === original;
    if (dotted) forms.push([`${token.clean}.`]);
    // Oktober, Januari: lowercase words, with a capital only where a sentence starts.
    if (/^\p{Lu}/u.test(token.clean) && token.index - start <= MAX_WORD && OPENING_RE.test(text.slice(start, token.index))) {
      forms.push([lowerFirst(token.clean)]);
      if (dotted) forms.push([`${lowerFirst(token.clean)}.`]);
    }

    // annulerings- en reisverzekering: join with the end of a neighbor.
    const coreEnd = token.index + token.word.replace(/(?<!['’\u00AD-])['’\u00AD-]+$/, '').length;
    const suspended = text[coreEnd] === '-' && /[\s,]/.test(text[coreEnd + 1] ?? '');
    let joins: string[][] | undefined;
    if (suspended && token.clean.length <= MAX_WORD && !isForbidden(token.clean) && !isForbidden(lowerFirst(token.clean))) {
      const around = text.slice(coreEnd + 1, Math.min(end, coreEnd + 300)).match(NEIGHBOR_RE)?.slice(0, 8) ?? [];
      // A repeated construction shares one list, so the work grows with the distinct ones only.
      const key = `${token.clean} ${around.join(' ')}`;
      joins = joined.get(key);
      if (!joins && candidates.size < MAX_CANDIDATES) {
        joins = compounds(token.clean, around);
        joined.set(key, joins);
        for (const word of joins.flat()) candidates.add(word);
      }
    }
    for (const form of forms) for (const word of form) candidates.add(word);
    if (token !== original) candidates.add(token.clean);
    pending.push({ token, forms, joins });
    return token;
  });

  const bad = candidates.size ? await hunspellRejected([...candidates], 'nl') : new Set<string>();
  const known = (forms: string[][]) => forms.some((f) => f.every((w) => !bad.has(w)));
  const joinedKnown = new Map([...joined.values()].map((joins) => [joins, known(joins)]));
  const accepted = new Set(pending.filter((p) => known(p.forms) || (p.joins && joinedKnown.get(p.joins))).map((p) => p.token));
  const unknown = out
    .filter((t, i) => rejected.has(tokens[i].clean) && !accepted.has(t) && !inFile(t.index))
    .map((t) => {
      // Hunspell itself would pass 3D-klassefoto: report the wrong part (klassefoto) instead.
      if (!candidates.has(t.clean) || bad.has(t.clean)) return t;
      const rest = t.word.replace(/^[^-]*\p{N}[^-]*-/u, '');
      return { word: rest, clean: clean(rest), index: t.index + t.word.length - rest.length };
    });
  return { tokens: out, unknown };
}

/**
 * The same judgment for one word without a sentence: "correct", the lowercase
 * form when only a sentence start would allow the capital, or null.
 */
export async function reviewDutchWord(word: string): Promise<'correct' | { lowercase: string } | null> {
  const text = nfc(word).replace(/\u00AD/g, '');
  const forms = wordForms(text);
  const lower = /^\p{Lu}/u.test(text) ? lowerFirst(text) : null;
  const words = [...forms.flat(), ...(lower ? [lower] : [])];
  if (forms.length === 0 && !lower) return null;
  const bad = await hunspellRejected(words, 'nl');
  if (forms.some((f) => f.every((w) => !bad.has(w)))) return 'correct';
  return lower && !bad.has(lower) ? { lowercase: lower } : null;
}
