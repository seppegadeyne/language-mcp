import { nfc } from './nfc.js';
import { analyzeProse, type ProseLang } from './prose.js';
import { covers } from './protected-forms.js';
import { shown } from './source.js';

export interface GlossaryEntry {
  line: number;          // 1-based line in the glossary file (counts comments and blanks)
  source: string[];      // Dutch variants (may be empty for an avoid-only row)
  target: string[];      // accepted French renderings (may be empty for an avoid-only row)
  avoid: string[];       // French forms that must not appear
  note: string;
}

export class GlossaryError extends Error {}

export interface Block { index: number; text: string; start: number; end: number }

export type TranslationRuleId = 'tr-term-missing' | 'tr-term-avoid' | 'tr-number-mismatch' | 'tr-sentence-count';

export interface TranslationFinding {
  ruleId: TranslationRuleId;
  confidence: 'high' | 'medium' | 'low';
  block: number;             // 1-based block number in the translation (whole-text mode: 1)
  index: number; end: number; // UTF-16 offsets into the translation text
  explanation: string;
  sourceExcerpt?: string;
  targetExcerpt?: string;
  glossaryLine?: number;
}

export interface TranslationReport {
  aligned: boolean;          // false = block counts differ, whole-text mode was used
  sourceBlocks: number;
  targetBlocks: number;
  termOccurrences: number;   // source blocks x glossary entries that matched
  findings: TranslationFinding[];   // in text order, at most MAX_FINDINGS
  counts: Record<TranslationRuleId, number>; // all findings, also those past MAX_FINDINGS
}

const BLANK = ' \\t\\u00A0\\u202F';
const WORD = '[\\p{L}\\p{N}\\p{M}]';
const BLANK_LEAD = new RegExp(`^[${BLANK}]*`);

function splitVariants(cell: string): string[] {
  return cell.split('|').map((s) => s.trim()).filter((s) => s.length > 0);
}

// A variant that ends with "!" matches exactly as written, without the ending tolerance ("hal!" does not match "halen").
const isExact = (v: string) => v.endsWith('!');
const bare = (v: string) => (isExact(v) ? v.slice(0, -1).trim() : v);
// The same length as the input, so that a position in one is a position in the other: only U+0130 grows in lower case.
const fold = (s: string) => s.replace(/\u0130/g, 'I').toLowerCase().replace(/’/g, "'").replace(/\u00B5/g, '\u03BC');
/** The words that the matcher looks for: spaces and hyphens only separate. */
const variantWords = (v: string) => fold(nfc(bare(v))).split(/[\s-]+/).filter((w) => w.length > 0);
const MAX_SHOWN = 5;
const quoted = (variants: string[]) => variants.slice(0, MAX_SHOWN).map((v) => `"${shown(bare(v))}"`).join(', ')
  + (variants.length > MAX_SHOWN ? `, and ${variants.length - MAX_SHOWN} more` : '');

// Far above a real glossary (about 500 rows, a few short variants per cell).
export const MAX_ROWS = 5000;
export const MAX_VARIANTS = 50; // per cell
export const MAX_VARIANT_LENGTH = 200;
/** Findings in a report; the report counts the rest. */
export const MAX_FINDINGS = 1000;

/** The errors name a line, never its content: the path can point at any file. */
export function parseGlossary(tsv: string): GlossaryEntry[] {
  const lines = tsv.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const entries: GlossaryEntry[] = [];
  const sourceLines = new Map<string, number>();
  let firstDataSeen = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    if (!firstDataSeen) {
      firstDataSeen = true;
      if (raw.split('\t')[0].trim().toLowerCase() === 'source') continue;
    }
    const lineNo = i + 1;
    const fail = (why: string): never => { throw new GlossaryError(`glossary line ${lineNo}: ${why}`); };
    const cells = raw.split('\t');
    const source = splitVariants(cells[0] ?? '');
    const target = splitVariants(cells[1] ?? '');
    const avoid = splitVariants(cells[2] ?? '');
    const note = cells.length > 3 ? cells.slice(3).join('\t').trim() : '';
    if (entries.length === MAX_ROWS) fail(`past the limit of ${MAX_ROWS} rows`);
    for (const cell of [source, target, avoid]) {
      if (cell.length > MAX_VARIANTS) fail(`a cell has more than ${MAX_VARIANTS} variants`);
      for (const v of cell) {
        if (bare(v).length < 2) fail('a variant is shorter than 2 characters');
        if (variantWords(v).length === 0) fail('a variant has only hyphens');
        if (v.length > MAX_VARIANT_LENGTH) fail(`a variant is longer than ${MAX_VARIANT_LENGTH} characters`);
      }
    }
    const valid = source.length > 0 ? target.length > 0 || avoid.length > 0 : avoid.length > 0;
    if (!valid) fail('a row needs a source variant with a target or avoid variant, or an avoid variant alone');
    for (const v of source) {
      const key = variantWords(v).join(' ');
      const first = sourceLines.get(key);
      // Longest-first masking gives a repeated source variant to one row; the other row would silently never fire.
      if (first !== undefined && first !== lineNo) fail(`a source variant is already on line ${first}; merge the rows`);
      sourceLines.set(key, lineNo);
    }
    entries.push({ line: lineNo, source, target, avoid, note });
  }
  if (entries.length === 0) throw new GlossaryError('the glossary has no rows; nothing was checked');
  refuseDeadAvoids(entries);
  return entries;
}

