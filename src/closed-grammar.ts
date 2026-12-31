/**
 * A few closed grammar patterns that a reader notices at once: "hij word",
 * "wat gebeurd er", "ik wordt", "more then ten", "plug ins", "the the".
 * Regex plus guards, no parsing. Agents paste the suggestion, so a pattern that
 * fires on an ordinary correct sentence does not belong here. Left out for that
 * reason: a doubled word in general and "uit de deze" (docs/dutch-spelling.md).
 */
import { protectText, SPACE, WORD_EDGE, type DutchSpellingIssue } from './dutch-spelling.js';

type Rule = Pick<DutchSpellingIssue, 'ruleId' | 'explanation' | 'confidence' | 'source'>;
const rule = (ruleId: string, name: string, url: string, section: string, explanation: string): Rule =>
  ({ ruleId, explanation, confidence: 'medium', source: { name, url, rule: section, checked: '2026-12-31' } });

const TT = 'https://www.vlaanderen.be/team-taaladvies/spellingregels/werkwoorden-vervoegen/werkwoorden-vervoegen-1-spelling-van-de-stam-en-de-tegenwoordige-tijd-ott';
const HIJ = rule('nl-verb-hij-stem', 'Team Taaladvies', TT, 'Rule 2', 'After hij, zij, or ze as the subject, the present tense takes the stem plus t: wordt, vindt.');
const GEBEURD = rule('nl-verb-gebeurd-er', 'Team Taaladvies', TT, 'Rule 2', 'This is the present tense of gebeuren: gebeurt. Gebeurd is the past participle ("wat er gebeurd is").');
const IK = rule('nl-verb-ik-t', 'Team Taaladvies', TT, 'Rule 1', 'With ik as the subject, the present tense is the bare stem: ik word, ik vind.');
const THAN = rule('en-more-then-number', 'Merriam-Webster', 'https://www.merriam-webster.com/grammar/when-to-use-then-and-than', 'then and than', 'Use than for a comparison with a number. Then is about time.');
const PLUG_INS = rule('en-plug-ins', 'Merriam-Webster', 'https://www.merriam-webster.com/dictionary/plug-in', 'plug-in', 'The noun takes a hyphen: plug-ins. Two words is the verb ("plug in the cable").');
const THE_THE = rule('en-doubled-the', 'Purdue OWL', 'https://owl.purdue.edu/owl/general_writing/the_writing_process/proofreading/proofreading_for_errors.html', 'Left-out and doubled words', 'The word "the" stands twice in a row. Remove one.');

