import { BOUND, GEO, MATERIALS, NOUN_PAIRS, NUMBER_TAILS, materialAndGeoForms, nounPairs } from './dutch-compounds.js';
import { scanTerms } from './terms.js';
import { EMAIL_RE, maskDomains } from './tokenize.js';

/** Selected spelling rules, not a grammar checker or an automatic rewrite. */
export interface DutchSpellingIssue {
  ruleId: string;
  matched: string;
  suggestion: string;
  index: number;
  end: number;
  explanation: string;
  confidence: 'high' | 'medium';
  source: {
    name: string;
    url: string;
    rule: string;
    checked: string;
  };
}

export interface DutchSpellingOptions {
  /** Case-sensitive names or titles; horizontal whitespace may vary. */
  protectedTerms?: string[];
}

type Rule = Pick<DutchSpellingIssue, 'ruleId' | 'explanation' | 'confidence' | 'source'>;
const BASE = 'https://www.vlaanderen.be/team-taaladvies/spellingregels/';

function rule(ruleId: string, page: string, section: string, explanation: string, confidence: Rule['confidence'] = 'high', checked = '2026-10-06'): Rule {
  return {
    ruleId, explanation, confidence,
    source: { name: 'Team Taaladvies', url: page.startsWith('https:') ? page : BASE + page, rule: section, checked },
  };
}

// The rules of the closed lists in src/dutch-compounds.ts: review hints, so medium.
const listed = (base: Rule, explanation = base.explanation, section = base.source.rule, page = base.source.url): Rule =>
  rule(base.ruleId, page, section, explanation, 'medium', '2026-12-31');

const COMPOUND = rule(
  'nl-compound-spacing',
  'aaneenschrijven/aaneenschrijven-01-hoofdregels-los-of-aaneen-koppelteken-of-trema',
  'Rule 2',
  'Write this selected Dutch compound as one word. An optional clarity hyphen is also allowed.',
);
const VOWEL = rule(
  'nl-vowel-collision-hyphen',
  'aaneenschrijven/aaneenschrijven-02-klinkerbotsing-koppelteken-of-trema',
  'Rule 1',
  'Join the parts of this compound with a hyphen to prevent a vowel collision.',
);
const INITIALISM = rule(
  'nl-initialism-hyphen',
  'aaneenschrijven/aaneenschrijven-09-combinaties-met-initiaalwoorden-letterwoorden-en-verkortingen',
  'Rule 1',
  'Use a hyphen to join this initialism, pronounced letter by letter, to the other part of the compound.',
);
const NUMERAL = rule(
  'nl-number-letter-hyphen',
  'aaneenschrijven/aaneenschrijven-08-combinaties-met-cijfers-letters-en-symbolen',
  'Rule 1',
  'Use a hyphen in this selected compound with a combination of digits and letters.',
);
const CALENDAR = rule(
  'nl-calendar-lowercase',
  'hoofdletters/hoofdletters-09-namen-van-dagen-feestdagen-periodes-en-historische-gebeurtenissen',
  'Rule 1',
  'Weekdays and months are lowercase in ordinary Dutch prose. This calendar context suggests a time reference; preserve a proper name or title.',
  'medium',
);