/** An accepted rendering is never reported, so an avoid form that a target (of any row) matches as a whole is a dead rule. */
function refuseDeadAvoids(entries: GlossaryEntry[]): void {
  const targets = entries.flatMap((e) => e.target.map((v) => compile(e, v)));
  // All avoid forms as one text, each in its own block.
  const lineAt = new Map<number, { end: number; line: number }>();
  let text = '';
  for (const { line, avoid } of entries) {
    for (const v of avoid) {
      const form = variantWords(v).join(' ');
      lineAt.set(text.length, { end: text.length + form.length, line });
      text += `${form}\n\n`;
    }
  }
  let dead: [number, number] | undefined;
  for (const { id, start, end } of findVariants(text, targets, TARGET, { steps: 0 })) {
    const avoid = lineAt.get(start);
    if (avoid?.end !== end) continue;
    const { line } = targets[id].entry;
    const pair: [number, number] = [Math.max(line, avoid.line), Math.min(line, avoid.line)];
    if (!dead || pair[0] < dead[0]) dead = pair;
  }
  if (dead) throw new GlossaryError(`glossary line ${dead[0]}: the same form is both a target and an avoid variant${dead[0] === dead[1] ? '' : ` (see line ${dead[1]})`}; hyphens never count, and endings count only after a target that ends with "!"`);
}

export function splitBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let segStart = -1;
  let segEnd = 0;
  const flush = () => {
    if (segStart < 0) return;
    blocks.push({ index: blocks.length + 1, text: text.slice(segStart, segEnd), start: segStart, end: segEnd });
    segStart = -1;
    segEnd = 0;
  };
  const lineRe = /[^\r\n]*(?:\r\n?|\n|$)/g;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(text)) !== null) {
    // A zero-length match does not advance lastIndex; step past it.
    if (lineRe.lastIndex === m.index) lineRe.lastIndex++;
    const rawLine = m[0].replace(/[\r\n]+$/, '');
    const lead = rawLine.match(BLANK_LEAD)![0].length;
    let tail = rawLine.length;
    while (tail > 0 && ' \t\u00A0\u202F'.includes(rawLine[tail - 1])) tail--;
    const trail = rawLine.length - tail;
    if (lead + trail >= rawLine.length) {
      flush();
      continue;
    }
    if (segStart < 0) segStart = m.index + lead;
    segEnd = m.index + rawLine.length - trail;
  }
  flush();
  return blocks;
}

/** How a kind of variant matches. Every ending is made of letters, so at most one of them fits before a word edge. */
interface Matching { endings: string[]; everyWord: boolean; before: RegExp; after: RegExp }
/**
 * A letter, digit, mark, or hyphen next to a match makes it part of a longer word (avoid "terrasse" must not hit
 * "toit-terrasse"). A joiner does so only with a letter or digit behind it: "dak_rand", but not "_dakrand_".
 */
const matching = (endings: string[], everyWord: boolean, joiners: string): Matching => ({
  endings, everyWord,
  before: new RegExp(`(?:${WORD}${joiners}?|-)$`, 'u'), after: new RegExp(`^(?:${joiners}?${WORD}|-)`, 'u'),
});

// shortcut: suffix tolerance only, no stem changes (lichtstraat/lichtstraten); list such forms as glossary variants, upgrade to hunspell stems if misses show up.
const SOURCE = matching(['', 'en', "'s", 's', 'e', 'n'], false, "[_'’]");
// A French apostrophe is a boundary ("l'acrotère").
const TARGET = matching(['', 'es', 'e', 's', 'x'], true, '_');
// Avoid forms take plural endings only: with "e" the avoid form "port" would hit "porte".
const AVOID = matching(['', 's', 'x'], true, '_');

