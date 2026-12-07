/** Pure formatting for get_finnish_word_details: label tables and the report text. */
import type { VoikkoAnalysis } from './voikko.js';

export const CLASS_LABELS: Record<string, string> = {
  nimisana: 'noun', laatusana: 'adjective', teonsana: 'verb', seikkasana: 'adverb', asemosana: 'pronoun',
  kieltosana: 'negative verb', lyhenne: 'abbreviation', paikannimi: 'place name', etunimi: 'first name',
  sukunimi: 'surname', nimi: 'name', lukusana: 'numeral', sidesana: 'conjunction', suhdesana: 'adposition',
  huudahdussana: 'interjection',
};
export const SIJAMUOTO_LABELS: Record<string, string> = {
  nimento: 'nominative', omanto: 'genitive', osanto: 'partitive', olento: 'essive', tulento: 'translative',
  sisaolento: 'inessive', sisaeronto: 'elative', sisatulento: 'illative', ulkoolento: 'adessive',
  ulkoeronto: 'ablative', ulkotulento: 'allative', vajanto: 'abessive', seuranto: 'comitative',
  keinonto: 'instructive', kerrontosti: 'adverbial (-sti)',
};
export const MOOD_LABELS: Record<string, string> = {
  indicative: 'indicative', conditional: 'conditional', imperative: 'imperative', potential: 'potential',
  'A-infinitive': 'A-infinitive', 'E-infinitive': 'E-infinitive', 'MA-infinitive': 'MA-infinitive', 'MINEN-infinitive': 'MINEN-infinitive',
};
export const TENSE_LABELS: Record<string, string> = { present_simple: 'present', past_imperfective: 'past' };
export const PARTICIPLE_LABELS: Record<string, string> = {
  past_passive: 'past passive participle', present_passive: 'present passive participle',
  past_active: 'past active participle', present_active: 'present active participle', agent: 'agent participle',
};
export const POSSESSIVE_LABELS: Record<string, string> = {
  '1s': 'my', '2s': 'your (sg.)', '1p': 'our', '2p': 'your (pl.)', '3': 'his/her/its/their',
};
export const PERSON_LABELS: Record<string, string> = { '1': '1st person', '2': '2nd person', '3': '3rd person', '4': 'passive' };

const label = (table: Record<string, string>, v: string): string => table[v] ?? v;

/** `+tarkast(tarkastaa)+us(+us)` -> `tarkast + us`; null when there is no usable split. */
export function compoundParts(wordbases: string | undefined): string | null {
  if (!wordbases) return null;
  const parts = [...wordbases.matchAll(/\+([^+(]+)\(/g)].map((m) => m[1]).filter(Boolean);
  return parts.length > 1 ? parts.join(' + ') : null;
}

/** One analysis as a line: base form, word class, then the features it has. */
export function formatAnalysis(a: VoikkoAnalysis): string {
  const bits: string[] = [a.BASEFORM ?? '?', a.CLASS ? label(CLASS_LABELS, a.CLASS) : 'unknown class'];
  if (a.SIJAMUOTO) bits.push(`case: ${label(SIJAMUOTO_LABELS, a.SIJAMUOTO)}`);
  if (a.NUMBER) bits.push(a.NUMBER);
  if (a.PERSON) bits.push(label(PERSON_LABELS, a.PERSON));
  if (a.MOOD) bits.push(label(MOOD_LABELS, a.MOOD));
  if (a.TENSE) bits.push(label(TENSE_LABELS, a.TENSE));
  if (a.PARTICIPLE) bits.push(label(PARTICIPLE_LABELS, a.PARTICIPLE));
  if (a.POSSESSIVE) bits.push(`possessive suffix: ${label(POSSESSIVE_LABELS, a.POSSESSIVE)}`);
  if (a.COMPARISON) bits.push(a.COMPARISON);
  if (a.NEGATIVE === 'true') bits.push('negative');
  const parts = compoundParts(a.WORDBASES);
  if (parts) bits.push(`compound: ${parts}`);
  return bits.join(', ');
}

export interface FinnishDetailsInput {
  word: string;
  version?: string;
  dictionary?: string;
  correct: boolean;
  suggestions: string[];
  analyses: VoikkoAnalysis[];
  hyphenation: string | null;
  zipfForm: number | null;
  zipfBase: number | null;
  baseForm: string | null;
}

export function formatFinnishWordDetails(d: FinnishDetailsInput): string {
  const lines = [`Finnish word details: "${d.word}" (Voikko ${d.version ?? 'unknown'}, dictionary ${d.dictionary ?? 'unknown'}, external process)`];
  if (!d.correct) {
    lines.push(`Spelling: unknown word. Suggestions: ${d.suggestions.length ? d.suggestions.join(', ') : '(none)'}`);
    return lines.join('\n');
  }
  lines.push('Spelling: known word.');
  if (d.hyphenation) lines.push(`Hyphenation: ${d.hyphenation}`);
  const unique = [...new Set(d.analyses.map(formatAnalysis))];
  lines.push(`Analyses (${unique.length}):`);
  unique.forEach((l, i) => lines.push(`${i + 1}. ${l}`));
  const z = (v: number | null) => (v === null ? 'not in the table' : v.toFixed(2));
  lines.push(`Word frequency (Zipf, OpenSubtitles2018 top 50k): form ${z(d.zipfForm)}, base form ${d.baseForm ? z(d.zipfBase) : 'not in the table'}`);
  return lines.join('\n');
}
