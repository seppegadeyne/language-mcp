/**
 * Child process of tests/bounded-shapes.test.ts: times every exported synchronous
 * analysis function on long runs of one shape. It prints one JSON line per slow
 * call, and the call that is running on stderr, so a hang names itself.
 * Slow: 2 s or more, or a time that grows much faster than the text (four times
 * the text may take nine times as long; quadratic work takes sixteen).
 * By hand, every word of every rule list on its own: npx tsx --no-regexp-optimization tests/helpers/slow-shapes.ts words
 */
import { readdirSync, readFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import { analyzeProse, type ProseLang, type Sentence } from '../../src/prose';
import { InputError } from '../../src/source';
import { GlossaryError } from '../../src/translation';
import type { VoikkoWord } from '../../src/voikko';

/** `0/4`: only the first quarter of the shapes, for four processes side by side. */
const [part, parts] = process.argv[2]?.includes('/') ? process.argv[2].split('/').map(Number) : [0, 1];
const SIZE = 50_000;
/** High, because a busy server is up to seven times slower than a desktop; below it the growth factor finds the slow ones. */
const LIMIT_MS = 8000;
/** Below this a growth factor says nothing: too much noise. */
const SUSPECT_MS = 100;
const SRC = path.resolve(__dirname, '../../src');
type Exports = Record<string, (...args: unknown[]) => unknown>;
const modules = new Map<string, Exports>();
const load = (file: string): Exports => {
  if (!modules.has(file)) modules.set(file, require(path.join(SRC, file)));
  return modules.get(file)!;
};

/** Every word gets these readings; each set makes another Finnish detector work. */
const READINGS: Array<Array<Record<string, string>>> = [
  [{ BASEFORM: 'talo', CLASS: 'nimisana', SIJAMUOTO: 'nimento', NUMBER: 'singular', STRUCTURE: '=pppp=pppp=pppp' }],
  [{ BASEFORM: 'olla', CLASS: 'teonsana', PERSON: '4', MOOD: 'indicative', NUMBER: 'plural' }],
  [{ BASEFORM: 'talo', CLASS: 'nimisana', SIJAMUOTO: 'omanto', NUMBER: 'singular', POSSESSIVE: '2s' }],
];
class AllWords extends Map<string, VoikkoWord> {
  constructor(private readonly analyses: VoikkoWord['analyses']) { super(); }
  override get(word: string): VoikkoWord { return { word, correct: true, suggestions: [], analyses: this.analyses }; }
  override has(): boolean { return true; }
}

type Call = ((f: (...args: any[]) => unknown, text: string) => unknown) & { lang?: ProseLang };
const plain: Call = (f, text) => f(text);
const counted: Call = (f, text) => f(text, 100);
// The sentences of the last text per language: analyzeProse is timed on its own.
const last = new Map<ProseLang, { text: string; sentences: Sentence[] }>();
const sentencesOf = (text: string, lang: ProseLang) => {
  if (last.get(lang)?.text !== text) last.set(lang, { text, sentences: analyzeProse(text, lang).sentences });
  return last.get(lang)!.sentences;
};
const prose = (lang: ProseLang, call: (f: (...args: any[]) => unknown, sentences: Sentence[], text: string) => unknown): Call =>
  Object.assign(((f, text) => call(f, sentencesOf(text, lang), text)) as Call, { lang });
const perReading = (call: (f: (...args: any[]) => unknown, sentences: Sentence[], analyses: AllWords, text: string) => unknown): Call[] =>
  READINGS.map((r) => prose('fi', (f, sentences, text) => call(f, sentences, new AllWords(r), text)));
const LANGS: ProseLang[] = ['nl', 'en', 'fr', 'fi'];
const GLOSSARY = [
  { line: 1, source: ['a', 'a a'], target: ['b', 'a b!'], avoid: ['a', 'a a'], note: 'n' },
  { line: 2, source: ['tafel'], target: ['table'], avoid: ['mal'], note: '' },
];

/** Module -> exported function -> how it is called on a checked text. */
const CALLS: Record<string, Record<string, Call | Call[]>> = {
  'tokenize.ts': { extractWords: (f, t) => f(t, 1e9), spellText: plain, maskDomains: (f, t) => f(t, (m: string) => m) },
  'prose.ts': {
    stripNonProse: plain, splitParagraphs: plain, splitSentences: plain, joinSoftWraps: plain,
    protectAbbreviations: LANGS.map((l): Call => (f, t) => f(t, l)),
    wordTokens: LANGS.map((l): Call => (f, t) => f(t, l)),
    analyzeProse: LANGS.map((l): Call => (f, t) => f(t, l)),
  },
  'readability.ts': { computeReadability: LANGS.map((l) => prose(l, (f, s) => f(s, [100], {}, l))) },
  'syllables.ts': { countSyllables: plain },
  'syllables-en.ts': { countSyllablesEn: plain },
  'syllables-fr.ts': { countSyllablesFr: plain },
  'syllables-fi.ts': { countSyllablesFi: plain },
  'nfc.ts': { nfc: plain },
  'frequency.ts': { getZipf: LANGS.map((l): Call => (f, t) => f(t, l)), getDutchZipf: plain, knowsDutchWord: plain, stripFrenchElision: plain },
  'synonyms.ts': { suggestSynonyms: plain },
  'dutch-participles.ts': { isStrongParticiple: plain },
  'dutch-spelling.ts': {
    protectText: [(f, t) => f(t, ['a a', 'Acme']), (f, t) => f(t, [], false)],
    maskPairedTags: (f, t) => f(t, (m: string) => m), isSuggestedForm: plain, findDutchSpellingIssues: plain,
  },
  'closed-grammar.ts': { findDutchGrammar: plain, findEnglishGrammar: plain },
  'dutch-triage.ts': { lineStartWords: (f, t) => f(t, [{ clean: 'a', index: t.length - 1 }]) },
  'b1rules.ts': { findB1Hits: plain, findNominalizations: counted, analyzeVoice: plain },
  'english-words.ts': { isEnglishWebWord: plain },
  'britticisms.ts': { findBritticisms: plain, isCentreInName: (f, t) => f(t, 0, 6) },
  'b1rules-en.ts': { findB1HitsEn: plain, findNominalizationsEn: counted, analyzeAddressEn: plain },
  'french-spelling.ts': { findFrenchSpellingIssues: ['france', 'quebec', 'auto'].map((punctuationSpacing): Call => (f, t) => f(t, { punctuationSpacing })) },
  'b1rules-fr.ts': { findB1HitsFr: plain, findNominalizationsFr: counted, findReaderRefsFr: plain },
  'voice-fr.ts': { analyzeVoiceFr: plain },
  'passive-fr.ts': { isIrregularParticipleFr: plain, participleConfidenceFr: (f, t) => f(t, undefined) },
  'lexicon-fr.ts': { lookupFrenchWord: plain },
  'finnish-spelling.ts': { findFinnishSpellingIssues: plain },
  'noun-string-fi.ts': { findNounStrings: (f, t) => f(t, new AllWords(READINGS[0])), genitiveCandidate: plain },
  'name-compound-fi.ts': { findNameCompounds: (f, t) => f(t, new AllWords(READINGS[0])), isCamelName: plain, looksInflected: plain },
  'b1rules-fi.ts': { findB1RuleHitsFi: perReading((f, s, a, t) => f(t, s, a)) },
  'b1wording-fi.ts': {
    findPassiveTemporalFi: perReading((f, s, a) => f(s, a)), findPerFi: prose('fi', (f, s) => f(s)),
    analyzePossessiveStackFi: perReading((f, s, a) => f(s, a)),
  },
  'b1morph-fi.ts': {
    findNominalizationsFi: perReading((f, s, a) => f(s, a)), findLongCompoundsFi: perReading((f, s, a) => f(s, a)),
    writtenFormsWithoutAnalysis: prose('fi', (f, s) => f(s, new Map())),
  },
  'passive-fi.ts': { detectPassivesFi: perReading((f, s, a) => f(s, a)) },
  'voice-fi.ts': { analyzeVoiceFi: perReading((f, s, a) => f(s, a)) },
  'protected-forms.ts': { occurrences: ['nl', 'en_US', 'fr', 'fi'].map((l): Call => (f, t) => f(t, ['a', 'Acme'], l)) },
  'translation.ts': { splitBlocks: plain, parseGlossary: plain, checkTranslation: [(f, t) => f(t, t, GLOSSARY), (f, t) => f('Een zin.', t, [])] },
  'terms.ts': { parseTerms: plain },
  'voikko.ts': { canSendToVoikko: plain },
  'source.ts': { sha256Hex: plain, codePointLength: plain, sliceCodePoints: (f, t) => f(t, 1, 2), shown: plain },
};

/**
 * Exported functions that do not read a whole checked text, start a process (see
 * the other bounded tests), or (first line) run inside a function that is timed.
 */
const NOT_TIMED = new Set(`
  scanWords syllabifyFi nounStringPairs nameCandidates
  hunspellBlocks hunspellRejected hunspellCheck hunspellWords hunspellSuggestions resolveDict dictAvailable utf8SpawnEnv hunspellMorph detectPassives detectPassivesEn
  detectPassivesFr isPastParticiple isPastParticipleEn participleForms reviewDutchWords reviewDutchWord triageDutch triageLines termWarning
  acceptedEnglish editDistance findFinnishGrammarIssues findFrenchGrammarIssues grammalecteStatus setGrammalecteCommandForTests
  voikkoWords voikkoHyphenate voikkoGrammar voikkoStatus compareAnalyses resetVoikkoStatusForTests
  lookupWiktionaryFr formatWiktionaryFr formatFrenchWordDetails frenchLexiconAvailable frenchLexiconError setFrenchLexiconPathForTests MolexClient
  frequencyTableAvailable synonymTableAvailable escapeRe bounded nounPairs materialAndGeoForms
  bandTarget fleschDoumaBand fleschReadingEaseBand wiioBand baseFormsOf baseFormOf isPlainNominativeNoun verifiedGenitive isKnownName
  protectedForms covers scanTerms loadTerms resolveInput inputErrorResult InputError GlossaryError errorText
  compoundParts formatAnalysis formatFinnishWordDetails CheckPool serveChecks capture stderrNote singleWord
`.trim().split(/\s+/));

const fill = (unit: string, n: number) => unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
const RUNS = ['a', ' ', '-', "'", '’', '.', '1', '`', '<a>', '[', '*', '\r', '\u0301', '\u00ad'];
const UNITS = ['A', 'é', 'e\u0301', '_', '"a', '“a', '„a', '«a', '‹a', " 'a", ' ‘a', ' *a', ' _a', '(', '](a', '[a', '[a\r', 'a\r', 'a\n', '\n', '\r\n', 'a\u2028', '\t', '\u00a0',
  '<i>', '<i ', '<i></i', '<!--', '</', '>', '# ', '=\n', 'a\n-', '> ', '- ', '~~~', '```\n', 'a@', 'a@a.', 'www.', 'http://', 'a/', 'a.nl', 'a: ', 'a, ', 'a? ', 'a?', '…', '!)', 'A. ', 'a.a. ', 'EU:s', 'EU:ssa ',
  '1 ', '111 ', '1.', '1,', '1.5% ', '1%', '5km ', '€ ', '1. ', '0', 'a b ', 'A a ', 'Aa Aa ', 'aA', 'a-a ', "a'a", '😀'];

const shapes = new Map<string, (n: number) => string>();
for (const unit of RUNS) shapes.set(JSON.stringify(unit), (n) => fill(unit, n));
for (const unit of [...RUNS, ...UNITS]) {
  shapes.set(`x ${JSON.stringify(unit)} x?x`, (n) => `Xx ${fill(unit, n)}x?x`);
}
const MIXED = ['a', ' ', '-', "'", '.', '`', '<a>', '[', '\r', '\u0301'];
for (const a of MIXED) {
  for (const b of MIXED) {
    if (a === b) continue;
    shapes.set(`${JSON.stringify(a)} then ${JSON.stringify(b)}`, (n) => `a${fill(a, n / 2)}${fill(b, n / 2)}b`);
    if (a < b) shapes.set(`${JSON.stringify(a)} with ${JSON.stringify(b)}`, (n) => fill(a + b, n));
  }
}
shapes.set('marks that NFC must sort', (n) => `a${'\u0301'.repeat(n / 2)}${'\u0323'.repeat(n / 2)}`);
// The words of every rule list, read from the source, so that a new list is covered too.
const files = readdirSync(SRC).filter((f) => f.endsWith('.ts'));
for (const file of files) {
  const source = readFileSync(path.join(SRC, file), 'utf8').replace(/\/\*[^]*?\*\/|^\s*\/\/.*$/gm, '');
  const words = [...new Set([...source.matchAll(/'([^'\n\\]*\p{L}{2}[^'\n\\]*)'|`([^`\\$]+)`|\/([^/\n]*\p{L}{3}[^/\n]*)\//gu)]
    .flatMap((m) => (m[1] ?? m[2] ?? m[3]).match(/\p{L}[\p{L}'’ -]*\p{L}/gu) ?? []))];
  if (words.length < 5 || file === 'server.ts') continue;
  shapes.set(`word list of ${file}`, (n) => fill(`${words.join(' ')} `, n));
  shapes.set(`word list of ${file}, capitals`, (n) => fill(`${words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')} `, n));
}
if (process.argv[2] === 'words') { // by hand only: every word of every list on its own
  for (const file of files.filter((f) => /rules|wording|spelling|compounds|britt|voice|formal|closed|name|noun/.test(f))) {
    const source = readFileSync(path.join(SRC, file), 'utf8');
    for (const m of source.matchAll(/'([^'\n\\]*\p{L}{2}[^'\n\\]*)'/gu)) for (const w of m[1].split('|')) if (w.length < 40) shapes.set(`word ${JSON.stringify(w)}`, (n) => fill(`${w} `, n));
  }
}

const missing = files.filter((f) => !/^(?:server|cli)\.ts$/.test(f)).flatMap((file) => Object.entries(load(file))
  .filter(([name, value]) => typeof value === 'function' && !CALLS[file]?.[name] && !NOT_TIMED.has(name))
  .map(([name]) => `${file} ${name}`));
if (missing.length) console.log(JSON.stringify({ missing }));

/** An input that a function refuses (a glossary row, too many terms) is a fast answer too. */
const run = (c: Call, f: (...args: any[]) => unknown, text: string) => {
  try {
    c(f, text);
  } catch (e) {
    if (!(e instanceof InputError) && !(e instanceof GlossaryError)) throw e;
  }
};
// Load the lazy word tables outside the timing.
for (const [file, calls] of Object.entries(CALLS)) for (const [name, call] of Object.entries(calls)) for (const c of [call].flat()) run(c, load(file)[name], 'Een zin.');

const time = (c: Call, f: (...args: any[]) => unknown, text: string) => {
  if (c.lang) sentencesOf(text, c.lang);
  const start = performance.now();
  run(c, f, text);
  return performance.now() - start;
};
let timed = 0;
let slowest = 0;
let turn = 0;
for (const [shape, make] of shapes) {
  if (++turn % parts !== part) continue;
  const text = make(SIZE);
  for (const [file, calls] of Object.entries(CALLS)) {
    for (const [name, call] of Object.entries(calls)) {
      const f = load(file)[name];
      // shortcut: one variant (language, reading) per shape, in turn, to keep the suite fast; by hand all of them.
      const variants = [call].flat();
      for (const c of process.argv[2] === 'words' ? variants : [variants[Math.floor(turn / parts) % variants.length]]) {
        writeSync(2, `${file} ${name} on ${shape}\n`);
        timed++;
        let ms = time(c, f, text);
        slowest = Math.max(slowest, ms);
        let big = 0;
        if (ms >= SUSPECT_MS && ms < LIMIT_MS) {
          const longer = make(4 * SIZE);
          ms = Math.min(ms, time(c, f, text));
          big = time(c, f, longer);
          if (big > 9 * ms) big = Math.min(big, time(c, f, longer)); // once more: another process may have had the core
        }
        if (ms >= LIMIT_MS || (big > 9 * ms && big > 5 * SUSPECT_MS)) console.log(JSON.stringify({ slow: `${file} ${name}`, shape, ms: Math.round(ms), fourTimes: Math.round(big) }));
      }
    }
  }
}
console.log(JSON.stringify({ done: true, timed, shapes: shapes.size, slowestMs: Math.round(slowest) }));