interface Compiled { entry: GlossaryEntry; words: string[]; exact: boolean; length: number }
const compile = (entry: GlossaryEntry, variant: string): Compiled =>
  ({ entry, words: variantWords(variant), exact: isExact(variant), length: bare(variant).length });

/** The end of a variant that starts exactly at `start`, or -1. */
function matchAt(text: string, start: number, v: Compiled, m: Matching): number {
  if (m.before.test(text.slice(Math.max(0, start - 2), start))) return -1;
  let pos = start;
  for (let i = 0; i < v.words.length; i++) {
    const word = v.words[i];
    if (fold(text.slice(pos, pos + word.length)) !== word) return -1;
    pos += word.length;
    const last = i === v.words.length - 1;
    const ending = (v.exact || !(last || m.everyWord) ? [''] : m.endings).find((e) => {
      const next = text.slice(pos + e.length, pos + e.length + 2);
      return fold(text.slice(pos, pos + e.length)) === e && (last ? !m.after.test(next) : /^[\s-]/.test(next));
    });
    if (ending === undefined) return -1;
    pos += ending.length;
    if (last) break;
    // Between words a hyphen, any run of spaces, and one line break are interchangeable; a blank line (block edge) is not.
    const gap = pos;
    while (pos < text.length && /[\s-]/.test(text[pos])) pos++;
    if (/(?:\r\n|\n|\r(?!\n))[^\S\r\n]*[\r\n]/.test(text.slice(gap, pos))) return -1;
  }
  return pos;
}

// A run of letters and digits, or one other sign. Spaces and hyphens only separate.
const TOKEN = /[\p{L}\p{N}\p{M}]+|[^\s-]/gu;
interface Node { next?: Map<string, Node>; ids?: number[] }

/** All variants in one tree, so the time for a text does not grow with the number of variants. */
function buildTree(variants: Compiled[]): Node {
  const root: Node = {};
  variants.forEach((v, id) => {
    let node = root;
    for (const [token] of v.words.join(' ').matchAll(TOKEN)) {
      node.next ??= new Map();
      let next = node.next.get(token);
      if (!next) node.next.set(token, next = {});
      node = next;
    }
    if (node !== root) (node.ids ??= []).push(id);
  });
  return root;
}

// Ordinary input stays far below; variants that nest in each other could give billions of steps.
const MAX_STEPS = 20_000_000; // for all searches of one check together
interface Work { steps: number }
const MAX_CANDIDATES = 2_000_000;

/** Places where a variant can stand, in text order; `to` is the end of its last word without an ending. */
function candidates(text: string, root: Node, m: Matching, work: Work): Array<{ id: number; start: number; to: number }> {
  const found: Array<{ id: number; start: number; to: number }> = [];
  if (!root.next) return found;
  const tokens = [...text.matchAll(TOKEN)].map((t) => ({ start: t.index, end: t.index + t[0].length, text: fold(t[0]) }));
  for (let i = 0; i < tokens.length; i++) {
    let nodes: Node[] = [root];
    for (let j = i; j < tokens.length && nodes.length > 0; j++) {
      const token = tokens[j];
      // An ending after a word that closes with a sign, "employé(e)s", is a token of its own; matchAt decides.
      const reached: Node[] = m.everyWord && j > i && token.start === tokens[j - 1].end && m.endings.includes(token.text) ? [...nodes] : [];
      work.steps += reached.length;
      for (const node of nodes) {
        for (const e of m.endings) {
          if (!token.text.endsWith(e)) continue;
          const next = node.next?.get(token.text.slice(0, token.text.length - e.length));
          if (!next) continue;
          reached.push(next);
          // The later check reads the whole span, which can hold a very long run of spaces.
          work.steps += 1 + (next.ids?.length ?? 0) * (1 + ((token.end - tokens[i].start) >> 3));
          for (const id of next.ids ?? []) found.push({ id, start: tokens[i].start, to: token.end });
        }
      }
      if (work.steps > MAX_STEPS || found.length > MAX_CANDIDATES) {
        throw new GlossaryError('the glossary variants match too many overlapping places in this text; pass a shorter text or fewer variants; nothing was checked');
      }
      nodes = reached;
    }
  }
  return found;
}

