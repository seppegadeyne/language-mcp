import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { dictAvailable, hunspellCheck, hunspellWords, SUGGESTION_LIMIT, type HunspellResult } from './hunspell.js';
import { MolexClient } from './molex.js';
import { extractWords, scanWords, MAX_SPELL_WORDS, type Token } from './tokenize.js';
import { findBritticisms, isCentreInName } from './britticisms.js';
import { acceptedEnglish } from './english-words.js';
import { covers, protectedForms, type SpellLang } from './protected-forms.js';
import { findDutchSpellingIssues } from './dutch-spelling.js';
import { findDutchGrammar, findEnglishGrammar } from './closed-grammar.js';
import { reviewDutchWord, reviewDutchWords } from './dutch-accept.js';
import { lineStartWords, termWarning, triageDutch, triageLines } from './dutch-triage.js';
import { analyzeProse, wordTokens } from './prose.js';
import { bandTarget, computeReadability, fleschDoumaBand, fleschReadingEaseBand, wiioBand } from './readability.js';
import { findB1Hits, findNominalizations, analyzeVoice } from './b1rules.js';
import { getZipf, frequencyTableAvailable, stripFrenchElision, RARE_ZIPF_DEFAULT_FI, type FrequencyLang } from './frequency.js';
import { suggestSynonyms } from './synonyms.js';
import { findB1HitsEn, findNominalizationsEn, analyzeAddressEn } from './b1rules-en.js';
import { findB1HitsFr, findNominalizationsFr, findReaderRefsFr } from './b1rules-fr.js';
import { findFrenchSpellingIssues } from './french-spelling.js';
import { findFrenchGrammarIssues } from './grammar-fr.js';
import { findFinnishGrammarIssues } from './grammar-fi.js';
import { findFinnishSpellingIssues } from './finnish-spelling.js';
import { findNounStrings, genitiveCandidate, nounStringPairs, verifiedGenitive } from './noun-string-fi.js';
import { findNameCompounds, nameCandidates } from './name-compound-fi.js';
import { canSendToVoikko, voikkoHyphenate, voikkoStatus, voikkoWords, type VoikkoWord } from './voikko.js';
import { formatFinnishWordDetails } from './word-details-fi.js';
import { formatFrenchWordDetails, formatWiktionaryFr, frenchLexiconAvailable, frenchLexiconError, lookupFrenchWord, lookupWiktionaryFr } from './lexicon-fr.js';
import { detectPassives } from './passive.js';
import { detectPassivesEn } from './passive-en.js';
import { detectPassivesFr } from './passive-fr.js';
import { analyzeVoiceFr } from './voice-fr.js';
import { detectPassivesFi } from './passive-fi.js';
import { analyzeVoiceFi, type VoiceFi } from './voice-fi.js';
import { findPassiveTemporalFi, findPerFi, analyzePossessiveStackFi, POSSESSIVE_STACK_DEFAULT } from './b1wording-fi.js';
import { baseFormOf, baseFormsOf, writtenFormsWithoutAnalysis, findLongCompoundsFi, findNominalizationsFi } from './b1morph-fi.js';
import { findB1RuleHitsFi, type B1HitFi } from './b1rules-fi.js';
import { InputError, inputErrorResult, MAX_FILE_BYTES, resolveInput, sourceSchema, type ResolvedInput, type SourceArgs } from './source.js';
import { loadTerms, MAX_FILE_TERMS, MAX_TERM_LENGTH } from './terms.js';
import { checkTranslation, GlossaryError, parseGlossary, type GlossaryEntry } from './translation.js';

const molex = new MolexClient();

const server = new McpServer(
  { name: 'language-mcp', version: '0.22.1' },
  { capabilities: { tools: {} } }
);

// Agents rewrote correct words only because the dictionary lacks them, and quoted
// "0 rule findings" as proof of correct grammar: the reports say what they prove.
const UNKNOWN_WORDS_HEADING =
  'Unknown words (a typo, or a correct word the dictionary lacks; do not rewrite a correct word):';
const notInDictionary = (word: string, suggestions: string[]) =>
  `"${word}" is not in the dictionary. That is not proof of an error: names, compounds, and new words are often missing. Closest known words: ${suggestions.length ? suggestions.join(', ') : '(none)'}.`;

/** Shared by the four spelling tools: same contract in every language. */
const PROTECTED_TERMS_SCHEMA = z.array(z.string().min(1).max(MAX_TERM_LENGTH)).max(100).optional();
const TERMS_PATH_SCHEMA = z.string().min(1).optional().describe(
  `Absolute path of a reviewed UTF-8 word list for the project: one term per line, "#" starts a comment line, up to ${MAX_FILE_TERMS.toLocaleString('en-US')} terms. The terms add to protected_terms and work the same way. Only a person or a reviewed change adds a word; never add one to silence a report.`,
);

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;
/** The two word-detail tools that can call woordenlijst.org or fr.wiktionary.org. */
const READ_ONLY_NETWORK = { ...READ_ONLY, openWorldHint: true } as const;

const FILE_LIMIT = `${MAX_FILE_BYTES / 1024 / 1024} MiB per file. A normal page fits in one call.`;
/** Closes the description of every check tool; agents split texts when the limit is unknown. */
const FILE_LIMITS = ` Limit: ${FILE_LIMIT}`;
const SPELL_LIMITS = ` Limits: ${MAX_SPELL_WORDS.toLocaleString('en-US')} words per call, ${FILE_LIMIT}`;