// Deliberately closed pairs: dictionary membership alone does not distinguish
// a compound from an accepted word group. Exclude ambiguous verb forms
// ("offerte aanvraag", "menu uitdraai") and double objects ("klanten service").
// Plurals without an article can be a place or tool plus an object ("in de
// keuken tafels neerzetten", "met de auto ongelukken veroorzaken", "bij het
// eerste contact gegevens opvragen"), so those pairs are left out.
const PAIRS: Array<[string, string, Rule]> = [
  ['keuken tafel', 'keukentafel', COMPOUND],
  ['contact formulier', 'contactformulier', COMPOUND],
  ['contact formulieren', 'contactformulieren', COMPOUND],
  ['privacy beleid', 'privacybeleid', COMPOUND],
  ['auto ongeluk', 'auto-ongeluk', VOWEL],
  ['ski instructeur', 'ski-instructeur', VOWEL],
  ['btw nummer', 'btw-nummer', INITIALISM],
  ['btw nummers', 'btw-nummers', INITIALISM],
  ['pc netwerk', 'pc-netwerk', INITIALISM],
  ['tv programma', 'tv-programma', INITIALISM],
  ['AI tool', 'AI-tool', INITIALISM],
  ['AI tools', 'AI-tools', INITIALISM],
  ['IT afdeling', 'IT-afdeling', INITIALISM],
  ['kmo bedrijf', 'kmo-bedrijf', INITIALISM],
  ['3D printer', '3D-printer', NUMERAL],
  ['3D printers', '3D-printers', NUMERAL],
  ['A4 formaat', 'A4-formaat', NUMERAL],
  ['mp3 speler', 'mp3-speler', NUMERAL],
  ['4G abonnement', '4G-abonnement', NUMERAL],
];

const NOUN_COMPOUND = listed(COMPOUND);
const NOUN_VOWEL = listed(VOWEL);
const ENGLISH = listed(COMPOUND, 'Dutch writes a compound with an English word as one word too.', 'Rule 1',
  'engelse-woorden-aaneenschrijven/engelse-woorden-aaneenschrijven-1-hoofdregels-voor-samenstellingen');
const ANTI = listed(COMPOUND, 'The prefix anti is not a separate word: join it to the word that follows.', 'Anti and a hyphen',
  'https://www.vlaanderen.be/team-taaladvies/taaladviezen/anti-koppelteken');
const OTHER_SOURCE: Record<string, Rule> = {
  'cookie banner': ENGLISH, 'privacy statement': ENGLISH, 'safari lodge': ENGLISH, 'anti slip': ANTI, 'anti doorval': ANTI,
};
const MATERIAL_HINT = ' A material and a roof word usually form one compound; reading the material as a separate adjective is sometimes defensible.';
const MATERIAL_JOINED = listed(COMPOUND, 'Write this as one word.' + MATERIAL_HINT);
const MATERIAL_INITIALISM = listed(INITIALISM, 'Join this initialism to the roof word with a hyphen.' + MATERIAL_HINT);
const MATERIAL_ACRONYM = listed(INITIALISM, 'Join this capitalized abbreviation to the roof word with a hyphen.' + MATERIAL_HINT, 'Rule 3.2');
const GEO_RULE = listed(
  rule('nl-geo-hyphen', 'aaneenschrijven/aaneenschrijven-05-combinaties-met-eigennamen', 'Rule 6', ''),
  'A compound geographical name with a region or direction takes a hyphen. Keep an official name that is written without one in protected_terms.',
);
const NUMBER_DERIVED = listed(NUMERAL, 'Join a number in digits to this word with a hyphen.', 'Rule 2');
const NUMBER_WORDS: Record<string, string> = {
  2: 'twee', 3: 'drie', 4: 'vier', 5: 'vijf', 6: 'zes', 7: 'zeven', 8: 'acht', 9: 'negen', 10: 'tien', 11: 'elf', 12: 'twaalf', 20: 'twintig',
};

// Unicode-aware boundaries also exclude fragments of identifiers and compounds.
export const WORD_EDGE = "[\\p{L}\\p{N}\\p{M}_'’\\-]";
export const SPACE = '[ \\t\\u00a0]+';
const WEEKDAYS = 'maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag';
const MONTHS = 'januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december';

export function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function bounded(pattern: string, flags = 'gu'): RegExp {
  return new RegExp(`(?<!${WORD_EDGE})(?:${pattern})(?!${WORD_EDGE})`, flags);
}

// NULs, not spaces: a rule must not join words across hidden code or markup.
// Replacing UTF-16 code units (without /u) preserves the offsets used by JS.
function mask(text: string): string {
  return text.replace(/[^\r\n]/g, '\0');
}