/** Matches in text order; matches of the same variant do not overlap. */
function findVariants(text: string, variants: Compiled[], m: Matching, work: Work): Array<{ id: number; start: number; end: number }> {
  const lastEnd = new Map<number, number>();
  const found: Array<{ id: number; start: number; end: number }> = [];
  for (const { id, start } of candidates(text, buildTree(variants), m, work)) {
    if (start < (lastEnd.get(id) ?? 0)) continue;
    const end = matchAt(text, start, variants[id], m);
    if (end < 0) continue;
    lastEnd.set(id, end);
    found.push({ id, start, end });
  }
  return found;
}

/**
 * Matches where an earlier variant of the list hides its text from the later ones:
 * "collectieve valbeveiliging" must not also count as "valbeveiliging".
 */
function findMasked(text: string, variants: Compiled[], tree: Node, m: Matching, work: Work): Array<{ id: number; start: number; end: number }> {
  const hidden = new Uint8Array(text.length);
  const found: Array<{ id: number; start: number; end: number }> = [];
  let pending: Array<{ start: number; end: number }> = [];
  let current = -1;
  for (const { id, start, to } of candidates(text, tree, m, work).sort((a, b) => a.id - b.id || a.start - b.start)) {
    if (id !== current) {
      for (const p of pending) hidden.fill(1, p.start, p.end);
      pending = [];
      current = id;
    }
    if (start < (pending[pending.length - 1]?.end ?? 0) || hidden[start]) continue;
    // Hidden text is a barrier, not a space: no match may run across it.
    const from = Math.max(0, start - 2);
    let view = '';
    for (let k = from; k < Math.min(text.length, to + 4); k++) view += hidden[k] ? '\0' : text[k];
    const end = matchAt(view, start - from, variants[id], m) + from;
    if (end <= start) continue;
    pending.push({ start, end });
    found.push({ id, start, end });
  }
  return found;
}

// One line of context: the start of a block, or 70 characters on both sides of a match.
function excerpt(text: string, at = 0, length = 160): string {
  const from = Math.max(0, at - 70);
  const to = Math.min(text.length, at + length + 70);
  return (from > 0 ? '…' : '') + shown(text.slice(from, to).replace(/\s+/g, ' '), 400) + (to < text.length ? '…' : '');
}

// A thousands group needs a head of 1-3 digits, so "in 2026 120 woningen" stays two numbers.
const THOUSANDS = /(?<![0-9])[0-9]{1,3}(?:[ .\u00A0\u202F\u2009][0-9]{3})+(?![0-9])/g;

function extractNumbers(text: string): string[] {
  const joined = text.replace(THOUSANDS, (m) => m.replace(/[^0-9]/g, ''));
  // Only the comma is a decimal sign: "14.30 uur" and "14 h 30" both give 14 and 30.
  return (joined.match(/[0-9]+(?:,[0-9]+)?/g) ?? []).map((n) => n
    .replace(/^0+(?=[0-9])/, '')
    .replace(',', '.')).map((n) => (n.includes('.') ? n.replace(/(?<!0)0+$/, '').replace(/\.$/, '') : n));
}

// A number word only explains a digit on the other side; it never causes a finding of its own.
function numberDifferences(sourceText: string, targetText: string): { missing: string[]; extra: string[] } {
  const src = extractNumbers(sourceText);
  const tgt = extractNumbers(targetText);
  const count = (list: string[]) => {
    const counts = new Map<string, number>();
    for (const n of list) counts.set(n, (counts.get(n) ?? 0) + 1);
    return counts;
  };
  const srcCount = count(src);
  const tgtCount = count(tgt);
  const srcAll = count([...src, ...numberWords(sourceText, 'nl')]);
  const tgtAll = count([...tgt, ...numberWords(targetText, 'fr')]);
  const surplus = (digits: Map<string, number>, other: Map<string, number>, all: Map<string, number>, otherAll: Map<string, number>) =>
    [...digits.keys()].filter((n) => digits.get(n)! > (other.get(n) ?? 0) && all.get(n)! > (otherAll.get(n) ?? 0));
  return {
    missing: surplus(srcCount, tgtCount, srcAll, tgtAll),
    extra: surplus(tgtCount, srcCount, tgtAll, srcAll),
  };
}