/** The names come from the caller: no control or format characters, and a bound on length and count. */
function ignoredParametersLine(names: string[]): string {
  const shown = names.slice(0, 10).map((name) => {
    const clean = [...name.replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').trim()];
    return (clean.length > 40 ? `${clean.slice(0, 39).join('')}…` : clean.join('')) || '(unnamed)';
  });
  const more = names.length > 10 ? `, and ${names.length - 10} more` : '';
  return `Ignored parameters: ${shown.join(', ')}${more} (this tool does not have ${names.length === 1 ? 'it' : 'them'}).`;
}

/**
 * Register a tool that names the parameters it does not have. The SDK drops unknown
 * keys without a word; a loose object keeps them, so that the wrapper can list the
 * names and remove the values before the handler runs.
 */
function tool<S extends z.ZodRawShape>(
  name: string,
  description: string,
  shape: S,
  handler: (args: z.infer<z.ZodObject<S>>) => Promise<CheckResult>,
  annotations: typeof READ_ONLY | typeof READ_ONLY_NETWORK = READ_ONLY,
): void {
  // The meta entry keeps `additionalProperties: {}` out of the published schema: some clients reject it.
  const inputSchema: z.ZodType<Record<string, unknown>> = z.looseObject(shape).meta({ additionalProperties: undefined });
  server.registerTool(name, { description, inputSchema, annotations }, async (args) => {
    const ignored = Object.keys(args).filter((key) => !Object.hasOwn(shape, key));
    for (const key of ignored) delete args[key];
    const result = await handler(args as z.infer<z.ZodObject<S>>);
    if (ignored.length === 0) return result;
    const lines = result.content[0].text.split('\n');
    lines.splice(lines[1]?.startsWith('Input: ') ? 2 : lines.length, 0, ignoredParametersLine(ignored));
    // A new object: some handlers return a shared constant (EMPTY_WORD).
    return { ...result, content: [{ type: 'text' as const, text: lines.join('\n') }] };
  });
}

/**
 * check_us_english_text: spell-check + britticism scan for US English text.
 */
tool(
  'check_us_english_text',
  'Check English text for US English compliance: typos (hunspell en_US) + British spellings/vocabulary (colour, whilst, towards, bespoke, webshop, sole trader...) with US replacements. Also reports three grammar slips (more then ten, plug ins, the the). Mark brand or product names with protected_terms. Use for EN pages, blogs, US-facing copy.' + SPELL_LIMITS,
  {
    text: z.string().optional().describe('The English text to check (or pass path)'),
    ...sourceSchema,
    protected_terms: PROTECTED_TERMS_SCHEMA.describe('Case-sensitive names or titles (up to 100; horizontal whitespace may vary). Words and British forms inside an occurrence are not reported, also with \'s. In a hyphenated compound with a known word or code only British forms next to the name are.'),
    terms_path: TERMS_PATH_SCHEMA,
  },
  withInput(async ({ text, protected_terms }) => {
    const { tokens, truncatedAt, protectedSkipped, isName } = await spellTokens(text, protected_terms, 'en_US');
    const words = tokens.map((t) => t.clean);
    const { results, suggestionsOmitted } = await hunspellCheck(words, 'en_US');

    const accepted = await acceptedEnglish([...results.values()].filter((r) => !r.correct).map((r) => r.word));
    const flagged = unknownWords(
      tokens.filter((t) => !accepted.has(t.clean) && !isCentreInName(text, t.index, t.index + t.word.length)),
      results,
    );

    const rules = findEnglishGrammar(text, protected_terms);
    const britts = findBritticisms(text, isName);
    const britishWords = new Set(britts.map((b) => b.matched.toLowerCase()));

    const lines: string[] = [
      `US English check (hunspell en_US + britticism scan)`,
      `${tokens.length} words checked, ${flagged.length} unknown, ${britts.length} British forms.`,
      'Not checked: most grammar, a/an, its/it\'s, missing words, most doubled words.',
    ];
    if (protectedSkipped > 0) lines.push(`${protectedSkipped} words skipped inside protected terms.`);
    if (britts.length > 0) {
      lines.push('British spellings/vocabulary to replace:');
      for (const b of britts) {
        const note = b.note ? ` — ${b.note}` : '';
        const cnt = b.count > 1 ? ` [${b.count}x]` : '';
        lines.push(`- "${b.matched}"${cnt} → "${b.american}" (position ${b.index})${note}`);
      }
    }
    const unknownOnly = flagged.filter((f) => !britishWords.has(f.word.toLowerCase()));
    if (unknownOnly.length > 0) {
      lines.push(UNKNOWN_WORDS_HEADING);
      for (const f of unknownOnly) {
        const sug = f.suggestions.length ? f.suggestions.join(', ') : '(none)';
        const cnt = f.count > 1 ? ` [${f.count}x]` : '';
        lines.push(`- ${f.word}${cnt} → ${sug} (position ${f.first_index})`);
      }
    }
    ruleLines(lines, rules, 'Grammar findings (selected patterns):');
    if (britts.length === 0 && flagged.length === 0 && rules.length === 0) {
      lines.push('OK: no typos, no British forms found.');
    }
    return spellLimitNote(lines, truncatedAt, suggestionsOmitted);
  })
);

/**
 * check_dutch_text: spell-check a Dutch text and return flagged words with
 * suggestions. Local (hunspell + OpenTaal); fast, no network.
 */
tool(
  'check_dutch_text',
  'Spell-check Dutch text locally with OpenTaal/hunspell and selected compound, hyphen, and calendar capitalization rules (closed lists of noun pairs, roof materials, place names, and numbers such as 10-daagse) plus three verb patterns (hij word, wat gebeurd er, ik wordt). Lists possible errors first, one per line with suggestions; the other unknown words (mostly correct) follow in compact groups (names, compounds, English, other) with count and first position. Every unknown word is listed, and real errors occur in the groups too. Also returns rule findings with suggestions, original positions, rule IDs, explanations, confidence, and Team Taaladvies source links. Not a grammar checker. Mark names, brands, or titles with protected_terms when needed. Use for CVs, cover letters, blog articles, any Dutch prose.' + SPELL_LIMITS,
  {
    text: z.string().optional().describe('The Dutch text to check (or pass path)'),
    ...sourceSchema,
    context: z.string().optional().describe('Optional label, e.g. "cover letter Acme"'),
    protected_terms: PROTECTED_TERMS_SCHEMA.describe('Case-sensitive names or titles (up to 100; horizontal whitespace may vary). Words inside an occurrence are not reported as unknown and the rule layer skips it. The spell check also covers possessives (\'s, -s) and hyphenated compounds with a known word or code. Other occurrences of the same words are still checked.'),
    terms_path: TERMS_PATH_SCHEMA,
  },
  withInput(async ({ text, protected_terms, file_terms }) => {
    const warning = file_terms ? termWarning(file_terms) : null;
    const spelled = await spellTokens(text, protected_terms, 'nl');
    const { truncatedAt, protectedSkipped } = spelled;
    const { tokens, unknown } = await reviewDutchWords(text, spelled.tokens);
    const { results, suggestionsOmitted } = await hunspellCheck(unknown.map((t) => t.clean), 'nl');
    const flagged = unknownWords(unknown, results);

    const rules = [...findDutchSpellingIssues(text, { protectedTerms: protected_terms }), ...findDutchGrammar(text, protected_terms)]
      .sort((a, b) => a.index - b.index);
    const totalWords = tokens.length;
    const uniqueFlagged = flagged.length;
    const lines: string[] = [
      `Dutch spell check (OpenTaal dictionary, local)`,
      `${totalWords} words checked, ${uniqueFlagged} unknown words.`,
      `${rules.length} rule findings (selected patterns; review before changing text).`,
      'Not checked: most verb endings, agreement, missing or doubled words, most separated compounds.',
    ];
    if (protectedSkipped > 0) lines.push(`${protectedSkipped} words skipped inside protected terms.`);
    const termLine = await warning;
    if (termLine) lines.push(termLine);
    if (flagged.length === 0) {
      lines.push(rules.length === 0
        ? 'OK: no unknown words or selected rule findings found.'
        : 'No unknown words found.');
    } else {
      try {
        lines.push(...triageLines(await triageDutch(flagged, lineStartWords(text, unknown))));
      } catch (e) {
        // Sorting must never cost the report: a hunspell time limit leaves the words unsorted.
        lines.push(`Not sorted (${e instanceof Error ? e.message : String(e)}): read every word.`);
        lines.push(...triageLines({ likely: [], names: [], compounds: [], english: [], other: flagged }));
      }
    }
    ruleLines(lines, rules);
    return spellLimitNote(lines, truncatedAt, suggestionsOmitted);
  })
);

/**
 * check_dutch_b1_text: deterministic B1-simplicity proxies for Dutch text.
 * Local hunspell morphology + rule layers; same output shape as
 * check_dutch_text (flags + suggestions + positions + counts).
 */
tool(
  'check_dutch_b1_text',
  'Check Dutch text for B1-level simplicity proxies: readability (Flesch-Douma, ARI, LIX, Brouwer Leesindex), sentence and paragraph length, passive voice (hunspell morphology), officialese jargon with plain replacements, filler words, idioms, rare-word flags from a Zipf frequency table (OpenSubtitles2018 top 50k, spoken-language bias) and je/u address consistency. The default report is compact: the figures, the longest sentences over the limit, findings with positions in the input, up to eight rare words, and the wrong address forms; detail "full" adds ARI, LIX, Brouwer, long words, the rare words with Zipf values, and nominalization density. These are deterministic proxies, not a validated B1 verdict. Local (hunspell + OpenTaal); no network. Use together with check_dutch_text (spelling) for complete language review.' + FILE_LIMITS,
  {
    text: z.string().optional().describe('The Dutch text to check (or pass path)'),
    ...sourceSchema,
    context: z.string().optional().describe('Optional label, e.g. "webpage about page"'),
    max_sentence_words: z.number().int().positive().optional().describe('Flag sentences above this many words (default 20)'),
    warn_sentence_words: z.number().int().positive().optional().describe('Warn from this many words per sentence (default 15)'),
    max_para_words: z.number().int().positive().optional().describe('Flag paragraphs above this many words (default 150)'),
    flesch_douma_min: z.number().min(0).max(100).optional().describe('Minimum Flesch-Douma score for the B1 band (default 60)'),
    voice: z.enum(['je', 'u']).optional().describe('Expected address form (default je)'),
    rare_word_zipf_max: z.number().optional().describe('Flag known words with a Zipf frequency below this value as rare/difficult (default 3). Zipf table: top 50k Dutch forms from OpenSubtitles2018 (spoken-language bias); unknown words are never flagged.'),
    detail: z.enum(['compact', 'full']).optional().describe('"compact" (default), or "full" to add a block with the other formulas and word lists'),
  },
  withInput(async ({ text, context, max_sentence_words, warn_sentence_words, max_para_words, flesch_douma_min, voice = 'je', rare_word_zipf_max, detail }) => {
    try {
      const { sentences, paragraphs } = analyzeProse(text, 'nl');
      const paraWordCounts = paragraphs.map((p) => wordTokens(p.text).length);
      const stats = computeReadability(sentences, paraWordCounts, {
        maxSentenceWords: max_sentence_words,
        warnSentenceWords: warn_sentence_words,
        maxParaWords: max_para_words,
      }, 'nl');
      const b1hits = findB1Hits(text);
      const voiceReport = analyzeVoice(text, voice);
      const passives = await detectPassives(sentences);

      const fdMin = flesch_douma_min ?? 60;
      const warnAt = warn_sentence_words ?? 15;
      const flagAt = max_sentence_words ?? 20;
      // Quotes come from the input itself, so that each "@n" points at the quoted text.
      const quote = (start: number, end: number) => truncate(text.slice(start, end).trim().replace(/\s+/g, ' '), 90);
      const sentenceEnd = new Map(sentences.map((s) => [s.start, s.end]));
      const found: string[] = [];
      const section = (header: string, items: string[], limit: number) => {
        if (items.length === 0) return;
        found.push(header, ...items.slice(0, limit));
        if (items.length > limit) found.push(`- ...and ${items.length - limit} more`);
      };

      const long = sentences.filter((s) => s.words.length > flagAt).sort((a, b) => b.words.length - a.words.length);
      if (long.length > 0) {
        found.push(`Longest sentences (${long.length} over ${flagAt} words; split first):`);
        for (const s of long.slice(0, 5)) found.push(`- ${s.words.length} words @${s.start}: "${quote(s.start, s.end)}"`);
      }
      const passive = [...passives].sort((a, b) => Number(a.confidence === 'low') - Number(b.confidence === 'low') || a.index - b.index);
      section(`Passive voice (${passive.length}; high = worden, low = zijn, may be a state):`,
        passive.map((p) => `- "${p.aux} ${p.participle}" [${p.confidence}] @${p.index}: "${quote(p.index, sentenceEnd.get(p.index)!)}"`), 15);
      for (const [category, title, limit] of [['jargon', 'Formal or vague wording', 20], ['filler', 'Filler words', 10], ['idiom', 'Idioms', 10]] as const) {
        const hits = b1hits.filter((h) => h.category === category);
        section(`${title} (${hits.length}):`, hits.map((h) => `- "${h.matched}" → ${h.plain} @${h.index}${h.note ? ` — ${h.note}` : ''}`), limit);
      }

      const rare = frequencyTableAvailable('nl') ? collectRare(text, 'nl', rare_word_zipf_max ?? 3) : null;
      if (!rare) {
        found.push(`Word frequency: skipped (assets/frequency/nl-zipf.tsv not found in this install).`);
      } else {
        const words = rare.list.filter(([, info]) => !info.name)
          .sort((a, b) => a[1].zipf - b[1].zipf || a[1].index - b[1].index);
        if (words.length > 0) {
          found.push(`Rare words (${words.length}${words.length > 8 ? ', showing 8' : ''}): ${words.slice(0, 8).map(([word, info]) => `${word} @${info.index}`).join(', ')}`);
        }
      }

      const [wrong, right] = voice === 'je'
        ? [{ form: 'u', at: voiceReport.uAt }, { form: 'je', at: voiceReport.jeAt }]
        : [{ form: 'je', at: voiceReport.jeAt }, { form: 'u', at: voiceReport.uAt }];
      if (wrong.at.length > 0) {
        const more = wrong.at.length > 10 ? `, and ${wrong.at.length - 10} more` : '';
        const also = right.at.length > 0 ? `; also ${right.at.length}x ${right.form}-form` : '';
        found.push(`Address: ${wrong.at.length}x ${wrong.form}-form, expected ${voice} (${wrong.at.slice(0, 10).map((i) => `@${i}`).join(', ')}${more})${also}`);
      }

      const lines: string[] = [];
      lines.push(`Dutch B1 simplicity check (B1 proxies, not a validated B1 verdict)`);
      if (context) lines.push(`Context: ${context}`);
      lines.push(stats.fleschDouma !== null
        ? `Flesch-Douma: ${stats.fleschDouma} (${fleschDoumaBand(stats.fleschDouma, fdMin)}; target ${bandTarget(fdMin)})`
        : `Flesch-Douma: n/a (sample below 50 words / fewer than 3 sentences)`);
      lines.push(`${stats.wordCount} words, ${stats.sentenceCount} sentences, avg ${stats.avgSentenceLength}; ${stats.longSentences + stats.veryLongSentences} over ${warnAt} words, ${stats.veryLongSentences} over ${flagAt}; ${stats.longParas} of ${stats.paraCount} paragraphs over ${max_para_words ?? 150} words${found.some((l) => /@\d/.test(l)) ? ' (@ = position in the input)' : ''}`);
      lines.push(...found);
      if (wrong.at.length === 0) lines.push(`Address: OK (expected ${voice}; ${voiceReport.uAt.length} u-forms, ${voiceReport.jeAt.length} je-forms)`);
      if (found.length === 0) lines.push('No findings.');

      if (detail === 'full') {
        lines.push('', 'Details:');
        if (stats.ari !== null) lines.push(`- ARI: ${stats.ari} (grade-level indication)`);
        if (stats.lix !== null) lines.push(`- LIX: ${stats.lix} (Swedish scale 25/30/40/50/60; not validated for Dutch — compounds inflate it)`);
        if (stats.brouwer !== null) lines.push(`- Brouwer Leesindex: ${stats.brouwer} (second Dutch Flesch variant; sentence length weighs 2x vs Flesch-Douma's 0.93)`);
        lines.push(`- Long words (>=4 syllables): ${Math.round(stats.longWordShare * 100)}%`);
        if (rare) {
          const all = [...rare.list].sort((a, b) => a[1].zipf - b[1].zipf);
          lines.push(`- Rare words: ${all.length} (${rare.known > 0 ? Math.round((all.length / rare.known) * 100) : 0}% of known words; ${rare.known} in table)`);
          if (all.length === 0) lines.push(`- No rare words below Zipf ${rare_word_zipf_max ?? 3}.`);
          for (const [word, info] of all.slice(0, 20)) lines.push(`- "${word}" (Zipf ${info.zipf.toFixed(1)}, ${info.count}x, @${info.index})`);
          if (all.length > 20) lines.push(`- ...and ${all.length - 20} more`);
        }
        const nom = findNominalizations(text, stats.wordCount);
        lines.push(`Nominalization density: ${nom.per100} per 100 words${nom.per100 > 8 ? ' (high — prefer verbs over nouns)' : ''}`);
        if (nom.top.length > 0) lines.push(`  Top: ${nom.top.map((t) => `${t.word} (${t.count}x)`).join(', ')}`);
      }

      return { content: [{ type: 'text', text: lines.join('\n') }] };
    } catch (e) {
      return {
        content: [{ type: 'text', text: `B1 check failed: ${(e as Error).message}` }],
        isError: true,
      };
    }
  })
);

/**
 * check_us_english_b1_text: deterministic plain-language (B1) proxies for
 * US English text. Same structure and output shape as check_dutch_b1_text.
 */
tool(
  'check_us_english_b1_text',
  'Check US English text for B1-level plain-language proxies: readability (Flesch Reading Ease, Flesch-Kincaid grade, ARI), sentence and paragraph length, passive voice (hunspell morphology + irregular participles), formal jargon and wordy phrases with plain replacements, hidden verbs (make a decision -> decide), filler words, idioms, nominalization density, and direct "you" address. These are deterministic proxies, not a validated B1 verdict. Local (hunspell en_US); no network. Use together with check_us_english_text (spelling and British forms) for complete language review.' + FILE_LIMITS,
  {
    text: z.string().optional().describe('The English text to check (or pass path)'),
    ...sourceSchema,
    context: z.string().optional().describe('Optional label, e.g. "pricing page"'),
    max_sentence_words: z.number().int().positive().optional().describe('Flag sentences above this many words (default 25, the GOV.UK limit)'),
    warn_sentence_words: z.number().int().positive().optional().describe('Warn from this many words per sentence (default 20, the plainlanguage.gov average)'),
    max_para_words: z.number().int().positive().optional().describe('Flag paragraphs above this many words (default 150)'),
    flesch_min: z.number().min(0).max(100).optional().describe('Minimum Flesch Reading Ease for the B1 band (default 60)'),
    max_grade: z.number().optional().describe('Maximum Flesch-Kincaid grade level (default 9)'),
    address: z.enum(['you', 'any']).optional().describe('Expected reader address: "you" (default) reports third-person references to the reader; "any" only counts them'),
  },
  withInput(async ({ text, context, max_sentence_words, warn_sentence_words, max_para_words, flesch_min, max_grade, address = 'you' }) => {
    try {
      const { sentences, paragraphs } = analyzeProse(text, 'en');
      const paraWordCounts = paragraphs.map((p) => wordTokens(p.text).length);
      const stats = computeReadability(sentences, paraWordCounts, {
        maxSentenceWords: max_sentence_words,
        warnSentenceWords: warn_sentence_words,
        maxParaWords: max_para_words,
      }, 'en');
      const hits = findB1HitsEn(text);
      const addressReport = analyzeAddressEn(text, address);
      const nomReport = findNominalizationsEn(text, stats.wordCount);
      const passives = await detectPassivesEn(sentences);

      const freMin = flesch_min ?? 60;
      const gradeMax = max_grade ?? 9;
      const warnAt = warn_sentence_words ?? 20;
      const flagAt = max_sentence_words ?? 25;
      const byCat = (c: string) => hits.filter((h) => h.category === c);

      const lines: string[] = [];
      lines.push(`US English B1 plain-language check (B1 proxies, not a validated B1 verdict)`);
      if (context) lines.push(`Context: ${context}`);
      lines.push('');
      lines.push(`Readability:`);
      if (stats.fleschReadingEase !== null && stats.fleschKincaidGrade !== null) {
        const band = fleschReadingEaseBand(stats.fleschReadingEase, freMin);
        lines.push(`- Flesch Reading Ease: ${stats.fleschReadingEase} (band: ${band}; B1 target ${bandTarget(freMin)})`);
        const gradeNote = stats.fleschKincaidGrade > gradeMax ? ` (above target ${gradeMax})` : ` (target ${gradeMax} or lower)`;
        lines.push(`- Flesch-Kincaid grade: ${stats.fleschKincaidGrade}${gradeNote}`);
      } else {
        lines.push(`- Flesch Reading Ease / Flesch-Kincaid: n/a (sample below 50 words / fewer than 3 sentences; formulas unstable on short samples)`);
      }
      if (stats.ari !== null) lines.push(`- ARI: ${stats.ari} (grade-level indication)`);
      lines.push(`- Words: ${stats.wordCount}, sentences: ${stats.sentenceCount}, avg ${stats.avgSentenceLength} words/sentence`);
      lines.push(`- Sentences over ${warnAt} words: ${stats.longSentences + stats.veryLongSentences} (${stats.veryLongSentences} over ${flagAt})`);
      const longest = sentences
        .filter((s) => s.words.length > flagAt)
        .sort((a, b) => b.words.length - a.words.length)
        .slice(0, 5);
      for (const s of longest) {
        lines.push(`  - ${s.words.length} words: "${truncate(s.text, 90)}" (position ${s.start})`);
      }
      lines.push(`- Complex words (>=${stats.longWordSyllables} syllables): ${Math.round(stats.longWordShare * 100)}%`);
      lines.push(`- Paragraphs: ${stats.paraCount} (${stats.longParas} over ${max_para_words ?? 150} words)`);

      lines.push('');
      lines.push(`Passive voice (review flags, not verdicts):`);
      if (passives.length === 0) {
        lines.push(`- None detected.`);
      } else {
        for (const p of passives.slice(0, 15)) {
          const conf = p.confidence === 'low' ? ' [adjectival use likely, low confidence]' : '';
          const by = p.withBy ? ` (+ by agent)` : '';
          const kind = p.kind === 'get-passive' ? ' [get-passive]' : '';
          lines.push(`- "${p.aux} ${p.participle}"${by}${kind}${conf} — "${truncate(p.sentenceText, 90)}" (position ${p.index})`);
        }
        if (passives.length > 15) lines.push(`- ...and ${passives.length - 15} more`);
      }

      lines.push('');
      lines.push(`Jargon and buzzwords (plain alternatives):`);
      const jargon = byCat('jargon');
      if (jargon.length === 0) {
        lines.push(`- None found.`);
      } else {
        for (const h of jargon.slice(0, 20)) {
          lines.push(`- "${h.matched}" → ${h.plain} (position ${h.index})${h.note ? ` — ${h.note}` : ''}`);
        }
        if (jargon.length > 20) lines.push(`- ...and ${jargon.length - 20} more`);
      }

      const wordy = byCat('wordy');
      if (wordy.length > 0) plainLines(lines, wordy, 'Wordy phrases:');
      const hidden = byCat('hidden-verb');
      if (hidden.length > 0) plainLines(lines, hidden, 'Hidden verbs (use the verb, not the noun):');
      const fillers = byCat('filler');
      if (fillers.length > 0) plainLines(lines, fillers, 'Filler words:');
      const idioms = byCat('idiom');
      if (idioms.length > 0) plainLines(lines, idioms, 'Idioms and metaphors (consider plain phrasing for second-language readers):');

      lines.push('');
      lines.push(`Nominalization density: ${nomReport.per100} per 100 words${nomReport.per100 > 6 ? ' (high — prefer verbs over nouns)' : ''}`);
      if (nomReport.top.length > 0) {
        lines.push(`  Top: ${nomReport.top.map((t) => `${t.word} (${t.count}x)`).join(', ')}`);
      }

      lines.push('');
      const refs = addressReport.readerTop.map((r) => `${r.word} (${r.count}x)`).join(', ');
      if (address === 'you' && addressReport.readerRefs > 0) {
        lines.push(`Reader address: third-person references to the reader ${addressReport.readerRefs}x (first at position ${addressReport.readerFirstIndex}): ${refs} — address the reader as "you" where they are the audience; "you" used ${addressReport.youCount}x.`);
      } else if (address === 'you' && addressReport.youCount === 0 && stats.wordCount >= 50) {
        lines.push(`Reader address: no "you" found — plain-language guidelines recommend addressing the reader directly.`);
      } else {
        lines.push(`Reader address: OK ("you" ${addressReport.youCount}x, third-person reader references ${addressReport.readerRefs}x${refs ? `: ${refs}` : ''}).`);
      }

      return { content: [{ type: 'text', text: lines.join('\n') }] };
    } catch (e) {
      return {
        content: [{ type: 'text', text: `B1 check failed: ${(e as Error).message}` }],
        isError: true,
      };
    }
  })
);

const FRENCH_DICT_MISSING =
  'French dictionary not found: expected assets/fr.dic and assets/fr.aff (or a system fr_FR hunspell dictionary). French spelling is unavailable in this install.';

/**
 * Tokens for a spell check, minus protected terms. Protected terms (brand or
 * product names, case-sensitive; horizontal whitespace may vary) are skipped
 * together with every word that lies fully inside one of their occurrences or
 * a form of it in that language (src/protected-forms.ts). French only: elided acronyms and codes
 * (l'ADN, d'IA, l'EN795) are not words for the dictionary.
 */
async function spellTokens(text: string, protectedTerms: string[] | undefined, lang: SpellLang) {
  const { tokens, truncatedAt } = scanWords(text);
  const { spans, isProtected, isName } = await protectedForms(text, protectedTerms ?? [], lang);
  let protectedSkipped = 0;
  // Finnish: the tokenizer starts at letters, so 24-vuotias arrives as vuotias; take the digits back in.
  const source = lang === 'fi'
    ? tokens.map((t) => {
        const m = /\d+-$/.exec(text.slice(Math.max(0, t.index - 12), t.index));
        return m ? { word: m[0] + t.word, clean: m[0] + t.clean, index: t.index - m[0].length } : t;
      })
    : tokens;
  const kept = source.filter((t) => {
    if (lang === 'fr' && /^(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu)['’]\p{Lu}[\p{Lu}\d]+$/u.test(t.clean)) return false;
    // French ordinal suffix after digits (1er, 2es, 3ème): the tokenizer drops
    // the digits; findFrenchSpellingIssues reports nonstandard endings.
    if (lang === 'fr' && t.index > 0 && /\d/.test(text[t.index - 1])
      && /^(?:er|re|ers|res|es|d|de|ds|des|i?[eèé]mes?|[eè]res?|iers?)$/i.test(t.clean)) return false;
    if (lang === 'fi') {
      // Case ending after a colon (EU:n, USA:ssa, 5:een, 25 %:n) and HTML entities are not words.
      if (text[t.index - 1] === ':' && t.index >= 2 && /[\p{L}\p{N}%)]/u.test(text[t.index - 2])) return false;
      if (text[t.index - 1] === '&' && text[t.index + t.word.length] === ';') return false;
    }
    if (lang === 'fr') {
      const end = t.index + t.word.length;
      // Roman ordinals (XXème, Vème, IIIe): the rule layer reports the suffix.
      if (/^(?:[IVXLC]{2,}(?:i?[eèé]mes?|es?|ers?|res?)|[IVXLC]i?[eèé]mes?)$/.test(t.clean)) return false;
      // HTML entities (&nbsp;, &eacute;) are markup, not words.
      if (text[t.index - 1] === '&' && text[end] === ';') return false;
      // Inclusive writing with a middle dot (auteur·rice·s, tou·te·s): the parts
      // around the dot are not separate words.
      if (text[t.index - 1] === '·' || text[end] === '·') return false;
    }
    if (isProtected(t.index, t.index + t.word.length)) {
      protectedSkipped++;
      return false;
    }
    return true;
  });
  return { tokens: kept, truncatedAt, protectedSkipped, isName, protectedSpans: spans };
}

/**
 * check_french_text: spell-check for French text (hunspell + Dicollecte).
 */
tool(
  'check_french_text',
  'Spell-check French text locally with hunspell and the Dicollecte/Grammalecte French dictionary ("toutes variantes": both the traditional and the 1990 reform spellings are accepted), plus selected rules that a word check cannot see: missing elisions (que il, si il, je ai), hyphenated locutions (c\'est-à-dire, ci-dessus, celui-ci, eux-mêmes, rendez-vous), capitalized months and weekdays in dates, ordinal abbreviations (2e, not 2ème), etc. punctuation, the euphonic t (y a-t-il), vis-à-vis, est-ce que, quel que soit, en termes de, elisions before a mute h and wrong elisions before an aspirated h (l\'haricot), a capital À, and spacing before : ; ! ? and inside « » (by default following the text\'s own convention for each sign). Returns unknown words with suggestions and rule findings with rule IDs, explanations, confidence, positions, and sources (OQLF, Clés de la rédaction, Académie française). Elisions (l\'ancrage, d\'un, aujourd\'hui) are checked with straight and typographic apostrophes. Grammar (agreement, participles, conjugation, a/à and similar confusions) is checked only when Grammalecte is installed locally (optional external process); the report\'s Grammar line says whether it ran. Mark brand or product names with protected_terms. Use for French pages, blogs, and copy.' + SPELL_LIMITS,
  {
    text: z.string().optional().describe('The French text to check (or pass path)'),
    ...sourceSchema,
    context: z.string().optional().describe('Optional label, e.g. "page À propos"'),
    protected_terms: PROTECTED_TERMS_SCHEMA.describe('Case-sensitive names or titles (up to 100; horizontal whitespace may vary). Words inside an occurrence, also after an elision (d\'Acme), are not reported as unknown; the rule layer skips the occurrence.'),
    terms_path: TERMS_PATH_SCHEMA,
    grammar: z.enum(['auto', 'off']).optional().describe('Grammar findings from a locally installed Grammalecte (GPL-3.0, run as a separate process; found via LANGUAGE_MCP_GRAMMALECTE_DIR or ~/.local/share/grammalecte/<version>): "auto" (default; used when installed, otherwise the report says it is not available) or "off"'),
    punctuation_spacing: z.enum(['auto', 'france', 'quebec', 'off']).optional().describe('Spacing before : ; ! ? and inside « »: "auto" (default; follows the text\'s own convention and reports only glued marks, guillemets included, in a text that mostly spaces them), "france" (France/Belgium norm: a non-breaking space before all four signs), "quebec" (OQLF: only before the colon), or "off"'),
  },
  withInput(async ({ text, context, protected_terms, punctuation_spacing, grammar = 'auto' }) => {
    if (!dictAvailable('fr')) return { content: [{ type: 'text', text: FRENCH_DICT_MISSING }], isError: true };
    const { tokens, truncatedAt, protectedSkipped } = await spellTokens(text, protected_terms, 'fr');
    const [{ results, suggestionsOmitted }, gram] = await Promise.all([
      hunspellCheck(tokens.map((t) => t.clean), 'fr'),
      grammar === 'off' ? null : findFrenchGrammarIssues(text, { protectedTerms: protected_terms }),
    ]);
    const flagged = unknownWords(tokens, results);
    const rules = findFrenchSpellingIssues(text, { protectedTerms: protected_terms, punctuationSpacing: punctuation_spacing });
    // Our own rules explain a span first; drop grammar findings that overlap them.
    const grammarIssues = (gram?.issues ?? []).filter((g) => !rules.some((r) => g.index < r.end && r.index < g.end));
    const lines: string[] = [
      `French spell check (hunspell, Dicollecte "toutes variantes" dictionary, local)`,
    ];
    if (context) lines.push(`Context: ${context}`);
    lines.push(`${tokens.length} words checked, ${flagged.length} unknown words.`);
    lines.push(`${rules.length} rule findings (selected patterns; review before changing text; punctuation spacing: ${punctuation_spacing ?? 'auto'}).`);
    if (!gram) lines.push('Grammar: off.');
    else if (gram.status === 'ok') lines.push(`Grammar: Grammalecte ${gram.version} (GPL-3.0, external process; agreement, participles, conjugation, confusions, moods), ${grammarIssues.length} findings.`);
    else if (gram.status === 'unavailable') lines.push(`Grammar: not checked (${gram.detail}${/=off/.test(gram.detail ?? '') ? '' : '; install Grammalecte under ~/.local/share/grammalecte/<version> or set LANGUAGE_MCP_GRAMMALECTE_DIR'}).`);
    else lines.push(`Grammar: not checked (Grammalecte error: ${gram.detail}).`);
    if (protectedSkipped > 0) lines.push(`${protectedSkipped} words skipped inside protected terms.`);
    lines.push(gram?.status === 'ok'
      ? 'Not checked: missing words, word choice, and literal translations.'
      : 'Not checked: agreement, conjugation, a/à, missing words, word choice, and literal translations.');
    if (flagged.length === 0) {
      lines.push(rules.length === 0 && grammarIssues.length === 0
        ? 'OK: no unknown words or selected rule findings found.'
        : 'No unknown words found.');
    } else {
      lines.push(UNKNOWN_WORDS_HEADING);
      for (const f of flagged) {
        const sug = f.suggestions.length ? f.suggestions.join(', ') : '(none)';
        const cnt = f.count > 1 ? ` [${f.count}x]` : '';
        lines.push(`- ${f.word}${cnt} → ${sug} (position ${f.first_index})`);
      }
    }
    ruleLines(lines, rules);
    // A long sloppy text can give a thousand Grammalecte hits; keep the report readable.
    ruleLines(lines, grammarIssues.slice(0, GRAMMAR_LIMIT), 'Grammar findings (Grammalecte; review hints, not verdicts):');
    if (grammarIssues.length > GRAMMAR_LIMIT) lines.push(`- ...and ${grammarIssues.length - GRAMMAR_LIMIT} more grammar findings (check the text in ranges to see them).`);
    return spellLimitNote(lines, truncatedAt, suggestionsOmitted);
  })
);

/**
 * check_french_b1_text: deterministic plain-language (B1) proxies for French
 * text. Same structure and output shape as check_us_english_b1_text.
 */
tool(
  'check_french_b1_text',
  'Check French text for B1-level plain-language proxies: readability (Kandel & Moles 1958, the French adaptation of Flesch Reading Ease), sentence and paragraph length, passive voice (être + past participle; precision first), administrative jargon and buzzwords and wordy phrases with plain replacements, hidden verbs (procéder à la vérification -> vérifier), filler words, idioms, rare-word flags from a Zipf frequency table (OpenSubtitles2018 top 50k, spoken-language bias), nominalization density, third-person references to the reader, and address-form consistency (voice "vous" by default: reports tu/toi/te/ton/ta/tes/tien forms, or the reverse for voice "tu"). These are deterministic proxies, not a validated B1 verdict. Local (hunspell fr); no network. Use together with check_french_text (spelling) for complete language review.' + FILE_LIMITS,
  {
    text: z.string().optional().describe('The French text to check (or pass path)'),
    ...sourceSchema,
    context: z.string().optional().describe('Optional label, e.g. "page Services"'),
    max_sentence_words: z.number().int().positive().optional().describe('Flag sentences above this many words (default 25)'),
    warn_sentence_words: z.number().int().positive().optional().describe('Warn from this many words per sentence (default 20)'),
    max_para_words: z.number().int().positive().optional().describe('Flag paragraphs above this many words (default 150)'),
    kandel_moles_min: z.number().min(0).max(100).optional().describe('Minimum Kandel & Moles score for the B1 band (default 60)'),
    voice: z.enum(['vous', 'tu']).optional().describe('Expected address form (default vous)'),
    rare_word_zipf_max: z.number().optional().describe('Flag known words with a Zipf frequency below this value as rare/difficult (default 3). Zipf table: top 50k French forms from OpenSubtitles2018 (spoken-language bias); unknown words are never flagged.'),
  },
  withInput(async ({ text, context, max_sentence_words, warn_sentence_words, max_para_words, kandel_moles_min, voice = 'vous', rare_word_zipf_max }) => {
    try {
      const { sentences, paragraphs } = analyzeProse(text, 'fr');
      const paraWordCounts = paragraphs.map((p) => wordTokens(p.text).length);
      const stats = computeReadability(sentences, paraWordCounts, {
        maxSentenceWords: max_sentence_words,
        warnSentenceWords: warn_sentence_words,
        maxParaWords: max_para_words,
      }, 'fr');
      const voiceReport = analyzeVoiceFr(text, voice);
      const hits = findB1HitsFr(text);
      const nomReport = findNominalizationsFr(text, stats.wordCount);
      const readerReport = findReaderRefsFr(text);
      const dictOk = dictAvailable('fr');
      const passives = dictOk ? await detectPassivesFr(sentences) : [];

      const kmMin = kandel_moles_min ?? 60;
      const warnAt = warn_sentence_words ?? 20;
      const flagAt = max_sentence_words ?? 25;

      const lines: string[] = [];
      lines.push(`French B1 plain-language check (B1 proxies, not a validated B1 verdict)`);
      if (context) lines.push(`Context: ${context}`);
      lines.push('');
      lines.push(`Readability:`);
      if (stats.kandelMoles !== null) {
        const band = fleschReadingEaseBand(stats.kandelMoles, kmMin);
        lines.push(`- Kandel & Moles: ${stats.kandelMoles} (band: ${band}; B1 target ${bandTarget(kmMin)}; French adaptation of Flesch Reading Ease, not validated for B1)`);
      } else {
        lines.push(`- Kandel & Moles: n/a (sample below 50 words / fewer than 3 sentences; formulas unstable on short samples)`);
      }
      lines.push(`- Words: ${stats.wordCount}, sentences: ${stats.sentenceCount}, avg ${stats.avgSentenceLength} words/sentence (an elided clitic counts with its word: l'ancrage = 1 word)`);
      lines.push(`- Sentences over ${warnAt} words: ${stats.longSentences + stats.veryLongSentences} (${stats.veryLongSentences} over ${flagAt})`);
      const longest = sentences
        .filter((s) => s.words.length > flagAt)
        .sort((a, b) => b.words.length - a.words.length)
        .slice(0, 5);
      for (const s of longest) {
        lines.push(`  - ${s.words.length} words: "${truncate(s.text, 90)}" (position ${s.start})`);
      }
      lines.push(`- Long words (>=${stats.longWordSyllables} syllables): ${Math.round(stats.longWordShare * 100)}% (syllables are estimated; mute final e not counted)`);
      lines.push(`- Paragraphs: ${stats.paraCount} (${stats.longParas} over ${max_para_words ?? 150} words)`);

      lines.push('');
      lines.push(`Passive voice (être + past participle; review flags, not verdicts):`);
      if (!dictOk) {
        lines.push(`- skipped (French dictionary not found in this install).`);
      } else if (passives.length === 0) {
        lines.push(`- None detected.`);
      } else {
        for (const p of passives.slice(0, 15)) {
          const conf = p.confidence === 'low' ? ' [low confidence: adjectival or irregular-form use likely]' : '';
          const par = p.withPar ? ` (+ par agent)` : '';
          lines.push(`- "${p.aux} ${p.participle}"${par}${conf} — "${truncate(p.sentenceText, 90)}" (position ${p.index})`);
        }
        if (passives.length > 15) lines.push(`- ...and ${passives.length - 15} more`);
      }

      const byCat = (c: string) => hits.filter((h) => h.category === c);
      lines.push('');
      lines.push(`Jargon and buzzwords (plain alternatives):`);
      const jargon = byCat('jargon');
      if (jargon.length === 0) {
        lines.push(`- None found.`);
      } else {
        for (const h of jargon.slice(0, 20)) {
          lines.push(`- "${h.matched}" → ${h.plain} (position ${h.index})${h.note ? ` — ${h.note}` : ''}`);
        }
        if (jargon.length > 20) lines.push(`- ...and ${jargon.length - 20} more`);
      }
      const wordy = byCat('wordy');
      if (wordy.length > 0) plainLines(lines, wordy, 'Wordy phrases:');
      const hidden = byCat('hidden-verb');
      if (hidden.length > 0) plainLines(lines, hidden, 'Hidden verbs (use the verb, not the noun):');
      const fillers = byCat('filler');
      if (fillers.length > 0) plainLines(lines, fillers, 'Filler words:');
      const idioms = byCat('idiom');
      if (idioms.length > 0) plainLines(lines, idioms, 'Idioms and metaphors (consider plain phrasing for readers of French as a second language):');

      rareWordLines(lines, text, 'fr', rare_word_zipf_max ?? 3);

      lines.push('');
      // 5: about the 90th percentile of 155 French web and Wikipedia texts (2026-12-01).
      lines.push(`Nominalization density: ${nomReport.per100} per 100 words${nomReport.per100 > 5 ? ' (high — prefer verbs over nouns)' : ''} (-tion, -sion, -ance, -ence, -ité; -ment only after a determiner)`);
      if (nomReport.top.length > 0) {
        lines.push(`  Top: ${nomReport.top.map((t) => `${t.word} (${t.count}x)`).join(', ')}`);
      }

      lines.push('');
      if (readerReport.readerRefs > 0) {
        const refs = readerReport.readerTop.map((r) => `${r.word} (${r.count}x)`).join(', ');
        lines.push(`Reader address: third-person references to the reader ${readerReport.readerRefs}x (first at position ${readerReport.readerFirstIndex}): ${refs} — address the reader as "${voice}" where they are the audience.`);
      } else {
        lines.push(`Reader address: no third-person references to the reader found.`);
      }

      lines.push('');
      const quoted = voiceReport.quotedIgnored > 0 ? ` (${voiceReport.quotedIgnored} more inside quotations, not counted)` : '';
      const forms = (top: Array<{ word: string; count: number }>) => top.map((t) => `${t.word} (${t.count}x)`).join(', ');
      const wrong = voice === 'vous' ? 'tu' : 'vous';
      const wrongCount = voice === 'vous' ? voiceReport.tuCount : voiceReport.vousCount;
      const wrongFirst = voice === 'vous' ? voiceReport.tuFirstIndex : voiceReport.vousFirstIndex;
      const wrongTop = voice === 'vous' ? voiceReport.tuTop : voiceReport.vousTop;
      const rightCount = voice === 'vous' ? voiceReport.vousCount : voiceReport.tuCount;
      const rightFirst = voice === 'vous' ? voiceReport.vousFirstIndex : voiceReport.tuFirstIndex;
      if (wrongCount > 0 && rightCount > 0) {
        lines.push(`Voice consistency: MIXED (expected ${voice}): ${wrong}-forms ${wrongCount}x at position ${wrongFirst} (${forms(wrongTop)}), ${voice}-forms ${rightCount}x at position ${rightFirst} — pick one address form.${quoted}`);
      } else if (wrongCount > 0) {
        lines.push(`Voice consistency: ${wrong}-forms used ${wrongCount}x (expected ${voice}), first at position ${wrongFirst}: ${forms(wrongTop)} — address the reader with "${voice}".${quoted}`);
      } else {
        lines.push(`Voice consistency: OK (expected ${voice}; ${voice}-forms ${rightCount}x, ${wrong}-forms 0x).${quoted}`);
      }
      for (const h of voiceReport.hits.filter((x) => x.form === wrong).slice(0, 10)) {
        lines.push(`- "${h.word}" (position ${h.index})`);
      }
      lines.push(`  Only pronouns and possessives are detected; a tu imperative without a pronoun is not.`);

      return { content: [{ type: 'text', text: lines.join('\n') }] };
    } catch (e) {
      return {
        content: [{ type: 'text', text: `B1 check failed: ${(e as Error).message}` }],
        isError: true,
      };
    }
  })
);

type CheckResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

/** validate_*_word with an empty or blank word: hunspell would answer with zero blocks. */
const MULTI_WORD: CheckResult = {
  content: [{ type: 'text', text: 'Input error: pass a single word; use the check_*_text tools for phrases and sentences.' }],
  isError: true,
};
const EMPTY_WORD: CheckResult = { content: [{ type: 'text', text: 'Input error: word is empty or has no letters; pass a single word.' }], isError: true };

/** Name the parameter that an input error is about. */
const labeled = <T>(label: string, input: Promise<T>) => input.catch((e): never => {
  throw new InputError(`${label}: ${(e as Error).message}`);
});

/**
 * Resolve text/path (+ range, expected hash) before a check runs, then add one
 * provenance line (input_sha256, code points, file and range) after the
 * report's header line. The terms of terms_path join protected_terms here, so
 * every check sees one list.
 */
function withInput<A extends SourceArgs & { protected_terms?: string[]; terms_path?: string }>(
  check: (args: A & { text: string; file_terms?: string[] }) => Promise<CheckResult>,
): (args: A) => Promise<CheckResult> {
  return async (args: A) => {
    let input: ResolvedInput;
    let list: Awaited<ReturnType<typeof loadTerms>> | undefined;
    try {
      input = await resolveInput(args);
      if (args.terms_path !== undefined) list = await labeled('terms_path', loadTerms(args.terms_path));
    } catch (e) {
      return inputErrorResult(e);
    }
    let result: CheckResult;
    try {
      result = await check({
        ...args,
        text: input.text,
        ...(list && { protected_terms: [...(args.protected_terms ?? []), ...list.terms], file_terms: list.terms }),
      });
    } catch (e) {
      if (e instanceof InputError) return inputErrorResult(e); // too much work for the terms
      throw e;
    }
    const first = result.content[0];
    if (first && first.type === 'text' && !/^(?:B1 check failed|French dictionary not found|Finnish spell check (?:unavailable|failed))/.test(first.text)) {
      const lines = first.text.split('\n');
      lines.splice(1, 0, input.summary, ...(list ? [list.summary] : []));
      first.text = lines.join('\n');
    }
    return result;
  };
}

/**
 * Fail closed when the spell check hit its word cap: the partial report is
 * kept, but the result is an error so no caller can count it as full coverage.
 */
function spellLimitNote(lines: string[], truncatedAt: number | null, suggestionsOmitted = 0): CheckResult {
  if (suggestionsOmitted > 0) lines.push(`Suggestions were computed for the first ${SUGGESTION_LIMIT} unknown words only; ${suggestionsOmitted} more are listed without suggestions.`);
  if (truncatedAt === null) return { content: [{ type: 'text', text: lines.join('\n') }] };
  lines.splice(1, 0, `INCOMPLETE: spelling stopped after ${MAX_SPELL_WORDS} words; text from position ${truncatedAt} on was NOT spell-checked. Split the input into ranges and check each one.`);
  return { content: [{ type: 'text', text: lines.join('\n') }], isError: true };
}

/** Unknown words from a spell check: one entry per word, most frequent first. */
function unknownWords(tokens: Token[], results: Map<string, HunspellResult>) {
  const seen = new Map<string, { word: string; suggestions: string[]; count: number; first_index: number }>();
  for (const t of tokens) {
    const r = results.get(t.clean);
    if (!r || r.correct) continue;
    const entry = seen.get(t.clean) ?? { word: t.clean, suggestions: r.suggestions, count: 0, first_index: t.index };
    entry.count++;
    seen.set(t.clean, entry);
  }
  return [...seen.values()].sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
}

/**
 * Word-frequency layer (Zipf, OpenSubtitles2018 top-50k table), shared by the
 * Dutch, French, and Finnish B1 tools. Known-but-rare words get flagged; unknown words
 * are never flagged (compounds and names dominate the unknown set — precision
 * first). A missing table skips the layer with a notice instead of failing
 * the whole check (regression: ENOENT crash, moonshot #183). Synonym
 * hints exist for French only.
 */
// Religion, ethnicity, and nationality words: a sense-blind thesaurus hint here can offend.
const FR_NO_HINT = /^(?:islam|musulm|juif|juive|judaï|chrétien|catholi|protestant|arabe|noir|nègre|blanc|asiat|africain|gitan|rom$|tzigane|homosex|gay|lesbien|handicap)/;

/** Thesaurus hints that share a part of speech with the word in LeXiK. */
function frenchSynonyms(word: string): ReturnType<typeof suggestSynonyms> {
  if (FR_NO_HINT.test(word)) return null;
  const syn = suggestSynonyms(word, 6, 0.5, 'fr');
  if (!syn) return null;
  const pos = new Set(lookupFrenchWord(word).map((e) => e.upos));
  const kept = syn.suggestions.filter((s) => {
    if (FR_NO_HINT.test(s)) return false;
    const sp = lookupFrenchWord(s).map((e) => e.upos);
    return pos.size === 0 || sp.length === 0 || sp.some((p) => pos.has(p));
  }).slice(0, 2);
  return kept.length > 0 ? { ...syn, suggestions: kept } : null;
}

/**
 * Known words below the Zipf limit, in text order. `name` marks a word that has a
 * capital in mid-sentence somewhere in the text.
 */
function collectRare(text: string, lang: FrequencyLang, zipfMax: number, baseForms?: (word: string) => string[]) {
  const seenRare = new Map<string, { zipf: number; index: number; count: number; name: boolean }>();
  let knownWords = 0;
  for (const tok of extractWords(text, Number.POSITIVE_INFINITY)) {
    let zipf = getZipf(tok.clean, lang);
    // Finnish: the value of a word is the highest over the form and the base forms of all its readings;
    // a word is known when any of them is in the table.
    if (lang === 'fi' && baseForms) {
      for (const base of baseForms(tok.clean.toLowerCase())) {
        if (base === tok.clean) continue;
        const baseZipf = getZipf(base, 'fi');
        if (baseZipf !== null && (zipf === null || baseZipf > zipf)) zipf = baseZipf;
      }
    }
    if (zipf === null) continue;
    knownWords++;
    // French: a rare form of a common lemma is not rare (cliquez -> cliquer, générales -> général).
    if (lang === 'fr' && zipf < zipfMax) {
      for (const e of lookupFrenchWord(stripFrenchElision(tok.clean))) zipf = Math.max(zipf, getZipf(e.lemma, 'fr') ?? 0);
    }
    if (zipf >= zipfMax) continue;
    // French: report the word without its elided clitic (l'ancrage -> ancrage).
    const key = (lang === 'fr' ? stripFrenchElision(tok.clean) : tok.clean).toLowerCase();
    // Mid-sentence: a word, comma, or semicolon on the same line comes before it.
    const name = /^\p{Lu}/u.test(tok.clean) && /[\p{L}\p{M}\p{N},;)][ \t\u00a0]+[("'“‘„«]*$/u.test(text.slice(Math.max(0, tok.index - 8), tok.index));
    const prev = seenRare.get(key);
    if (prev) { prev.count++; prev.name ||= name; }
    else seenRare.set(key, { zipf, index: tok.index, count: 1, name });
  }
  return { list: [...seenRare.entries()], known: knownWords };
}

function rareWordLines(lines: string[], text: string, lang: 'fr' | 'fi', zipfMax: number, baseForms?: (word: string) => string[]): void {
  if (!frequencyTableAvailable(lang)) {
    lines.push('');
    lines.push(`Word frequency: skipped (assets/frequency/${lang}-zipf.tsv not found in this install).`);
    return;
  }
  const { list, known: knownWords } = collectRare(text, lang, zipfMax, baseForms);
  const rareList = list.sort((a, b) => a[1].zipf - b[1].zipf);
  lines.push('');
  lines.push(`Word frequency (Zipf, OpenSubtitles2018 — spoken-language bias, top 50k table):`);
  if (rareList.length === 0) {
    lines.push(`- No rare words below Zipf ${zipfMax}.`);
  } else {
    for (const [word, info] of rareList.slice(0, 20)) {
      let tail = 'rare word, consider a plain alternative';
      if (lang === 'fr') {
        const syn = frenchSynonyms(word);
        if (syn) tail = `rare word, thesaurus hint (check the meaning): ${syn.suggestions.join(', ')}`;
      }
      lines.push(`- "${word}" (Zipf ${info.zipf.toFixed(1)}, ${info.count}x, position ${info.index}) — ${tail}`);
    }
    if (rareList.length > 20) lines.push(`- ...and ${rareList.length - 20} more`);
  }
  lines.push(`- Rare words: ${rareList.length} (${knownWords > 0 ? Math.round((rareList.length / knownWords) * 100) : 0}% of known words; ${knownWords} in table)`);
  if (lang === 'fr') lines.push(`- Synonym hints: Dicollecte thesaurus (LGPL), loose and sense-blind, only shown when clearly more frequent`);
  else lines.push(`- Zipf table: OpenSubtitles2018 top 50k table, spoken-language bias, holds inflected forms; base forms come from Voikko`);
}

/** Rule findings block, same format for every spelling tool with a rule layer. */
const GRAMMAR_LIMIT = 100;

function ruleLines(lines: string[], rules: Array<Omit<ReturnType<typeof findDutchSpellingIssues>[number], 'confidence'> & { confidence: string }>, header = 'Rule-based spelling findings:'): void {
  if (rules.length === 0) return;
  lines.push(header);
  const explained = new Set<string>(); // the same explanation and source once per report
  for (const hit of rules) {
    lines.push(`- [${hit.ruleId}] "${hit.matched}" → "${hit.suggestion}" (position ${hit.index}, end ${hit.end}; ${hit.confidence} confidence)`);
    for (const line of [`  ${hit.explanation}`, `  Source: ${hit.source.url} (${hit.source.name}, ${hit.source.rule}; checked ${hit.source.checked})`]) {
      if (explained.has(line)) continue;
      explained.add(line);
      lines.push(line);
    }
  }
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function plainLines(
  lines: string[],
  hits: Array<{ index: number; matched: string; plain: string; note?: string }>,
  header: string
): void {
  lines.push('');
  lines.push(header);
  for (const h of hits.slice(0, 10)) {
    lines.push(`- "${h.matched}" → ${h.plain} (position ${h.index})${h.note ? ` — ${h.note}` : ''}`);
  }
  if (hits.length > 10) lines.push(`- ...and ${hits.length - 10} more`);
}

/**
 * check_french_translation: compare a French translation with its Dutch
 * source. The only tool that sees both texts; it reports review prompts
 * (glossary, numbers, sentence counts) and never judges idiom.
 */
tool(
  'check_french_translation',
  'Compare a French translation with its Dutch source, block by block (blocks are separated by blank lines, in the same order in both texts). Reports glossary terms without an agreed French rendering, wordings the glossary lists to avoid, numbers and standard codes that differ (two to twelve written as words count as their digits), and blocks with fewer sentences and fewer words than the source. Deterministic review prompts, not verdicts: it does not judge whether the French is idiomatic. Use after translating, next to check_french_text.' + FILE_LIMITS,
  {
    source_text: z.string().optional().describe('The Dutch source text (or pass source_path)'),
    source_path: z.string().min(1).optional().describe('Absolute path of a local UTF-8 file with the Dutch source. Use either source_text or source_path.'),
    text: z.string().optional().describe('The French translation to check (or pass path)'),
    path: sourceSchema.path,
    expected_sha256: sourceSchema.expected_sha256.describe('SHA-256 (hex) the translation must have. On a mismatch the check does not run and the tool returns an error.'),
    glossary_path: z.string().min(1).optional().describe('Absolute path of a UTF-8 TSV glossary: columns source, target, avoid, note; variants inside a cell are separated by "|"; lines starting with "#" are comments. Without it only numbers and sentence counts are compared.'),
  },
  async ({ source_text, source_path, text, path, expected_sha256, glossary_path }) => {
    let input: ResolvedInput;
    let source: ResolvedInput;
    let glossaryFile: ResolvedInput | null;
    try {
      input = await labeled('translation (text or path)', resolveInput({ text, path, expected_sha256 }));
      source = await labeled('source (source_text or source_path)', resolveInput({ text: source_text, path: source_path }, ['source_text', 'source_path']));
      glossaryFile = glossary_path === undefined ? null : await labeled('glossary_path', resolveInput({ path: glossary_path }));
    } catch (e) {
      return inputErrorResult(e);
    }
    let glossary: GlossaryEntry[] = [];
    if (glossaryFile) {
      try {
        glossary = parseGlossary(glossaryFile.text);
      } catch (e) {
        if (!(e instanceof GlossaryError)) throw e;
        return { content: [{ type: 'text', text: `Glossary error: ${e.message}` }], isError: true };
      }
    }
    const report = checkTranslation(source.text, input.text, glossary);
    if (report.sourceBlocks === 0 || report.targetBlocks === 0) {
      return inputErrorResult(new InputError('the source or the translation has no text blocks'));
    }

    const count = (id: string) => report.findings.filter((f) => f.ruleId === id).length;
    const lines: string[] = [
      'French translation check (Dutch source; glossary terms, numbers, sentence counts; deterministic)',
      input.summary,
      source.summary.replace(/^Input:/, 'Source input:'),
      glossaryFile
        ? `Glossary: ${glossaryFile.file!.path}, ${glossary.length} entries, file_sha256 ${glossaryFile.file!.sha256}`
        : 'Glossary: none (glossary checks skipped)',
      `${report.aligned ? report.targetBlocks : 1} blocks compared, ${report.termOccurrences} glossary term occurrences checked, ${report.findings.length} findings (${count('tr-term-missing')} term-missing, ${count('tr-term-avoid')} avoid, ${count('tr-number-mismatch')} number, ${count('tr-sentence-count')} sentence-count).`,
    ];
    if (report.findings.length === 0) {
      lines.push(report.aligned ? 'OK: no findings.' : 'No findings in the whole-text comparison.');
    } else {
      lines.push('Findings (review prompts, not verdicts):');
      // The excerpts repeat for every finding in a block; print them once per block.
      const shown = new Set<number>();
      for (const f of report.findings) {
        const line = f.glossaryLine === undefined ? '' : `, glossary line ${f.glossaryLine}`;
        lines.push(`- [${f.ruleId}] block ${f.block} (position ${f.index}, end ${f.end}; ${f.confidence} confidence${line})`);
        lines.push(`  ${f.explanation}`);
        if (f.sourceExcerpt === undefined || (f.ruleId !== 'tr-term-missing' && shown.has(f.block))) continue;
        lines.push(`  Dutch: "${f.sourceExcerpt}"`);
        if (!shown.has(f.block)) lines.push(`  French: "${f.targetExcerpt}"`);
        shown.add(f.block);
      }
    }
    lines.push('This check does not judge whether the French is idiomatic; have a reviewer who reads only the French do that.');
    if (report.aligned) return { content: [{ type: 'text', text: lines.join('\n') }] };
    // Fail closed, like the spelling word cap: a whole-text comparison is not block coverage.
    lines.splice(2, 0, `INCOMPLETE: the source has ${report.sourceBlocks} blocks and the translation has ${report.targetBlocks}; sentence counts were skipped, and the glossary and number checks ran on the whole text. Give both texts the same blocks in the same order, separated by blank lines.`);
    return { content: [{ type: 'text', text: lines.join('\n') }], isError: true };
  }
);

/**
 * get_dutch_word_details: rich lemma info from woordenlijst.org (network).
 */
tool(
  'get_dutch_word_details',
  'Get official Dutch word details from woordenlijst.org: lemma, part of speech, pronunciation, syllabification/hyphenation, diminutive forms, paradigm. Slower (network); use for individual important words, not bulk.',
  {
    word: z.string().describe('Dutch word or wordform to look up'),
  },
  async ({ word }) => {
    try {
      const d = await molex.findWordform(word);
      if (!d) {
        return {
          content: [
            {
              type: 'text',
              text: `No lemma found for "${word}" on woordenlijst.org.`,
            },
          ],
        };
      }
      const lines: string[] = [
        `${d.lemma} — ${d.label || d.partOfSpeech}`,
        `Pronunciation: ${d.pronunciation || '-'}`,
        `Hyphenation: ${d.hyphenation || '-'}`,
        `Language variant: ${d.taalvariant || '-'}`,
        `Quality mark: ${d.keurmerk ? 'yes' : 'no'}`,
      ];
      if (d.paradigm.length > 0) {
        lines.push('Paradigm:');
        for (const p of d.paradigm.slice(0, 20)) {
          lines.push(`- ${p.label}: ${p.wordform}${p.hyphenation && p.hyphenation !== p.wordform ? ` (${p.hyphenation})` : ''}`);
        }
      }
      return { content: [{ type: 'text', text: lines.join('\n') }] };
    } catch (e) {
      return {
        content: [
          {
            type: 'text',
            text: `woordenlijst.org is unavailable (${(e as Error).message}). Fall back to check_dutch_text.`,
          },
        ],
        isError: true,
      };
    }
  },
  READ_ONLY_NETWORK,
);

/**
 * validate_us_english_word: quick local yes/no + suggestions for one English word.
 */
tool(
  'validate_us_english_word',
  'Quickly check a single word locally for correct US English spelling, with suggestions. Also detect British spelling. A word outside the dictionary is not necessarily wrong.',
  {
    word: z.string().describe('Single English word'),
  },
  async ({ word }) => {
    const clean = word.trim();
    if (!/\p{L}/u.test(clean)) return EMPTY_WORD;
    if (/[\s,;:/|]/u.test(clean)) return MULTI_WORD;
    const britts = findBritticisms(clean);
    const results = await hunspellWords([clean], 'en_US');
    const r = results.get(clean);
    const parts: string[] = [];
    if (britts.length > 0) {
      parts.push(`"${clean}" is British English: use "${britts[0].american}".`);
    }
    if (r && !r.correct && britts.length === 0 && !(await acceptedEnglish([clean])).has(clean)) {
      return { content: [{ type: 'text', text: notInDictionary(clean, r.suggestions) }] };
    }
    if (!r) {
      return { content: [{ type: 'text', text: `Could not check "${clean}".` }], isError: true };
    }
    if (parts.length) return { content: [{ type: 'text', text: parts.join(' ') }] };
    return { content: [{ type: 'text', text: `"${clean}" is correct US English.` }] };
  }
);

/**
 * validate_dutch_word: quick local yes/no + suggestions for one word.
 */
tool(
  'validate_dutch_word',
  'Quickly check a single Dutch word locally for correct spelling, with suggestions for spelling errors. A word outside the dictionary is not necessarily wrong.',
  {
    word: z.string().describe('Single Dutch word'),
  },
  async ({ word }) => {
    const clean = word.trim();
    if (!/\p{L}/u.test(clean)) return EMPTY_WORD;
    if (/[\s,;:/|]/u.test(clean)) return MULTI_WORD;
    const results = await hunspellWords([clean]);
    const r = results.get(clean);
    if (!r) {
      return { content: [{ type: 'text', text: `Could not check "${clean}".` }], isError: true };
    }
    const review = r.correct ? 'correct' : await reviewDutchWord(clean);
    if (review === 'correct') {
      return { content: [{ type: 'text', text: `"${clean}" is spelled correctly.` }] };
    }
    if (review) {
      return { content: [{ type: 'text', text: `"${clean}" is written with a lowercase letter: ${review.lowercase}. A capital is correct only at the start of a sentence.` }] };
    }
    return { content: [{ type: 'text', text: notInDictionary(clean, r.suggestions) }] };
  }
);

/**
 * get_french_word_details: bundled LeXiK lexicon, Wiktionnaire only as a fallback.
 */
tool(
  'get_french_word_details',
  'Get French word details from the bundled LeXiK 1.0 lexicon (local, CC BY-SA 4.0): lemma, part of speech, gender and number, conjugation features, auxiliary and verb group, feminine and plural forms, pronunciation (IPA), syllables, liaison consonant, h aspiré, and Zipf frequency. When the lexicon has no entry, falls back to fr.wiktionary.org (network) for pronunciation, gender, and h aspiré.',
  {
    word: z.string().describe('French word or word form to look up'),
  },
  async ({ word }) => {
    const clean = word.trim();
    if (!/\p{L}/u.test(clean)) return EMPTY_WORD;
    // Full form first: c'est-à-dire and qu'en-dira-t-on are entries with their elision.
    let entries = lookupFrenchWord(clean);
    if (entries.length === 0) entries = lookupFrenchWord(stripFrenchElision(clean));
    if (entries.length > 0) return { content: [{ type: 'text', text: formatFrenchWordDetails(clean, entries) }] };
    const note = frenchLexiconAvailable() ? `No entry for "${clean}" in the bundled French lexicon (LeXiK 1.0).` : `French lexicon not available (assets/lexicon/fr-lexik.tsv.gz: ${frenchLexiconError() ?? 'not found'}).`;
    const w = await lookupWiktionaryFr(clean);
    return { content: [{ type: 'text', text: `${note}\n${formatWiktionaryFr(clean, w)}` }], isError: !w.found && !!w.error && w.error !== 'missingtitle' };
  },
  READ_ONLY_NETWORK,
);

/**
 * validate_french_word: quick local yes/no + suggestions for one word.
 */
tool(
  'validate_french_word',
  'Quickly check a single French word locally for correct spelling (Dicollecte "toutes variantes", straight or typographic apostrophe), with suggestions for spelling errors. A word outside the dictionary is not necessarily wrong.',
  {
    word: z.string().describe('Single French word'),
  },
  async ({ word }) => {
    const clean = word.trim();
    if (!/\p{L}/u.test(clean)) return EMPTY_WORD;
    if (/[\s,;:/|]/u.test(clean)) return MULTI_WORD;
    if (!dictAvailable('fr')) return { content: [{ type: 'text', text: FRENCH_DICT_MISSING }], isError: true };
    const results = await hunspellWords([clean], 'fr');
    const r = results.get(clean);
    if (!r) {
      return { content: [{ type: 'text', text: `Could not check "${clean}".` }], isError: true };
    }
    if (r.correct) {
      return { content: [{ type: 'text', text: `"${clean}" is spelled correctly.` }] };
    }
    return { content: [{ type: 'text', text: notInDictionary(clean, r.suggestions) }] };
  }
);

/**
 * Finnish tools: spelling through an installed Voikko (external process, ADR 003).
 */
const voikkoDown = (reason: string | undefined): CheckResult => ({
  content: [{ type: 'text', text: `Finnish spell check unavailable: Voikko not found (${reason ?? 'unknown reason'}). Install libvoikko and the voikko-fi dictionary; see docs/finnish.md.` }],
  isError: true,
});
const voikkoFailed = (e: unknown): CheckResult => ({
  content: [{ type: 'text', text: `Finnish spell check failed: ${e instanceof Error ? e.message : String(e)}` }],
  isError: true,
});

/** A hyphen part that needs no dictionary: one letter, digits only, or 2 to 5 capitals. */
const FI_PLAIN_PART = /^(?:\p{L}|\d+|\p{Lu}{2,5})$/u;

interface FiUnknown { word: string; suggestions: string[]; count: number; first_index: number }

/** First SUGGESTION_LIMIT unique forms in text order; the rest are listed without suggestions. */
export function plannedSuggestions(forms: string[]) {
  const unique = [...new Set(forms)];
  return { forms: unique.slice(0, SUGGESTION_LIMIT), omitted: Math.max(0, unique.length - SUGGESTION_LIMIT) };
}

/** Unknown words and hyphenated compounds to review, from Voikko's answers for the tokens. */
async function finnishFindings(tokens: Token[], text: string, covered: Array<[number, number]> = []) {
  const inCovered = covers([...covered].sort((a, b) => a[0] - b[0]));
  // Voikko accepts `esim.` and rejects `esim`: send the dot when the text has one right after the word.
  const sentOf = (t: Token) => t.clean + (text[t.index + t.word.length] === '.' && t.word === t.clean ? '.' : '');
  const results = await voikkoWords(tokens.map(sentOf), { suggestions: false });
  const rejected = tokens.filter((t) => results.get(sentOf(t))?.correct === false);
  // Offsets and lengths are counted in t.word (soft hyphens included), like t.index.
  const parts = (t: Token) => {
    const out: Array<{ part: string; offset: number; length: number }> = [];
    const lead = t.word.length - t.word.replace(/^['’]+/, '').length;
    let offset = lead;
    for (const raw of t.word.slice(lead).replace(/['’]+$/, '').split('-')) {
      const part = raw.replace(/\u00AD/g, '');
      if (part && !FI_PLAIN_PART.test(part)) out.push({ part, offset, length: raw.length });
      offset += raw.length + 1;
    }
    return out;
  };
  const hyphenated = rejected.filter((t) => t.clean.includes('-'));
  const partResults = hyphenated.length
    ? await voikkoWords(hyphenated.flatMap((t) => parts(t).map((p) => p.part)), { suggestions: false })
    : new Map<string, VoikkoWord>();
  // One entry per occurrence that is still listed; suggestions are asked only for
  // the first SUGGESTION_LIMIT unique forms (hyphen parts included).
  const units: Array<{ kind: 'unknown' | 'review'; word: string; form: string; index: number }> = [];
  for (const t of rejected) {
    if (inCovered(t.index, t.index + t.word.length)) continue;
    // A token Voikko never saw (too long) is unknown, not a compound whose parts passed.
    if (!t.clean.includes('-') || !canSendToVoikko(sentOf(t))) {
      units.push({ kind: 'unknown', word: t.clean, form: sentOf(t), index: t.index });
      continue;
    }
    const bad = parts(t).filter((p) => partResults.get(p.part)?.correct === false);
    const badVisible = bad.filter((p) => !inCovered(t.index + p.offset, t.index + p.offset + p.length));
    if (bad.length === 0) units.push({ kind: 'review', word: t.clean, form: sentOf(t), index: t.index });
    for (const p of badVisible) units.push({ kind: 'unknown', word: p.part, form: p.part, index: t.index + p.offset });
  }
  const { forms: suggestedForms, omitted: suggestionsOmitted } = plannedSuggestions(units.map((u) => u.form));
  const sugResults = suggestedForms.length
    ? await voikkoWords(suggestedForms, { suggestions: true })
    : new Map<string, VoikkoWord>();
  const sugOf = (u: { word: string; form: string }) => {
    const sug = sugResults.get(u.form)?.suggestions ?? [];
    return u.form.endsWith('.') ? sug.map((s) => (s.endsWith('.') ? s.slice(0, -1) : s)) : sug;
  };
  const unknown = new Map<string, FiUnknown>();
  const review = new Map<string, FiUnknown>();
  const add = (map: Map<string, FiUnknown>, word: string, suggestions: string[], index: number) => {
    const e = map.get(word) ?? { word, suggestions, count: 0, first_index: index };
    e.count++;
    map.set(word, e);
  };
  for (const u of units) {
    add(u.kind === 'unknown' ? unknown : review, u.word, sugOf(u), u.index);
  }
  const order = (m: Map<string, FiUnknown>) => [...m.values()].sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
  return { unknown: order(unknown), review: order(review), suggestionsOmitted };
}

/** Keyword noun strings (src/noun-string-fi.ts): morphology for the words of each adjacent pair, then a verified genitive for the suggestion. */
async function finnishNounStrings(text: string, protectedTerms?: string[]) {
  const pairs = nounStringPairs(text, protectedTerms ?? []);
  if (pairs.length === 0) return [];
  const analyses = await voikkoWords([...new Set(pairs.flatMap((p) => [p.first, p.second]))], { morphology: true });
  const hits = findNounStrings(text, analyses, { protectedTerms });
  if (hits.length === 0) return hits;
  const firsts = pairs.filter((p) => hits.some((h) => h.index === p.firstIndex)).map((p) => p.first);
  const candidates = new Map(firsts.flatMap((w) => { const c = genitiveCandidate(w); return c ? [[w, c] as const] : []; }));
  const checked = candidates.size ? await voikkoWords([...candidates.values()], { morphology: true }) : new Map<string, VoikkoWord>();
  const genitives = new Map<string, string>();
  for (const [w, c] of candidates) {
    const g = verifiedGenitive(w, checked.get(c));
    if (g) genitives.set(w.toLowerCase(), g);
  }
  return findNounStrings(text, analyses, { protectedTerms, genitives });
}

/** A name left uninflected before a noun (src/name-compound-fi.ts): morphology for each name, noun, and following word. */
async function finnishNameCompounds(text: string, protectedTerms?: string[]) {
  const cands = nameCandidates(text, protectedTerms ?? []);
  if (cands.length === 0) return [];
  const words = new Set(cands.flatMap((c) => [c.protectedTerm ? (c.inflectedTerm ? [c.inflectedTerm] : []) : [c.name], [c.noun], c.next ? [c.next] : []].flat()));
  const analyses = await voikkoWords([...words], { morphology: true });
  return findNameCompounds(text, analyses, { protectedTerms });
}

/**
 * check_finnish_text: spell-check for Finnish text (Voikko).
 */
tool(
  'check_finnish_text',
  'Spell-check Finnish text locally with Voikko (libvoikko with the voikko-fi dictionary, installed separately and run as an external process). Returns unknown words with suggestions and exact positions. Case endings after a colon (EU:n, USA:ssa, 5:een), abbreviations with a dot (esim.), compounds with a hyphen (linja-auto, 24-vuotias), and apostrophes (vaa\'an) are handled; a hyphenated compound whose parts are all known but that Voikko does not accept as written is listed separately for review. Also reports rule findings: fixed expressions written as one word, spaces before % and units, decimal comma, clock times, calendar capitals, colon before case endings, abbreviation periods, number compounds, and comma before että/jotta/koska, with Kielitoimiston ohjepankki (Kotus) sources, keyword strings of two nouns side by side in the nominative (Pizzeria verkkotilaus; Finnish needs a genitive or a compound: Pizzerian verkkotilaus), and a name left uninflected before a noun (GloriaFood asiakaslista; Finnish needs a hyphen or an inflected name: GloriaFood-asiakaslista), reported as medium-confidence review hints. Grammar findings come from the Voikko grammar checker (a small measured set of error codes: duplicate words, negative verb mismatches, wrong infinitive forms, spacing before punctuation, and similar) and are review hints, not verdicts; the report\'s Grammar line says whether it ran. Mark brand or product names with protected_terms. If Voikko is not installed the tool returns an error that says so.' + SPELL_LIMITS,
  {
    text: z.string().optional().describe('The Finnish text to check (or pass path)'),
    ...sourceSchema,
    context: z.string().optional().describe('Optional label, e.g. "etusivu"'),
    protected_terms: PROTECTED_TERMS_SCHEMA.describe('Case-sensitive names or titles (up to 100; horizontal whitespace may vary). Words inside an occurrence, also with a case ending (Acmella), are not reported as unknown; grammar findings on the term are skipped.'),
    terms_path: TERMS_PATH_SCHEMA,
    grammar: z.enum(['auto', 'off']).optional().describe('Grammar findings from the Voikko grammar checker: "auto" (default) or "off"'),
  },
  withInput(async ({ text, context, protected_terms, grammar = 'auto' }) => {
    const status = await voikkoStatus();
    if (!status.available) return voikkoDown(status.reason);
    const { tokens, truncatedAt, protectedSkipped, protectedSpans } = await spellTokens(text, protected_terms, 'fi');
    let rules = findFinnishSpellingIssues(text, { protectedTerms: protected_terms });
    let gram: Awaited<ReturnType<typeof findFinnishGrammarIssues>> | null;
    try {
      rules = [...rules, ...(await finnishNounStrings(text, protected_terms)), ...(await finnishNameCompounds(text, protected_terms))].sort((a, b) => a.index - b.index || a.ruleId.localeCompare(b.ruleId));
      gram = grammar === 'off' ? null : await findFinnishGrammarIssues(text, { protectedTerms: protected_terms });
    } catch (e) {
      return voikkoFailed(e);
    }
    // Our own rules explain a span first; drop grammar findings that overlap them.
    const grammarIssues = (gram?.issues ?? []).filter((g) => !rules.some((r) => g.index < r.end && r.index < g.end));
    // A protected term can be one part of a hyphenated compound (GloriaFood-vaihtoehto): the whole
    // token is checked, but a part inside a protected span is never reported.
    const covered: Array<[number, number]> = [
      ...protectedSpans,
      ...rules.map((r) => [r.index, r.end] as [number, number]),
      ...grammarIssues.filter((g) => g.ruleId === 'fi-grammar-autocorrect-pair').map((g) => [g.index, g.end] as [number, number]),
    ];
    let found: Awaited<ReturnType<typeof finnishFindings>>;
    try {
      found = await finnishFindings(tokens, text, covered);
    } catch (e) {
      return voikkoFailed(e);
    }
    const { unknown, review, suggestionsOmitted } = found;
    const lines: string[] = [`Finnish spell check (Voikko ${status.version ?? 'unknown'}, dictionary ${status.dictionary}, external process, local)`];
    if (context) lines.push(`Context: ${context}`);
    lines.push(`${tokens.length} words checked, ${unknown.length} unknown words${review.length ? `, ${review.length} hyphenated compounds to review` : ''}.`);
    lines.push(`${rules.length} rule findings (selected patterns; review before changing text).`);
    if (!gram) lines.push('Grammar: off.');
    else if (gram.status === 'ok') lines.push(`Grammar: Voikko grammar checker (external process; selected error codes), ${grammarIssues.length} findings.`);
    else lines.push(`Grammar: not checked (${gram.detail}).`);
    if (protectedSkipped > 0) lines.push(`${protectedSkipped} words skipped inside protected terms.`);
    lines.push(`Not checked: ${gram?.status === 'ok' ? 'most agreement errors' : 'grammar'}, missing words, word choice, and literal translations.`);
    if (unknown.length === 0 && rules.length === 0 && review.length === 0 && grammarIssues.length === 0) {
      lines.push('OK: no unknown words, rule findings, or grammar findings found.');
    } else if (unknown.length === 0) {
      lines.push('No unknown words found.');
    } else {
      lines.push(UNKNOWN_WORDS_HEADING);
      for (const f of unknown) {
        const sug = f.suggestions.length ? f.suggestions.join(', ') : '(none)';
        lines.push(`- ${truncate(f.word, 80)}${f.count > 1 ? ` [${f.count}x]` : ''} → ${sug} (position ${f.first_index})`);
      }
    }
    if (review.length > 0) {
      lines.push('Hyphenated compounds to review (each part is a known word; Voikko does not accept the compound as written):');
      for (const f of review) {
        const sug = f.suggestions.length ? f.suggestions.join(', ') : '(none)';
        lines.push(`- ${truncate(f.word, 80)}${f.count > 1 ? ` [${f.count}x]` : ''} → ${sug} (position ${f.first_index})`);
      }
    }
    ruleLines(lines, rules);
    ruleLines(lines, grammarIssues.slice(0, GRAMMAR_LIMIT), 'Grammar findings (Voikko grammar checker; review hints, not verdicts):');
    if (grammarIssues.length > GRAMMAR_LIMIT) lines.push(`- ...and ${grammarIssues.length - GRAMMAR_LIMIT} more grammar findings (check the text in ranges to see them).`);
    return spellLimitNote(lines, truncatedAt, suggestionsOmitted);
  })
);

/**
 * validate_finnish_word: quick local yes/no + suggestions for one word.
 */
tool(
  'validate_finnish_word',
  'Quickly check a single Finnish word locally with Voikko (installed separately, external process) for correct spelling, with suggestions for spelling errors. A word outside the dictionary is not necessarily wrong. Accepts case endings after a colon (EU:n), hyphenated compounds (linja-auto), and apostrophes (vaa\'an).',
  {
    word: z.string().describe('Single Finnish word'),
  },
  async ({ word }) => {
    const clean = word.trim().replace(/\u00AD/g, '');
    if (!/\p{L}/u.test(clean)) return EMPTY_WORD;
    if (/[\s,;/|]/u.test(clean)) return MULTI_WORD;
    const status = await voikkoStatus();
    if (!status.available) return voikkoDown(status.reason);
    let r: VoikkoWord | undefined;
    try {
      r = (await voikkoWords([clean], { suggestions: true })).get(clean);
    } catch (e) {
      return voikkoFailed(e);
    }
    const via = `(Voikko ${status.version ?? 'unknown'}, dictionary ${status.dictionary})`;
    if (!r) return { content: [{ type: 'text', text: `Could not check "${clean}".` }], isError: true };
    if (r.correct) return { content: [{ type: 'text', text: `"${clean}" is spelled correctly. ${via}` }] };
    return { content: [{ type: 'text', text: `${notInDictionary(clean, r.suggestions)} ${via}` }] };
  }
);

/**
 * get_finnish_word_details: Voikko morphology, hyphenation, and Zipf frequency.
 */
tool(
  'get_finnish_word_details',
  'Get Finnish word details locally from Voikko (installed separately, external process): spelling, hyphenation, and every morphological analysis (base form, word class, case, number, person, mood, tense, participle, possessive suffix, comparison, compound parts), plus Zipf frequency from the bundled OpenSubtitles2018 top-50k table. An unknown word gets suggestions only.',
  {
    word: z.string().describe('Finnish word or word form to look up'),
  },
  async ({ word }) => {
    const clean = word.trim().replace(/\u00AD/g, '');
    if (!/\p{L}/u.test(clean)) return EMPTY_WORD;
    if (/[\s,;/|]/u.test(clean)) return MULTI_WORD;
    const status = await voikkoStatus();
    if (!status.available) return voikkoDown(status.reason);
    try {
      const r = (await voikkoWords([clean], { suggestions: true, morphology: true })).get(clean);
      if (!r) return { content: [{ type: 'text', text: `Could not check "${clean}".` }], isError: true };
      let hyphenation: string | null = null;
      if (r.correct) {
        const parts = (await voikkoHyphenate([clean])).get(clean) ?? [clean];
        hyphenation = parts.map((p, i) => (i > 0 && !p.startsWith('-') ? `-${p}` : p)).join('');
      }
      const baseForm = baseFormOf(clean, new Map([[clean, r]])) ?? null;
      const text = formatFinnishWordDetails({
        word: clean, version: status.version, dictionary: status.dictionary, correct: r.correct, suggestions: r.suggestions,
        analyses: r.analyses, hyphenation, zipfForm: getZipf(clean, 'fi'), zipfBase: baseForm ? getZipf(baseForm, 'fi') : null, baseForm,
      });
      return { content: [{ type: 'text', text }] };
    } catch (e) {
      return voikkoFailed(e);
    }
  }
);

// 9: the 90th percentile of 215 Finnish texts in 7 genres (9.00; tests/eval/b1-fi-corpus.ts, 2026-12-07).
const NOMINALIZATION_HIGH_FI = 9;

/** Finnish B1 proxies: jargon/wordy/hidden/filler/idiom hits with the rule basis tag. */
function fiHitLine(lines: string[], h: B1HitFi): void {
  lines.push(`- "${h.matched}" → ${h.plain} [${h.basis}] (position ${h.index})${h.note ? ` — ${h.note}` : ''}`);
}

/**
 * check_finnish_b1_text: deterministic plain-language (B1) proxies for Finnish
 * text (Voikko). Same structure and output shape as check_french_b1_text.
 */
tool(
  'check_finnish_b1_text',
  'Check Finnish text for B1-level plain-language proxies: readability (Wiio index, 1968, a long-word index on a school-year scale; long words counted on base forms from Voikko), sentence and paragraph length, passive voice (Voikko morphology; review flags, not verdicts), administrative jargon and wordy phrases with plain Finnish replacements, hidden verbs (suorittaa tarkastus → tarkastaa), filler words, idioms, the passive -ttaessa form (noudettaessa), the loan preposition "per" (2 % per tilaus), third-person references to the reader, stacked second-person possessive suffixes (-si; possessive_stack_min) and redundant "sinun", and sinä/te address-form consistency. Rare-word flags come from a Zipf frequency table (OpenSubtitles2018 top 50k, spoken-language bias); a word is known when either the form or its base form is in the table. Wiio needs a local Voikko (libvoikko and the voikko-fi dictionary, installed separately, external process). These are deterministic proxies, not a validated B1 verdict. Use together with check_finnish_text (spelling) for complete language review.' + FILE_LIMITS,
  {
    text: z.string().optional().describe('The Finnish text to check (or pass path)'),
    ...sourceSchema,
    context: z.string().optional().describe('Optional label, e.g. "etusivu"'),
    max_sentence_words: z.number().int().positive().optional().describe('Flag sentences above this many words (default 20)'),
    warn_sentence_words: z.number().int().positive().optional().describe('Warn from this many words per sentence (default 15)'),
    max_para_words: z.number().int().positive().optional().describe('Flag paragraphs above this many words (default 150)'),
    wiio_max: z.number().min(0).max(20).optional().describe('Wiio school-year target for the B1 band (default 10). Texts at or under it are B1 or easier.'),
    voice: z.enum(['sinä', 'te', 'sina']).optional().describe('Expected address form (default sinä; sina accepted as the ASCII spelling)'),
    rare_word_zipf_max: z.number().optional().describe('Flag known words with a Zipf frequency below this value as rare/difficult (default 3.25; the lowest value in the Finnish table is 3.05). Zipf table: top 50k Finnish forms from OpenSubtitles2018 (spoken-language bias); the table holds inflected forms and base forms come from Voikko; both absent = never flagged.'),
    compound_parts_min: z.number().int().min(1).optional().describe('Flag compounds with at least this many parts (default 3)'),
    possessive_stack_min: z.number().int().min(2).optional().describe(`Report a sentence with at least this many words that carry a second-person possessive suffix (-si: asiakkaasi, tilaussivustollasi) (default ${POSSESSIVE_STACK_DEFAULT}). A word with a noun and a verb reading (nimesi) counts only right after "sinun".`),
  },
  withInput(async ({ text, context, max_sentence_words, warn_sentence_words, max_para_words, wiio_max, voice = 'sinä', rare_word_zipf_max, compound_parts_min, possessive_stack_min }) => {
    try {
      const status = await voikkoStatus();
      const available = status.available;
      const { sentences, paragraphs } = analyzeProse(text, 'fi');
      const paraWordCounts = paragraphs.map((p) => wordTokens(p.text, 'fi').length);
      const warnAt = warn_sentence_words ?? 15;
      const flagAt = max_sentence_words ?? 20;
      const maxPara = max_para_words ?? 150;
      const wiioMax = wiio_max ?? 10;
      const partsMin = compound_parts_min ?? 3;
      const rareMax = rare_word_zipf_max ?? RARE_ZIPF_DEFAULT_FI;
      const voiceExpected: VoiceFi = voice === 'sina' ? 'sinä' : voice;

      let analyses: Map<string, VoikkoWord> | undefined;
      if (available) {
        const unique = [...new Set(sentences.flatMap((s) => s.words.map((w) => w.clean)))];
        analyses = await voikkoWords(unique, { morphology: true });
      }
      // Voikko knows a proper name only as written, so the Wiio lookup (and only it) falls back on the written form.
      let writtenAnalyses = new Map<string, VoikkoWord>();
      let written = new Map<string, string>();
      if (available) {
        written = writtenFormsWithoutAnalysis(sentences, analyses!);
        if (written.size > 0) writtenAnalyses = await voikkoWords([...written.values()], { morphology: true });
      }
      const wiioBase = available ? (word: string) => baseFormOf(word, analyses!) ?? baseFormOf(written.get(word) ?? '', writtenAnalyses) : undefined;
      const bases = available ? (word: string) => baseFormsOf(word, analyses!) : undefined;
      const ruleHits = available
        ? [...findB1RuleHitsFi(text, sentences, analyses!), ...findPassiveTemporalFi(sentences, analyses!), ...findPerFi(sentences)].sort((a, b) => a.index - b.index)
        : null;

      const stats = computeReadability(sentences, paraWordCounts, {
        maxSentenceWords: max_sentence_words,
        warnSentenceWords: warn_sentence_words,
        maxParaWords: max_para_words,
      }, 'fi', wiioBase);

      const lines: string[] = [`Finnish B1 plain-language check (B1 proxies, not a validated B1 verdict)`];
      if (context) lines.push(`Context: ${context}`);
      lines.push('');
      lines.push(`Readability:`);
      if (!available) {
        lines.push(`- Wiio index: skipped (Voikko not found: ${status.reason ?? 'unknown reason'})`);
      } else if (stats.wiio !== null) {
        lines.push(`- Wiio index: ${stats.wiio} (band: ${wiioBand(stats.wiio, wiioMax)}; B1 target up to ${wiioMax}; school-year scale; long words counted on base forms from Voikko)`);
      } else {
        lines.push(`- Wiio index: n/a (sample below 50 words / fewer than 3 sentences; formulas unstable on short samples)`);
      }
      lines.push(`- Words: ${stats.wordCount}, sentences: ${stats.sentenceCount}, avg ${stats.avgSentenceLength} words/sentence`);
      lines.push(`- Sentences over ${warnAt} words: ${stats.longSentences + stats.veryLongSentences} (${stats.veryLongSentences} over ${flagAt})`);
      const longest = sentences
        .filter((s) => s.words.length > flagAt)
        .sort((a, b) => b.words.length - a.words.length)
        .slice(0, 5);
      for (const s of longest) {
        lines.push(`  - ${s.words.length} words: "${truncate(s.text, 90)}" (position ${s.start})`);
      }
      lines.push(`- Long words (>=${stats.longWordSyllables} syllables): ${Math.round(stats.longWordShare * 100)}% of word forms (surface forms; the Wiio index counts base forms)`);
      lines.push(`- Paragraphs: ${stats.paraCount} (${stats.longParas} over ${maxPara} words)`);

      // 2: passive voice
      lines.push('');
      lines.push(`Passive voice (Voikko morphology; review flags, not verdicts):`);
      if (!available) {
        lines.push(`skipped (Voikko not found)`);
      } else {
        const { hits, sentencesWithPassive } = detectPassivesFi(sentences, analyses!);
        const pct = stats.sentenceCount > 0 ? Math.round((sentencesWithPassive / stats.sentenceCount) * 100) : 0;
        lines.push(`- Sentences with a passive: ${sentencesWithPassive} of ${stats.sentenceCount} (${pct}%)`);
        for (const p of hits.slice(0, 15)) {
          lines.push(`- "${p.word}" [${p.kind}, ${p.confidence}] — "${truncate(p.sentenceText, 90)}" (position ${p.index})`);
        }
        if (hits.length > 15) lines.push(`- ...and ${hits.length - 15} more`);
        if (hits.length === 0) lines.push(`- None detected.`);
        lines.push(`  Finnish uses the passive widely; in instructions, direct address is easier to follow.`);
      }

      // 3: plain-language rule hits
      lines.push('');
      lines.push(`Jargon and officialese (plain alternatives):`);
      if (!available) {
        lines.push(`skipped (Voikko not found)`);
      } else {
        const hits = ruleHits!;
        const byCat = (c: string) => hits.filter((h) => h.category === c);
        const jargon = byCat('jargon');
        if (jargon.length === 0) {
          lines.push(`- None found.`);
        } else {
          for (const h of jargon.slice(0, 20)) fiHitLine(lines, h);
          if (jargon.length > 20) lines.push(`- ...and ${jargon.length - 20} more`);
        }
        const wordy = byCat('wordy');
        if (wordy.length > 0) {
          lines.push('');
          lines.push(`Wordy phrases:`);
          for (const h of wordy.slice(0, 10)) fiHitLine(lines, h);
          if (wordy.length > 10) lines.push(`- ...and ${wordy.length - 10} more`);
        }
        const hidden = byCat('hidden-verb');
        if (hidden.length > 0) {
          lines.push('');
          lines.push(`Hidden verbs (use the verb, not the noun):`);
          for (const h of hidden.slice(0, 10)) fiHitLine(lines, h);
          if (hidden.length > 10) lines.push(`- ...and ${hidden.length - 10} more`);
        }
        const fillers = byCat('filler');
        if (fillers.length > 0) {
          lines.push('');
          lines.push(`Filler words:`);
          for (const h of fillers.slice(0, 10)) fiHitLine(lines, h);
          if (fillers.length > 10) lines.push(`- ...and ${fillers.length - 10} more`);
        }
        const idioms = byCat('idiom');
        if (idioms.length > 0) {
          lines.push('');
          lines.push(`Idioms and metaphors (consider plain phrasing for readers of Finnish as a second language):`);
          for (const h of idioms.slice(0, 10)) fiHitLine(lines, h);
          if (idioms.length > 10) lines.push(`- ...and ${idioms.length - 10} more`);
        }
      }

      // 4: word frequency
      if (!available) {
        lines.push('');
        lines.push(`Word frequency (Zipf, OpenSubtitles2018 — spoken-language bias, top 50k table):`);
        lines.push(`skipped (Voikko not found)`);
      } else {
        rareWordLines(lines, text, 'fi', rareMax, bases);
      }

      // 5: nominalizations
      lines.push('');
      lines.push(`Nominalization density:`);
      if (!available) {
        lines.push(`skipped (Voikko not found)`);
      } else {
        const nomHits = findNominalizationsFi(sentences, analyses!).hits;
        const per100 = stats.wordCount > 0 ? Math.round((nomHits.length / stats.wordCount) * 1000) / 10 : 0;
        lines.push(`- ${per100} per 100 words${per100 > NOMINALIZATION_HIGH_FI ? ' (high — prefer verbs over nouns)' : ''} (-minen forms and nouns derived with -us/-ys, -u/-y, -nta, -nti, -to/-tö; property nouns such as mahdollisuus count too; compounds excluded)`);
        const counts = new Map<string, number>();
        for (const h of nomHits) counts.set(h.word, (counts.get(h.word) ?? 0) + 1);
        const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
        if (top.length > 0) lines.push(`  Top: ${top.map(([w, c]) => `${w} (${c}x)`).join(', ')}`);
        for (const h of nomHits.slice(0, 5)) {
          lines.push(`- "${h.word}" [${h.kind}] (position ${h.index})`);
        }
      }

      // 6: long compounds
      lines.push('');
      lines.push(`Long compounds (>= ${partsMin} parts):`);
      if (!available) {
        lines.push(`skipped (Voikko not found)`);
      } else {
        const compoundHits = findLongCompoundsFi(sentences, analyses!, partsMin).hits;
        const per100 = stats.wordCount > 0 ? Math.round((compoundHits.length / stats.wordCount) * 1000) / 10 : 0;
        lines.push(`- ${compoundHits.length} (${per100} per 100 words)`);
        for (const h of compoundHits.slice(0, 10)) {
          lines.push(`- "${h.word}" (${h.parts} parts) (position ${h.index})`);
        }
        if (compoundHits.length > 10) lines.push(`- ...and ${compoundHits.length - 10} more`);
      }

      // 7: reader address
      lines.push('');
      lines.push(`Reader address:`);
      if (!available) {
        lines.push(`skipped (Voikko not found)`);
      } else {
        const readers = ruleHits!.filter((h) => h.category === 'reader-reference');
        if (readers.length === 0) {
          lines.push(`- no third-person references to the reader found.`);
        } else {
          const counts = new Map<string, number>();
          for (const h of readers) {
            const k = h.matched.toLowerCase();
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
          const refs = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([w, c]) => `${w} (${c}x)`).join(', ');
          lines.push(`- third-person references to the reader ${readers.length}x (first at position ${readers[0].index}): ${refs} — address the reader as "${voiceExpected}" where they are the audience.`);
        }
      }

      // 7b: possessive suffixes
      lines.push('');
      lines.push(`Possessive suffixes (-si):`);
      if (!available) {
        lines.push(`skipped (Voikko not found)`);
      } else {
        const poss = analyzePossessiveStackFi(sentences, analyses!, possessive_stack_min ?? POSSESSIVE_STACK_DEFAULT);
        lines.push(`- ${poss.total} words with a second-person possessive suffix; ${poss.stacks.length} sentence(s) with ${poss.min} or more; ${poss.redundant.length} "sinun" + possessive pair(s).`);
        for (const h of poss.stacks.slice(0, 5)) {
          lines.push(`- ${h.count} in one sentence: ${h.words.join(', ')} (position ${h.index}) — Finnish copy often needs no -si on every noun ("asiakas" instead of "asiakkaasi").`);
        }
        for (const h of poss.redundant.slice(0, 5)) {
          lines.push(`- "${h.matched}" (position ${h.index}) — the suffix already says "your"; "sinun" is redundant unless it stresses the owner.`);
        }
        if (poss.stacks.length > 5) lines.push(`- ...and ${poss.stacks.length - 5} more sentence(s)`);
        if (poss.redundant.length > 5) lines.push(`- ...and ${poss.redundant.length - 5} more pair(s)`);
        lines.push(`  Hint only: a proxy for heavy, translated-sounding address, not a verdict.`);
      }

      // 8: voice consistency
      lines.push('');
      lines.push(`Voice consistency:`);
      if (!available) {
        lines.push(`skipped (Voikko not found)`);
      } else {
        const { hits: voiceHits, singularCount, pluralCount } = analyzeVoiceFi(sentences, analyses!, voiceExpected);
        const wrong: VoiceFi = voiceExpected === 'sinä' ? 'te' : 'sinä';
        const right = voiceExpected;
        const wrongCount = wrong === 'te' ? pluralCount : singularCount;
        const rightCount = wrong === 'te' ? singularCount : pluralCount;
        const wrongHits = voiceHits; // deviating forms, in text order
        const wrongCounts = new Map<string, number>();
        for (const h of wrongHits) wrongCounts.set(h.word, (wrongCounts.get(h.word) ?? 0) + 1);
        const wrongTop = [...wrongCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
        const forms = (top: Array<[string, number]>) => top.map(([w, c]) => `${w} (${c}x)`).join(', ');
        const firstWrong = wrongHits[0]?.index;
        if (wrongCount > 0 && rightCount > 0) {
          lines.push(`- MIXED (expected ${voiceExpected}): ${wrong}-forms ${wrongCount}x at position ${firstWrong} (${forms(wrongTop)}), ${right}-forms ${rightCount}x — pick one address form.`);
        } else if (wrongCount > 0) {
          lines.push(`- ${wrong}-forms used ${wrongCount}x (expected ${voiceExpected}), first at position ${firstWrong}: ${forms(wrongTop)} — address the reader with "${voiceExpected}".`);
        } else {
          lines.push(`- OK (expected ${voiceExpected}; ${voiceExpected}-forms ${rightCount}x, ${wrong}-forms 0x).`);
        }
        for (const h of wrongHits.slice(0, 10)) {
          lines.push(`- "${h.word}" (position ${h.index})`);
        }
        lines.push(`  te is the plural or the formal "you"; the tool cannot tell which.`);
      }

      return { content: [{ type: 'text', text: lines.join('\n') }] };
    } catch (e) {
      return {
        content: [{ type: 'text', text: `B1 check failed: ${(e as Error).message}` }],
        isError: true,
      };
    }
  })
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

export { main };
