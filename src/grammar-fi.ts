/**
 * Finnish grammar lane backed by the externally installed Voikko grammar
 * checker (voikkogc, GPL; separate process only, see ADR 003). Only a measured
 * allowlist of error codes is reported; spelling stays with voikkospell.
 */
import { protectText, type DutchSpellingIssue } from './dutch-spelling.js';
import { voikkoGrammar, voikkoStatus } from './voikko.js';

export type FinnishGrammarIssue = Omit<DutchSpellingIssue, 'confidence'> & { confidence: 'high' | 'medium' | 'low' };

/**
 * The only voikkogc error codes we report: slug and confidence per code.
 * Measured on 6,608 paragraphs of edited Finnish: code 6 gave 925 hits, nearly
 * all proper names; code 17 gave 203 hits on titles and fragments. Codes 2, 5,
 * 6, 7, 9, 10, 12, and 17 are never reported.
 */
export const FINNISH_GRAMMAR_CODES: Record<number, { slug: string; confidence: FinnishGrammarIssue['confidence']; explanation: string }> = {
  1: { slug: 'autocorrect-pair', confidence: 'medium', explanation: 'Voikko knows this wording as a common mistake and proposes the standard form (for example alunperin -> alun perin).' },
  3: { slug: 'space-before-punctuation', confidence: 'medium', explanation: 'A space before a punctuation mark; Finnish text writes the mark directly after the word.' },
  4: { slug: 'extra-comma', confidence: 'low', explanation: 'A comma that Voikko considers superfluous here; check whether the clause boundary really needs it.' },
  8: { slug: 'duplicate-word', confidence: 'high', explanation: 'The same word appears twice in a row; remove one unless the repetition is intended.' },
  11: { slug: 'foreign-quotation-mark', confidence: 'medium', explanation: 'A quotation mark that is not the Finnish style (use the same mark on both sides, ” ”, or » »).' },
  13: { slug: 'negative-verb-mismatch', confidence: 'high', explanation: 'The negative verb and the main verb are in different persons (en olet); make them agree.' },
  14: { slug: 'wrong-infinitive', confidence: 'medium', explanation: 'The verb form after this word is probably not the infinitive that the construction needs.' },
  15: { slug: 'wrong-infinitive', confidence: 'medium', explanation: 'The verb form after this word is probably not the infinitive that the construction needs.' },
  16: { slug: 'sentence-ends-with-conjunction', confidence: 'low', explanation: 'The sentence ends with a conjunction; the text may be unfinished or a comma may be missing.' },
  18: { slug: 'extra-main-verb-or-missing-comma', confidence: 'low', explanation: 'Two main verbs without a connecting word; either a comma or a conjunction may be missing.' },
};

export async function findFinnishGrammarIssues(
  text: string,
  options: { protectedTerms?: string[] } = {},
): Promise<{ status: 'ok' | 'unavailable' | 'error'; version?: string; detail?: string; issues: FinnishGrammarIssue[] }> {
  const st = await voikkoStatus();
  if (!st.available) return { status: 'unavailable', detail: st.reason, issues: [] };
  try {
    const masked = protectText(text, options.protectedTerms ?? []);
    const lines: { start: number; text: string }[] = [];
    let pos = 0;
    for (const m of text.matchAll(/\r\n|\n|\r/g)) {
      lines.push({ start: pos, text: masked.slice(pos, m.index) });
      pos = (m.index ?? 0) + m[0].length;
    }
    lines.push({ start: pos, text: masked.slice(pos) });
    const found = await voikkoGrammar(lines.map((l) => l.text));
    const issues: FinnishGrammarIssue[] = [];
    found.forEach((errors, i) => {
      for (const e of errors ?? []) {
        const meta = FINNISH_GRAMMAR_CODES[e.code];
        const index = lines[i].start + e.start;
        const end = lines[i].start + e.end;
        if (!meta || end <= index || masked.slice(index, end).includes('\0')) continue;
        issues.push({
          ruleId: `fi-grammar-${meta.slug}`,
          matched: text.slice(index, end),
          suggestion: e.suggestions[0] ?? '(no suggestion)',
          index,
          end,
          explanation: meta.explanation,
          confidence: meta.confidence,
          source: { name: 'Voikko grammar checker (libvoikko)', url: 'https://voikko.puimula.org/', rule: `error code ${e.code}`, checked: '2026-12-07' },
        });
      }
    });
    issues.sort((a, b) => a.index - b.index);
    return { status: 'ok', ...(st.version ? { version: st.version } : {}), issues };
  } catch (e) {
    return { status: 'error', detail: e instanceof Error ? e.message : String(e), issues: [] };
  }
}
