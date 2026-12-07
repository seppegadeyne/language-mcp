// Unit tests for the Finnish grammar lane (src/grammar-fi.ts) against the fake Voikko.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { FINNISH_GRAMMAR_CODES, findFinnishGrammarIssues } from '../src/grammar-fi.js';
import { resetVoikkoStatusForTests } from '../src/voikko.js';

const KEYS = ['LANGUAGE_MCP_VOIKKO', 'LANGUAGE_MCP_VOIKKO_BIN_DIR'];
const saved: Record<string, string | undefined> = {};

before(() => {
  for (const k of KEYS) saved[k] = process.env[k];
});
after(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});
beforeEach(() => {
  process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR = path.join(__dirname, 'helpers', 'fake-voikko');
  delete process.env.LANGUAGE_MCP_VOIKKO;
  resetVoikkoStatusForTests();
});

describe('Finnish grammar lane', () => {
  it('maps a duplicate-word finding to the shared shape with UTF-16 offsets on line 2', async () => {
    const text = 'Äiti söi 😀 kalaa.\nÖisin 😀 hän meni kotiin kotiin ja söi.';
    const r = await findFinnishGrammarIssues(text);
    assert.equal(r.status, 'ok');
    assert.equal(r.version, '4.3.3');
    const [i] = r.issues;
    assert.equal(i.ruleId, 'fi-grammar-duplicate-word');
    assert.equal(i.matched, 'kotiin kotiin');
    assert.equal(i.suggestion, 'kotiin');
    assert.equal(i.index, text.indexOf('kotiin kotiin'));
    assert.equal(i.end, i.index + 13);
    assert.equal(i.confidence, 'high');
    assert.deepEqual(i.source, { name: 'Voikko grammar checker (libvoikko)', url: 'https://voikko.puimula.org/', rule: 'error code 8', checked: '2026-12-07' });
  });

  it('uses "(no suggestion)" when Voikko has none and reports code 13', async () => {
    const r = await findFinnishGrammarIssues('Minä en olet kotona.');
    const [i] = r.issues;
    assert.equal(i.ruleId, 'fi-grammar-negative-verb-mismatch');
    assert.equal(i.suggestion, '(no suggestion)');
  });

  it('never reports code 6 (proper names)', async () => {
    const r = await findFinnishGrammarIssues('Tässä on Veikkaus Oy Pekka kirja kirja.');
    assert.deepEqual(r.issues.map((i) => i.source.rule), ['error code 8']);
  });

  it('drops findings inside code, quotations, and protected terms', async () => {
    const r = await findFinnishGrammarIssues('Katso `kotiin kotiin` ja "kotiin kotiin" tästä.');
    assert.deepEqual(r.issues, []);
    const p = await findFinnishGrammarIssues('Tämä on testi kotiin kotiin.', { protectedTerms: ['kotiin kotiin'] });
    assert.deepEqual(p.issues, []);
  });

  it('keeps the allowlist to the measured codes', () => {
    assert.deepEqual(Object.keys(FINNISH_GRAMMAR_CODES).map(Number), [1, 3, 4, 8, 11, 13, 14, 15, 16, 18]);
  });

  it('reports unavailable when Voikko is off', async () => {
    process.env.LANGUAGE_MCP_VOIKKO = 'off';
    const r = await findFinnishGrammarIssues('Hän meni kotiin kotiin.');
    assert.equal(r.status, 'unavailable');
    assert.match(r.detail ?? '', /LANGUAGE_MCP_VOIKKO=off/);
  });

  it('reports an error status when voikkogc fails', async () => {
    try {
      process.env.FAKE_VOIKKO_MODE = 'stderr-error';
      const r = await findFinnishGrammarIssues('Hän meni kotiin kotiin.');
      assert.equal(r.status, 'error');
    } finally {
      delete process.env.FAKE_VOIKKO_MODE;
    }
  });
});
