// MCP-level tests for the Finnish tools, run against the SOURCE server (src/cli.ts)
// through the SDK stdio client with a scrubbed environment. Voikko is the fake CLI
// that replays tests/fixtures/voikko/recorded.json (see tests/helpers/fake-voikko).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { formatAnalysis, formatFinnishWordDetails } from '../src/word-details-fi.js';

const client = new Client({ name: 'finnish-test', version: '1.0.0' });
const dir = mkdtempSync(path.join(tmpdir(), 'langmcp-fi-'));

async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Array<{ type: string; text?: string }>)
    .filter((i) => i.type === 'text').map((i) => i.text).join('\n');
  return { text, isError: result.isError === true };
}
const spell = (text: string, extra: Record<string, unknown> = {}) => call('check_finnish_text', { text, grammar: 'off', ...extra });

describe('Finnish tools over MCP (scrubbed env, fake Voikko)', { timeout: 120000 }, () => {
  before(async () => {
    const env: Record<string, string> = {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      LANGUAGE_MCP_VOIKKO_BIN_DIR: path.resolve(__dirname, 'helpers', 'fake-voikko'),
      LANGUAGE_MCP_GRAMMALECTE: 'off',
    };
    if (process.env.LANGUAGE_MCP_VOIKKO_RECORD) env.LANGUAGE_MCP_VOIKKO_RECORD = process.env.LANGUAGE_MCP_VOIKKO_RECORD;
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      stderr: 'pipe',
      env,
    }));
  });
  after(async () => {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('registers the three Finnish tools with their parameters', async () => {
    const tools = (await client.listTools()).tools;
    const props = (n: string) => Object.keys((tools.find((t) => t.name === n)!.inputSchema as { properties: object }).properties).sort();
    for (const n of ['check_finnish_text', 'validate_finnish_word', 'get_finnish_word_details']) assert.ok(tools.some((t) => t.name === n), n);
    for (const p of ['text', 'path', 'start', 'end', 'expected_sha256', 'context', 'protected_terms', 'grammar']) assert.ok(props('check_finnish_text').includes(p), p);
    assert.deepEqual(props('validate_finnish_word'), ['word']);
    assert.deepEqual(props('get_finnish_word_details'), ['word']);
  });

  describe('check_finnish_text', () => {
    it('reports clean text as OK with the Voikko header', async () => {
      const r = await spell('Kissa istuu talossa.');
      assert.ok(!r.isError, r.text);
      assert.match(r.text, /^Finnish spell check \(Voikko [\d.]+, dictionary fi-x-standard, external process, local\)/);
      assert.match(r.text, /3 words checked, 0 unknown words\./);
      assert.match(r.text, /Grammar: off\./);
      assert.match(r.text, /OK: no unknown words/);
    });

    it('finds an unknown word with suggestions and its exact position', async () => {
      const text = 'Kissa istuu kisssa talossa.';
      const r = await spell(text);
      assert.match(r.text, /1 unknown words/);
      assert.match(r.text, /- kisssa → kissa(?:, [^(]*)? \(position 12\)/);
      assert.equal(text.indexOf('kisssa'), 12);
    });

    it('accepts esim. with its dot and reports esim without it', async () => {
      const text = 'Tämä on esim. kissa. Sitten esim kissa.';
      const r = await spell(text);
      assert.match(r.text, /1 unknown words/);
      assert.match(r.text, /- esim → [^\n]*\(position 28\)/);
      assert.equal(text.lastIndexOf('esim'), 28);
    });

    it('drops the sentence dot from suggestions and reports the clean form', async () => {
      const r = await spell('Kissa istuu kisssa.');
      assert.match(r.text, /- kisssa → kissa(?:, [^(.]*)? \(position 12\)/);
      assert.doesNotMatch(r.text, /kisssa\./);
    });

    it('does not report case endings, hyphenated compounds, or apostrophes', async () => {
      const r = await spell("EU:n ja USA:ssa sekä 5:een ja 25 %:n, 24-vuotias linja-auto vaa'an kissa.");
      assert.ok(!r.isError, r.text);
      assert.match(r.text, /0 unknown words/);
      assert.match(r.text, /OK: no unknown words/);
    });

    it('does not report an HTML entity', async () => {
      const r = await spell('Kissa&nbsp;istuu talossa.');
      assert.match(r.text, /0 unknown words/);
    });

    it('reports only the unknown part of a hyphenated token, at its own position', async () => {
      const text = 'Käytä Finna-palvelussa nyt.';
      const r = await spell(text);
      assert.match(r.text, /1 unknown words/);
      assert.match(r.text, /- Finna → [^\n]*\(position 6\)/);
      assert.doesNotMatch(r.text, /- Finna-palvelussa/);
      assert.doesNotMatch(r.text, /Hyphenated compounds to review/);
    });

    it('lists a hyphenated token with known parts under the review heading', async () => {
      const r = await spell('Tämä on sähkö-auto nyt.');
      assert.match(r.text, /0 unknown words, 1 hyphenated compounds to review\./);
      assert.match(r.text, /Hyphenated compounds to review \(each part is a known word; Voikko does not accept the compound as written\):\n- sähkö-auto → sähköauto/);
      assert.doesNotMatch(r.text, /^OK:/m);
    });

    it('does not report a protected term that is one part of a hyphenated compound', async () => {
      const r = await spell('Tilaa GloriaFood-vaihtoehto ilman kuukausimaksua.', { protected_terms: ['GloriaFood'] });
      assert.doesNotMatch(r.text, /GloriaFood →/);
      assert.match(r.text, /0 unknown words/);
    });
    it('still reports a misspelled part next to a protected term', async () => {
      const r = await spell('Tilaa GloriaFood-vaihtoehdo ilman kuukausimaksua.', { protected_terms: ['GloriaFood'] });
      assert.doesNotMatch(r.text, /GloriaFood →/);
      assert.match(r.text, /vaihtoehdo →/);
    });
    it('skips protected terms and says so', async () => {
      const r = await spell('Zorbex Pro istuu kisssa.', { protected_terms: ['Zorbex Pro'] });
      assert.match(r.text, /2 words skipped inside protected terms/);
      assert.match(r.text, /- kisssa/);
      assert.doesNotMatch(r.text, /- Zorbex/);
    });

    it('reports a hyphen part after a soft hyphen at its real offset', async () => {
      const text = 'linja\u00ADauto-kisssa ajoi.';
      const r = await spell(text);
      assert.match(r.text, /- kisssa → [^\n]*\(position 11\)/);
      assert.equal(text.indexOf('kisssa'), 11);
    });

    it('prints a very long word truncated, as an unknown word', async () => {
      const r = await spell(`Kissa ${'a'.repeat(300)} istuu.`);
      assert.match(r.text, /^- a{70,79}… → \(none\) \(position 6\)$/m);
      assert.doesNotMatch(r.text, /a{100}/);
    });

    it('lists a hyphenated token that could not be sent to Voikko as unknown, not as a compound to review', async () => {
      const r = await spell(`Kissa ${'a-'.repeat(200)}a istuu.`);
      assert.match(r.text, /1 unknown words\./);
      assert.doesNotMatch(r.text, /Hyphenated compounds to review/);
      assert.doesNotMatch(r.text, /(?:a-){40}/);
    });

    it('prints context and the Input line with input_sha256', async () => {
      const text = 'Kissa istuu talossa.';
      const r = await spell(text, { context: 'etusivu' });
      assert.match(r.text, /^Finnish spell check/);
      assert.match(r.text, /Context: etusivu/);
      const sha = createHash('sha256').update(text).digest('hex');
      assert.match(r.text, new RegExp(`Input: inline text, 20 code points, input_sha256 ${sha}`));
    });

    it('reads a file with an expected hash (UTF-16 positions)', async () => {
      const file = path.join(dir, 'sivu.md');
      const content = '😀 Kissa istuu kisssa.\n';
      writeFileSync(file, content);
      const sha = createHash('sha256').update(content).digest('hex');
      const ok = await call('check_finnish_text', { path: file, expected_sha256: sha, grammar: 'off' });
      assert.ok(!ok.isError, ok.text);
      assert.match(ok.text, new RegExp(`file_sha256 ${sha}`));
      assert.match(ok.text, /kisssa[^\n]*\(position 15\)/);
      const bad = await call('check_finnish_text', { path: file, expected_sha256: 'a'.repeat(64) });
      assert.equal(bad.isError, true);
    });

    it('fails closed with a generic INCOMPLETE message after the word cap', async () => {
      const r = await spell(Array(20001).fill('kissa').join(' '));
      assert.equal(r.isError, true);
      assert.match(r.text, /INCOMPLETE: spelling stopped after 20000 words/);
    });
  });

  describe('rule findings and one finding per problem', () => {
    const findingsOf = (text: string) => {
      const hits: Array<{ ruleId: string; matched: string; suggestion: string; index: number; end: number }> = [];
      for (const m of text.matchAll(/- \[([^\]]+)\] "([^"]*)" → "([^"]*)" \(position (\d+), end (\d+)/g)) {
        hits.push({ ruleId: m[1], matched: m[2], suggestion: m[3], index: Number(m[4]), end: Number(m[5]) });
      }
      return hits;
    };

    it('prints each rule finding once with exact position and end, and explains unknown words', async () => {
      const text = "Hän kirjoitti alunperin artikkelin ja ennenkuin poistui. Hinnat 10% nousivat ja hän saapui klo 14:30. 24 vuotias ja EU'n edustaja kisssa mainitsi.";
      const r = await call('check_finnish_text', { text });
      assert.ok(!r.isError, r.text);
      const hits = findingsOf(r.text);
      assert.deepEqual(hits.map((h) => h.ruleId), ['fi-fixed-phrase', 'fi-fixed-phrase', 'fi-percent-space', 'fi-clock-separator', 'fi-number-compound-hyphen', 'fi-colon-ending']);
      assert.deepEqual(hits.map((h) => h.matched), ['alunperin', 'ennenkuin', '10%', '14:30', '24 vuotias', "EU'n"]);
      for (const h of hits) assert.equal(text.slice(h.index, h.end), h.matched, h.matched);
      assert.match(r.text, /6 rule findings \(selected patterns/);
      assert.match(r.text, /1 unknown words/);
      assert.match(r.text, /- kisssa → [^\n]*\(position \d+\)/);
      assert.doesNotMatch(r.text, /- ennenkuin/);
      assert.doesNotMatch(r.text, /- vuotias/);
      assert.doesNotMatch(r.text, /- EU'n/);
      assert.doesNotMatch(r.text, /fi-grammar-autocorrect-pair/);
    });

    it('keeps only the outside occurrence when the same unknown word sits inside and outside a rule finding', async () => {
      const text = '24 vuotias ja vuotias.';
      const outside = text.lastIndexOf('vuotias');
      const r = await spell(text);
      assert.match(r.text, /1 unknown words/);
      assert.match(r.text, new RegExp(`- vuotias → [^\\n]*\\(position ${outside}\\)`));
      assert.doesNotMatch(r.text, /\[2x\]/);
    });

    it('reports no rule finding for a protected 10%', async () => {
      const r = await spell('Hinta on 10% korkea.', { protected_terms: ['10%'] });
      assert.match(r.text, /0 rule findings/);
      assert.doesNotMatch(r.text, /fi-percent-space/);
    });

    it('reports a keyword noun string once, with the genitive when Voikko verifies it, and nothing for the corrected form', async () => {
      const text = 'Pizzeria verkkotilaus ja Pizzerian verkkotilaus. Lihakauppa verkkotilaus.';
      const r = await spell(text);
      assert.ok(!r.isError, r.text);
      const hits = findingsOf(r.text);
      assert.deepEqual(hits.map((h) => [h.ruleId, h.matched, h.suggestion]), [
        ['fi-noun-string', 'Pizzeria verkkotilaus', 'Pizzerian verkkotilaus'],
        ['fi-noun-string', 'Lihakauppa verkkotilaus', '(no automatic suggestion)'],
      ]);
      for (const h of hits) assert.equal(text.slice(h.index, h.end), h.matched);
      assert.match(r.text, /2 rule findings/);
      assert.match(r.text, /Two nouns side by side in the nominative/);
      assert.match(r.text, /Source: https:\/\/kielitoimistonohjepankki\.fi\/ohje\/yhdyssana-vai-ei\//);
      const kept = await spell('Pizzerian verkkotilaus', { protected_terms: ['Zorvano'] });
      assert.match(kept.text, /0 rule findings/);
      const protectedPair = await spell('Pizzeria verkkotilaus', { protected_terms: ['Pizzeria verkkotilaus'] });
      assert.match(protectedPair.text, /0 rule findings/);
    });

    it('prints the OK line for a clean text', async () => {
      const r = await spell('Kissa istuu talossa.');
      assert.match(r.text, /OK: no unknown words, rule findings, or grammar findings found\./);
    });
  });

  describe('grammar lane', () => {
    const grammar = (text: string, extra: Record<string, unknown> = {}) => call('check_finnish_text', { text, ...extra });

    it('reports a duplicate word with exact offsets after ä/ö and an emoji on line 2', async () => {
      const text = 'Äiti söi 😀 kalaa.\nÖisin 😀 hän meni kotiin kotiin ja söi.';
      const r = await grammar(text);
      assert.ok(!r.isError, r.text);
      const start = text.indexOf('kotiin kotiin');
      assert.match(r.text, /Grammar: Voikko grammar checker[^\n]*, 1 findings\./);
      assert.match(r.text, /Grammar findings \(Voikko grammar checker; review hints, not verdicts\):/);
      assert.match(r.text, new RegExp(`\\[fi-grammar-duplicate-word\\] "kotiin kotiin" → "kotiin" \\(position ${start}, end ${start + 13}; high confidence\\)`));
      assert.match(r.text, /error code 8/);
    });

    it('does not report a capitalized name (code 6) but still reports code 8 in the same line', async () => {
      const r = await grammar('Tässä on Veikkaus Oy Pekka kirja kirja.');
      assert.doesNotMatch(r.text, /error code 6/);
      assert.match(r.text, /fi-grammar-duplicate-word/);
    });

    it('grammar off says so and runs no grammar', async () => {
      const r = await grammar('Hän meni kotiin kotiin.', { grammar: 'off' });
      assert.match(r.text, /Grammar: off\./);
      assert.doesNotMatch(r.text, /fi-grammar/);
    });

    it('ignores a finding inside backticks or a quotation', async () => {
      const r = await grammar('Katso `kotiin kotiin` ja "kotiin kotiin" tästä.');
      assert.ok(!r.isError, r.text);
      assert.match(r.text, /Grammar: Voikko grammar checker[^\n]*, 0 findings\./);
      assert.doesNotMatch(r.text, /fi-grammar/);
    });
  });

  describe('validate_finnish_word', () => {
    it('accepts known words, including a colon ending, hyphen, and apostrophe', async () => {
      for (const w of ['kissa', 'EU:n', 'linja-auto', "vaa'an"]) {
        const r = await call('validate_finnish_word', { word: w });
        assert.match(r.text, /is spelled correctly/, w);
      }
    });
    it('rejects an unknown word with suggestions', async () => {
      const r = await call('validate_finnish_word', { word: 'kisssa' });
      assert.ok(!r.isError);
      assert.match(r.text, /"kisssa" is not in the dictionary\. .* Closest known words: kissa/);
    });
    it('strips a soft hyphen before checking the word', async () => {
      const r = await call('validate_finnish_word', { word: 'kis\u00ADsa' });
      assert.match(r.text, /^"kissa" is spelled correctly\./);
    });
    it('guards empty and multi-word input', async () => {
      const empty = await call('validate_finnish_word', { word: '  ' });
      assert.equal(empty.isError, true);
      assert.match(empty.text, /Input error: word is empty/);
      const two = await call('validate_finnish_word', { word: 'iso kissa' });
      assert.equal(two.isError, true);
      assert.match(two.text, /Input error: pass a single word/);
    });
  });

  describe('get_finnish_word_details', () => {
    it('describes an inflected noun', async () => {
      const r = await call('get_finnish_word_details', { word: 'tietokoneella' });
      assert.ok(!r.isError, r.text);
      assert.match(r.text, /^Finnish word details: "tietokoneella" \(Voikko [\d.]+, dictionary fi-x-standard, external process\)/);
      assert.match(r.text, /Spelling: known word\./);
      assert.match(r.text, /Hyphenation: tie-to-ko-neel-la/);
      assert.match(r.text, /1\. tietokone, noun, case: adessive, singular, compound: tieto \+ kone/);
      assert.match(r.text, /Word frequency \(Zipf, OpenSubtitles2018 top 50k\): form 3\.85, base form 4\.48/);
    });
    it('describes a passive verb', async () => {
      const r = await call('get_finnish_word_details', { word: 'tehdään' });
      assert.match(r.text, /tehdä, verb, passive, indicative, present/);
    });
    it('strips a soft hyphen before looking the word up', async () => {
      const r = await call('get_finnish_word_details', { word: 'kis\u00ADsa' });
      assert.match(r.text, /Spelling: known word\./);
      assert.match(r.text, /Analyses \([1-9]/);
    });
    it('gives suggestions only for an unknown word', async () => {
      const r = await call('get_finnish_word_details', { word: 'kisssa' });
      assert.match(r.text, /Spelling: unknown word\. Suggestions: kissa/);
      assert.doesNotMatch(r.text, /Analyses/);
    });
  });
});

describe('suggestion limit', () => {
  it('picks the first SUGGESTION_LIMIT unique forms in text order', async () => {
    const { plannedSuggestions } = await import('../src/server.js');
    const { SUGGESTION_LIMIT } = await import('../src/hunspell.js');
    const forms = ['a', 'b', 'a', 'c', 'b', ...Array.from({ length: SUGGESTION_LIMIT + 3 }, (_, i) => `w${i}`)];
    const unique = [...new Set(forms)];
    const { forms: picked, omitted } = plannedSuggestions(forms);
    assert.equal(picked.length, SUGGESTION_LIMIT);
    assert.deepEqual(picked.slice(0, 4), ['a', 'b', 'c', 'w0']);
    assert.equal(omitted, unique.length - SUGGESTION_LIMIT);
  });
});

describe('suggestion limit over MCP (fake Voikko that fails a -s run above the limit)', { timeout: 120000 }, () => {
  it('asks suggestions for the first SUGGESTION_LIMIT unknown words only and says so', async () => {
    const { SUGGESTION_LIMIT } = await import('../src/hunspell.js');
    const extra = 5;
    const words = Array.from({ length: SUGGESTION_LIMIT + extra }, (_, i) => `xq${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`);
    const own = new Client({ name: 'finnish-limit-test', version: '1.0.0' });
    await own.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      stderr: 'pipe',
      env: {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '',
        LANGUAGE_MCP_VOIKKO_BIN_DIR: path.resolve(__dirname, 'helpers', 'fake-voikko'),
        LANGUAGE_MCP_GRAMMALECTE: 'off',
        FAKE_VOIKKO_MODE: `limit-suggest:${SUGGESTION_LIMIT}`,
      },
    }));
    try {
      const res = await own.callTool({ name: 'check_finnish_text', arguments: { text: words.join(' ') + '.', grammar: 'off' } });
      const text = (res.content as Array<{ text?: string }>).map((i) => i.text).join('\n');
      assert.ok(res.isError !== true, text);
      assert.match(text, new RegExp(`${SUGGESTION_LIMIT + extra} unknown words`));
      assert.match(text, new RegExp(`Suggestions were computed for the first ${SUGGESTION_LIMIT} unknown words only; ${extra} more are listed without suggestions\\.`));
    } finally {
      await own.close();
    }
  });
});

describe('Finnish word detail formatting', () => {
  it('translates labels, joins compound parts, and prints unknown values raw', () => {
    const line = formatAnalysis({ BASEFORM: 'tietokone', CLASS: 'nimisana', SIJAMUOTO: 'sisaolento', NUMBER: 'plural', POSSESSIVE: '1p', WORDBASES: '+tieto(tieto)+kone(kone)', FOO: 'x' });
    assert.equal(line, 'tietokone, noun, case: inessive, plural, possessive suffix: our, compound: tieto + kone');
    assert.match(formatAnalysis({ BASEFORM: 'x', CLASS: 'uusisana', SIJAMUOTO: 'outo', PERSON: '4' }), /^x, uusisana, case: outo, passive$/);
  });
  it('prints identical analysis lines once', () => {
    const a = { BASEFORM: 'kissa', CLASS: 'nimisana', NUMBER: 'singular', SIJAMUOTO: 'nimento' };
    const out = formatFinnishWordDetails({ word: 'kissa', correct: true, suggestions: [], analyses: [a, { ...a }], hyphenation: 'kis-sa', zipfForm: 5.1, zipfBase: null, baseForm: 'kissa' });
    assert.match(out, /Analyses \(1\):/);
    assert.match(out, /form 5\.10, base form not in the table/);
  });
});