// Two to twelve, in order. Not one: "een", "un", and "une" are also articles, so a missing 1 would become invisible.
const NUMBER_WORDS = {
  nl: ['twee', 'drie', 'vier', 'vijf', 'zes', 'zeven', 'acht', 'negen', 'tien', 'elf', 'twaalf'],
  // "neuf" also means new ("un toit neuf"): it counts only before a word that ends like a plural ("neuf ans").
  fr: ['deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf(?=\\s+\\p{L}*[sx](?!\\p{L}))', 'dix', 'onze', 'douze'],
};
// A hyphen is a word character, so compounds ("vingt-deux", "soixante-dix") do not count.
// shortcut: spaced compounds ("deux cents") still explain a missing 2; parse number phrases if that hides an error.
const NUMBER_PATTERNS = Object.fromEntries(Object.entries(NUMBER_WORDS).map(([lang, words]) => [lang,
  words.map((w) => new RegExp(`(?<![\\p{L}\\p{N}\\p{M}_\u2010\u2011-])(?:${w})(?![\\p{L}\\p{N}\\p{M}_\u2010\u2011-])`, 'giu')),
])) as Record<'nl' | 'fr', RegExp[]>;

const numberWords = (text: string, lang: 'nl' | 'fr'): string[] =>
  NUMBER_PATTERNS[lang].flatMap((re, i) => (text.match(re) ?? []).map(() => String(i + 2)));

// analyzeProse joins soft wraps and drops code and URLs, so a hard line break inside a block is not a sentence.
// Words are the prose tokens of the B1 tools: an elision ("l'eau") or hyphen compound is one word, digits are none.
function proseSize(text: string, lang: ProseLang): { sentences: number; words: number } {
  const sentences = analyzeProse(text, lang).sentences.filter((s) => s.words.length > 0);
  return { sentences: sentences.length, words: sentences.reduce((sum, s) => sum + s.words.length, 0) };
}

/** The text with every letter and its combining marks composed (NFC), and the way back to a position in the original. */
function compose(text: string): { text: string; original: (pos: number) => number } {
  const shifts: Array<[number, number]> = []; // from this position in the composed text on, add this much
  let dropped = 0;
  const composed = text.replace(/\P{M}\p{M}+/gu, (cluster, index: number) => {
    const c = nfc(cluster);
    if (c.length !== cluster.length) {
      dropped += cluster.length - c.length;
      shifts.push([index + cluster.length - dropped, dropped]);
    }
    return c;
  });
  const original = (pos: number): number => {
    let lo = 0;
    let hi = shifts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (shifts[mid][0] <= pos) lo = mid + 1;
      else hi = mid;
    }
    return pos + (shifts[lo - 1]?.[1] ?? 0);
  };
  return { text: composed, original };
}

