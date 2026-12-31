/**
 * A name left uninflected in front of a common noun, for check_finnish_text:
 * "GloriaFood tietojen vienti", "GloriaFood asiakaslista". Finnish writes a
 * compound with a name in it with a hyphen (GloriaFood-tietojen vienti,
 * GloriaFood-asiakaslista) or inflects the name (GloriaFoodin asiakaslista).
 * A multi-word name gets a space before the hyphen (Fetch Menu -avain).
 *
 * Pure and synchronous: no Voikko, no I/O. The caller sends the candidate words
 * to Voikko (morphology) and passes the analyses back in. Like the noun-string
 * detector, a word counts only when EVERY Voikko reading agrees.
 *
 * A name is a caller's protected term, a word with a capital after its first
 * letter (GloriaFood), or a capitalized word that Voikko does not know or reads
 * only as a proper name in the nominative. Code, markup, links, headings, and
 * quotations are masked with the shared barriers; protected terms are NOT
 * masked here, because they are exactly the names this rule looks for.
 */
import { protectText } from './dutch-spelling.js';
import type { FinnishSpellingIssue } from './finnish-spelling.js';
import { scanTerms } from './terms.js';
import { NAME_CLASSES, type VoikkoWord } from './voikko.js';

export const NAME_COMPOUND_RULE: Pick<FinnishSpellingIssue, 'ruleId' | 'explanation' | 'confidence' | 'source'> = {
  ruleId: 'fi-name-compound-hyphen',
  explanation: 'A name stands uninflected in front of a common noun. Finnish joins a name and a noun with a hyphen (GloriaFood-asiakaslista; a name of several words gets a space before the hyphen: Fetch Menu -avain) or inflects the name (GloriaFoodin asiakaslista).',
  confidence: 'medium',
  source: {
    name: 'Kielitoimiston ohjepankki (Kotus); native Finnish review 2026-12-14',
    url: 'https://kielitoimistonohjepankki.fi/ohje/yhdysmerkki-yhdyssanassa-jossa-erisnimi-piritta-kahvila/',
    rule: 'Yhdysmerkki yhdyssanassa, jossa erisnimi: Piritta-kahvila',
    checked: '2026-12-14',
  },
};

export interface NameCandidate {
  /** The name as written (one or more words). */
  name: string;
  nameIndex: number;
  /** True for a caller's protected term: no Voikko check of the name, unless inflectedTerm is set. */
  protectedTerm: boolean;
  /** Last word of a protected term that looks inflected: skipped unless Voikko knows it as a base form. */
  inflectedTerm?: string;
  noun: string;
  nounIndex: number;
  /** The word after the noun, when only horizontal whitespace separates them. */
  next?: string;
}