// Everything below looks at a window of the masked text on one line, so it stays linear.
const bounded = (pattern: string, flags = 'gu') => new RegExp(`(?<!${WORD_EDGE})(?:${pattern})(?!${WORD_EDGE})`, flags);
const WORD = "[\\p{L}\\p{M}\\p{N}'’-]+";
const BEFORE_RE = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}-])(${WORD})[ \\t\\u00a0]+$`, 'u');
const AFTER_RE = new RegExp(`^[ \\t\\u00a0]+(${WORD})`, 'u');
const wordBefore = (t: string, index: number) => BEFORE_RE.exec(t.slice(Math.max(0, index - 60), index))?.[1] ?? '';
const wordAfter = (t: string, end: number) => AFTER_RE.exec(t.slice(end, end + 60))?.[1] ?? '';
const sentenceBefore = (t: string, index: number) => t.slice(Math.max(0, index - 150), index).split(/[.!?;:\n]/).pop() ?? '';
const hasWord = (text: string, words: string) => new RegExp(`(?<![\\p{L}\\p{N}-])(?:${words})(?![\\p{L}\\p{N}-])`, 'iu').test(text);
function startsSentence(t: string, index: number): boolean {
  const from = Math.max(0, index - 100);
  return /(?:^|[.!?:;\n])[ \t\u00a0"'“‘„(\[*_>•+-]*(?:\d{1,3}[.)][ \t]*)?$/.test((from ? 'x' : '') + t.slice(from, index));
}

type Found = (definition: Rule, index: number, end: number, suggestion: string) => void;
function find(text: string, protectedTerms: string[], check: (t: string, found: Found) => void): DutchSpellingIssue[] {
  const hits: DutchSpellingIssue[] = [];
  check(protectText(text, protectedTerms), (definition, index, end, suggestion) =>
    hits.push({ ...definition, matched: text.slice(index, end), suggestion, index, end }));
  return hits.sort((a, b) => a.index - b.index);
}

const HIJ_RE = bounded(`([Hh]ij|[Zz]ij|[Zz]e)${SPACE}(word|vind)`);
const GEBEURD_RE = bounded(`(wat${SPACE}gebeur)(d)${SPACE}er`, 'giu');
const IK_RE = bounded(`([Ii]k)${SPACE}(?:wordt|vindt)`);
// After "als", "dan", "zoals", "of", and "en" the pronoun can end a comparison or a pair: "Net als ik vindt zij dat".
const CLAUSE_OPENERS = /^(?:dat|omdat|doordat|zodat|hoe|waarom|wanneer|terwijl|zodra|want|maar|dus|nu|sinds|hoewel|wat|die|waar|waardoor|voordat|nadat|totdat|zolang|tenzij|aangezien)$/i;

/**
 * The pronoun certainly starts a clause, so it is the subject of the verb after it:
 * capitalized at a sentence start, or after a clause opener or a comma.
 */
function opensClause(t: string, index: number, comma = true): boolean {
  if (/\p{Lu}/u.test(t[index])) return startsSentence(t, index);
  const previous = wordBefore(t, index);
  // "Als hij vind dat": only at the start of the sentence, not "net als hij".
  if (previous === 'Als') return startsSentence(t, t.lastIndexOf('Als', index));
  return CLAUSE_OPENERS.test(previous) || (comma && /,[ \t\u00a0]+$/.test(t.slice(Math.max(0, index - 4), index)));
}

export function findDutchGrammar(text: string, protectedTerms: string[] = []): DutchSpellingIssue[] {
  return find(text, protectedTerms, (t, found) => {
    for (const m of t.matchAll(HIJ_RE)) {
      const end = m.index + m[0].length;
      const pronoun = m[1].toLowerCase();
      // "Zij vind ik aardig", "Als hij vind ook ik": the verb belongs to a later pronoun. "word of mouth" is English.
      if (/^(?:\s+[\p{L}'’]+)?\s+(?:ik|ikzelf|ikke)(?![\p{L}\p{N}-])/u.test(t.slice(end, end + 40))) continue;
      const next = wordAfter(t, end).toLowerCase();
      if ((m[2] === 'word' && /^(?:of|clouds?)$/.test(next)) || (pronoun !== 'hij' && /^(?:je|jij)$/.test(next))) continue;
      // "ik zoek de fouten, ze vind ik": not after a comma for "ze vind"; "ik zoek ze en ze vind" not after "en".
      const object = pronoun === 'ze' && m[2] === 'vind';
      if (opensClause(t, m.index, !object) || (m[2] === 'word' && wordBefore(t, m.index) === 'en')) {
        found(HIJ, m.index, end, `${text.slice(m.index, end)}t`);
      }
    }
    for (const m of t.matchAll(GEBEURD_RE)) {
      const at = m.index + m[1].length;
      const end = m.index + m[0].length;
      found(GEBEURD, m.index, end, `${text.slice(m.index, at)}${m[2] === 'D' ? 'T' : 't'}${text.slice(at + 1, end)}`);
    }
    for (const m of t.matchAll(IK_RE)) {
      const end = m.index + m[0].length;
      const previous = wordBefore(t, m.index).toLowerCase();
      // The noun: "Dat ik wordt gevormd in de kindertijd", "Die ik wordt nooit genoemd". A slogan: "Ik wordt wij".
      if (previous === 'die' && /wordt$/.test(m[0])) continue;
      if (previous === 'dat' && /(?:^|[.!?:;\n])[^\p{L}]*dat\s+$/iu.test(t.slice(Math.max(0, m.index - 12), m.index))) continue;
      if (/^(?:wij|hij|zij)$/.test(wordAfter(t, end))) continue;
      if (opensClause(t, m.index)) found(IK, m.index, end, text.slice(m.index, end - 1));
    }
  });
}

const NUMBER_WORDS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|a[ \\t\\u00a0]+(?:hundred|thousand|million|billion|dozen)';
const THEN_RE = new RegExp(`(?<!${WORD_EDGE})([Mm]ore|[Ll]ess)${SPACE}then(?=${SPACE}(?:[$€£]?\\d|(?:${NUMBER_WORDS})(?![\\p{L}\\p{N}\\p{M}_'’])))`, 'gu');
const AMOUNT_OPENERS = /^(?:no|not|much|far|slightly|is|are|was|were|be|been|has|have|had|having|with|for|of|in|by|over|to|at|on|from|across|and|or|takes?|took|lasts?|costs|contains?|serves?|served|offers?|employs?|saves?|saved|weighs?)$/;
const PLUG_RE = bounded(`([Pp]lug)${SPACE}ins`);
const THE_RE = bounded(`([Tt]he)${SPACE}the`);

export function findEnglishGrammar(text: string, protectedTerms: string[] = []): DutchSpellingIssue[] {
  return find(text, protectedTerms, (t, found) => {
    for (const m of t.matchAll(THEN_RE)) {
      const end = m.index + m[0].length;
      if (/^[ML]/.test(m[1]) && !startsSentence(t, m.index)) continue; // a name: Thomas More
      // Only after a word that opens an amount: "do a few more then 10 slow ones" lacks a comma, not than.
      const previous = wordBefore(t, m.index).toLowerCase();
      if (!/^[ML]/.test(m[1]) && !AMOUNT_OPENERS.test(previous)) continue;
      // "If there is more then ten people can help", without its comma.
      if (previous !== 'no' && hasWord(sentenceBefore(t, m.index), 'if|when|whenever|unless|once|should|until|after|before|first')) continue;
      // "It was less then 10 years ago": then = at that time.
      const rest = t.slice(end, end + 60).split(/[.!?;:,\n]/)[0];
      if (hasWord(rest.split(/[ \t\u00a0]+/).slice(0, 6).join(' '), 'ago|back|later|earlier|afterwards?')) continue;
      if (/^[ \t\u00a0]+one[ \t\u00a0]+(?:day|night|morning|evening|afternoon|by)(?![\p{L}-])/iu.test(rest)) continue;
      found(THAN, m.index, end, `${m[1]} than`);
    }
    for (const m of t.matchAll(PLUG_RE)) {
      const end = m.index + m[0].length;
      if (/^[^.!?;:\n]{0,25}(?<!\p{L})outs(?![\p{L}-])/iu.test(t.slice(end, end + 32))) continue; // the plug ins and outs
      found(PLUG_INS, m.index, end, `${m[1]}-ins`);
    }
    for (const m of t.matchAll(THE_RE)) found(THE_THE, m.index, m.index + m[0].length, m[1]);
  });
}
