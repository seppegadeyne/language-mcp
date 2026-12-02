// Tests for the optional Grammalecte lane (src/grammar-fr.ts) using a fake CLI
// that replays recorded Grammalecte 2.3.0 JSON; no real install is needed.
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findFrenchGrammarIssues, grammalecteStatus, setGrammalecteCommandForTests } from '../src/grammar-fr.js';

type Err = { nStart: number; nEnd: number };
const err = (nStart: number, nEnd: number) => ({
  nStart,
  nEnd,
  sRuleId: 'g3__gn_les_1m__b3_a1_1',
  sType: 'gn',
  sMessage: 'Accord de nombre erroné.',
  aSuggestions: ['enfants'],
  sUnderlined: 'x',
});
const reply = (data: { iParagraph: number; lGrammarErrors: Err[] }[]) => JSON.stringify({ grammalecte: '2.3.0', lang: 'fr', data });

let dir: string;
const saved = { off: process.env.LANGUAGE_MCP_GRAMMALECTE, dir: process.env.LANGUAGE_MCP_GRAMMALECTE_DIR };

/** Fake CLI: prints `body` (or sleeps when body is null). */
function fake(body: string | null): void {
  const script = path.join(dir, 'fake.js');
  fs.writeFileSync(script, body === null ? 'setTimeout(() => {}, 60000);' : `process.stdout.write(${JSON.stringify(body)});`);
  setGrammalecteCommandForTests(['node', script]);
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gram-test-'));
});
afterEach(() => {
  setGrammalecteCommandForTests(null);
  for (const [k, v] of [['LANGUAGE_MCP_GRAMMALECTE', saved.off], ['LANGUAGE_MCP_GRAMMALECTE_DIR', saved.dir]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('Grammalecte lane', () => {
  it('maps a finding to the shared shape', async () => {
    fake(reply([{ iParagraph: 1, lGrammarErrors: [err(4, 10)] }]));
    const r = await findFrenchGrammarIssues('Les enfant sont partis.');
    assert.equal(r.status, 'ok');
    assert.equal(r.version, '2.3.0');
    const [i] = r.issues;
    assert.equal(i.ruleId, 'fr-grammar-gn');
    assert.equal(i.matched, 'enfant');
    assert.equal(i.suggestion, 'enfants');
    assert.equal(i.explanation, 'Grammalecte: Accord de nombre erroné.');
    assert.equal(i.source.rule, 'g3__gn_les_1m');
    assert.equal(i.source.name, 'Grammalecte 2.3.0 (GPL-3.0, external process)');
  });

  it('converts code-point offsets after an emoji', async () => {
    const text = '😀 Les enfant sont partis.';
    fake(reply([{ iParagraph: 1, lGrammarErrors: [err(6, 12)] }]));
    const [i] = (await findFrenchGrammarIssues(text)).issues;
    assert.equal(i.matched, 'enfant');
    assert.equal(i.index, 7);
  });

  it('handles CRLF and multiple lines', async () => {
    const text = 'Bonjour.\r\n\r\nLes enfant sont partis.\r\nLes enfant aussi.';
    fake(reply([{ iParagraph: 3, lGrammarErrors: [err(4, 10)] }, { iParagraph: 4, lGrammarErrors: [err(4, 10)] }]));
    const r = await findFrenchGrammarIssues(text);
    assert.deepEqual(r.issues.map((i) => text.slice(i.index, i.end)), ['enfant', 'enfant']);
    assert.equal(r.issues[0].index, 16);
  });

  it('drops findings in inline code, protected terms, headings, and table rows', async () => {
    const text = 'Les `enfant` sont. Les Enfant sont.\n# Les enfant\n| Les enfant |';
    fake(reply([
      { iParagraph: 1, lGrammarErrors: [err(5, 11), err(23, 29)] },
      { iParagraph: 2, lGrammarErrors: [err(6, 12)] },
      { iParagraph: 3, lGrammarErrors: [err(6, 12)] },
    ]));
    const r = await findFrenchGrammarIssues(text, { protectedTerms: ['Enfant'] });
    assert.equal(r.issues.length, 0);
  });

  it('keeps the first of overlapping findings', async () => {
    fake(reply([{ iParagraph: 1, lGrammarErrors: [err(4, 10), err(8, 12)] }]));
    assert.equal((await findFrenchGrammarIssues('Les enfant sont partis.')).issues.length, 1);
  });

  it('reports unavailable when disabled or the dir is wrong', async () => {
    process.env.LANGUAGE_MCP_GRAMMALECTE = 'off';
    assert.equal((await findFrenchGrammarIssues('Les enfant.')).status, 'unavailable');
    assert.equal(grammalecteStatus().available, false);
    delete process.env.LANGUAGE_MCP_GRAMMALECTE;
    process.env.LANGUAGE_MCP_GRAMMALECTE_DIR = path.join(dir, 'nope');
    const r = await findFrenchGrammarIssues('Les enfant.');
    assert.equal(r.status, 'unavailable');
    assert.match(r.detail ?? '', /nope/);
  });

  it('discovers the dir from the env var', () => {
    fs.writeFileSync(path.join(dir, 'grammalecte-cli.py'), '');
    process.env.LANGUAGE_MCP_GRAMMALECTE_DIR = dir;
    assert.equal(grammalecteStatus().dir, dir);
  });

  it('returns error on timeout', async () => {
    fake(null);
    const r = await findFrenchGrammarIssues('Les enfant.', { timeoutMs: 300 });
    assert.equal(r.status, 'error');
    assert.match(r.detail ?? '', /timed out/);
  });

  it('returns error on bad JSON', async () => {
    fake('not json');
    assert.equal((await findFrenchGrammarIssues('Les enfant.')).status, 'error');
  });
});