/** The place of the first match at or after `from` (as [start, end]), for a `from` that only grows: every part is read once. */
function nextMatch(t: string, pattern: RegExp): (from: number) => [number, number] {
  let found: [number, number] = [-1, -1];
  return (from) => {
    if (found[0] >= from) return found;
    pattern.lastIndex = from;
    const m = pattern.exec(t);
    return (found = m ? [m.index, pattern.lastIndex] : [Infinity, Infinity]);
  };
}
/** The line break before an empty line. */
const EMPTY_LINE = '(?:\\r\\n|\\n|\\r(?!\\n))(?=[ \\t]*[\\r\\n])';

/**
 * Mask <tag>...</tag> for the listed tags up to the nearest closing tag, in linear time.
 * Code can hold empty lines; the other tags sit inside one paragraph, so without a closing
 * tag before the next empty line they hide nothing.
 */
export function maskPairedTags(t: string, mask: (m: string) => string): string {
  // Only the tag name: the end of the opening tag is found with indexOf, so an
  // opening tag without ">" does not rescan the rest of the text.
  const open = /<(h[1-6]|pre|code|script|style|title|cite|q|em|i)\b/gi;
  const closing = new Map<string, (from: number) => [number, number]>();
  const nextEnd = nextMatch(t, />/g);
  const nextEmpty = nextMatch(t, new RegExp(EMPTY_LINE, 'g'));
  let out = '';
  let last = 0;
  for (let m = open.exec(t); m; m = open.exec(t)) {
    const [gt] = nextEnd(open.lastIndex);
    if (gt === Infinity) break; // no later opening tag can be complete either
    const name = m[1].toLowerCase();
    if (!closing.has(name)) closing.set(name, nextMatch(t, new RegExp(`<\\/${name}\\s*>`, 'gi')));
    const [close, end] = closing.get(name)!(gt + 1);
    const limit = nextEmpty(m.index)[0];
    if (close === Infinity || gt > limit || (close > limit && !/^(?:pre|code|script|style)$/.test(name))) {
      // Go on one character further: a tag can sit inside an attribute of an unclosed one (<i title="<em>">...</em>).
      open.lastIndex = m.index + 1;
      continue;
    }
    out += t.slice(last, m.index) + mask(t.slice(m.index, end));
    last = end;
    open.lastIndex = end;
  }
  return out + t.slice(last);
}

// An opening tag without ">" ends at an empty line.
const TAG_RE = new RegExp(`<[A-Za-z!/?][^<>\\r\\n]*(?:(?!${EMPTY_LINE})(?:\\r\\n?|\\n)[^<>\\r\\n]*)*>`, 'g');

/** Mask <!-- ... -->. A comment without an end stops at the next empty line, or it would hide all that follows. */
function maskComments(t: string): string {
  const nextClose = nextMatch(t, /-->/g);
  const nextEmpty = nextMatch(t, new RegExp(`${EMPTY_LINE}|$`, 'g'));
  let out = '';
  let last = 0;
  for (let i = t.indexOf('<!--'); i >= 0; i = t.indexOf('<!--', last)) {
    const closed = nextClose(i + 4)[1];
    const end = closed === Infinity ? nextEmpty(i)[0] : closed;
    out += t.slice(last, i) + mask(t.slice(i, end));
    last = end;
  }
  return out + t.slice(last);
}

/** The last text, per value of maskQuotes: the layers of one check all ask for the same text. */
const lastMasked = new Map<boolean, { text: string; masked: string }>();

/**
 * Mask code, markup, links, headings, quotations, and protected terms with
 * NULs (length-preserving). Shared with src/french-spelling.ts; that layer
 * passes maskQuotes=false only for its guillemet-spacing rule.
 */
