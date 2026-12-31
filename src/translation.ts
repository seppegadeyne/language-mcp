import { WORD_EDGE, escapeRe } from './dutch-spelling.js';
import { analyzeProse, type ProseLang } from './prose.js';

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
  findings: TranslationFinding[];
}

const BLANK = ' \\t\\u00A0\\u202F';
// Inside a term a hyphen, any run of spaces, and one line break are interchangeable; a blank line (block edge) is not.
const SEP = '(?:[^\\S\\n]|-|\\n(?![^\\S\\n]*\\n))+';
// French edge: a hyphen is a word character (avoid "terrasse" must not hit "toit-terrasse"); an apostrophe is a boundary ("l'acrotère").
const FRENCH_EDGE = '[\\p{L}\\p{N}\\p{M}_-]';
const BLANK_LEAD = new RegExp(`^[${BLANK}]*`);
const BLANK_TRAIL = new RegExp(`[${BLANK}]*$`);

function splitVariants(cell: string): string[] {
  return cell.split('|').map((s) => s.trim()).filter((s) => s.length > 0);
}

// A variant that ends with "!" matches exactly as written, without the ending tolerance ("hal!" does not match "halen").
const isExact = (v: string) => v.endsWith('!');
const bare = (v: string) => (isExact(v) ? v.slice(0, -1).trim() : v);
const normalizeVariant = (v: string) => bare(v).toLowerCase().replace(/[\s\u00A0\u202F]+/g, ' ');
const quoted = (variants: string[]) => variants.map((v) => `"${bare(v)}"`).join(', ');