const RUN = /[\p{L}\p{M}\p{N}\u00AD'’_-]+/gu;
const LETTERS = /^\p{L}+$/u;
const GAP = /^[ \t\u00a0]+$/;
const NAME_START = /(?<![\p{L}\p{N}_-])/uy;
const NAME_END = /(?![\p{L}\p{N}_-])/uy;

/** The word at `index` begins the text, a line, or a sentence (after . ! ? or :). */
function sentenceStart(t: string, index: number): boolean {
  const from = Math.max(0, index - 12);
  const before = t.slice(from, index);
  const tail = /[ \t\u00a0"'”’»)\]*_#>-]*$/u.exec(before)!;
  if (tail.index === 0) return from === 0;
  return /[.!?:\n]/u.test(before[tail.index - 1]);
}

/** A capital after the first letter: GloriaFood, ScaleOps (not an all-caps acronym). */
export function isCamelName(word: string): boolean {
  return /^\p{Lu}\p{Ll}+\p{Lu}/u.test(word) && !/^\p{Lu}+$/u.test(word);
}

// Case endings on a name Voikko does not know: -in, -ia, -issa ... after a consonant
// (GloriaFoodin, ScaleOpsia) and an ending after a lowercase vowel (YouTuben, OmaVerossa, OmaKelassa). LinkedIn ends in a capital
// I and stays a base form. A heuristic; for a protected term Voikko
// has the last word (see inflectedTerm).
const INFLECTED = /(?:[^aeiouyäö\p{Lu}]i(?:n|a|in|ssa|ssä|sta|stä|lla|llä|lle|lta|ltä|ksi)|[aeiouyäö](?:n|ssa|ssä|sta|stä|lla|llä|lle|lta|ltä|ksi))$/u;
export function looksInflected(word: string): boolean {
  return INFLECTED.test(word);
}

// Callers also protect inflected forms (Stripen, Ruokagon): a genitive in front
// of a noun is correct Finnish. The partitive -ia is left out: it hardly occurs
// there, and many base forms end in it (Nokia, Telia).
function inflectedTerm(word: string): string | undefined {
  return looksInflected(word) && !/ia$/u.test(word) ? word.normalize('NFC') : undefined;
}

/** Every pair of a possible name and the lowercase letter-only word right after it. */
export function nameCandidates(text: string, protectedTerms: string[] = []): NameCandidate[] {
  const t = protectText(text, []);
  const runs: Array<{ word: string; index: number; end: number }> = [];
  for (const m of t.matchAll(RUN)) runs.push({ word: m[0].replace(/\u00AD/g, ''), index: m.index, end: m.index + m[0].length });
  const byIndex = new Map(runs.map((r, i) => [r.index, i]));
  const out: NameCandidate[] = [];
  const taken = new Set<number>();
  const follow = (i: number) => {
    const b = runs[i + 1];
    if (!b || !GAP.test(t.slice(runs[i].end, b.index))) return undefined;
    if (!LETTERS.test(b.word) || b.word.length < 2 || !/^\p{Ll}/u.test(b.word)) return undefined;
    const c = runs[i + 2];
    const next = c && GAP.test(t.slice(b.end, c.index)) && LETTERS.test(c.word) ? c.word.normalize('NFC') : undefined;
    return { noun: b.word.normalize('NFC'), nounIndex: b.index, next };
  };
  // Protected terms first: a multi-word term is one name (Fetch Menu avain).
  const names = protectedTerms.map((term) => term.trim()).filter((term) => /^\p{Lu}/u.test(term));
  const found: Array<{ id: number; index: number; end: number }> = [];
  const last: number[] = [];
  scanTerms(t, names, ' \t\u00a0', (id, index, end) => {
    NAME_END.lastIndex = end;
    if (index < (last[id] ?? 0) || !NAME_END.test(t)) return;
    last[id] = end;
    found.push({ id, index, end });
  }, (index) => {
    NAME_START.lastIndex = index;
    return NAME_START.test(t);
  });
  for (const m of found.sort((x, y) => x.id - y.id)) {
    const words = names[m.id].split(/[ \t\u00a0]+/);
    const startRun = byIndex.get(m.index);
    if (startRun === undefined) continue;
    const lastRun = startRun + words.length - 1;
    if (runs[lastRun]?.end !== m.end) continue;
    for (let k = startRun; k <= lastRun; k++) taken.add(k);
    const f = follow(lastRun);
    if (f) out.push({ name: text.slice(m.index, m.end), nameIndex: m.index, protectedTerm: true, inflectedTerm: inflectedTerm(words[words.length - 1]), ...f });
  }
  const terms = new Set(protectedTerms);
  const longest = protectedTerms.reduce((n, term) => Math.max(n, term.length), 0);
  const startsWithTerm = (word: string) => {
    for (let n = Math.min(longest, word.length - 1); n >= 0; n--) if (terms.has(word.slice(0, n))) return true;
    return false;
  };
  for (let i = 0; i < runs.length; i++) {
    if (taken.has(i) || taken.has(i + 1)) continue;
    const a = runs[i];
    if (!LETTERS.test(a.word) || a.word.length < 2 || !/^\p{Lu}\p{Ll}/u.test(a.word)) continue;
    // The word before is capitalized too: part of a longer name (Pizzeria Napoli tilaukset).
    const prev = runs[i - 1];
    // A capital that only starts a sentence (Lataa GloriaFood asiakaslista) does not count.
    if (prev && GAP.test(t.slice(prev.end, a.index)) && /^\p{Lu}/u.test(prev.word) && !sentenceStart(t, prev.index)) continue;
    // An inflected form of a protected term (GloriaFoodin) or of a camel-case name.
    if (startsWithTerm(a.word)) continue;
    if (isCamelName(a.word) && looksInflected(a.word)) continue;
    const f = follow(i);
    if (f) out.push({ name: a.word.normalize('NFC'), nameIndex: a.index, protectedTerm: false, ...f });
  }
  return out.sort((x, y) => x.nameIndex - y.nameIndex);
}

const NOT_BARE = ['POSSESSIVE', 'PARTICIPLE', 'COMPARISON', 'FOCUS_PARTICLE', 'KYSYMYSLIITE', 'MOOD', 'TENSE', 'PERSON', 'NEGATIVE'];

// Words Voikko tags as nouns that stand freely after a name in ordinary prose.
const NOT_HEAD = new Set(['koko', 'sama', 'kaikki', 'moni', 'muutama', 'itse', 'aika', 'jokainen', 'jokin', 'joka', 'kukin', 'muu', 'toinen', 'eri', 'yksi', 'molemmat', 'oma', 'tämä', 'tuo', 'se', 'kanssa', 'vuoksi', 'takia', 'avulla', 'mukaan', 'jälkeen', 'ennen', 'aikana', 'kautta', 'luona', 'puolesta', 'sijaan', 'tilalle', 'tilalla', 'asti', 'saakka', 'paljon', 'vähän', 'monta']);

function everyNoun(word: VoikkoWord | undefined, ok: (case_: string, number: string) => boolean): boolean {
  const a = word?.analyses ?? [];
  const w = (word?.word ?? '').toLowerCase();
  if (NOT_HEAD.has(w)) return false;
  return a.length > 0 && a.every((x) => x.CLASS === 'nimisana' && ok(x.SIJAMUOTO ?? '', x.NUMBER ?? '') && NOT_BARE.every((k) => !(k in x)));
}

/** Voikko knows the word and reads it only as a proper name in the nominative (Helsinki, Rimi). */
export function isKnownName(word: VoikkoWord | undefined): boolean {
  const a = word?.analyses ?? [];
  return a.length > 0 && a.every((x) => NAME_CLASSES.has(x.CLASS ?? '') && x.SIJAMUOTO === 'nimento');
}

/** Return review findings without modifying the caller's source text. */
export function findNameCompounds(text: string, analyses: Map<string, VoikkoWord>, options: { protectedTerms?: string[] } = {}): FinnishSpellingIssue[] {
  const hits: FinnishSpellingIssue[] = [];
  for (const c of nameCandidates(text, options.protectedTerms ?? [])) {
    // An unknown capitalized word without a name shape could be a typo, which the
    // spelling lane reports: only protected terms, camel-case names, and words
    // that Voikko reads only as a proper name in the nominative qualify.
    if (!c.protectedTerm && !isCamelName(c.name) && !isKnownName(analyses.get(c.name))) continue;
    if (c.inflectedTerm && !isKnownName(analyses.get(c.inflectedTerm))) continue;
    const noun = analyses.get(c.noun);
    const nominative = everyNoun(noun, (s) => s === 'nimento');
    // A genitive noun counts only before another noun: GloriaFood tietojen vienti.
    const genitive = !nominative && everyNoun(noun, (s) => s === 'omanto') && c.next !== undefined && everyNoun(analyses.get(c.next), () => true);
    if (!nominative && !genitive) continue;
    const end = c.nounIndex + c.noun.length;
    const multi = /[ \t\u00a0]/.test(c.name);
    const suggestion = `${c.name}${multi ? ' -' : '-'}${c.noun}`;
    hits.push({ ...NAME_COMPOUND_RULE, matched: text.slice(c.nameIndex, end), suggestion, index: c.nameIndex, end });
  }
  return hits;
}