export function protectText(text: string, terms: string[], maskQuotes = true): string {
  let hit = lastMasked.get(maskQuotes);
  if (hit?.text !== text) lastMasked.set(maskQuotes, hit = { text, masked: maskMarkup(text, maskQuotes) });
  return maskTerms(hit.masked, terms);
}

function maskMarkup(text: string, maskQuotes: boolean): string {
  // Process fences line by line, including unclosed fences, before inline code.
  let fence: { char: string; length: number } | undefined;
  let t = text.replace(/[^\r\n]*(?:\r\n?|\n|$)/g, (line) => {
    const marker = line.match(/^[ \t]*(?:>[ \t]?)*(`{3,}(?=[^`]*$)|~{3,})/);
    if (fence) {
      const closing = new RegExp(`^[ \\t]*(?:>[ \\t]?)*${fence.char}{${fence.length},}[ \\t\\r\\n]*$`);
      if (closing.test(line)) fence = undefined;
      return mask(line);
    }
    if (marker) {
      fence = { char: marker[1][0], length: marker[1].length };
      return mask(line);
    }
    return line;
  });
  t = t.replace(/(`{1,64})[^`\r\n]*?\1/g, mask);
  t = maskComments(t);
  t = maskPairedTags(t, mask);
  t = t.replace(TAG_RE, mask);
  t = t.replace(/^ {0,3}#{1,6}(?:[ \t]+|$)[^\r\n]*/gm, mask);
  t = t.replace(/(?<![^\r\n])[^\r\n]+(?:\r\n?|\n) {0,3}(?:=+|-+)[ \t]*$/gm, mask);
  t = t.replace(/\b(?:https?:\/\/|www\.)\S+/gi, mask);
  t = t.replace(new RegExp(EMAIL_RE.source, 'g'), mask);
  t = maskDomains(t, mask);
  // Preserve link labels as prose, but never check destinations or titles.
  // shortcut: spans are capped (2000/1000 chars) so unclosed openers cannot scan
  // quadratically; longer link targets or emphasis lines stay unprotected.
  t = t.replace(/\]\([^\r\n)]{0,2000}\)/g, mask);
  t = t.replace(/^ {0,3}\[[^\]\n\r\u2028\u2029]+\]:[^\r\n]*/gm, mask);
  // Marked titles and quotations are conservatively excluded, not rewritten.
  // A body never contains its own opening mark: an unclosed opener then fails
  // at the next opener instead of scanning the rest of the line each time.
  if (maskQuotes) {
    t = t.replace(/"[^"\r\n]*"|“[^“”\r\n]*”|„[^„”“\r\n]*[”“]|”[^”\r\n]*”|«[^«»\r\n]*»|‹[^‹›\r\n]*›/g, mask);
    t = t.replace(/(?<![\p{L}\p{N}])[‘‚](?![stn][ \t\u00a0])[^’‘‚\r\n]*’(?![\p{L}\p{N}])/gu, mask);
    t = t.replace(/(?<![\p{L}\p{N}])'(?![stn][ \t\u00a0])[^'\r\n]+'(?![\p{L}\p{N}])/gu, mask);
  }
  t = t.replace(/(?<![\p{L}\p{N}_*])(\*{1,2}|_{1,2})(?=\S)[^\r\n]{0,1000}?\S\1(?![\p{L}\p{N}_*])/gu, mask);
  return t;
}

const WORD_START = new RegExp(`(?<!${WORD_EDGE})`, 'uy');
const WORD_END = new RegExp(`(?!${WORD_EDGE})`, 'uy');
const at = (re: RegExp, t: string, index: number) => {
  re.lastIndex = index;
  return re.test(t);
};

/**
 * Mask the terms at word boundaries, one after another in the caller's order: an
 * earlier term hides its text from a later one, and its edge is a word boundary.
 */
