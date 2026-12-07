/**
 * Finnish plain-language rule matcher. Finds the rules of src/b1rules-fi-data.ts in a text
 * through Voikko base forms (the caller supplies the analyses; this module is pure).
 * Token syntax and matching rules: see the header of src/b1rules-fi-data.ts.
 */
import type { Sentence } from './prose.js';
import type { VoikkoWord } from './voikko.js';
import { B1_RULES_FI, type B1CategoryFi, type B1RuleFi } from './b1rules-fi-data.js';

export interface B1HitFi {
  ruleId: string;
  category: B1CategoryFi;
  /** UTF-16 offsets into the text: first matched word start, last matched word end. */
  index: number;
  end: number;
  matched: string;
  plain: string;
  note?: string;
  basis: 'source' | 'editorial';
  source?: string;
}

/** Longest distance (in word positions) between the first and last word of a loose match. */
const LOOSE_SPAN = 4;
const OBJECT_CASES = ['nimento', 'omanto', 'osanto'];
/** A loose match may not span these signs or words: they end a clause. */
const CLAUSE_WORDS = new Set(['ja', 'tai', 'sekä', 'mutta', 'vaan', 'eli']);
const CLAUSE_SIGNS = /[,;:–—()]/;

interface Token {
  kind: 'base' | 'every' | 'surface';
  value: string;
  /** Surface token ending in a dot: the text must have a dot right after the word. */
  dot: boolean;
  /** null = any case; undefined cases are never matched by a filter. */
  cases: string[] | null;
}

interface Compiled {
  rule: B1RuleFi;
  order: number;
  tokens: Token[];
}

function parseToken(raw: string, rule: B1RuleFi, position: number): Token {
  if (raw.startsWith('=')) {
    const dot = raw.endsWith('.');
    return { kind: 'surface', value: raw.slice(1, dot ? -1 : undefined).toLowerCase(), dot, cases: null };
  }
  const at = raw.indexOf('@');
  let value = at < 0 ? raw : raw.slice(0, at);
  const every = value.endsWith('!');
  if (every) value = value.slice(0, -1);
  let cases: string[] | null;
  if (at >= 0) {
    const spec = raw.slice(at + 1);
    cases = spec === 'any' ? null : spec.split('|');
  } else if (rule.loose && position > 0) cases = OBJECT_CASES;
  else if (rule.category === 'reader-reference') cases = ['nimento', 'omanto'];
  else cases = null;
  return { kind: every ? 'every' : 'base', value: value.toLowerCase(), dot: false, cases };
}

interface Index {
  compiled: Compiled[];
  /** token key (`b:` base form or `s:` surface) -> rules that contain it. */
  byKey: Map<string, Compiled[]>;
}

const INDEXES = new WeakMap<B1RuleFi[], Index>();

function indexFor(rules: B1RuleFi[]): Index {
  let idx = INDEXES.get(rules);
  if (idx) return idx;
  const compiled = rules.map((rule, order) => ({ rule, order, tokens: rule.pattern.split(/\s+/).filter(Boolean).map((t, i) => parseToken(t, rule, i)) }));
  const byKey = new Map<string, Compiled[]>();
  for (const c of compiled) {
    for (const t of c.tokens) {
      const key = `${t.kind === 'surface' ? 's' : 'b'}:${t.value}`;
      const list = byKey.get(key) ?? [];
      if (!list.includes(c)) list.push(c);
      byKey.set(key, list);
    }
  }
  idx = { compiled, byKey };
  INDEXES.set(rules, idx);
  return idx;
}

/** Base forms of one analysis: BASEFORM, plus the verb of a participle's WORDBASES. */
function basesOf(a: Record<string, string>, alsoNoun: boolean): string[] {
  const out: string[] = [];
  if (a.BASEFORM) out.push(a.BASEFORM.toLowerCase());
  // A present passive that Voikko also lists as a noun (tehtävä, tehtävissä) is the noun,
  // not a form of `tehdä`; one without a noun reading (on ryhdyttävä) is the verb.
  if (a.PARTICIPLE && !(a.PARTICIPLE === 'present_passive' && alsoNoun) && a.WORDBASES) {
    // The first parenthesis that holds a word (`(+tu)` is a suffix, not a base).
    for (const m of a.WORDBASES.matchAll(/\(([^)]*)\)/g)) {
      if (m[1] && !m[1].startsWith('+')) { out.push(m[1].toLowerCase()); break; }
    }
  }
  return out;
}

interface WordInfo {
  surface: string;
  start: number;
  end: number;
  dotAfter: boolean;
  /** The text between the previous word and this one holds a clause sign. */
  clauseBefore: boolean;
  analyses: Array<{ bases: string[]; case?: string }>;
}

