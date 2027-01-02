// The French translation check and grammar lane take linear time, and a finding has a bounded size.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findFrenchSpellingIssues } from '../src/french-spelling';
import { findFrenchGrammarIssues, setGrammalecteCommandForTests } from '../src/grammar-fr';
import { checkTranslation, parseGlossary, splitBlocks } from '../src/translation';
import { inTime } from './helpers/child';
import { startServer } from './helpers/mcp';

const dir = mkdtempSync(path.join(os.tmpdir(), 'language-mcp-bounded-fr-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const write = (name: string, content: string) => {
  const file = path.join(dir, name);
  writeFileSync(file, content);
  return file;
};

describe('the translation check', () => {
  it('2 MB of spaces inside a line, of zeros, and of blank blocks', async () => {
    for (const text of [`'a' + ' '.repeat(2_000_000) + 'b'`, `'1,' + '0'.repeat(2_000_000) + '1'`, `' \\t'.repeat(1_000_000)`]) {
      await inTime(['translation.ts'], `m.checkTranslation('Een korte zin.', ${text}, []);`, 5000);
    }
  });

  it('a glossary with very many accepted and avoided hits', async () => {
    await inTime(['translation.ts'], `
      const g = m.parseGlossary('bron\\ttable en bois\\ttable|mal');
      const r = m.checkTranslation('Een zin.', 'mal table en bois table\\n\\n'.repeat(40_000), g);
      if (r.counts['tr-term-avoid'] < 80_000) throw new Error(String(r.counts['tr-term-avoid']));
      if (r.findings.length > 1000) throw new Error('kept ' + r.findings.length);`, 8000);
  });

  it('keeps blocks, numbers, and avoid hits of ordinary text', () => {
    assert.deepEqual(splitBlocks('  Een.\u00a0\t\n\n \t\nTwee\r\nregels \r\n').map((b) => [b.text, b.start, b.end]), [['Een.', 2, 6], ['Twee\r\nregels', 13, 25]]);
    const numbers = (nl: string, fr: string) => checkTranslation(nl, fr, []).findings.map((f) => f.explanation.replace(/\. A number.*/, ''));
    for (const [nl, fr] of [['1,50 euro', '1,5 euro'], ['1,00 m', '1 m'], ['10.000 stuks', '10 000 pièces'], ['100', '100'], ['0,050', '0,05'], ['007', '7']]) assert.deepEqual(numbers(nl, fr), [], nl);
    assert.deepEqual(numbers('100 m', '10 m'), ['Numbers differ: missing in the translation: 100; only in the translation: 10']);
    assert.deepEqual(numbers('1,05', '1,5'), ['Numbers differ: missing in the translation: 1.05; only in the translation: 1.5']);
    const glossary = parseGlossary('plaatsbezoek\tvisite sur place\tvisite');
    const r = checkTranslation('Een plaatsbezoek.\n\nNog een bezoek.', 'Une visite sur place.\n\nEncore une visite.', glossary);
    assert.deepEqual(r.findings.map((f) => [f.ruleId, f.block, f.index]), [['tr-term-avoid', 2, 34]]);
  });

  it('a finding does not grow with the size of a glossary row', () => {
    const text = 'mal '.repeat(200);
    const longest = (row: string) => Math.max(...checkTranslation('bron', text, parseGlossary(row)).findings.map((f) => JSON.stringify(f).length));
    const many = Array.from({ length: 50 }, (_, i) => `zz${i}`).join('|');
    for (const row of [`bron\t${many}\tmal`, `bron\t${'z'.repeat(200)}\tmal`, `bron\tbien\tmal\t${'n'.repeat(32_000)}`]) {
      const size = longest(row);
      assert.ok(size < 2500, `${size} characters for ${row.slice(0, 40)}`);
    }
    assert.match(checkTranslation('bron', 'mal', parseGlossary(`bron\t${many}\tmal`)).findings[0].explanation, /"zz0", "zz1", "zz2", "zz3", "zz4", and 45 more/);
    assert.match(checkTranslation('zin', 'mal', parseGlossary('bron\tbien|bon\tmal\tkort')).findings[0].explanation, /^"mal" is listed as a wording to avoid; use: "bien", "bon"\. Note: "kort"$/);
  });
});

/**
 * Fake grammalecte-cli.py, run by Node: every word with "zz" is a finding of two
 * words; in code points, like the real tool.
 */
const cli = `
const a = process.argv;
const text = require('node:fs').readFileSync(a[a.indexOf('-f') + 1], 'utf8');
const data = text.split('\\n').map((line, i) => {
  let cp = 0, last = 0;
  const lGrammarErrors = [];
  for (const m of line.matchAll(/(?<![^ ])[^ ]*zz[^ ]*(?: [^ ]+)?/g)) {
    cp += [...line.slice(last, m.index)].length;
    last = m.index;
    lGrammarErrors.push({ nStart: cp, nEnd: cp + [...m[0]].length, sRuleId: 'g3__gn_x__b3_a1_1', sType: 'gn', sMessage: 'Accord.', aSuggestions: ['x'] });
  }
  return { iParagraph: i + 1, lGrammarErrors };
});
process.stdout.write(JSON.stringify({ grammalecte: '2.3.0', lang: 'fr', data }));`;

describe('the grammar lane (fake Grammalecte)', { timeout: 180_000 }, () => {
  const script = write('grammalecte-cli.py', cli);
  after(() => setGrammalecteCommandForTests(null));

  it('400 KB on one line with a finding in every sentence', async () => {
    const count = await inTime(['grammar-fr.ts'], `
      m.setGrammalecteCommandForTests([process.execPath, ${JSON.stringify(script)}]);
      const r = await m.findFrenchGrammarIssues('Il a mazzger des pommes 😀. '.repeat(15_000));
      return r.issues.length + ' ' + r.status;`, 8000);
    assert.equal(count, '15000 ok');
  });

  it('positions stay right behind emoji, on later lines, and at the end of a line', async () => {
    setGrammalecteCommandForTests([process.execPath, script]);
    const text = '😀 Les pizzas 😀 sont bonnes.\n\n👩‍🍳 Une a\u0300 pizza\nfin zz';
    const r = await findFrenchGrammarIssues(text);
    assert.equal(r.status, 'ok', r.detail);
    assert.deepEqual(r.issues.map((i) => [i.matched, i.index]), [['pizzas 😀', text.indexOf('pizzas')], ['pizza', text.lastIndexOf('pizza')], ['zz', text.length - 2]]);
    for (const i of r.issues) assert.equal(text.slice(i.index, i.end), i.matched);
  });

  it('drops exactly the findings that overlap one of our rules', async () => {
    setGrammalecteCommandForTests([process.execPath, script]);
    let seed = 5;
    const random = (n: number) => Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * n);
    const pieces = ['que il', 'pizza', 'le zz', 'zz que', 'il', 'lundi', 'si il', 'zz', 'bon', 'de eau', 'jazz', '.'];
    const server = await startServer({ LANGUAGE_MCP_GRAMMALECTE: 'on', LANGUAGE_MCP_GRAMMALECTE_DIR: dir, LANGUAGE_MCP_GRAMMALECTE_PYTHON: process.execPath });
    try {
      let dropped = 0;
      let kept = 0;
      for (let round = 0; round < 12; round++) {
        const text = Array.from({ length: 70 }, () => pieces[random(pieces.length)]).join(' ');
        const rules = findFrenchSpellingIssues(text);
        const all = (await findFrenchGrammarIssues(text)).issues;
        const expected = all.filter((g) => !rules.some((r) => g.index < r.end && r.index < g.end)).map((g) => g.index);
        const report = (await server.call('check_french_text', { text })).text;
        assert.deepEqual([...report.matchAll(/^- \[fr-grammar-gn\].*\(position (\d+),/gm)].map((m) => Number(m[1])), expected, text);
        dropped += all.length - expected.length;
        kept += expected.length;
      }
      assert.ok(dropped > 30 && kept > 30, `${dropped} dropped, ${kept} kept`);
    } finally {
      await server.close();
    }
  });
});

describe('the translation report', { timeout: 120_000 }, () => {
  let server: Awaited<ReturnType<typeof startServer>>;
  before(async () => { server = await startServer(); });
  after(() => server.close());

  it('stays small with 8,192 hits, whatever the glossary row holds, and says how many more there are', async () => {
    for (const [name, row] of [
      ['many variants', `bron\t${Array.from({ length: 50 }, (_, i) => `zz${i}`).join('|')}\tmal`],
      ['a long variant', `bron\t${'z'.repeat(200)}\tmal`],
      ['a long note', `bron\tbien\tmal\t${'n'.repeat(32_768)}`],
    ]) {
      const r = await server.call('check_french_translation', { source_text: 'Een zin.', text: 'mal '.repeat(8192), glossary_path: write('glossary.tsv', row) });
      assert.equal(r.isError, false, name);
      assert.ok(r.text.length < 100_000, `${name}: ${r.text.length}`);
      assert.match(r.text, /\b8192 findings/);
      assert.ok(r.lines.includes('- ...and 8092 more findings'), name);
    }
  });
});