function maskTerms(t: string, terms: string[]): string {
  const hits: Array<Array<[number, number]>> = terms.map(() => []);
  // Strictly inside a word no order of the terms can make a boundary.
  const inWord = (i: number) => !at(WORD_START, t, i) && !at(WORD_END, t, i);
  scanTerms(t, terms, ' \t\u00a0', (id, start, end) => {
    if (!inWord(end)) hits[id].push([start, end]);
  }, (start) => !inWord(start));
  const hidden = new Uint8Array(t.length);
  const spans: Array<[number, number]> = [];
  for (const list of hits) {
    let last = 0;
    const found = list.filter(([start, end]) => {
      if (start < last || hidden.subarray(start, end).includes(1)
        || !(hidden[start - 1] || at(WORD_START, t, start)) || !(hidden[end] || at(WORD_END, t, end))) return false;
      last = end;
      return true;
    });
    for (const span of found) {
      hidden.fill(1, ...span);
      spans.push(span);
    }
  }
  let out = '';
  let last = 0;
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
    out += t.slice(last, start) + mask(t.slice(start, end));
    last = end;
  }
  return out + t.slice(last);
}

const NOUNS = new Map(nounPairs().map(([first, second, correct]) => {
  const wrong = `${first} ${second}`;
  return [wrong, { first, correct, definition: OTHER_SOURCE[wrong] ?? (correct.includes('-') ? NOUN_VOWEL : NOUN_COMPOUND) }];
}));

const alternatives = (list: string) => list.split(' ').filter(Boolean).map(escapeRe).join('|');
const NOUN_RE = bounded(Object.entries(NOUN_PAIRS)
  .map(([first, list]) => `${escapeRe(first)}${SPACE}(?:${alternatives(list.replace(/(^| )-/g, '$1'))})`).join('|'), 'giu');
const MATERIAL_RES = MATERIALS.map((m) => ({
  ...m, re: bounded(`(?:${alternatives(m.first)})${SPACE}(?:${alternatives(`${m.second} ${m.guarded}`)})`, 'giu'),
}));
const GEO_RES = Object.entries(GEO).map(([first, list]) => bounded(`${first}${SPACE}(?:${alternatives(list)})`));
const TAILS = alternatives(NUMBER_TAILS);
// No match after a decimal point, a comma, or another character that ties the number to what stands before it.
const NUMBER_RE = new RegExp(`(?<!${WORD_EDGE}|[.,/:])(\\d{1,4})${SPACE}(${TAILS})(?!${WORD_EDGE})`, 'gu');

const SUGGESTED = new Set([...PAIRS.map((p) => p[1]), ...[...NOUNS.values()].map((n) => n.correct), ...materialAndGeoForms()]);
const SUGGESTED_NUMBER_RE = new RegExp(`^\\d{1,4}-(?:${TAILS})$`, 'u');
/** A form that a rule suggests: the word check must accept it (src/dutch-accept.ts). */
export function isSuggestedForm(word: string): boolean {
  return SUGGESTED.has(word) || SUGGESTED.has(word.charAt(0).toLowerCase() + word.slice(1)) || SUGGESTED_NUMBER_RE.test(word);
}

