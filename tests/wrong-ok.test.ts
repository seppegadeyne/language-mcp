// A report may not say OK, or look complete, for text that no check read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { splitSentences } from '../src/prose.js';
import { findFrenchGrammarIssues, setGrammalecteCommandForTests } from '../src/grammar-fr.js';

const ROOT = path.join(__dirname, '..');

test('a report gives the number of skipped words, and no OK without a checked word', async (t) => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', 'src/cli.ts'], cwd: ROOT }));
  t.after(() => client.close());
  const report = async (text: string) => ((await client.callTool({ name: 'check_dutch_text', arguments: { text } })) as { content: { text: string }[] }).content[0].text;
  const line = 'De tafle staat in de kaamer.\n';
  assert.match(await report(`De tafel. \`\`\` Hier\n${line.repeat(100)}De stoel \`\`\` hier.`), /^Mostly skipped: 603 of 606 words/m);
  assert.match(await report('"Hij word boos en wat gebeurd er nu."\n'.repeat(40)), /^Mostly skipped: 320 of 320 words/m);
  assert.match(await report(`De plaat is 24" breed. ${'Hij word boos. '.repeat(50)}De lat is 27" lang.`), /^Mostly skipped: 154 of 158 words/m);
  // A URL takes the first fence mark away from the word check, not from stripNonProse.
  assert.match(await report(`Zie www.a\`\`\` en zo. \`\`\` Hier\n${line.repeat(60)}einde \`\`\` klaar.`), /^Mostly skipped: 365 of 367 words/m);
  const short = await report(`\`\`\`\n${'teksst '.repeat(45)}\n\`\`\`\nHet huis is mooi.`);
  assert.match(short, /^Mostly skipped: 45 of 49 words/m);
  assert.doesNotMatch(short, /^OK/m);
  assert.match(await report(`${'Het huis staat in de straat. '.repeat(30)}\n<!-- ${'Hij word boos. '.repeat(15)}-->`), /^Skipped: 45 of 225 words/m);
  assert.doesNotMatch(await report('Het huis staat in de straat. '.repeat(30)), /skipped/i);
  const cyrillic = await report('Это просто текст без проверки. '.repeat(40));
  assert.match(cyrillic, /^No words were checked/m);
  assert.doesNotMatch(cyrillic, /^OK:/m);
  assert.match(await report(`De ${'Это просто текст без проверки. '.repeat(40)}`), /^Mostly skipped: 200 of 201 words/m);
});

test('every word belongs to a sentence', () => {
  const sentences = (t: string) => splitSentences(t).map((s) => s.text);
  assert.deepEqual(sentences('**Eerste zin is klaar.** Tweede zin volgt.'), ['**Eerste zin is klaar.**', 'Tweede zin volgt.']);
  assert.deepEqual(sentences('<p>Een zin.</p><p>Nog een zin.</p>'), ['<p>Een zin.</p>', '<p>Nog een zin.</p>']);
  assert.deepEqual(sentences('"Kom je?", vroeg hij. Ja.'), ['"Kom je?", vroeg hij.', 'Ja.']);
  assert.deepEqual(sentences('Zin een.[1] Zin twee.[^2] Zin drie.'), ['Zin een.[1]', 'Zin twee.[^2]', 'Zin drie.']);
});

test('Grammalecte never gets a line of 3,000 characters or more', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gram-long-'));
  t.after(() => {
    setGrammalecteCommandForTests(null);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  // Like the real tool on "M. Martin et M. Petit ..., ": a line that long is one sentence and is skipped without a word.
  fs.writeFileSync(path.join(dir, 'fake.js'), `
    const lines = require('fs').readFileSync(process.argv[process.argv.indexOf('-f') + 1], 'utf8').split('\\n');
    const data = lines.map((l, i) => ({ iParagraph: i + 1, lGrammarErrors: [...l].length >= 3000 ? [] : [...l.matchAll(/pomme\\b/g)].map((m) => {
      const n = [...l.slice(0, m.index)].length;
      return { nStart: n, nEnd: n + 5, sRuleId: 'g3__gn_x__b1_a1_1', sType: 'gn', sMessage: 'x', aSuggestions: ['pommes'] };
    }) }));
    process.stdout.write(JSON.stringify({ grammalecte: '2.3.0', data }));`);
  setGrammalecteCommandForTests(['node', path.join(dir, 'fake.js')]);
  for (const unit of ['😀 Il a des pomme. ', '<p>Il a des pomme.</p>', 'M. Martin a des pomme, ', 'http://exemple.fr/a. Il a des pomme, ']) {
    const text = unit.repeat(600);
    const { issues } = await findFrenchGrammarIssues(text);
    assert.equal(issues.length, 600, unit);
    assert.ok(issues.every((i) => text.slice(i.index, i.end) === 'pomme'));
  }
});