export function checkTranslation(sourceText: string, targetText: string, glossary: GlossaryEntry[]): TranslationReport {
  const source = compose(sourceText).text;
  const { text: target, original } = compose(targetText);
  const work: Work = { steps: 0 };
  const sourceBlocks = splitBlocks(source);
  const targetBlocks = splitBlocks(target);
  const aligned = sourceBlocks.length === targetBlocks.length && sourceBlocks.length > 0;
  const whole = (text: string): Block => ({ index: 1, text, start: 0, end: text.length });
  const pairs = aligned
    ? sourceBlocks.map((block, i) => ({ source: block, target: targetBlocks[i] }))
    : [{ source: whole(source), target: whole(target) }];

  // Longest variant first.
  const sources = glossary.flatMap((e) => e.source.map((v) => compile(e, v))).sort((a, b) => b.length - a.length);
  const sourceTree = buildTree(sources);
  const targets = glossary.flatMap((e) => e.target.map((v) => compile(e, v)));
  const avoids = glossary.flatMap((e) => e.avoid.map((v) => compile(e, v)));

  const blockAt = (pos: number): number => {
    if (!aligned) return 1;
    let lo = 0;
    let hi = targetBlocks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (targetBlocks[mid].end <= pos) lo = mid + 1;
      else hi = mid;
    }
    return targetBlocks[lo]?.index ?? 1;
  };
  // A match never crosses a blank line, so one search over the whole translation serves every block.
  const renderings = findVariants(target, targets, TARGET, work);
  const renderedIn = new Map<GlossaryEntry, Set<number>>();
  for (const { id, start } of renderings) {
    const { entry } = targets[id];
    const blocks = renderedIn.get(entry) ?? new Set<number>();
    renderedIn.set(entry, blocks.add(blockAt(start)));
  }

  // Keep only the first findings in text order: a large glossary on a long text can give hundreds of thousands.
  let findings: TranslationFinding[] = [];
  const counts: Record<TranslationRuleId, number> = { 'tr-term-missing': 0, 'tr-term-avoid': 0, 'tr-number-mismatch': 0, 'tr-sentence-count': 0 };
  const trim = () => {
    findings = findings.sort((a, b) => a.index - b.index || a.ruleId.localeCompare(b.ruleId)).slice(0, MAX_FINDINGS);
  };
  const add = (finding: TranslationFinding) => {
    counts[finding.ruleId]++;
    if (findings.push(finding) >= 2 * MAX_FINDINGS) trim();
  };
  let termOccurrences = 0;

  for (const pair of pairs) {
    const span = { block: pair.target.index, index: pair.target.start, end: pair.target.end };
    const matched = new Map<GlossaryEntry, { text: string; at: number }>();
    for (const { id, start, end } of findMasked(pair.source.text, sources, sourceTree, SOURCE, work)) {
      const { entry } = sources[id];
      if (!matched.has(entry)) matched.set(entry, { text: pair.source.text.slice(start, end), at: start });
    }
    termOccurrences += matched.size;

    for (const [entry, found] of matched) {
      if (entry.target.length === 0 || renderedIn.get(entry)?.has(pair.target.index)) continue;
      add({
        ruleId: 'tr-term-missing',
        confidence: 'medium',
        ...span,
        explanation: `The source has "${shown(found.text)}", but the translation has none of the glossary renderings: ${quoted(entry.target)}. A shortened or pronominal rendering can be fine; check it.`,
        sourceExcerpt: excerpt(pair.source.text, found.at, found.text.length),
        targetExcerpt: excerpt(pair.target.text),
        glossaryLine: entry.line,
      });
    }

    const { missing, extra } = numberDifferences(pair.source.text, pair.target.text);
    if (missing.length > 0 || extra.length > 0) {
      const parts: string[] = [];
      if (missing.length > 0) parts.push(`missing in the translation: ${missing.join(', ')}`);
      if (extra.length > 0) parts.push(`only in the translation: ${extra.join(', ')}`);
      add({
        ruleId: 'tr-number-mismatch',
        confidence: 'medium',
        ...span,
        explanation: `Numbers differ: ${parts.join('; ')}. A number written out in words is fine; check it.`,
        sourceExcerpt: excerpt(pair.source.text),
        targetExcerpt: excerpt(pair.target.text),
      });
    }

    if (aligned) {
      const src = proseSize(pair.source.text, 'nl');
      const tgt = src.sentences >= 2 ? proseSize(pair.target.text, 'fr') : src;
      // French usually runs longer than Dutch: fewer sentences with as many words is a merge, not a gap.
      if (tgt.sentences < src.sentences && tgt.words < src.words) {
        add({
          ruleId: 'tr-sentence-count',
          confidence: 'low',
          ...span,
          explanation: `The source block has ${src.sentences} sentences and the translation has ${tgt.sentences}, with fewer words (${src.words} to ${tgt.words}). Merging sentences is fine; check that nothing was dropped.`,
          sourceExcerpt: excerpt(pair.source.text),
          targetExcerpt: excerpt(pair.target.text),
        });
      }
    }
  }

  // An avoid form inside an accepted rendering is no finding ("visite" in "visite sur place"); a longer avoid form around one still is.
  const isAccepted = covers(renderings.map(({ start, end }): [number, number] => [start, end]));
  const advice = new Map<GlossaryEntry, string>(); // once per row: a wording can occur thousands of times
  // Variant by variant: findings at the same place keep the order of the glossary.
  for (const { id, start, end } of findVariants(target, avoids, AVOID, work).sort((a, b) => a.id - b.id)) {
    if (isAccepted(start, end)) continue;
    const { entry } = avoids[id];
    let text = advice.get(entry);
    if (text === undefined) {
      const accepted = quoted(entry.target);
      advice.set(entry, text = `${accepted ? `; use: ${accepted}` : ''}.${entry.note ? ` Note: "${shown(entry.note, 500)}"` : ''}`);
    }
    add({
      ruleId: 'tr-term-avoid',
      confidence: 'high',
      block: blockAt(start),
      index: start,
      end,
      explanation: `"${shown(target.slice(start, end))}" is listed as a wording to avoid${text}`,
      glossaryLine: entry.line,
    });
  }

  trim();
  return {
    aligned,
    sourceBlocks: sourceBlocks.length,
    targetBlocks: targetBlocks.length,
    termOccurrences,
    findings: findings.map((f) => ({ ...f, index: original(f.index), end: original(f.end) })),
    counts,
  };
}