// The words around a match, on the same line. Windows keep every guard linear.
const wordBefore = (t: string, index: number) =>
  /(?<![\p{L}\p{M}\p{N}-])([\p{L}\p{M}\p{N}'’-]+)[ \t\u00a0]+$/u.exec(t.slice(Math.max(0, index - 60), index))?.[1] ?? '';
const wordAfter = (t: string, end: number) =>
  /^[ \t\u00a0]+([\p{L}\p{M}\p{N}'’-]+)/u.exec(t.slice(end, end + 60))?.[1] ?? '';

/** Enumeration or repetition: "op de factuur datum en nummer", "het hotel kamer per kamer". */
function standsAlone(t: string, end: number, second: string): boolean {
  const after = t.slice(end, end + 60);
  if (/^(?:,|[ \t\u00a0]+(?:en|of|noch)(?![\p{L}\p{N}-]))/u.test(after)) return true;
  const repeated = /^[ \t\u00a0]+(?:per|na|voor|aan)[ \t\u00a0]+([\p{L}\p{M}]+)/u.exec(after);
  return repeated?.[1].toLowerCase() === second.toLowerCase();
}

/** A match that fills a table cell, line, or list item is a search term, not prose. */
function fillsCell(text: string, index: number, end: number): boolean {
  const from = Math.max(0, index - 200);
  const before = (from ? 'x' : '') + text.slice(from, index);
  const after = /[ \t\u00a0]*(?:$|[\r\n|]|<\/(?:li|td|th)>)/y;
  after.lastIndex = end;
  return after.test(text)
    && /(?:^|[\n|]|<(?:li|td|th)\b[^<>]*>)[ \t\u00a0]*(?:(?:[-*+>]|\d{1,3}[.)])[ \t]+)*(?:\[[ xX]\][ \t]+)?$/.test(before);
}

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The closed lists of src/dutch-compounds.ts, each with its guards. */
function compoundIssues(text: string, t: string): DutchSpellingIssue[] {
  const hits: DutchSpellingIssue[] = [];
  const add = (definition: Rule, index: number, end: number, suggestion: string, explanation = definition.explanation) =>
    hits.push({ ...definition, explanation, matched: text.slice(index, end), suggestion, index, end });

  for (const m of t.matchAll(NOUN_RE)) {
    const end = m.index + m[0].length;
    const parts = m[0].split(/[ \t\u00a0]+/);
    const pair = NOUNS.get(parts.join(' ').toLowerCase());
    // A capital in the second part may be a name; other capitals are typography.
    if (!pair || /\p{Lu}/u.test(parts[1]) || (parts[0] !== pair.first && parts[0] !== capitalize(pair.first))) continue;
    // Two real words can stand next to each other in a correct sentence.
    if (!BOUND.has(pair.first) && (standsAlone(t, end, parts[1])
      // A number or a name after the pair, or a subject that makes the second word a verb.
      || /^[ \t\u00a0]+(?:[\p{N}\p{Lu}]|(?:je|jij|ik|we|wij|het|er|hij|ze|zij|u)(?![\p{L}\p{N}-]))/u.test(t.slice(end, end + 12))
      || /^(?:per|elke?|iedere?|geen|als|zo'n)$/i.test(wordBefore(t, m.index))
      // "het risico": risico stands alone, because analyse takes "de".
      || (pair.first === 'risico' && /^(?:het|dit|dat|ons|welk|ieder|groot)$/i.test(wordBefore(t, m.index))))) continue;
    const own = parts.map((p) => p.toLowerCase());
    if ([wordBefore(t, m.index), wordAfter(t, end)].some((w) => w.includes('-') && w.toLowerCase().split('-').some((p) => own.includes(p)))) continue;
    if (fillsCell(text, m.index, end)) continue;
    add(pair.definition, m.index, end, parts[0] === pair.first ? pair.correct : capitalize(pair.correct));
  }

  for (const material of MATERIAL_RES) {
    const firsts = material.first.split(' ');
    const guarded = material.guarded.split(' ');
    for (const m of t.matchAll(material.re)) {
      const end = m.index + m[0].length;
      const [first, second] = m[0].split(/[ \t\u00a0]+/);
      // Listed casing, or a capital at the start of a sentence (Asbest, Pvc).
      if (second !== second.toLowerCase() || !firsts.some((f) => first === f || (first !== 'Pir' && first !== 'Pur' && first === capitalize(f.toLowerCase())))) continue;
      // A plural or mass noun can be the object of the material: "waarom EPDM daken beschermt", "Maakt EPDM daken waterdicht?".
      if (guarded.includes(second)) {
        const previous = wordBefore(t, m.index);
        if (/^(?:met|van|uit|in|op|door|voor|onder|over|tussen|tegen|naast|zonder|is|zijn|wordt|worden|blijft|(?:om|op|door|na|voor|zo)?dat|als|of|waarom|hoe|wanneer|terwijl|hoewel|zodra|zolang)$/i.test(previous)) continue;
        if (/^\p{L}+t$/u.test(previous) && !/^(?:het|dit|niet|met|bent|wit)$/i.test(previous)) continue;
      }
      if (standsAlone(t, end, second)) continue;
      if (fillsCell(text, m.index, end)) continue;
      const definition = !material.join ? MATERIAL_JOINED : /^P(?:IR|UR)$/.test(first) ? MATERIAL_ACRONYM : MATERIAL_INITIALISM;
      add(definition, m.index, end, first + material.join + second);
    }
  }

  for (const re of GEO_RES) {
    for (const m of t.matchAll(re)) {
      const end = m.index + m[0].length;
      // Another capitalized word next to the name suggests a company or an English name.
      if (/^\p{Lu}/u.test(wordAfter(t, end))) continue;
      const before = wordBefore(t, m.index);
      if (/^(?:nv|bv|bvba|vzw|vof|cv)$/i.test(wordAfter(t, end)) || before === 'Papoea') continue;
      // Also a first name or surname: "Vorig jaar bezocht Frans Polynesië."
      if (/^(?:Frans|Wit|Klein)/.test(m[0]) && !/^(?:in|naar|op|uit|van|voor|door|over|en|of|tot|rond|bij)$/i.test(before)
        && !/,[ \t\u00a0]*$/.test(t.slice(Math.max(0, m.index - 5), m.index))) continue;
      if (/^\p{Lu}/u.test(before) && before !== 'Republiek') {
        // Unless that capital only starts the sentence ("Naar Zuid Afrika").
        const from = Math.max(0, m.index - 100);
        const prefix = (from ? 'x' : '') + t.slice(from, m.index).replace(/[ \t\u00a0]+$/, '').slice(0, -before.length);
        if (!/(?:^|[.!?:\n|>\0])[ \t\u00a0"'“‘„([*_#•+-]*(?:\d{1,3}[.)][ \t]*)?$/u.test(prefix)) continue;
      }
      add(GEO_RULE, m.index, end, m[0].replace(/[ \t\u00a0]+/, '-'));
    }
  }

  for (const m of t.matchAll(NUMBER_RE)) {
    const end = m.index + m[0].length;
    const [, number, tail] = m;
    if (number.length === 4 && +number >= 1900 && +number <= 2100) continue; // a year
    const next = wordAfter(t, end);
    if (tail === 'tal' && /^van$/i.test(next)) continue;
    // "3 daags na de ingreep", "Neem 3 daags een tablet": only "een 3 daags programma" is an adjective.
    if (tail === 'daags' && !/^een$/i.test(wordBefore(t, m.index))) continue;
    if (tail === 'jarig' && /^de$/i.test(wordBefore(t, m.index))) continue; // "op de 14 jarig"
    // "de 3 jarige collega's" can mean the three who have their birthday.
    if (tail === 'jarige' && !/^een$/i.test(wordBefore(t, m.index))
      && !/^(?:bestaan|jubileum|ervaring|garantie|overeenkomst|contract|looptijd|verjaardag)$/.test(next)) continue;
    let explanation = NUMBER_DERIVED.explanation;
    const word = NUMBER_WORDS[number];
    if (word) {
      const written = tail === 'tal' && number === '10' ? 'tiental'
        : word + (tail === 'uurs' && word.endsWith('e') ? '-' : '') + tail;
      explanation += ` In letters it is one word: ${written}.`;
    }
    add(NUMBER_DERIVED, m.index, end, `${number}-${tail}`, explanation);
  }
  return hits;
}

/** Return review findings without modifying the caller's source text. */
export function findDutchSpellingIssues(text: string, options: DutchSpellingOptions = {}): DutchSpellingIssue[] {
  const t = protectText(text, options.protectedTerms ?? []);
  const hits = compoundIssues(text, t);
  for (const [wrong, correct, definition] of PAIRS) {
    const re = bounded(wrong.split(' ').map(escapeRe).join(SPACE), 'giu');
    for (const m of t.matchAll(re)) {
      const parts = m[0].split(/[ \t\u00a0]+/);
      // Internal capitals may identify a business or title ("Keuken Tafel").
      if (parts.slice(1).some((part) => /\p{Lu}/u.test(part))) continue;
      // An inverted finite verb, not a compound: "nummer je", "tafel je".
      if (/^[ \t\u00a0]+(?:je|jij|ik|we|wij)(?![\p{L}\p{N}])/u.test(t.slice(m.index + m[0].length, m.index + m[0].length + 8))) continue;
      const first = wrong.split(' ')[0];
      let suggestion: string;
      if (parts[0] === first || /[\p{Lu}\p{N}]/u.test(first)) {
        suggestion = correct; // listed spelling, also for "ai tool" and "3d printer"
      } else if (parts[0] === first[0].toUpperCase() + first.slice(1)) {
        suggestion = correct[0].toUpperCase() + correct.slice(1); // sentence start
      } else if (definition === INITIALISM) {
        suggestion = parts[0] + correct.slice(parts[0].length); // "BTW nummer"
      } else {
        continue; // other capitals are typography ("KEUKEN tafel")
      }
      hits.push({ ...definition, matched: text.slice(m.index, m.index + m[0].length),
        suggestion, index: m.index, end: m.index + m[0].length });
    }
  }

  const calendarRe = bounded(`${WEEKDAYS}|${MONTHS}`, 'giu');
  const weekdayRe = new RegExp(`^(?:${WEEKDAYS})$`, 'i');
  for (const m of t.matchAll(calendarRe)) {
    if (!/^\p{Lu}\p{Ll}+$/u.test(m[0])) continue;
    const before = t.slice(Math.max(0, m.index - 60), m.index);
    // No broad proper-name recognition: only explicit date/time cues qualify.
    // Thus "Mei belt" and "werken bij Maandag" are left alone by default.
    const cue = weekdayRe.test(m[0])
      ? '(?:op|vanaf|tot|sinds|elke|iedere|volgende|vorige|komende|aanstaande|afgelopen|deze)'
      : '(?:in|vanaf|tot|sinds|volgende|vorige|komende|aanstaande|afgelopen|deze|(?<![.,])(?:0?[1-9]|[12][0-9]|3[01]))';
    const cueMatch = new RegExp(`(?<!${WORD_EDGE})(${cue})${SPACE}$`, 'iu').exec(before);
    if (!cueMatch) continue;
    // A cue at the very start of the look-back window may be the tail of a longer word.
    if (cueMatch.index === 0 && m.index > before.length) continue;
    if (/\p{Lu}/u.test(cueMatch[1])) {
      const cueAt = m.index - before.length + cueMatch.index;
      const from = Math.max(0, cueAt - 100);
      const prefix = (from ? 'x' : '') + t.slice(from, cueAt);
      // An internal capital may belong to a name ("Elke Maandag") or title.
      // The dot of a title abbreviation ("dr. Elke Maandag") is no sentence end.
      if (!/(?:^|(?<!(?:^|[^\p{L}])(?:dr|drs|mr|mw|mevr|dhr|prof|ir|ing))\.|[!?\n])[ \t\u00a0]*(?:[-*+>|][ \t]*|\d+[.)][ \t]*)?$/u.test(prefix)) continue;
    }
    hits.push({ ...CALENDAR, matched: m[0], suggestion: m[0].toLowerCase(),
      index: m.index, end: m.index + m[0].length });
  }
  return hits.sort((a, b) => a.index - b.index || a.ruleId.localeCompare(b.ruleId));
}