function tokenMatches(t: Token, w: WordInfo): boolean {
  if (t.kind === 'surface') return w.surface === t.value && (!t.dot || w.dotAfter);
  if (w.analyses.length === 0) return false;
  const caseOk = (c?: string) => t.cases === null || (c !== undefined && t.cases.includes(c));
  // `!` compares BASEFORM only: a participle's verb base (omaavaa -> omata) must not make `omata!` shadow the rule for `omaava`.
  if (t.kind === 'every') return w.analyses.every((a) => a.bases[0] === t.value) && w.analyses.some((a) => caseOk(a.case));
  return w.analyses.some((a) => a.bases.includes(t.value) && caseOk(a.case));
}

interface Candidate { c: Compiled; first: number; last: number; pos: number[] }

function matchRule(c: Compiled, words: WordInfo[], from: number): Candidate | null {
  const n = c.tokens.length;
  if (!c.rule.loose) {
    for (let s = from; s + n <= words.length; s++) {
      if (c.tokens.every((t, i) => tokenMatches(t, words[s + i]))) return { c, first: s, last: s + n - 1, pos: c.tokens.map((_, i) => s + i) };
    }
    return null;
  }
  // Loose: pick distinct words for the tokens in any order from the window that starts at s; the first s with a match wins, then the tightest span.
  for (let s = from; s < words.length; s++) {
    const hi = Math.min(s + LOOSE_SPAN, words.length - 1);
    const lists = c.tokens.map((t) => { const l: number[] = []; for (let i = s; i <= hi; i++) if (tokenMatches(t, words[i])) l.push(i); return l; });
    if (lists.some((l) => l.length === 0)) continue;
    let best: Candidate | null = null;
    const pick: number[] = [];
    const walk = (k: number): void => {
      if (k === n) {
        const last = Math.max(...pick);
        if (Math.min(...pick) !== s || (best && last >= best.last)) return;
        for (let i = s + 1; i <= last; i++) if (words[i].clauseBefore || CLAUSE_WORDS.has(words[i].surface.toLowerCase())) return;
        best = { c, first: s, last, pos: [...pick] };
        return;
      }
      for (const p of lists[k]) {
        if (pick.includes(p)) continue;
        pick[k] = p;
        walk(k + 1);
      }
      pick.length = k;
    };
    walk(0);
    if (best) return best;
  }
  return null;
}

/** Hits in text order. `sentences` from analyzeProse(text, 'fi'); `analyses` from voikkoWords(clean words, { morphology: true }). */
export function findB1RuleHitsFi(text: string, sentences: Sentence[], analyses: Map<string, VoikkoWord>, rules: B1RuleFi[] = B1_RULES_FI): B1HitFi[] {
  const { byKey } = indexFor(rules);
  const infoCache = new Map<string, WordInfo['analyses']>();
  const infoFor = (clean: string) => {
    let v = infoCache.get(clean);
    if (!v) {
      const all = analyses.get(clean)?.analyses ?? [];
      const alsoNoun = all.some((a) => a.CLASS === 'nimisana');
      v = all.map((a) => ({ bases: basesOf(a, alsoNoun), case: a.SIJAMUOTO }));
      infoCache.set(clean, v);
    }
    return v;
  };
  const found: Array<Candidate & { index: number; end: number }> = [];
  for (const s of sentences) {
    const words: WordInfo[] = s.words.map((w, i) => ({
      surface: w.clean,
      start: s.start + w.start,
      end: s.start + w.end,
      dotAfter: text[s.start + w.end] === '.',
      clauseBefore: i > 0 && CLAUSE_SIGNS.test(text.slice(s.start + s.words[i - 1].end, s.start + w.start)),
      analyses: infoFor(w.clean),
    }));
    const cands = new Set<Compiled>();
    for (const w of words) {
      for (const c of byKey.get(`s:${w.surface}`) ?? []) cands.add(c);
      for (const a of w.analyses) for (const b of a.bases) for (const c of byKey.get(`b:${b}`) ?? []) cands.add(c);
    }
    for (const c of cands) {
      for (let from = 0; from < words.length;) {
        const m = matchRule(c, words, from);
        if (!m) break;
        found.push({ ...m, pos: m.pos.map((p) => words[p].start), index: words[m.first].start, end: words[m.last].end });
        from = m.last + 1;
      }
    }
  }
  // Overlap: more tokens wins, then the earlier rule in the data file.
  found.sort((a, b) => b.c.tokens.length - a.c.tokens.length || a.c.order - b.c.order || a.index - b.index);
  const kept: typeof found = [];
  const used = new Set<number>();
  for (const f of found) if (!f.pos.some((p) => used.has(p))) { kept.push(f); for (const p of f.pos) used.add(p); }
  kept.sort((a, b) => a.index - b.index || a.c.order - b.c.order);
  return kept.map(({ c, index, end }) => ({
    ruleId: c.rule.id, category: c.rule.category, index, end, matched: text.slice(index, end),
    plain: c.rule.plain, ...(c.rule.note ? { note: c.rule.note } : {}), basis: c.rule.basis, ...(c.rule.source ? { source: c.rule.source } : {}),
  }));
}