export function parseGlossary(tsv: string): GlossaryEntry[] {
  const lines = tsv.replace(/^\uFEFF/, '').split(/\r?\n/);
  const entries: GlossaryEntry[] = [];
  const sourceLines = new Map<string, number>();
  const targetLines = new Map<string, number>();
  const avoidLines = new Map<string, number>();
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
    for (const v of [...source, ...target, ...avoid]) {
      if (bare(v).length < 2) fail(`variant "${v}" is shorter than 2 characters`);
    }
    const valid = source.length > 0 ? target.length > 0 || avoid.length > 0 : avoid.length > 0;
    if (!valid) fail('a row needs a source variant with a target or avoid variant, or an avoid variant alone');
    for (const v of target) targetLines.set(normalizeVariant(v), lineNo);
    for (const v of avoid) avoidLines.set(normalizeVariant(v), lineNo);
    // An accepted rendering is never reported as an avoid form, so the same form in both columns (on any rows) is a dead rule.
    for (const [v, lines] of [...target.map((t) => [t, avoidLines] as const), ...avoid.map((a) => [a, targetLines] as const)]) {
      const other = lines.get(normalizeVariant(v));
      if (other !== undefined) fail(`"${bare(v)}" is both a target and an avoid variant${other === lineNo ? '' : ` (see line ${other})`}`);
    }
    for (const v of source) {
      const first = sourceLines.get(normalizeVariant(v));
      // Longest-first masking gives a repeated source variant to one row; the other row would silently never fire.
      if (first !== undefined && first !== lineNo) fail(`source variant "${v}" is already on line ${first}; merge the rows`);
      sourceLines.set(normalizeVariant(v), lineNo);
    }
    entries.push({ line: lineNo, source, target, avoid, note });
  }
  return entries;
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
  const lineRe = /[^\n]*(?:\n|$)/g;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(text)) !== null) {
    // A zero-length match does not advance lastIndex; step past it.
    if (lineRe.lastIndex === m.index) lineRe.lastIndex++;
    let rawLine = m[0];
    if (rawLine.endsWith('\n')) rawLine = rawLine.slice(0, -1);
    if (rawLine.endsWith('\r')) rawLine = rawLine.slice(0, -1);
    const lead = rawLine.match(BLANK_LEAD)![0].length;
    const trail = rawLine.match(BLANK_TRAIL)![0].length;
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

function buildPattern(variant: string, mode: 'last' | 'all', endings: string, edge: string): RegExp {
  const words = bare(variant).split(/[\s-]+/).filter((w) => w.length > 0);
  const body = words.map((w, i) => {
    const esc = escapeRe(w).replace(/['’]/g, `['’]`);
    return !isExact(variant) && (mode === 'all' || i === words.length - 1) ? `${esc}(?:${endings})?` : esc;
  }).join(SEP);
  return new RegExp(`(?<!${edge})(?:${body})(?!${edge})`, 'giu');
}

// shortcut: suffix tolerance only, no stem changes (lichtstraat/lichtstraten); list such forms as glossary variants, upgrade to hunspell stems if misses show up.
const sourcePattern = (variant: string) => buildPattern(variant, 'last', `en|'s|’s|s|e|n`, WORD_EDGE);
const targetPattern = (variant: string) => buildPattern(variant, 'all', 'es|e|s|x', FRENCH_EDGE);
// Avoid forms take plural endings only: with "e" the avoid form "port" would hit "porte".
const avoidPattern = (variant: string) => buildPattern(variant, 'all', 's|x', FRENCH_EDGE);

interface Compiled { entry: GlossaryEntry; pattern: RegExp; needle: string; length: number }

// The needle is a cheap prefilter: most variants do not occur in a given text, and a substring test costs far less than a regex scan.
function compile(entry: GlossaryEntry, variant: string, pattern: RegExp): Compiled {
  const needle = bare(variant).toLowerCase().split(/[ \t\u00A0\u202F'’-]+/).find((w) => w.length > 0) ?? '';
  return { entry, pattern, needle, length: bare(variant).length };
}

// Length-preserving barrier, not spaces: a later, shorter term must not match across a masked one.
const barrier = (m: string) => '\u0000'.repeat(m.length);

// One line of context: the start of a block, or 70 characters on both sides of a match.
function excerpt(text: string, at = 0, length = 160): string {
  const from = Math.max(0, at - 70);
  const to = Math.min(text.length, at + length + 70);
  return (from > 0 ? '…' : '') + text.slice(from, to).replace(/\s+/g, ' ') + (to < text.length ? '…' : '');
}

// A thousands group needs a head of 1-3 digits, so "in 2026 120 woningen" stays two numbers.
const THOUSANDS = /(?<![0-9])[0-9]{1,3}(?:[ .\u00A0\u202F\u2009][0-9]{3})+(?![0-9])/g;

function extractNumbers(text: string): string[] {
  const joined = text.replace(THOUSANDS, (m) => m.replace(/[^0-9]/g, ''));
  // Only the comma is a decimal sign: "14.30 uur" and "14 h 30" both give 14 and 30.
  return (joined.match(/[0-9]+(?:,[0-9]+)?/g) ?? []).map((n) => n
    .replace(/^0+(?=[0-9])/, '')
    .replace(',', '.')
    .replace(/(\.[0-9]*?)0+$/, '$1')
    .replace(/\.$/, ''));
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

export function checkTranslation(source: string, target: string, glossary: GlossaryEntry[]): TranslationReport {
  const sourceBlocks = splitBlocks(source);
  const targetBlocks = splitBlocks(target);
  const aligned = sourceBlocks.length === targetBlocks.length && sourceBlocks.length > 0;
  const whole = (text: string): Block => ({ index: 1, text, start: 0, end: text.length });
  const pairs = aligned
    ? sourceBlocks.map((block, i) => ({ source: block, target: targetBlocks[i] }))
    : [{ source: whole(source), target: whole(target) }];

  const sources = glossary.flatMap((e) => e.source.map((v) => compile(e, v, sourcePattern(v))))
    .sort((a, b) => b.length - a.length);
  const targets = glossary.flatMap((e) => e.target.map((v) => compile(e, v, targetPattern(v))));
  const avoids = glossary.flatMap((e) => e.avoid.map((v) => compile(e, v, avoidPattern(v))));
  const targetsOf = new Map<GlossaryEntry, Compiled[]>();
  for (const t of targets) targetsOf.set(t.entry, [...(targetsOf.get(t.entry) ?? []), t]);

  const findings: TranslationFinding[] = [];
  let termOccurrences = 0;

  for (const pair of pairs) {
    const span = { block: pair.target.index, index: pair.target.start, end: pair.target.end };
    const lowerSource = pair.source.text.toLowerCase();
    const lowerTarget = pair.target.text.toLowerCase();

    // Longest variant first, masked length-preserving: "collectieve valbeveiliging" must not also count as "valbeveiliging".
    const matched = new Map<GlossaryEntry, { text: string; at: number }>();
    let masked = pair.source.text;
    for (const s of sources) {
      if (!lowerSource.includes(s.needle)) continue;
      masked = masked.replace(s.pattern, (m0: string, at: number) => {
        if (!matched.has(s.entry)) matched.set(s.entry, { text: m0, at });
        return barrier(m0);
      });
    }
    termOccurrences += matched.size;

    for (const [entry, found] of matched) {
      const accepted = targetsOf.get(entry);
      if (!accepted) continue;
      if (accepted.some((t) => lowerTarget.includes(t.needle) && pair.target.text.search(t.pattern) !== -1)) continue;
      findings.push({
        ruleId: 'tr-term-missing',
        confidence: 'medium',
        ...span,
        explanation: `The source has "${found.text}", but the translation has none of the glossary renderings: ${quoted(entry.target)}. A shortened or pronominal rendering can be fine; check it.`,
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
      findings.push({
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
      const tgt = proseSize(pair.target.text, 'fr');
      // French usually runs longer than Dutch: fewer sentences with as many words is a merge, not a gap.
      if (src.sentences >= 2 && tgt.sentences < src.sentences && tgt.words < src.words) {
        findings.push({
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
  const lowerAll = target.toLowerCase();
  const acceptedSpans: Array<[number, number]> = [];
  for (const t of targets) {
    if (!lowerAll.includes(t.needle)) continue;
    for (const m of target.matchAll(t.pattern)) acceptedSpans.push([m.index, m.index + m[0].length]);
  }
  for (const a of avoids) {
    if (!lowerAll.includes(a.needle)) continue;
    for (const m of target.matchAll(a.pattern)) {
      const end = m.index + m[0].length;
      if (acceptedSpans.some(([from, to]) => from <= m.index && end <= to)) continue;
      const accepted = quoted(a.entry.target);
      findings.push({
        ruleId: 'tr-term-avoid',
        confidence: 'high',
        block: aligned ? targetBlocks.find((b) => m.index >= b.start && m.index < b.end)?.index ?? 1 : 1,
        index: m.index,
        end,
        explanation: `"${m[0]}" is listed as a wording to avoid${accepted ? `; use: ${accepted}` : ''}.${a.entry.note ? ` Note: ${a.entry.note}` : ''}`,
        glossaryLine: a.entry.line,
      });
    }
  }

  findings.sort((a, b) => a.index - b.index || a.ruleId.localeCompare(b.ruleId));
  return {
    aligned,
    sourceBlocks: sourceBlocks.length,
    targetBlocks: targetBlocks.length,
    termOccurrences,
    findings,
  };
}
