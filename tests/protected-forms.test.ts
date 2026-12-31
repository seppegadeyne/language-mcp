import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { reportedWords } from './helpers/dutch-report';

// Voikko answers come from tests/fixtures/voikko/recorded.json.
const client = new Client({ name: 'protected-forms-test', version: '1.0.0' });

async function check(tool: string, text: string, protectedTerms: string[]): Promise<string> {
  const result = await client.callTool({ name: tool, arguments: { text, protected_terms: protectedTerms, ...(tool === 'check_french_text' ? { grammar: 'off' } : {}) } });
  const out = (result.content as Array<{ text?: string }>).map((item) => item.text).join('\n');
  assert.ok(!result.isError, out);
  return out;
}

/** Reported spelling words: the "- word → ..." lines, plus the groups of the Dutch report. */
const reported = (out: string) => [
  ...[...out.matchAll(/^- (.+?)(?: \[\d+x\])? → /gm)].map((m) => m[1]),
  ...reportedWords(out).filter((r) => r.group !== 'likely').map((r) => r.word),
];
const skipped = (out: string) => Number(/(\d+) words skipped inside protected terms/.exec(out)?.[1] ?? 0);

/** Each covered form is silent and counted; each flagged form is still reported. */
async function forms(tool: string, terms: string[], covered: string[], flagged: string[], filler: string) {
  const quiet = await check(tool, covered.map((f) => `${filler} ${f}.`).join(' '), terms);
  assert.deepEqual(reported(quiet), [], quiet);
  assert.ok(skipped(quiet) >= covered.length, quiet);
  const loud = await check(tool, flagged.map((f) => `${filler} ${f}.`).join(' '), terms);
  for (const f of flagged) assert.ok(reported(loud).some((w) => f.endsWith(w) || w === f), `${f} must be reported\n${loud}`);
  assert.equal(reported(loud).length, flagged.length, loud);
}

describe('protected names in their correct forms', { timeout: 120000 }, () => {
  before(async () => {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      env: {
        ...(process.env as Record<string, string>),
        LANGUAGE_MCP_VOIKKO_BIN_DIR: path.resolve(__dirname, 'helpers', 'fake-voikko'),
      },
      stderr: 'pipe',
    }));
  });
  after(async () => { await client.close(); });

  it('French: elided words before the name, with both apostrophes', async () => {
    const prefixes = ['c', 'd', 'j', 'l', 'm', 'n', 's', 't', 'qu', 'jusqu', 'lorsqu', 'puisqu', 'quoiqu', 'D', 'L'];
    await forms('check_french_text', ['Voltiq', 'Voltiq Plus'],
      [...prefixes.flatMap((p) => [`${p}'Voltiq`, `${p}’Voltiq`]), "d'Voltiq Plus", "'Voltiq'"],
      ['Voltqi', "d'Voltqi", 'Voltiqq', "z'Voltiq", "d'Voltiqin"], 'Voici');
  });

  it('Dutch: possessives and hyphenated compounds', async () => {
    await forms('check_dutch_text', ['Voltiq', 'Bax', 'Acme Solar', 'Nora', 'Sony', 'Sydney', 'Acme'],
      ["Voltiq's", 'Voltiq’s', 'Voltiqs', "Bax'", 'Bax’', 'Bax’s', 'Voltiq-dak', 'dak-Voltiq', 'Voltiq-7B', 'Voltiq-X2',
        '7B-Voltiq', 'Voltiq-daksysteem', 'Voltiq-7B-dak', "Voltiq's-dak", 'Acme Solar-dak', 'dak-Acme Solar', 'Bax-Voltiq', "'Voltiq-dak'", "Nora's", "Sony's", 'Sydneys', 'Acmes', 'Voltiq-EN795'],
      ['Voltqi', "d'Voltqi", 'Voltiqq', 'Voltiq-dakk', 'dakk-Voltiq', 'Voltiqdak', 'Voltiqin', 'Voltiqq-dak', 'Voltiq-dak-systeem',
        'Noras', 'Sonys', 'Voltiq-d'], 'Zie');
    // The tokenizer splits at the digit; the Dutch check takes the digits back into the second half.
    assert.deepEqual(reported(await check('check_dutch_text', 'Zie Voltiq-7B-dakk.', ['Voltiq'])).sort(), ['Voltiq', 'Voltiq-7B-dakk']);
    assert.notDeepEqual(reported(await check('check_dutch_text', 'Zie Voltiq-dakk7.', ['Voltiq'])), [], 'a digit does not hide a typo');
  });

  it('US English: possessives and hyphenated compounds, British forms included', async () => {
    await forms('check_us_english_text', ['Voltiq', 'Voltiqs', 'Colour'],
      ["Voltiq's", 'Voltiq’s', "Voltiqs'", 'Voltiqs’', 'Voltiq-roof', 'roof-Voltiq', 'Voltiq-7B', "Colour's", 'Colour-roof'],
      ['Voltqi', 'Voltiqq', 'Voltiq-rooff', 'Voltiqroof', 'Voltiqin'], 'See');
    const out = await check('check_us_english_text', "Colour's roof and Colour-roof.", ['Colour']);
    assert.match(out, /OK:/);
    const british = await check('check_us_english_text', 'A Voltiq-bespoke roof, Voltiq-whilst.', ['Voltiq']);
    assert.match(british, /"bespoke" →/);
    assert.match(british, /"whilst" →/);
  });

  it('Finnish: the closed list of case endings, with linking vowel and enclitics', async () => {
    const endings = ['n', 'a', 'ta', 'ssa', 'sta', 'lla', 'lta', 'lle', 'na', 'ksi'];
    await forms('check_finnish_text', ['Voltiq', 'Acme', 'Voltiq Plus', 'Höylä', 'IKEA', 'EU', 'Nescafé'],
      [...endings.map((e) => `Voltiqi${e}`), 'Voltiqiin', ...endings.map((e) => `Acme${e}`), 'Acmeen',
        'Höylän', 'Höylää', 'Höylätä', 'Höylässä', 'Höylästä', 'Höylällä', 'Höylältä', 'Höylänä',
        'Voltiqinkin', 'Voltiqiakaan', 'Acmeakään', 'Voltiqillako', 'Acmessakö', 'Voltiqinhan', 'Höylänhän', 'Acmellepa', 'Höylällepä',
        'Voltiq Plusin', 'Voltiq:in', 'Acme:n', 'Voltiqin-asiakas', 'IKEAn', 'Nescafén', 'Nescaféssa'],
      ['Voltqi', 'Voltiqq', 'Voltiqn', 'Acmestan', 'Acmein', "d'Voltiq", 'EUn', 'EUssa'], 'Tässä on');
  });

  it('keeps case sensitivity and does not stretch a term to another word', async () => {
    const out = await check('check_dutch_text', 'Zie voltiqs en Voltqis.', ['Voltiq']);
    assert.deepEqual(reported(out).sort(), ['Voltqis', 'voltiqs']);
    assert.deepEqual(reported(await check('check_us_english_text', 'See Voltt and Acmestan.', ['Volt', 'Acme'])).sort(), ['Acmestan', 'Voltt']);
  });

  it('keeps positions in a later sentence', async () => {
    const text = "Voltiq's dak is mooi. Daarna komt Voltiq-dak. Tot slot Voltiqq.";
    const out = await check('check_dutch_text', text, ['Voltiq']);
    assert.equal(reportedWords(out).find((r) => r.word === 'Voltiqq')?.position, text.indexOf('Voltiqq'), out);
  });

  it('handles one very long hyphenated word', async () => {
    await check('check_dutch_text', `Voltiq-1-${'a-'.repeat(130_000)}`, ['Voltiq']);
  });

  it('stays fast with 100 terms on 200,000 characters', async () => {
    const terms = ['Voltiq', ...Array.from({ length: 99 }, (_, i) => `Acme${i}`)];
    for (const unit of ["Voltiq's Voltiq-dak. ", 'Voltiq-']) {
      const text = unit.repeat(Math.ceil(200_000 / unit.length)).slice(0, 200_000);
      const start = performance.now();
      await check('check_dutch_text', text, terms);
      assert.ok(performance.now() - start < 10000, `${Math.round(performance.now() - start)} ms`);
    }
  });
});
